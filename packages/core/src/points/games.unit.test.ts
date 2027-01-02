/**
 * Games (S-51, O-28; decision record 60): the slots' sums, bets kept over a crash and given back into the right channel,
 * and limits that can't be. How the games go is in tests/features/viewers. Randomness is chosen by the test.
 */
import { GAMES_STARTING_SETTINGS, slotsReturnPer100, type GamesSettings, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActivity } from "../activity/index.js";
import { YOU } from "../giveaways/index.js";
import type { DeliveryMeta } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { gamesArea, pointsBetsArea, pointsResetArea, viewerPointsArea } from "./area.js";
import { createGames, type GamesDeps, slotsOutcome, slotsReels } from "./games.js";
import { createPoints } from "./points.js";

const REAL: DeliveryMeta = { test: false };
const on: GamesSettings = {
  slots: { ...GAMES_STARTING_SETTINGS.slots, on: true },
  heist: { ...GAMES_STARTING_SETTINGS.heist, on: true },
  duel: { ...GAMES_STARTING_SETTINGS.duel, on: true },
  raffle: GAMES_STARTING_SETTINGS.raffle,
};

/** `signedIn`: the Twitch channel signed in, which a test may change. */
async function start(
  fs: MemoryFileSystem = createMemoryFileSystem(),
  rolls: number[] = [],
  extra: Partial<GamesDeps> = {},
  signedIn = { id: "1001" as string | null },
) {
  const time = createFakeTime();
  const said: string[] = [];
  /** Whether each line was said as a rehearsal's. */
  const saidPretend: boolean[] = [];
  const published: { type: string; payload: unknown }[] = [];
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [viewerPointsArea, pointsResetArea, gamesArea, pointsBetsArea],
    fs,
  });
  await settings.open();
  const activity = createActivity({ dataRoot: "/d", fs, clock: time.clock, logger: silentLogger, setTimer: () => () => undefined });
  const say = (text: string): Promise<void> => {
    said.push(text);
    return Promise.resolve();
  };
  const points = createPoints({
    settings,
    logger: silentLogger,
    clock: time.clock,
    channel: () => signedIn.id,
    streamer: () => null,
    stream: () => 1,
    chatters: () => Promise.resolve({ ok: true as const, chatters: [] }),
    say,
    money: () => "GBP",
    activity,
    imported: () => null,
    setTimer: (fn, ms) => time.schedule(fn, ms),
  });
  const games = createGames({
    settings,
    points,
    bus: {
      publish: (input) => {
        published.push({ type: input.type, payload: input.payload });
        return { ok: true, value: input as unknown as StreamEvent };
      },
    },
    logger: silentLogger,
    clock: time.clock,
    stream: () => 1,
    say: (text, _replyTo, _typed, rehearsal) => (saidPretend.push(rehearsal), say(text)),
    bigHeistOnlyFor: () => 5000,
    heistResultSeconds: () => null,
    flush: () => points.flush(),
    random: () => rolls.shift() ?? 0.99,
    setTimer: (fn, ms) => time.schedule(fn, ms),
    ...extra,
  });
  points.start();
  await games.start();
  return { time, said, saidPretend, published, settings, points, games };
}

let serial = 0;
const person = (name: string, roles: string[] = []) => ({ id: `id-${name.toLowerCase()}`, login: name.toLowerCase(), displayName: name, roles });
const command = (name: string, word: string, args: string[] = [], roles: string[] = []): StreamEvent => ({
  id: `e${++serial}`,
  type: "chat.command",
  timestamp: 0,
  source: "twitch",
  payload: { messageId: `m${serial}`, user: person(name, roles), command: word, args, argsText: args.join(" ") },
});
const give = (points: { give(w: { id: string; login: string; name: string }, c: string, n: number): number }, name: string, amount: number) =>
  points.give({ id: `id-${name.toLowerCase()}`, login: name.toLowerCase(), name }, "coins", amount);
const settle = () => new Promise((r) => setImmediate(r));
/** Until Alex's bet of 200 and the 300 left are both on disk: on a busy PC a save takes more than one turn. */
async function betKept(fs: MemoryFileSystem): Promise<void> {
  const onDisk = (area: string, text: RegExp) => [...fs.files].some(([path, t]) => path.endsWith(`${area}.json`) && text.test(t));
  while (!onDisk("points-bets", /"amount": ?200/) || !onDisk("viewer-points", /"points": ?300/)) await settle();
}

describe("slots", () => {
  it("gives back about 95 of every 100 with the drawn chances, and picks the outcome from one number", () => {
    expect(slotsReturnPer100(GAMES_STARTING_SETTINGS.slots)).toBe(95);
    const s = GAMES_STARTING_SETTINGS.slots;
    expect([
      slotsOutcome(s, 0),
      slotsOutcome(s, 0.009),
      slotsOutcome(s, 0.01),
      slotsOutcome(s, 0.059),
      slotsOutcome(s, 0.061),
      slotsOutcome(s, 0.309),
      slotsOutcome(s, 0.311),
    ]).toEqual(["jackpot", "jackpot", "three", "three", "two", "two", "lost"]);
    const reels = (o: "jackpot" | "three" | "two" | "lost") => new Set(slotsReels(o, Math.random).split(" ")).size;
    expect([reels("jackpot"), reels("three"), reels("two"), reels("lost")]).toEqual([1, 1, 2, 3]);
  });
});

describe("heist", () => {
  it("saves the given-back balances before the kept bets are cleared (PTS5-7: a crash then lost both)", async () => {
    const fs = createMemoryFileSystem();
    const first = await start(fs);
    await first.settings.set(gamesArea, on);
    give(first.points, "Alex", 500);
    first.games.heard(command("Alex", "heist", ["200"]), REAL);
    await betKept(fs);
    // A crash with the heist under way; on starting again the bet is given back, and it crashes again just as the kept bets are cleared.
    const crashes: MemoryFileSystem[] = [];
    await start({
      ...fs,
      writeAtomic: async (path, text) => {
        await fs.writeAtomic(path, text);
        if (path.endsWith("points-bets.json")) crashes.push(createMemoryFileSystem(Object.fromEntries(fs.files)));
      },
    });
    const third = await start(crashes[0]);
    expect(third.points.balance("id-alex", "coins")).toBe(500);
    expect(third.settings.get(pointsBetsArea).bets).toEqual([]);
  });

  it("gives a kept bet back into the channel it was taken from, even when another channel is signed in at the next start", async () => {
    const fs = createMemoryFileSystem();
    const signedIn = { id: "1001" as string | null };
    const first = await start(fs, [], {}, signedIn);
    await first.settings.set(gamesArea, on);
    give(first.points, "Alex", 500);
    first.games.heard(command("Alex", "heist", ["200"]), REAL);
    await betKept(fs);
    expect(first.settings.get(pointsBetsArea).bets.map((b) => [b.userId, b.amount, b.channel])).toEqual([["id-alex", 200, "1001"]]);

    // A crash, and ShowSteward starts again with another channel signed in: the bet waits, and that channel gets nothing.
    signedIn.id = "2002";
    const watchers = new Set<() => void>();
    const second = await start(fs, [], { watchChannel: (listener) => (watchers.add(listener), () => void watchers.delete(listener)) }, signedIn);
    expect(second.points.balance("id-alex", "coins")).toBe(0);
    expect(second.settings.get(pointsBetsArea).bets.map((b) => b.channel)).toEqual(["1001"]);

    // The first channel signs in again: the bet goes back into its balances, once, and is no longer kept.
    signedIn.id = "1001";
    for (const listener of [...watchers]) listener();
    for (const listener of [...watchers]) listener();
    while (second.settings.get(pointsBetsArea).bets.length > 0) await settle();
    expect(second.points.balance("id-alex", "coins")).toBe(500);
  });

  it("ends a raffle with no winners, and drops a duel, when another channel signs in", async () => {
    const signedIn = { id: "1001" as string | null };
    const { time, settings, points, games } = await start(undefined, [], {}, signedIn);
    await settings.set(gamesArea, { ...on, raffle: { ...on.raffle, on: true } });
    for (const name of ["Alex", "Bea"]) give(points, name, 500);
    games.heard(command("Alex", "duel", ["@bea", "100"]), REAL);
    await settle();
    expect((await games.raffle({ pot: 1000, seconds: 30 }, YOU)).ok).toBe(true);
    games.heard(command("Alex", "join"), REAL);
    expect(games.state()).toMatchObject({ duels: 1, raffle: { joined: 1 } });
    signedIn.id = "2002";
    for (const name of ["Alex", "Bea"]) give(points, name, 500);
    games.heard(command("Bea", "accept"), REAL);
    await time.advance(60_000);
    expect(games.state()).toMatchObject({ duels: 0, raffle: null });
    expect([points.balance("id-alex", "coins"), points.balance("id-bea", "coins")]).toEqual([500, 500]);
  });
});

describe("settings", () => {
  it("refuses limits the wrong way round, a deleted currency and chances over every spin", async () => {
    const { games } = await start();
    expect((await games.save({ ...on, slots: { ...on.slots, bets: { min: 500, max: 10 } } })).ok).toBe(false);
    expect((await games.save({ ...on, duel: { ...on.duel, currency: "gems" } })).ok).toBe(false);
    expect((await games.save({ ...on, slots: { ...on.slots, two: { oneIn: 1, pays: 2 } } })).ok).toBe(false);
    expect((await games.save(on)).ok).toBe(true);
  });
});

it("the big heist alert names who got away, and not who was caught", async () => {
  const { time, published, settings, points, games } = await start(undefined, [0.1, 0.9, 0.2]);
  await settings.set(gamesArea, on);
  for (const name of ["Alex", "Bea", "Cy"]) {
    give(points, name, 5000);
    games.heard(command(name, "heist", ["2000"]), REAL);
    await settle();
  }
  await time.advance(90_000);
  expect(published.map((p) => p.payload)).toEqual([expect.objectContaining({ winners: "Alex and Cy", winnerNames: ["Alex", "Cy"] })]);
});

describe("another channel signs in", () => {
  it("bets and prices of the first wait for it to come back, and each goes to who paid it", async () => {
    const signedIn = { id: "1001" as string | null };
    const watchers = new Set<() => void>();
    const watchChannel = (listener: () => void) => (watchers.add(listener), () => void watchers.delete(listener));
    const { settings, points, games } = await start(undefined, [], { watchChannel }, signedIn);
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    games.heard(command("Alex", "heist", ["200"]), REAL);
    await settle();
    signedIn.id = "2002";
    await games.callOffHeist();
    await games.giveBackLater([
      { game: "giveaway", id: "gr-1", userId: "id-bea", login: "bea", name: "Bea", currency: "coins", amount: 50, at: 0, channel: "1001" },
    ]);
    signedIn.id = "1001";
    for (const listener of watchers) listener();
    for (let i = 0; i < 5; i++) await settle();
    expect([points.balance("id-alex", "coins"), points.balance("id-bea", "coins")]).toEqual([500, 50]);
  });
});

it("a test of !slots, as from a rule's Test button, spends nothing", async () => {
  const { said, settings, points, games } = await start();
  await settings.set(gamesArea, on);
  give(points, "Alex", 500);
  games.heard(command("Alex", "slots", ["100"]), { test: true });
  expect([said, points.balance("id-alex", "coins")]).toEqual([[], 500]);
});

describe("the Coins raffle (decision 68)", () => {
  const raffleOn: GamesSettings = { ...on, raffle: { ...GAMES_STARTING_SETTINGS.raffle, on: true, waitMinutes: 0, winners: { oneIn: 1, min: 1, max: 10 } } };
  async function raffleStart(extra: Partial<GamesDeps> = {}, settings: GamesSettings = raffleOn) {
    const notes: { words: (string | [string])[]; mod?: { login: string; name: string; how: string }; test: boolean }[] = [];
    const started = await start(undefined, [], { note: (line) => notes.push(line), neverJoins: (who) => who.login === "botty", ...extra });
    await started.settings.set(gamesArea, settings);
    return { ...started, notes };
  }

  it("the streamer starts one from chat where mods may not, never joins it, and the wait counts when nobody joined", async () => {
    const { time, points, games } = await raffleStart({}, { ...raffleOn, raffle: { ...raffleOn.raffle, who: "you", waitMinutes: 5 } });
    games.heard(command("Streamer", "raffle", [], ["broadcaster"]), REAL);
    expect(games.raffleRunning()).toBe(true);
    games.heard(command("Streamer", "join", [], ["broadcaster"]), REAL);
    await time.advance(30_000);
    await settle();
    expect(points.balance("id-streamer", "coins") ?? 0).toBe(0);
    expect(await games.raffle({ pot: 2, seconds: 5 }, YOU)).toMatchObject({ reason: "The next raffle can start in 5 minutes." });
  });

  it("a rehearsal's raffle leaves no wait behind, and the end of a rehearsal leaves a real raffle and its wait alone", async () => {
    let rehearsing = true;
    const { time, games } = await raffleStart({ rehearsing: () => rehearsing }, { ...raffleOn, raffle: { ...raffleOn.raffle, waitMinutes: 5 } });
    await games.raffle({ pot: 1000, seconds: 5 }, YOU);
    await time.advance(5_000);
    rehearsing = false;
    games.endRehearsal();
    expect(games.state().nextRaffleAt).toBeNull();
    await games.raffle({ pot: 1000, seconds: 5 }, YOU);
    games.endRehearsal();
    expect(games.raffleRunning()).toBe(true);
    await time.advance(5_000);
    games.endRehearsal();
    expect(games.state().nextRaffleAt).not.toBeNull();
  });

  it("says a rehearsal's raffle as the rehearsal's, and a real viewer's game as real, whatever is on by then (lesson 138)", async () => {
    let rehearsing = true;
    const { time, said, saidPretend, points, games } = await raffleStart({ rehearsing: () => rehearsing });
    give(points, "Alex", 500);
    await games.raffle({ pot: 1000, seconds: 5 }, YOU);
    games.heard(command("Alex", "slots", ["100"]), REAL);
    // The switch goes off before the raffle's last line: that line is still the rehearsal's.
    rehearsing = false;
    await time.advance(5_000);
    await settle();
    expect(said).toEqual([expect.stringMatching(/^A raffle for/), expect.stringContaining("Alex"), expect.stringMatching(/Coins each!$/)]);
    expect(saidPretend).toEqual([true, false, true]);
    // And one nobody joins: started for real, it is real though a rehearsal has started since.
    await games.raffle({ pot: 1000, seconds: 5 }, YOU);
    rehearsing = true;
    await time.advance(5_000);
    expect(said.at(-1)).toBe("Nobody joined the raffle. Maybe next time!");
    expect(saidPretend.slice(3)).toEqual([false, false]);
  });
});
