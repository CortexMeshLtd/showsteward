/**
 * D-40 from Twitch's side to the windows', with the whole Core and a fake Twitch: a message a chat
 * filter catches is shown as caught, listed once in Activity whatever Twitch says of it, and what it
 * said is handed to nothing else and never written to disk.
 */
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type ActivityEntry, type ChatPanelEntry } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const cleanup: (() => unknown)[] = [];
/** The whole Core goes by this, and the stand-ins too: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(() => {
  time = pretendTime();
});
afterEach(async () => {
  time.restore();
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const CHANNEL = { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "comedymonkey" };
const SAID = "my build from last night imgur.com/a/8x2k";

it("a caught message is shown as caught and listed once, and what it said goes nowhere else", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-caught-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const answer = (status: number, body: unknown = null) => ({ status, headers: {}, body: body === null ? "" : JSON.stringify(body) });
  const deleted: (string | null)[] = [];
  twitch.route("DELETE /helix/moderation/chat", (_req, url) => {
    deleted.push(url.searchParams.get("message_id"));
    return answer(204);
  });
  twitch.route("POST /helix/moderation/bans", () => answer(200, { data: [{ user_id: "42" }] }));
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: twitch.clientId,
    http: twitch,
    connectWebSocket: events.connect,
    overlayPort: 0,
  });
  cleanup.push(() => core.stop());
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => client.close());

  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["moderation", "chat-read", "chat-send"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "comedymonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toEqual(expect.arrayContaining(["channel.chat.message", "channel.ban"])));
  await client.request("chatFilters.save", { links: { on: true }, steps: [60, 60, 60], sayWhy: "never" });

  const who = { user_id: "42", user_login: "alexplays", user_name: "alexplays" };
  const target = { target_user_id: "42", target_user_login: "alexplays", target_user_name: "alexplays" };
  const say = (id: string, text: string) =>
    events.notify("channel.chat.message", {
      ...CHANNEL,
      chatter_user_id: "42",
      chatter_user_login: "alexplays",
      chatter_user_name: "alexplays",
      message_id: id,
      message: { text, fragments: [{ type: "text", text, cheermote: null, emote: null, mention: null }] },
      color: "",
      badges: [],
      message_type: "text",
      cheer: null,
      reply: null,
      channel_points_custom_reward_id: null,
    });
  say("m1", SAID);
  const line = async (id: string): Promise<ChatPanelEntry | undefined> =>
    (await client.request("chat.getLog", {})).entries.find((e) => e.messageIds.includes(id));
  await time.sees(async () => expect((await line("m1"))?.caught).toMatchObject({ status: "deleted", timeoutSeconds: 60, site: "imgur.com" }));
  expect(deleted).toEqual(["m1"]);

  // Twitch's own word of all three: the message, the time-out, and the messages that went with it.
  events.notify("channel.chat.message_delete", { ...CHANNEL, ...target, message_id: "m1", message_body: SAID });
  events.notify("channel.ban", {
    ...CHANNEL,
    ...who,
    moderator_user_id: "1001",
    moderator_user_login: "comedymonkey",
    moderator_user_name: "comedymonkey",
    reason: "Chat filter: a link",
    banned_at: new Date().toISOString(),
    ends_at: new Date(Date.now() + 60_000).toISOString(),
    is_permanent: false,
  });
  events.notify("channel.chat.clear_user_messages", { ...CHANNEL, ...target });
  // Something a mod did, which is listed as ever.
  events.notify("channel.chat.message_delete", { ...CHANNEL, ...target, message_id: "other", message_body: "x" });
  const mod = async (): Promise<ActivityEntry[]> => (await client.request("activity.get", {})).entries.filter((e) => e.group === "mod");
  const said = (e: ActivityEntry) => e.words.map((w) => w.text).join("");
  await time.sees(async () => expect((await mod()).map(said)).toContain("A message from alexplays was deleted"));
  expect((await mod()).map(said).sort()).toEqual(["A message from alexplays was deleted", "Deleted a link from alexplays and timed them out for 1 minute"]);

  // "Show it" in Activity; and "Let them post it", whose next link is an ordinary line that says who allowed it.
  expect(await client.request("chatFilters.said", { messageId: "m1" })).toEqual({ text: SAID });
  expect(await client.request("chatFilters.answer", { messageId: "m1", answer: "let-through" })).toMatchObject({ ok: true });
  say("m2", "here it is again imgur.com/a/8x2k");
  await time.sees(async () => expect(await line("m2")).toMatchObject({ linkAllowedBy: "you" }));
  expect((await line("m2"))?.caught ?? null).toBeNull();

  client.close();
  await time.during(core.stop());
  let written = "";
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) written += await readFile(join(entry.parentPath, entry.name), "utf8");
  expect(written).toContain("Deleted a "); // Activity's list was read too
  expect(written).not.toContain("my build from last night");
});
