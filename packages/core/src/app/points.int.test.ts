/**
 * Viewer points and games (S-50, S-51, D-09; decision record 60) over the whole Core, with the fake Twitch and its
 * EventSub: the joins app/core.ts makes. Chat and a raid earn while live, !points answers in chat from the
 * streamer's account, a change by hand is in Activity, Reset everyone and Undo, a game switched on answers, a
 * command's price is checked against what the viewer has, and the balances are kept over a restart.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, GAMES_STARTING_SETTINGS, type PointsState } from "@showsteward/protocol";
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

it("earning while live, !points in chat, a change by hand, Reset everyone and Undo, a game and a price, kept over a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-points-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  const posted: string[] = [];
  twitch.route("POST /helix/chat/messages", (req) => {
    posted.push((JSON.parse(req.body ?? "{}") as { message?: string }).message ?? "");
    const data = [{ message_id: `msg-${posted.length}`, is_sent: true, drop_reason: null }];
    return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ data }) };
  });
  twitch.route("GET /helix/chat/chatters", () => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ user_id: "42", user_login: "mossy_owl", user_name: "mossy_owl" }], total: 1, pagination: {} }),
  }));
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const stats = createFakeStreamStats(twitch, systemClock);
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
  // A new copy: Coins, on, earning as drawn; every game off.
  const fresh = await client.request("points.get", {});
  expect(fresh).toMatchObject({ on: true, currencies: [{ id: "coins", name: "Coins", earn: { amount: 10, everyMinutes: 5, chat: { amount: 2 } } }] });
  expect((({ slots, heist, duel }) => [slots.on, heist.on, duel.on])((await client.request("games.get", {})).settings)).toEqual([false, false, false]);

  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "chat-send", "raids", "stream-info"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() =>
    expect(events.subscriptions().map((s) => s.type)).toEqual(expect.arrayContaining(["stream.online", "channel.chat.message", "channel.raid"])),
  );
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
  const balance = async (login: string): Promise<number | undefined> =>
    (await client.request("points.list", { currency: "coins", find: login, order: "most" })).rows.find((r) => r.login === login)?.balance;

  // Off air nothing is earned.
  say("42", "mossy_owl", "hello");
  await time.advance(5 * 60_000);
  expect(await balance("mossy_owl")).toBeUndefined();

  // Live.
  const startedAt = new Date(Date.now() - 60_000).toISOString();
  stats.state.stream = { viewers: 12, startedAt };
  events.notify("stream.online", { ...CHANNEL, type: "live", started_at: startedAt });
  await time.sees(async () => expect((await client.request("points.get", {})).live).toBe(true));
  const heard: PointsState[] = [];
  client.subscribe("points.state", (state) => void heard.push(state));

  say("42", "mossy_owl", "hello again");
  await time.sees(async () => expect(await balance("mossy_owl")).toBe(2));
  events.notify("channel.raid", {
    from_broadcaster_user_id: "2002",
    from_broadcaster_user_login: "kettle_kat",
    from_broadcaster_user_name: "Kettle_Kat",
    to_broadcaster_user_id: "1001",
    to_broadcaster_user_login: "comedymonkey",
    to_broadcaster_user_name: "ComedyMonkey",
    viewers: 42,
  });
  await time.sees(async () => expect(await balance("kettle_kat")).toBe(100));
  await time.sees(() => expect(heard.at(-1)?.totals.coins).toEqual({ viewers: 2, points: 102 }));

  // !points, answered from the streamer's account.
  say("42", "mossy_owl", "!points");
  await time.sees(() => expect(posted).toContain("mossy_owl has 2 Coins, 2nd of 2."));

  // A change by hand (D-09 Add), in Activity as yours.
  const added = await client.request("points.change", { currency: "coins", who: { id: "42", login: "mossy_owl", name: "mossy_owl" }, how: "add", amount: 500 });
  expect(added.ok).toBe(true);
  expect((await client.request("points.viewer", { userId: "42" })).balances[0]).toMatchObject({ balance: 502, place: 1, of: 2 });
  const lines = (await client.request("activity.get", {})).entries;
  expect(lines.find((e) => e.words.map((w) => w.text).join("") === "You gave mossy_owl 500 Coins")).toBeTruthy();

  // A game switched on answers in chat; one outside its limits says so.
  expect((await client.request("games.save", { settings: { ...GAMES_STARTING_SETTINGS, slots: { ...GAMES_STARTING_SETTINGS.slots, on: true } } })).ok).toBe(
    true,
  );
  say("42", "mossy_owl", "!slots 5");
  await time.sees(() => expect(posted).toContain("mossy_owl, bets are from 10 to 1,000 Coins."));

  // A command with a price: Kettle_Kat hasn't enough (100 for the raid, 2 for chatting), so it says so and doesn't reply.
  const saved = await client.request("commands.save", {
    command: {
      name: "hype",
      reply: "HYPE!",
      cooldownSeconds: 0,
      userCooldownSeconds: 0,
      price: { on: true, amount: 300, currency: "coins", short: "{user}, !hype costs {price} {currency}. You have {balance}." },
    },
  });
  expect(saved.price).toMatchObject({ on: true, amount: 300 });
  say("2002", "kettle_kat", "!hype");
  await time.sees(() => expect(posted).toContain("kettle_kat, !hype costs 300 Coins. You have 102."));
  say("42", "mossy_owl", "!hype");
  await time.sees(() => expect(posted).toContain("HYPE!"));
  expect(await balance("mossy_owl")).toBe(202);

  // Reset everyone, then Undo.
  const reset = await client.request("points.reset", { currency: "coins" });
  expect(reset.ok && reset.state.totals.coins).toEqual({ viewers: 0, points: 0 });
  expect((await client.request("points.undoReset", {})).ok).toBe(true);
  expect(await balance("mossy_owl")).toBe(202);

  await first.close();
  cleanup.splice(cleanup.indexOf(first.close), 1);
  const second = await open();
  cleanup.push(second.close);
  const kept = await second.client.request("points.list", { currency: "coins", find: "", order: "most" });
  expect(kept.rows.map((r) => [r.login, r.balance])).toEqual([
    ["mossy_owl", 202],
    ["kettle_kat", 102],
  ]);
});
