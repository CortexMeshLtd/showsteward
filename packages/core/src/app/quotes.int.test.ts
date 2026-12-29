/**
 * The quote book (S-52; decision record 63) over the whole Core, with the fake Twitch and its EventSub: the joins
 * app/core.ts makes. A VIP's !quote add takes the category and is answered from the streamer's account, a viewer
 * who may not add gets nothing, !quote 1 and !quote last answer, Activity has the line, and the quotes are kept
 * over a restart with their numbers.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeStreamStats, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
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

const CHANNEL = { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "ComedyMonkey" };

it("!quote add from a VIP with the category, nothing for a viewer who may not add, !quote 1 and !quote last, Activity, and kept over a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-quotes-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const posted: string[] = [];
  twitch.route("POST /helix/chat/messages", (req) => {
    posted.push((JSON.parse(req.body ?? "{}") as { message?: string }).message ?? "");
    const data = [{ message_id: `msg-${posted.length}`, is_sent: true, drop_reason: null }];
    return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ data }) };
  });
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  createFakeStreamStats(twitch, systemClock);
  const secrets = createMemorySecretStore();
  const open = async () => {
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      secrets,
      twitchClientId: twitch.clientId,
      http: twitch,
      connectWebSocket: events.connect,
      overlayPort: 0,
    });
    expect(await time.during(core.start())).toBe("started");
    const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
    const close = async (): Promise<void> => {
      client.close();
      await time.during(core.stop());
    };
    return { client, close };
  };

  const first = await open();
  cleanup.push(first.close);
  const { client } = first;
  // A new copy: on, VIPs, mods and you add, everyone asks, 10 seconds, also !quotes; no quotes.
  expect(await client.request("quotes.get", {})).toMatchObject({
    settings: { on: true, addBy: "vips", askBy: "everyone", waitSeconds: 10, aliases: ["quotes"] },
    count: 0,
    next: 1,
  });

  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "chat-send", "stream-info"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toContain("channel.chat.message"));
  // The category, from Twitch's channel information.
  await time.sees(async () => expect((await client.request("quotes.get", {})).game).toBe("Minecraft"));

  let n = 0;
  const say = (id: string, login: string, text: string, badges: string[] = []) =>
    events.notify("channel.chat.message", {
      ...CHANNEL,
      chatter_user_id: id,
      chatter_user_login: login,
      chatter_user_name: login,
      message_id: `m${++n}`,
      message: { text, fragments: [{ type: "text", text, cheermote: null, emote: null, mention: null }] },
      color: "",
      badges: badges.map((set_id) => ({ set_id, id: "1", info: "" })),
      message_type: "text",
      cheer: null,
      reply: null,
      channel_points_custom_reward_id: null,
    });

  // Someone who may not add: nothing happens, and nothing is said.
  say("77", "new_neighbour", "!quote add lol");
  say("44", "alexplays", "!quote add @mossy_owl The moat is decorative.", ["vip"]);
  await time.sees(() => expect(posted).toContain('Quote #1 added: "The moat is decorative." said mossy_owl'));
  const list = await client.request("quotes.list", { find: "", order: "number", limit: 50 });
  expect(list.quotes).toMatchObject([{ id: 1, text: "The moat is decorative.", by: "mossy_owl", addedBy: "alexplays", game: "Minecraft" }]);
  expect(list.quotes[0]?.at).toBeGreaterThan(0);
  expect(posted.some((p) => p.includes("lol"))).toBe(false);
  const activity = await client.request("activity.get", {});
  const lines = activity.entries.filter((e) => e.icon === "quote");
  expect(lines.map((e) => e.words.map((w) => w.text).join(""))).toEqual([expect.stringContaining("added quote 1")]);

  // The streamer's own add, and bringing quotes up (the wait is for everyone, so it is set to none here).
  const saved = await client.request("quotes.saveSettings", { settings: { ...(await client.request("quotes.get", {})).settings, waitSeconds: 0 } });
  expect(saved.ok).toBe(true);
  say("1001", "comedymonkey", "!quote add Tea first. Then the boss.", ["broadcaster"]);
  await time.sees(() => expect(posted).toContain('Quote #2 added: "Tea first. Then the boss." said ComedyMonkey'));
  say("77", "new_neighbour", "!quote 1");
  await time.sees(() => expect(posted.some((p) => p.startsWith('#1: "The moat is decorative." said mossy_owl, playing Minecraft, '))).toBe(true));
  say("77", "new_neighbour", "!quotes last");
  await time.sees(() => expect(posted.some((p) => p.startsWith('#2: "Tea first. Then the boss." said ComedyMonkey'))).toBe(true));
  say("77", "new_neighbour", "!quote 15");
  await time.sees(() => expect(posted).toContain("There's no quote #15."));

  // Deleted on the page: a gap, kept over a restart.
  expect((await client.request("quotes.remove", { id: 1 })).ok).toBe(true);
  await first.close();
  cleanup.pop();
  const second = await open();
  cleanup.push(second.close);
  expect(await second.client.request("quotes.get", {})).toMatchObject({ count: 1, lowest: 2, highest: 2, next: 3, gaps: [1], gapCount: 1 });
});

it("anyone with a role adds and uses a built-in, deleting the role takes it off both, and each channel has its own quotes and balances", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-quotes-channels-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const posted: string[] = [];
  twitch.route("POST /helix/chat/messages", (req) => {
    posted.push((JSON.parse(req.body ?? "{}") as { message?: string }).message ?? "");
    const data = [{ message_id: `msg-${posted.length}`, is_sent: true, drop_reason: null }];
    return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ data }) };
  });
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  createFakeStreamStats(twitch, systemClock);
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: twitch.clientId,
    http: twitch,
    connectWebSocket: events.connect,
    overlayPort: 0,
  });
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(async () => {
    client.close();
    await time.during(core.stop());
  });
  const signIn = async (id: string, login: string) => {
    const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "chat-send", "stream-info"] });
    twitch.approve(userCode, { id, login, displayName: login });
    await time.sees(async () => expect((await client.request("quotes.get", {})).channel).toBe("signed-in"));
  };
  await signIn("1001", "comedymonkey");
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toContain("channel.chat.message"));

  // Friend: a role of the streamer's own, given to one viewer, picked under "Or anyone with".
  const made = await client.request("regulars.saveRole", { name: "Friend", colour: "teal" });
  const friend = made.ok ? made.role!.id : "";
  expect((await client.request("regulars.giveRole", { who: { id: "55", login: "friendly_fern", name: "friendly_fern" }, role: friend, has: true })).ok).toBe(
    true,
  );
  const settings = (await client.request("quotes.get", {})).settings;
  expect((await client.request("quotes.saveSettings", { settings: { ...settings, addBy: "moderators", addRoles: [friend], waitSeconds: 0 } })).ok).toBe(true);
  let n = 0;
  const say = (id: string, login: string, text: string) =>
    events.notify("channel.chat.message", {
      ...CHANNEL,
      chatter_user_id: id,
      chatter_user_login: login,
      chatter_user_name: login,
      message_id: `r${++n}`,
      message: { text, fragments: [{ type: "text", text, cheermote: null, emote: null, mention: null }] },
      color: "",
      badges: [],
      message_type: "text",
      cheer: null,
      reply: null,
      channel_points_custom_reward_id: null,
    });
  say("55", "friendly_fern", "!quote add Friends can add.");
  await time.sees(() => expect(posted).toContain('Quote #1 added: "Friends can add." said comedymonkey'));
  expect((await client.request("regulars.roleUse", { id: friend })).commands).toContain("!quote add");
  // A built-in takes the role beside its level too (S-29): !watchtime for mods, or anyone with Friend.
  const watchtime = await client.request("builtinCommands.save", {
    id: "watchtime",
    enabled: true,
    who: "moderators",
    roles: [friend, "r-not-here"],
    waitSeconds: 0,
  });
  expect(watchtime.roles).toEqual([friend]);
  say("55", "friendly_fern", "!watchtime");
  await time.sees(() => expect(posted).toContain("friendly_fern, there's no watch time for you yet. It's counted while the stream is live."));
  expect((await client.request("regulars.roleUse", { id: friend })).commands).toEqual(expect.arrayContaining(["!watchtime", "!quote add"]));
  expect(
    (await client.request("points.change", { currency: "coins", who: { id: "42", login: "mossy_owl", name: "mossy_owl" }, how: "add", amount: 500 })).ok,
  ).toBe(true);

  // Another channel: its own empty book and nobody's balances; then back, and each has its own again.
  await client.request("twitch.signOut", { slot: "broadcaster" });
  await time.sees(async () => expect((await client.request("quotes.get", {})).channel).toBe("last"));
  expect(await client.request("quotes.get", {})).toMatchObject({ count: 1 });
  await signIn("2002", "other_channel");
  expect(await client.request("quotes.get", {})).toMatchObject({ count: 0, next: 1 });
  expect(await client.request("points.get", {})).toMatchObject({ balancesOf: "signed-in", totals: { coins: { viewers: 0 } } });
  await client.request("twitch.signOut", { slot: "broadcaster" });
  await time.sees(async () => expect((await client.request("quotes.get", {})).channel).toBe("last"));
  await signIn("1001", "comedymonkey");
  expect(await client.request("quotes.get", {})).toMatchObject({ count: 1 });
  expect(await client.request("points.get", {})).toMatchObject({ totals: { coins: { viewers: 1, points: 500 } } });

  // Deleting the role takes it out of who can add quotes; the level stays.
  expect((await client.request("regulars.deleteRole", { id: friend })).ok).toBe(true);
  expect((await client.request("quotes.get", {})).settings).toMatchObject({ addBy: "moderators", addRoles: [] });
  expect((await client.request("builtinCommands.list", {})).commands.find((c) => c.id === "watchtime")).toMatchObject({ who: "moderators", roles: [] });
});
