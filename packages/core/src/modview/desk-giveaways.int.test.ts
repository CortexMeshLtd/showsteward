/**
 * What a mod may do with giveaways, asked of the mod view's desk itself over the whole Core: a Helper sees and can't run,
 * a mod without the tick gets nothing, nothing opens or draws from a change held while ShowSteward was closed, and a press
 * for a run that is over is refused. What a mod does with them is in tests/features/modview.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GAMES_STARTING_SETTINGS,
  appContract,
  newGiveaway,
  ticksOfLevel,
  type AppContract,
  type ModTick,
  type ModViewData,
  type ModWho,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeStreamStats, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "../app/index.js";
import type { ModDeskRunning } from "./desk.js";
import type { ModActor } from "./types.js";

const PIXEL: ModWho = { userId: "201", login: "pixelwarden", name: "PixelWarden" };
const CHANNEL = { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "ComedyMonkey" };
const KEY = "gv-key0001";

const actor = (ticks: readonly ModTick[], more: Partial<ModActor> = {}): ModActor => ({
  who: PIXEL,
  level: "custom",
  ticks: new Set(ticks),
  panicAllowed: false,
  device: "phone",
  session: "session-1",
  held: null,
  ...more,
});
const trusted = actor(ticksOfLevel("trusted"), { level: "trusted" });
const helper = actor(ticksOfLevel("helper"), { level: "helper" });
type GiveawaysView = Extract<ModViewData, { view: "giveaways" }>;

/** The whole Core goes by this, and the stand-ins too. Each test has a Core of its own. */
let time: PretendTime;
let desk: ModDeskRunning;
let client: IpcClient<AppContract>;
let close: () => Promise<void>;
const view = async (who: ModActor = trusted): Promise<GiveawaysView> => (await desk.view(who, "giveaways")) as GiveawaysView;
const now = async () => (await client.request("giveaways.get", {})).now;

beforeEach(async () => {
  time = pretendTime();
  const dir = await mkdtemp(join(tmpdir(), "showsteward-mod-giveaways-"));
  const twitch = createFakeTwitch(systemClock);
  let posted = 0;
  twitch.route("POST /helix/chat/messages", () => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ message_id: `msg-${++posted}`, is_sent: true, drop_reason: null }] }),
  }));
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  const stats = createFakeStreamStats(twitch, systemClock);
  let made: ModDeskRunning | null = null;
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: twitch.clientId,
    http: twitch,
    connectWebSocket: events.connect,
    overlayPort: 0,
    modDeskForTests: (d) => void (made = d),
  });
  expect(await time.during(core.start())).toBe("started");
  desk = time.driven<ModDeskRunning>(made!);
  client = time.driven(createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient }));
  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "chat-send", "stream-info"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toEqual(expect.arrayContaining(["stream.online", "channel.chat.message"])));
  const startedAt = new Date(Date.now() - 60_000).toISOString();
  stats.state.stream = { viewers: 12, startedAt };
  events.notify("stream.online", { ...CHANNEL, type: "live", started_at: startedAt });
  await time.sees(async () => expect((await client.request("points.get", {})).live).toBe(true));
  const raffleOn = { ...GAMES_STARTING_SETTINGS, raffle: { ...GAMES_STARTING_SETTINGS.raffle, on: true, seconds: 5, waitMinutes: 0 } };
  expect((await client.request("games.save", { settings: raffleOn })).ok).toBe(true);
  const setup = { ...newGiveaway(KEY, "Game key", "A game key"), timer: { closeMinutes: null, remindMinutes: null } };
  expect((await client.request("giveaways.save", { giveaway: setup, base: null })).ok).toBe(true);
  close = async () => {
    time.restore();
    client.close();
    await core.stop();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
});
afterEach(() => close());

describe("giveaways on the mod view's desk", () => {
  it("shows a Helper the giveaway without running it, and nothing to a mod without a giveaways tick", async () => {
    expect(await desk.act(helper, { type: "giveaways.run", giveawayId: KEY })).toEqual({
      ok: false,
      refusal: "not-allowed",
      words: 'The streamer hasn\'t given you "Open, close, draw, accept, draw again, cancel with refunds; start a Coins raffle".',
    });
    expect(await desk.act(helper, { type: "giveaways.raffle" })).toMatchObject({ ok: false, refusal: "not-allowed" });
    const seen = await view(helper);
    expect(seen.saved).toEqual([expect.objectContaining({ id: KEY, name: "Game key", line: "!join · free · 1 winner", edit: null })]);
    expect(seen.now).toBeNull();
    expect(await desk.view(actor(["wheels.spin"]), "giveaways")).toBeNull();
    expect(await desk.ask(actor(["wheels.spin"]), { type: "giveaways.find", find: "" })).toMatchObject({ ok: false, refusal: "not-allowed" });
    // Opening or drawing can't be prepared while ShowSteward is closed.
    const held = actor(ticksOfLevel("trusted"), { level: "trusted", held: { heldAt: 1, copyAt: 1 } });
    expect(await desk.act(held, { type: "giveaways.run", giveawayId: KEY })).toEqual({
      ok: false,
      refusal: "not-allowed",
      words: "That can't be prepared while ShowSteward is closed.",
    });
    expect(await desk.act(held, { type: "giveaways.draw", run: "gr-abc123" })).toMatchObject({ ok: false, refusal: "not-allowed" });
    expect(await desk.act(trusted, { type: "giveaways.close", run: "gr-zzzzzz" })).toMatchObject({ ok: false, refusal: "not-found" });
    expect(await now()).toBeNull();
    // What a mod's own device keeps for later has the giveaways only for those who may change them.
    expect(desk.copyParts(trusted).giveaways).toHaveLength(1);
    expect(desk.copyParts(helper).giveaways).toBeNull();
    // A press for a giveaway that is over doesn't reach the one that runs now.
    expect(await desk.act(trusted, { type: "giveaways.run", giveawayId: KEY })).toMatchObject({ ok: true });
    expect(await desk.act(trusted, { type: "giveaways.close", run: "gr-zzzzzz" })).toMatchObject({ ok: false, refusal: "not-found" });
    expect((await now())?.phase).toBe("open");
  });
});
