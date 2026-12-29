/**
 * Giveaways and the Coins raffle on the mod view's desk (decision 68, MV-19) over the whole Core, with the fake Twitch:
 * a Helper sees and can't run; a mod without the tick, or a change held while ShowSteward was closed, can't open or
 * draw; a Trusted mod runs, reminds, closes, draws, draws again, accepts, cancels, picks from chat and starts a raffle
 * through the giveaways module, so Activity and History name them; and a saved giveaway prepared while ShowSteward was
 * closed is made at the start with its line, or meets the streamer's change as a clash (D-51).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GAMES_STARTING_SETTINGS,
  appContract,
  newGiveaway,
  ticksOfLevel,
  type ActivityEntry,
  type AppContract,
  type ModAction,
  type ModGiveaway,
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
const text = (e: ActivityEntry): string => e.words.map((w) => (w.bold ? `*${w.text}*` : w.text)).join("");
type GiveawaysView = Extract<ModViewData, { view: "giveaways" }>;

/** The whole Core goes by this, and the stand-ins too. Each test has a Core of its own. */
let time: PretendTime;
let desk: ModDeskRunning;
let client: IpcClient<AppContract>;
let close: () => Promise<void>;
let say: (id: string, login: string, text: string) => void;
const mods = async (): Promise<ActivityEntry[]> => (await client.request("activity.get", {})).entries.filter((e) => e.group === "mod");
const pixelSaid = async (part: string): Promise<boolean> => (await mods()).some((e) => e.mod?.by.name === "PixelWarden" && text(e).includes(part));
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
  twitch.route("GET /helix/chat/chatters", () => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      data: [
        { user_id: "42", user_login: "mossy_owl", user_name: "mossy_owl" },
        { user_id: "43", user_login: "kettle_kat", user_name: "Kettle_Kat" },
      ],
      total: 2,
      pagination: {},
    }),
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
  let n = 0;
  say = (id, login, text) =>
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
    expect(await now()).toBeNull();
  });

  it("runs, reminds, closes, draws, draws again and accepts through the module, naming the mod", async () => {
    expect(await desk.act(trusted, { type: "giveaways.run", giveawayId: KEY })).toMatchObject({ ok: true });
    const running = (await now())!;
    expect(running).toMatchObject({ phase: "open", by: "PixelWarden (mod view)" });
    await time.sees(async () => expect(await pixelSaid("PixelWarden (mod view)")).toBe(true));
    say("42", "mossy_owl", "!join");
    say("43", "kettle_kat", "!join");
    await time.sees(async () => expect((await view()).now?.count).toBe(2));
    expect((await view()).now?.recent.map((r) => r.user.login).sort()).toEqual(["kettle_kat", "mossy_owl"]);
    expect(await desk.ask(trusted, { type: "giveaways.find", find: "mossy" })).toMatchObject({
      ok: true,
      answer: { entrants: [{ user: { login: "mossy_owl" }, refused: null }] },
    });
    // Home's chip and line.
    expect(await desk.view(helper, "home")).toMatchObject({ giveaway: "open" });

    // A reminder's line is the desk's own; the module writes the rest.
    expect(await desk.act(trusted, { type: "giveaways.remind", run: running.run })).toMatchObject({ ok: true });
    await time.sees(async () => expect(await pixelSaid("sent a reminder for *Game key*")).toBe(true));
    // A press for a giveaway that has ended is refused (lesson 32).
    expect(await desk.act(trusted, { type: "giveaways.close", run: "gr-zzzzzz" })).toMatchObject({ ok: false, refusal: "not-found" });
    expect(await desk.act(trusted, { type: "giveaways.close", run: running.run })).toMatchObject({ ok: true });
    expect((await now())?.phase).toBe("closed");

    expect(await desk.act(trusted, { type: "giveaways.draw", run: running.run })).toMatchObject({ ok: true });
    await time.sees(async () => expect((await view()).now?.phase).toBe("winner"));
    const first = (await view()).now!;
    expect(first.drawnBy).toBe("you");
    expect(first.winners).toHaveLength(1);
    await time.sees(async () => expect(await pixelSaid("by PixelWarden (mod view)")).toBe(true));

    expect(await desk.act(trusted, { type: "giveaways.redraw", run: running.run, place: null })).toMatchObject({ ok: true });
    await time.sees(async () => expect((await view()).now?.winners.at(-1)?.state).toBe("waiting"));
    await time.sees(async () => expect((await view()).now?.phase).toBe("winner"));
    const second = (await view()).now!;
    expect(second.winners.map((w) => w.state)).toEqual(["redrawn", "waiting"]);
    expect(second.winners[1]!.user.id).not.toBe(second.winners[0]!.user.id);

    expect(await desk.act(trusted, { type: "giveaways.accept", run: running.run, place: null })).toMatchObject({ ok: true });
    expect((await now())?.phase).toBe("done");
    const history = await client.request("giveaways.history", {});
    expect(history[0]).toMatchObject({ prize: "A game key", outcome: "done", by: "PixelWarden (mod view)", winners: [{ id: second.winners[1]!.user.id }] });
    const today = (await desk.view(trusted, "home")) as Extract<ModViewData, { view: "home" }>;
    expect(today.today.map((d) => d.words)).toEqual(
      expect.arrayContaining(["opened Game key", "closed entries for Game key", "drew a winner for Game key", "drew again for Game key"]),
    );
  });

  it("cancels, picks someone in chat and starts a Coins raffle", async () => {
    expect(await desk.act(trusted, { type: "giveaways.run", giveawayId: KEY })).toMatchObject({ ok: true });
    const run = (await now())!.run;
    // The mod is asked with the dashboard's own words: free, and nobody in yet, so nothing goes back.
    await time.sees(async () => expect((await view()).now?.cancelWords).toBe('Nobody wins. The line "Cancelled" is said in chat.'));
    expect(await desk.act(trusted, { type: "giveaways.cancel", run })).toMatchObject({ ok: true });
    expect((await now())?.phase).toBe("done");
    expect((await now())?.cancelled).toBeTruthy();
    expect((await client.request("giveaways.history", {}))[0]).toMatchObject({ outcome: "cancelled", by: "PixelWarden (mod view)" });

    expect(await desk.act(trusted, { type: "giveaways.pick", prize: "A shout-out" })).toMatchObject({ ok: true });
    await time.sees(async () => expect((await view()).now?.phase).toBe("winner"));
    const picked = (await view()).now!;
    expect(picked).toMatchObject({ kind: "pick", prize: "A shout-out", drawnBy: "you" });
    expect(["mossy_owl", "kettle_kat"]).toContain(picked.winners[0]!.user.login);
    expect(await desk.act(trusted, { type: "giveaways.accept", run: picked.run, place: null })).toMatchObject({ ok: true });

    await time.sees(async () => expect((await view()).raffle.why).toBeNull());
    expect(await desk.act(trusted, { type: "giveaways.raffle" })).toMatchObject({ ok: true });
    await time.sees(async () => expect((await view()).raffle.running).not.toBeNull());
    // While it runs a giveaway can't open, and the page says why a second raffle can't start.
    expect((await view()).raffle.why).toBe("A raffle is running.");
    expect(await desk.act(trusted, { type: "giveaways.run", giveawayId: KEY })).toMatchObject({
      ok: false,
      words: "A Coins raffle is running. Run the giveaway once it has ended.",
    });
    // The raffle writes its line, naming who started it, when it ends.
    await time.sees(async () => expect(await pixelSaid("Raffle started by PixelWarden (mod view)")).toBe(true));
  });

  it("changes a saved giveaway, refuses one from an older copy, and Undo puts it back", async () => {
    const seen = (await view()).saved.find((s) => s.id === KEY)!;
    const edit = seen.edit!;
    const { id: _id, ...given } = edit;
    void _id;
    const change: ModAction = { type: "giveaways.save", giveaway: { ...given, id: KEY, prize: "A Steam key" }, base: seen.version };
    const done = await desk.act(trusted, change);
    expect(done).toMatchObject({ ok: true, words: "Game key saved." });
    const saved = (await client.request("giveaways.get", {})).saved.find((s) => s.id === KEY)!;
    // The streamer's own parts stay theirs: a line the same as its set's is kept as the set's.
    expect(saved).toMatchObject({ prize: "A Steam key", lines: {}, price: null, drawLook: "card" });
    expect(await desk.act(trusted, change)).toMatchObject({ ok: false, refusal: "changed-first" });
    const line = (await mods()).find((e) => e.mod?.by.name === "PixelWarden" && text(e).includes("changed the giveaway *Game key*"))!;
    expect(text(line)).toContain('changed the prize to "A Steam key"');
    const undoId = line.mod?.undoId;
    expect(undoId).toBeTruthy();
    expect(await desk.undo(undoId!)).toEqual({ ok: true, message: null });
    expect((await client.request("giveaways.get", {})).saved.find((s) => s.id === KEY)?.prize).toBe("A game key");
    // A Helper never gets what they could change.
    expect((await view(helper)).saved[0]?.edit).toBeNull();
  });

  it("makes a saved giveaway prepared while ShowSteward was closed at the start, and asks when the streamer changed it too", async () => {
    const copied = desk.copyParts(trusted).giveaways!;
    expect(copied.map((g) => g.name)).toContain("Game key");
    expect(desk.copyParts(helper).giveaways).toBeNull();
    const held = actor(ticksOfLevel("trusted"), { level: "trusted", held: { heldAt: Date.now() - 60_000, copyAt: Date.now() - 120_000 } });
    const fresh: ModGiveaway = { ...copied.find((g) => g.id === KEY)!, name: "Raid night", prize: "A raid shout-out" };
    const { id: _id, version: _version, ...made } = fresh as ModGiveaway & { version: number };
    void _id;
    void _version;
    const inside = (action: ModAction) => ({ id: crypto.randomUUID(), userId: PIXEL.userId, at: Date.now() - 60_000, action, copyAt: Date.now() - 120_000 });

    const makeIt: ModAction = { type: "giveaways.save", giveaway: made, base: null };
    expect(await desk.checkHeld(held, inside(makeIt))).toEqual({ kind: "apply" });
    const outcome = await desk.act(held, makeIt);
    expect(outcome).toMatchObject({ ok: true, words: "Raid night made." });
    desk.noteHeld(PIXEL, [{ inside: inside(makeIt), outcome }], []);
    expect((await client.request("giveaways.get", {})).saved.map((s) => s.name)).toContain("Raid night");
    await time.sees(async () => expect(await pixelSaid("prepared while ShowSteward was closed was made")).toBe(true));

    // The streamer changed Game key after the copy was made: the mod's change waits for their answer (D-51).
    const old = copied.find((g) => g.id === KEY)!;
    const current = (await client.request("giveaways.get", {})).saved.find((s) => s.id === KEY)!;
    expect((await client.request("giveaways.save", { giveaway: { ...current, prize: "A Steam key, region free" }, base: current.version })).ok).toBe(true);
    const { id: _oid, version: oldVersion, ...oldGiven } = old as ModGiveaway & { version: number };
    void _oid;
    const clash = await desk.checkHeld(
      held,
      inside({ type: "giveaways.save", giveaway: { ...oldGiven, id: KEY, how: "Check your whispers." }, base: oldVersion }),
    );
    expect(clash).toMatchObject({ kind: "clash", what: "the giveaway Game key" });
  });
});
