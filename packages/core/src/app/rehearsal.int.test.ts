/**
 * Rehearsal mode over the whole Core (D-47, decision 58), with the fake Twitch, the fake EventSub and a stand-in for
 * Twitch chat: a real viewer's reply that waits as the rehearsal ends is still sent. The rest is in the scenarios.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, GAMES_STARTING_SETTINGS } from "@showsteward/protocol";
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
  const { userCode } = await client.request("twitch.signIn", {
    slot: "broadcaster",
    features: ["chat-read", "chat-send"],
  });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toContain("stream.online"));
  return { client, room, events };
}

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
  await time.sees(async () => expect(await waiting()).toBe(1));
  await time.sees(() => expect(t.events.subscriptions().map((s) => s.type)).toContain("channel.chat.message"));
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
  await time.sees(async () => expect(await waiting()).toBe(2));

  expect(await t.client.request("rehearsal.end", {})).toMatchObject({ ok: true, state: { on: false } });
  expect(await waiting()).toBe(1);
  await t.client.request("queues.resume", { lane: "chat" });
  await time.sees(() => expect(t.room.posted.map((m) => m.text)).toEqual([expect.stringMatching(/^mossy_owl has no Coins yet/)]));
});
