/**
 * Rehearsal mode over the whole Core (D-47, decision 58), with the fake Twitch, the fake EventSub, a stand-in
 * for Twitch chat and the fake Discord: what a pretend event set going stays pretend after the rehearsal ends, and
 * going live mid-rehearsal ends it before the stream's start is acted on, so the start is acted on for real.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, GAMES_STARTING_SETTINGS } from "@showsteward/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { createFakeDiscord } from "../discord/testing.js";
import { createIpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeStreamStats, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

async function open() {
  const dir = await mkdtemp(join(tmpdir(), "showsteward-core-rehearsal-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const twitch = createFakeTwitch(systemClock);
  // Twitch chat, as far as sending goes: what reached it.
  const room = { posted: [] as { text: string }[] };
  twitch.route("POST /helix/chat/messages", (req) => {
    const body = JSON.parse(req.body ?? "{}") as { message?: string };
    room.posted.push({ text: body.message ?? "" });
    const data = [{ message_id: `msg-${room.posted.length}`, is_sent: true, drop_reason: null }];
    return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ data }) };
  });
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const stats = createFakeStreamStats(twitch, systemClock);
  /** What Twitch was asked to change of the channel: its title, say. */
  const changes: unknown[] = [];
  twitch.route("PATCH /helix/channels", (req) => {
    changes.push(JSON.parse(req.body ?? "null"));
    return { status: 204, headers: {}, body: "" };
  });
  const discord = createFakeDiscord();
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: twitch.clientId,
    http: twitch,
    connectWebSocket: events.connect,
    overlayPort: 0,
    discord: { fake: "http://fake.discord" },
    discordHttp: discord.http,
  });
  cleanup.push(() => core.stop());
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  cleanup.push(() => client.close());
  const { userCode } = await client.request("twitch.signIn", {
    slot: "broadcaster",
    features: ["chat-read", "chat-send", "stream-info", "raids", "shoutouts"],
  });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await vi.waitFor(() => expect(events.subscriptions().map((s) => s.type)).toContain("stream.online"), { timeout: 20_000, interval: 50 });
  return { client, room, events, stats, discord, changes };
}

const rule = (id: string, event: string, steps: unknown[]) => ({
  name: id,
  kind: "custom",
  enabled: true,
  triggers: [{ event }],
  conditions: [],
  actions: { type: "sequence", stopOnError: false, steps },
});
const chatSend = (text: string) => ({ type: "action", action: "chat.send", params: { text } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("does not post a pretend follow's thanks to real chat when the rehearsal ends before its turn (REH4-1)", async () => {
  const t = await open();
  await t.client.request("rules.save", {
    rule: rule("thanks-follow", "twitch.follow", [{ type: "wait", ms: 1500 }, chatSend("Thanks {user} for the follow!")]),
  });
  expect(await t.client.request("rehearsal.start", { show: null, busy: "quiet" })).toMatchObject({ ok: true });
  await t.client.request("rehearsal.busy", { busy: "stop" });
  expect(await t.client.request("rehearsal.make", { what: "follow" })).toMatchObject({ ok: true });
  await sleep(200);
  expect(await t.client.request("rehearsal.end", {})).toMatchObject({ ok: true, state: { on: false } });
  await sleep(2500);
  expect(t.room.posted.map((m) => m.text)).toEqual([]);
});

it("acts on going live mid-rehearsal for real: the Discord post, the stream-start rule and its title (REH4-4, DISC4-3)", async () => {
  const t = await open();
  const hook = t.discord.addWebhook("Stream news");
  await t.client.request("discord.connect", { address: hook.address });
  await t.client.request("discord.save", { post: { post: "live", on: true } });
  await t.client.request("rules.save", { rule: rule("we-are-live", "stream.started", [chatSend("We are live!")]) });
  await t.client.request("rules.save", {
    rule: rule("live-title", "stream.started", [{ type: "action", action: "twitch.set-title", params: { title: "Live now" } }]),
  });
  expect(await t.client.request("rehearsal.start", { show: null, busy: "quiet" })).toMatchObject({ ok: true });
  await t.client.request("rehearsal.busy", { busy: "stop" });

  // Live since two minutes ago, so the Discord post's minute has passed.
  const startedAt = new Date(Date.now() - 2 * 60_000).toISOString();
  t.stats.state.stream = { viewers: 3, startedAt };
  t.events.notify("stream.online", {
    broadcaster_user_id: "1001",
    broadcaster_user_login: "comedymonkey",
    broadcaster_user_name: "ComedyMonkey",
    type: "live",
    started_at: startedAt,
  });
  await vi.waitFor(async () => expect(await t.client.request("rehearsal.get", {})).toMatchObject({ on: false, summary: { ended: "live" } }), {
    timeout: 15_000,
    interval: 50,
  });
  await vi.waitFor(() => expect(t.discord.posts().slice(1)).toHaveLength(1), { timeout: 15_000, interval: 50 });
  await vi.waitFor(() => expect(t.room.posted.map((m) => m.text)).toEqual(["We are live!"]), { timeout: 15_000, interval: 50 });
  await vi.waitFor(() => expect(t.changes).toEqual([{ title: "Live now" }]), { timeout: 15_000, interval: 50 });
  expect((await t.client.request("discord.get", {})).waiting ?? 0).toBe(0);
});

it("ends a Coins raffle the rehearsal started with it: no winners, nothing in real chat, no Coins moved (lesson 139)", async () => {
  const t = await open();
  const raffleOn = { ...GAMES_STARTING_SETTINGS, raffle: { ...GAMES_STARTING_SETTINGS.raffle, on: true, seconds: 5, waitMinutes: 5 } };
  expect((await t.client.request("games.save", { settings: raffleOn })).ok).toBe(true);
  // Offline, a raffle can't start; in a rehearsal it can, with pretend viewers.
  expect(await t.client.request("games.raffle", { pot: 1000, seconds: null })).toMatchObject({ ok: false, reason: "A raffle runs only while you're live." });
  expect(await t.client.request("rehearsal.start", { show: null, busy: "quiet" })).toMatchObject({ ok: true });
  await t.client.request("rehearsal.busy", { busy: "stop" });
  await vi.waitFor(async () => expect(await t.client.request("games.get", {})).toMatchObject({ live: false, rehearsing: true }), {
    timeout: 5_000,
    interval: 50,
  });
  expect(await t.client.request("games.raffle", { pot: 1000, seconds: null })).toMatchObject({ ok: true });
  await vi.waitFor(async () => expect((await t.client.request("games.get", {})).raffle?.joined).toBeGreaterThan(0), { timeout: 10_000, interval: 50 });

  // The rehearsal ends before the raffle's 5 seconds: the raffle ends in the same turn, and its wait goes too.
  expect(await t.client.request("rehearsal.end", {})).toMatchObject({ ok: true, state: { on: false } });
  expect(await t.client.request("games.get", {})).toMatchObject({ raffle: null, nextRaffleAt: null, rehearsing: false });
  const lines = (await t.client.request("activity.get", {})).entries.map((e) => e.words.map((w) => w.text).join(""));
  expect(lines).toContain("Raffle started by you: 1,000 Coins, ended with no winners: the rehearsal ended");
  // Past the time it would have ended: nobody won in real chat, and no pretend viewer has Coins.
  await sleep(6_000);
  expect(t.room.posted.map((m) => m.text)).toEqual([]);
  const rows = (await t.client.request("points.list", { currency: "coins", find: "", order: "most" })).rows;
  expect(rows.filter((r) => r.balance > 0)).toEqual([]);
}, 60_000);

it("answers a real viewer whose reply was still waiting when the rehearsal ended, and drops the pretend raffle's line beside it (lesson 138)", async () => {
  const t = await open();
  const raffleOn = { ...GAMES_STARTING_SETTINGS, raffle: { ...GAMES_STARTING_SETTINGS.raffle, on: true, seconds: 30 } };
  expect((await t.client.request("games.save", { settings: raffleOn })).ok).toBe(true);
  expect(await t.client.request("rehearsal.start", { show: null, busy: "quiet" })).toMatchObject({ ok: true });
  await t.client.request("rehearsal.busy", { busy: "stop" });
  // Chat messages is held, so both lines wait their turn there until after the rehearsal.
  await t.client.request("queues.pause", { lane: "chat" });
  const waiting = async () => (await t.client.request("queues.getState", {})).lanes.find((l) => l.id === "chat")?.queued.length;
  expect(await t.client.request("games.raffle", { pot: 1000, seconds: null })).toMatchObject({ ok: true });
  await vi.waitFor(async () => expect(await waiting()).toBe(1), { timeout: 5_000, interval: 50 });
  await vi.waitFor(() => expect(t.events.subscriptions().map((s) => s.type)).toContain("channel.chat.message"), { timeout: 20_000, interval: 50 });
  t.events.notify("channel.chat.message", {
    broadcaster_user_id: "1001",
    broadcaster_user_login: "comedymonkey",
    broadcaster_user_name: "ComedyMonkey",
    chatter_user_id: "42",
    chatter_user_login: "mossy_owl",
    chatter_user_name: "mossy_owl",
    message_id: "real-1",
    message: { text: "!points", fragments: [{ type: "text", text: "!points", cheermote: null, emote: null, mention: null }] },
    color: "",
    badges: [],
    message_type: "text",
    cheer: null,
    reply: null,
    channel_points_custom_reward_id: null,
  });
  await vi.waitFor(async () => expect(await waiting()).toBe(2), { timeout: 5_000, interval: 50 });

  expect(await t.client.request("rehearsal.end", {})).toMatchObject({ ok: true, state: { on: false } });
  expect(await waiting()).toBe(1);
  await t.client.request("queues.resume", { lane: "chat" });
  await vi.waitFor(() => expect(t.room.posted.map((m) => m.text)).toEqual([expect.stringMatching(/^mossy_owl has no Coins yet/)]), {
    timeout: 10_000,
    interval: 50,
  });
}, 60_000);
