/**
 * Regulars (D-48, S-46) with the whole Core and a fake Twitch: a regular who chats after weeks away gets
 * Activity's quiet line with the note, a newcomer is kept by Twitch id, notes are saved, deleting takes
 * the line too, and what anybody said is never written to disk.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type ActivityEntry } from "@showsteward/protocol";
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
const WEEK = 7 * 24 * 60 * 60_000;

it("a regular back after weeks away gets a quiet line with the note, and nothing anybody said is kept", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-regulars-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  // alexplays has been in 6 streams, and was last here 5 weeks ago.
  const away = Date.now() - 5 * WEEK;
  await mkdir(join(dir, "settings"), { recursive: true });
  const alex = { id: "42", login: "alexplays", name: "alexplays", note: "Birthday 12 June. Gifts a lot.", firstSeen: away - 20 * WEEK, before: false };
  await writeFile(
    join(dir, "settings", "viewer-records.json"),
    `${JSON.stringify({
      schemaVersion: 1,
      data: {
        channels: [
          { channel: "1001", startedAt: away - 30 * WEEK, people: [{ ...alex, lastHere: away, previous: null, streams: 6, lastStream: away, banned: false }] },
        ],
      },
    })}\n`,
  );
  const twitch = createFakeTwitch(systemClock);
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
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

  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "chat-send"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "comedymonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toContain("channel.chat.message"));

  let n = 0;
  const say = (id: string, login: string, text: string) =>
    events.notify("channel.chat.message", {
      ...CHANNEL,
      chatter_user_id: id,
      chatter_user_login: login,
      chatter_user_name: login,
      message_id: `m${++n}`,
      message: { text, fragments: [{ type: "text", text, cheermote: null, emote: null, mention: null }] },
      color: "",
      badges: [],
      message_type: "text",
      cheer: null,
      reply: null,
      channel_points_custom_reward_id: null,
    });
  say("42", "alexplays", "hello again, I built a lighthouse");
  say("77", "new_neighbour", "first time here, love the moat");
  const lines = async (): Promise<ActivityEntry[]> => (await client.request("activity.get", {})).entries.filter((e) => e.offer === "open-card");
  await time.sees(async () => expect((await lines()).map((e) => e.words.map((w) => w.text).join(""))).toEqual(["alexplays is back after 5 weeks"]));
  expect((await lines())[0]).toMatchObject({ detail: '"Birthday 12 June. Gifts a lot."', person: { id: "42", login: "alexplays", name: "alexplays" } });
  await time.sees(async () => expect((await client.request("regulars.person", { id: "77" })).person).toMatchObject({ name: "new_neighbour", lastTime: null }));
  expect((await client.request("regulars.person", { id: "42" })).person).toMatchObject({ lastTime: away, note: "Birthday 12 June. Gifts a lot." });

  // A note for the newcomer, then everything about alexplays goes, their Activity line too.
  expect(await client.request("regulars.setNote", { who: { id: "77", login: "new_neighbour", name: "new_neighbour" }, note: "Likes moats." })).toMatchObject({
    ok: true,
    state: { withNote: 2 },
  });
  expect(await client.request("regulars.forget", { id: "42" })).toMatchObject({ ok: true, state: { withNote: 1, all: 1 } });
  expect(await lines()).toEqual([]);
  expect((await client.request("regulars.list", { find: "", show: "all", order: "last" })).people.map((p) => p.name)).toEqual(["new_neighbour"]);

  // REG4-6: a change of Twitch account is told to every window at once, not when somebody next chats.
  const versions: number[] = [];
  client.subscribe("regulars.state", (s) => void versions.push(s.version));
  await time.sees(() => expect(versions.length).toBeGreaterThan(0));
  const before = versions.at(-1)!;
  await client.request("twitch.signOut", { slot: "broadcaster" });
  await time.sees(() => expect(versions.at(-1)!).toBeGreaterThan(before));

  client.close();
  await time.during(core.stop());
  let written = "";
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) written += await readFile(join(entry.parentPath, entry.name), "utf8");
  expect(written).toContain("Likes moats.");
  for (const said of ["lighthouse", "love the moat", "Gifts a lot", "alexplays"]) expect(written).not.toContain(said);
});
