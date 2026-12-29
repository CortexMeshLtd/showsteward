/**
 * Games (S-51, O-28; decision record 60): the slots' sums, a heist from start to the card's result and the big
 * win, bets given back when ShowSteward closes halfway, and a duel. Randomness is chosen by the test.
 */
import {
  GAMES_STARTING_SETTINGS,
  HEIST_CARD_WIDGET,
  POINTS_EVENTS,
  slotsReturnPer100,
  type GamesSettings,
  type HeistOnStream,
  type PlayerState,
  type StreamEvent,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActivity } from "../activity/index.js";
import { PRETEND_NAMES, YOU } from "../giveaways/index.js";
import type { DeliveryMeta } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { gamesArea, pointsBetsArea, pointsResetArea, viewerPointsArea } from "./area.js";
import { createGames, type GamesDeps, HEIST_SUSPENSE_MS, namesInWords, slotsOutcome, slotsReels } from "./games.js";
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
const command = (name: string, word: string, args: string[] = []): StreamEvent => ({
  id: `e${++serial}`,
  type: "chat.command",
  timestamp: 0,
  source: "twitch",
  payload: { messageId: `m${serial}`, user: person(name), command: word, args, argsText: args.join(" ") },
});
const give = (points: { give(w: { id: string; login: string; name: string }, c: string, n: number): number }, name: string, amount: number) =>
  points.give({ id: `id-${name.toLowerCase()}`, login: name.toLowerCase(), name }, "coins", amount);
const settle = () => new Promise((r) => setImmediate(r));
const card = (state: PlayerState) => state.layout.widgets[0]!.live?.heist as HeistOnStream;
const layout = { layout: { canvas: { width: 1920, height: 1080 }, widgets: [{ id: "h", type: HEIST_CARD_WIDGET, props: {} }] } } as unknown as PlayerState;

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

  it("takes the bet, pays the jackpot 20 times and tells the big-win alert; once in 30 seconds each", async () => {
    const { time, said, published, settings, points, games } = await start(undefined, [0]);
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    games.heard(command("Alex", "slots", ["100"]), REAL);
    expect(points.balance("id-alex", "coins")).toBe(500 - 100 + 2000);
    expect(said.pop()).toContain("JACKPOT! Alex wins 2,000 Coins.");
    expect(published).toEqual([
      { type: POINTS_EVENTS.slotsJackpot, payload: { user: { id: "id-alex", login: "alex", displayName: "Alex" }, won: 2000, bet: 100, currency: "Coins" } },
    ]);
    games.heard(command("Alex", "slots", ["100"]), REAL);
    expect(said.pop()).toMatch(/^Alex, the reels are still spinning/);
    await time.advance(30_000);
    games.heard(command("Alex", "slots", ["5"]), REAL);
    expect(said.pop()).toBe("Alex, bets are from 10 to 1,000 Coins.");
    games.heard(command("Bea", "slots", ["100"]), REAL);
    expect(said.pop()).toBe("Bea, you have 0 Coins.");
  });

  it("says a refusal to each viewer at most once in a while, so nobody fills the chat lane (PTS5-6)", async () => {
    const { said, settings, points, games } = await start();
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    for (let i = 0; i < 4; i++) games.heard(command("Alex", "slots", ["5"]), REAL);
    games.heard(command("Bea", "slots", ["5"]), REAL);
    expect(said).toEqual(["Alex, bets are from 10 to 1,000 Coins.", "Bea, bets are from 10 to 1,000 Coins."]);
  });

  it("does nothing while off, for a test, or with viewer points off", async () => {
    const { said, settings, points, games } = await start();
    give(points, "Alex", 500);
    games.heard(command("Alex", "slots", ["100"]), REAL);
    await settings.set(gamesArea, on);
    games.heard(command("Alex", "slots", ["100"]), { test: true });
    await points.save({ on: false });
    games.heard(command("Alex", "slots", ["100"]), REAL);
    expect(said).toEqual([]);
    await points.save({ on: true });
    expect(points.balance("id-alex", "coins")).toBe(500);
  });
});

describe("heist", () => {
  it("gathers a crew, shows the card, pays those who get away twice their bet, and plays the big heist after the result", async () => {
    // Alex gets away, Bea is caught, Cy gets away (chance 4 in 10 for a crew of 3).
    const { time, said, published, settings, points, games } = await start(undefined, [0.1, 0.9, 0.2]);
    await settings.set(gamesArea, on);
    for (const n of ["Alex", "Bea", "Cy"]) give(points, n, 5000);
    games.heard(command("Alex", "heist", ["2000"]), REAL);
    await settle();
    games.heard(command("Bea", "heist", ["100"]), REAL);
    await settle();
    games.heard(command("Cy", "heist", ["1000"]), REAL);
    await settle();
    expect(said.shift()).toMatch(/^Alex is planning a heist on the bank!/);
    const gathering = card(games.withHeist(layout));
    expect(gathering?.phase === "gathering" && gathering.crew.map((m) => m.user.login)).toEqual(["cy", "bea", "alex"]);
    expect(settings.get(pointsBetsArea).bets).toHaveLength(3);
    expect(points.balance("id-alex", "coins")).toBe(3000);
    await time.advance(60_000 + HEIST_SUSPENSE_MS);
    const result = card(games.withHeist(layout));
    expect(result?.phase).toBe("result");
    expect(points.balance("id-alex", "coins")).toBe(3000 + 4000);
    expect(points.balance("id-bea", "coins")).toBe(4900);
    expect(points.balance("id-cy", "coins")).toBe(4000 + 2000);
    expect(said.pop()).toBe("Alex (4,000) and Cy (2,000) got away with 6,000 Coins! Off in the getaway van. Caught by the guards: Bea.");
    expect(settings.get(pointsBetsArea).bets).toEqual([]);
    expect(published).toEqual([]);
    await time.advance(10_000);
    expect(card(games.withHeist(layout))).toBeNull();
    expect(published).toEqual([
      {
        type: POINTS_EVENTS.bigHeist,
        payload: {
          user: { id: "id-alex", login: "alex", displayName: "Alex" },
          won: 6000,
          currency: "Coins",
          crew: 2,
          winners: "Alex and Cy",
          winnerNames: ["Alex", "Cy"],
        },
      },
    ]);
    // 10 minutes before the next.
    games.heard(command("Bea", "heist", ["100"]), REAL);
    await settle();
    expect(said.pop()).toMatch(/^The bank is still on alert\. Next heist in 10 minutes\./);
  });

  it("gives everyone their bet back if ShowSteward closes halfway, or when it starts again after a crash", async () => {
    const fs = createMemoryFileSystem();
    const first = await start(fs);
    await first.settings.set(gamesArea, on);
    give(first.points, "Alex", 500);
    first.games.heard(command("Alex", "heist", ["200"]), REAL);
    await settle();
    expect(first.points.balance("id-alex", "coins")).toBe(300);
    await first.games.stop();
    await first.points.stop();
    expect(first.points.balance("id-alex", "coins")).toBe(500);
    expect(first.settings.get(pointsBetsArea).bets).toEqual([]);

    // A crash: the bet is on disk, the heist never ended.
    const second = await start(fs);
    second.games.heard(command("Alex", "heist", ["200"]), REAL);
    await settle();
    await second.points.flush();
    const third = await start(fs);
    expect(third.points.balance("id-alex", "coins")).toBe(500);
    expect(third.settings.get(pointsBetsArea).bets).toEqual([]);
  });

  it("takes nobody else once the crew has gone in (PTS5-12: joins in the 3 seconds after were taken)", async () => {
    const { time, said, settings, points, games } = await start(undefined, [0.99]);
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    give(points, "Bea", 500);
    games.heard(command("Alex", "heist", ["100"]), REAL);
    await settle();
    await time.advance(60_000);
    expect(said.pop()).toMatch(/crew/i);
    games.heard(command("Bea", "heist", ["100"]), REAL);
    await settle();
    expect(points.balance("id-bea", "coins")).toBe(500);
    expect(settings.get(pointsBetsArea).bets.map((b) => b.userId)).toEqual(["id-alex"]);
  });

  it("saves the given-back balances before the kept bets are cleared (PTS5-7: a crash then lost both)", async () => {
    const fs = createMemoryFileSystem();
    const first = await start(fs);
    await first.settings.set(gamesArea, on);
    give(first.points, "Alex", 500);
    first.games.heard(command("Alex", "heist", ["200"]), REAL);
    await settle();
    // A crash with the heist under way; on starting again the bet is given back, and it crashes again just as the kept bets are cleared.
    const crashes: MemoryFileSystem[] = [];
    await start({
      ...fs,
      writeAtomic: async (path, text) => {
        await fs.writeAtomic(path, text);
        if (path.endsWith("points-bets.json")) crashes.push(createMemoryFileSystem(Object.fromEntries(fs.files)));
      },
    });
    await settle();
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
    await settle();
    await first.points.flush();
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
    for (let i = 0; i < 5; i++) await settle();
    expect(second.points.balance("id-alex", "coins")).toBe(500);
    expect(second.settings.get(pointsBetsArea).bets).toEqual([]);
  });

  it("keeps a heist's bets for their own channel when another signs in while it gathers, and pays nobody there", async () => {
    // The bug this catches: the bets were given back, or the winnings paid, into the channel signed in by then.
    const signedIn = { id: "1001" as string | null };
    const watchers = new Set<() => void>();
    const { time, settings, points, games } = await start(
      undefined,
      [0, 0],
      { watchChannel: (listener) => (watchers.add(listener), () => void watchers.delete(listener)) },
      signedIn,
    );
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    games.heard(command("Alex", "heist", ["200"]), REAL);
    await settle();
    signedIn.id = "2002";
    give(points, "Bea", 500);
    // Before the sign-in's news arrives: Bea starts a heist of this channel's own, and never joins Alex's.
    games.heard(command("Bea", "heist", ["100"]), REAL);
    await settle();
    expect(settings.get(pointsBetsArea).bets.map((b) => [b.userId, b.amount, b.channel])).toEqual([
      ["id-alex", 200, "1001"],
      ["id-bea", 100, "2002"],
    ]);
    await games.callOffHeist();
    await time.advance(120_000);
    expect([points.balance("id-alex", "coins"), points.balance("id-bea", "coins")]).toEqual([0, 500]);

    signedIn.id = "1001";
    for (const listener of [...watchers, ...watchers]) listener();
    for (let i = 0; i < 5; i++) await settle();
    expect([points.balance("id-alex", "coins"), points.balance("id-bea", "coins")]).toEqual([500, 0]);
    expect(settings.get(pointsBetsArea).bets).toEqual([]);
  });

  it("calls off a heist nobody touched once its time is up on another channel, and a price waits with its bets", async () => {
    const signedIn = { id: "1001" as string | null };
    const watchers = new Set<() => void>();
    const { time, settings, points, games } = await start(
      undefined,
      [0],
      { watchChannel: (listener) => (watchers.add(listener), () => void watchers.delete(listener)) },
      signedIn,
    );
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    games.heard(command("Alex", "heist", ["200"]), REAL);
    await settle();
    signedIn.id = "2002";
    await time.advance(120_000);
    expect([games.state().heist, points.balance("id-alex", "coins")]).toEqual([null, 0]);
    await games.giveBackLater([
      { game: "giveaway", id: "gr-1", userId: "id-bea", login: "bea", name: "Bea", currency: "coins", amount: 50, at: 0, channel: "1001" },
    ]);
    expect(points.balance("id-bea", "coins")).toBe(0);
    signedIn.id = "1001";
    for (const listener of watchers) listener();
    for (let i = 0; i < 5; i++) await settle();
    expect([points.balance("id-alex", "coins"), points.balance("id-bea", "coins")]).toEqual([500, 50]);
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

  it("says names as words", () => {
    expect([namesInWords([]), namesInWords(["a"]), namesInWords(["a", "b"]), namesInWords(["a", "b", "c"])]).toEqual(["", "a", "a and b", "a, b and c"]);
  });
});

describe("duel", () => {
  it("takes both bets only when accepted, and the winner takes both", async () => {
    const { said, settings, points, games } = await start(undefined, [0.3]);
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    give(points, "Bea", 50);
    games.heard(command("Alex", "duel", ["@bea", "100"]), REAL);
    // Twitch is asked who @bea is first (PTS5-5): the answer comes a moment later.
    await settle();
    expect(said.pop()).toBe("Bea hasn't got 100 Coins to duel with.");
    give(points, "Bea", 100);
    games.heard(command("Alex", "duel", ["@bea", "100"]), REAL);
    await settle();
    expect(said.pop()).toMatch(/^Alex challenges Bea to a duel for 100 Coins!/);
    expect(points.balance("id-alex", "coins")).toBe(500);
    games.heard(command("Bea", "accept"), REAL);
    expect(said.pop()).toBe("Alex wins the duel against Bea and takes 200 Coins!");
    expect([points.balance("id-alex", "coins"), points.balance("id-bea", "coins")]).toEqual([600, 50]);
  });

  it("nobody answering takes nothing", async () => {
    const { time, said, settings, points, games } = await start();
    await settings.set(gamesArea, on);
    give(points, "Alex", 500);
    give(points, "Bea", 500);
    games.heard(command("Alex", "duel", ["bea", "100"]), REAL);
    await time.advance(60_000);
    expect(said.pop()).toBe("Bea didn't answer Alex's challenge. Nothing was taken.");
    expect(points.balance("id-alex", "coins")).toBe(500);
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

describe("the Coins raffle (decision 68)", () => {
  const raffleOn: GamesSettings = { ...on, raffle: { ...GAMES_STARTING_SETTINGS.raffle, on: true, waitMinutes: 0, winners: { oneIn: 1, min: 1, max: 10 } } };
  const typed = (name: string, roles: string[], word: string, args: string[] = []): StreamEvent => ({
    id: `e${++serial}`,
    type: "chat.command",
    timestamp: 0,
    source: "twitch",
    payload: { messageId: `m${serial}`, user: person(name, roles), command: word, args, argsText: args.join(" ") },
  });
  async function raffleStart(extra: Partial<GamesDeps> = {}, settings: GamesSettings = raffleOn) {
    const notes: { words: (string | [string])[]; mod?: { login: string; name: string; how: string }; test: boolean }[] = [];
    const started = await start(undefined, [], { note: (line) => notes.push(line), neverJoins: (who) => who.login === "botty", ...extra });
    await started.settings.set(gamesArea, settings);
    return { ...started, notes };
  }

  it("splits a pot of new Coins evenly, rounded down, between those who joined; once each, never the streamer or a bot", async () => {
    const { time, said, points, games, notes } = await raffleStart();
    expect(await games.raffle({ pot: 1000, seconds: null }, YOU)).toMatchObject({ message: "A raffle for 1,000 Coins is open for 30 seconds." });
    expect(said.pop()).toBe("A raffle for 1,000 Coins! Type !join in the next 30 seconds to join. Free to enter.");
    for (const name of ["Alex", "Bea", "Alex", "Cat"]) games.heard(typed(name, [], "join"), REAL);
    games.heard(typed("Streamer", ["broadcaster"], "join"), REAL);
    games.heard(typed("Botty", [], "join"), REAL);
    expect(games.state().raffle).toMatchObject({ joined: 3, pretend: false });
    await time.advance(30_000);
    await settle();
    expect(["alex", "bea", "cat", "streamer", "botty"].map((p) => points.balance(`id-${p}`, "coins"))).toEqual([333, 333, 333, 0, 0]);
    expect(said.pop()).toMatch(/ won 333 Coins each!$/);
    expect(notes.pop()).toEqual({ words: ["Raffle started by you: 1,000 Coins, 3 joined, 3 won 333 each"], test: false });
    expect(games.raffleRunning()).toBe(false);
  });

  it("cuts a pot to the largest, never has more winners than Coins, says when nobody joined, and waits between raffles", async () => {
    const { time, said, points, games } = await raffleStart({}, { ...raffleOn, raffle: { ...raffleOn.raffle, waitMinutes: 5 } });
    expect(await games.raffle({ pot: 50_000, seconds: 5 }, YOU)).toMatchObject({ message: "A raffle for 10,000 Coins is open for 5 seconds." });
    await time.advance(5_000);
    expect(said.pop()).toBe("Nobody joined the raffle. Maybe next time!");
    expect(await games.raffle({ pot: 2, seconds: 5 }, YOU)).toMatchObject({ ok: false, reason: "The next raffle can start in 5 minutes." });
    await time.advance(5 * 60_000);
    expect((await games.raffle({ pot: 2, seconds: 5 }, YOU)).ok).toBe(true);
    for (const name of ["Alex", "Bea", "Cat"]) games.heard(typed(name, [], "join"), REAL);
    await time.advance(5_000);
    await settle();
    const balances = ["alex", "bea", "cat"].map((p) => points.balance(`id-${p}`, "coins") ?? 0);
    expect(balances.filter((b) => b === 1)).toHaveLength(2);
    expect(balances.reduce((a, b) => a + b)).toBe(2);
  });

  it("starts from chat for mods only, never while a giveaway is open, and says so to the mod", async () => {
    let giveawayOpen = true;
    const { said, games, notes } = await raffleStart({ giveawayOpen: () => giveawayOpen });
    games.heard(typed("Viewer", [], "raffle", ["500"]), REAL);
    expect(said).toEqual([]);
    games.heard(typed("Mod", ["moderator"], "raffle", ["500", "20"]), REAL);
    expect(said.pop()).toBe("A giveaway is open. The raffle can wait until it's done.");
    expect(games.raffleRunning()).toBe(false);
    expect(await games.raffle({ pot: null, seconds: null }, YOU)).toMatchObject({ reason: "A giveaway is open. Start the raffle once it's done." });
    giveawayOpen = false;
    games.heard(typed("Mod", ["moderator"], "raffle", ["500", "20"]), REAL);
    expect(games.state().raffle).toMatchObject({ pot: 500, by: "Mod" });
    await games.stop();
    expect(notes.pop()).toEqual({
      words: ["Raffle started by Mod: 500 Coins, ended with no winners: ShowSteward closed"],
      mod: { login: "mod", name: "Mod", how: "!raffle" },
      test: false,
    });
  });

  it("only the streamer starts one from chat when set so", async () => {
    const { games } = await raffleStart({}, { ...raffleOn, raffle: { ...raffleOn.raffle, who: "you" } });
    games.heard(typed("Mod", ["moderator"], "raffle"), REAL);
    expect(games.raffleRunning()).toBe(false);
    games.heard(typed("Streamer", ["broadcaster"], "raffle"), REAL);
    expect(games.state().raffle).toMatchObject({ pot: 1000, by: "you" });
  });

  it("in a rehearsal, pretend viewers join and no Coins move", async () => {
    const { time, said, points, games, notes } = await raffleStart({ rehearsing: () => true });
    await games.raffle({ pot: 1000, seconds: 30 }, YOU);
    games.heard(typed("Alex", [], "join"), REAL);
    await time.advance(30_000);
    await settle();
    expect(points.balance("id-alex", "coins")).toBe(0);
    expect(PRETEND_NAMES.every((_, i) => points.balance(`rehearsal-${900 + i}`, "coins") === 0)).toBe(true);
    expect(said.pop()).toMatch(/ won \d+ Coins each!$/);
    expect(notes.pop()).toMatchObject({ test: true });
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

  it("starts offline in a rehearsal, and ends with it: no winners, nothing said or moved, no wait left for a real one (lesson 139)", async () => {
    let rehearsing = true;
    const { time, said, points, games, notes } = await raffleStart(
      { rehearsing: () => rehearsing, stream: () => null },
      { ...raffleOn, raffle: { ...raffleOn.raffle, waitMinutes: 5 } },
    );
    expect(games.state()).toMatchObject({ live: false, rehearsing: true });
    expect(await games.raffle({ pot: 1000, seconds: 30 }, YOU)).toMatchObject({ ok: true });
    said.length = 0;
    await time.advance(10_000);
    expect(games.state().raffle?.pretend).toBe(true);
    expect(games.state().raffle!.joined).toBeGreaterThan(0);
    // The rehearsal ends 10 seconds in: the raffle ends with it, before its 30 seconds are up.
    rehearsing = false;
    games.endRehearsal();
    expect(games.raffleRunning()).toBe(false);
    expect(notes.pop()).toEqual({ words: ["Raffle started by you: 1,000 Coins, ended with no winners: the rehearsal ended"], test: true });
    await time.advance(30_000);
    await settle();
    expect(said).toEqual([]);
    expect(PRETEND_NAMES.every((_, i) => (points.balance(`rehearsal-${900 + i}`, "coins") ?? 0) === 0)).toBe(true);
    expect(notes).toEqual([]);
    // Offline and out of the rehearsal, a raffle can't start; a real one later isn't kept waiting by the pretend one.
    expect(await games.raffle({ pot: 1000, seconds: 30 }, YOU)).toMatchObject({ ok: false, reason: "A raffle runs only while you're live." });
  });

  it("a rehearsal's raffle that ended by itself leaves no wait behind once the rehearsal ends; a real one is left alone", async () => {
    let rehearsing = true;
    const { time, games } = await raffleStart({ rehearsing: () => rehearsing }, { ...raffleOn, raffle: { ...raffleOn.raffle, waitMinutes: 5 } });
    await games.raffle({ pot: 1000, seconds: 5 }, YOU);
    await time.advance(5_000);
    await settle();
    expect(games.state().nextRaffleAt).not.toBeNull();
    rehearsing = false;
    games.endRehearsal();
    expect(games.state().nextRaffleAt).toBeNull();
    // A real raffle running when a rehearsal is said to end keeps going, and keeps its wait.
    expect(await games.raffle({ pot: 1000, seconds: 5 }, YOU)).toMatchObject({ ok: true });
    games.endRehearsal();
    expect(games.raffleRunning()).toBe(true);
    await time.advance(5_000);
    await settle();
    games.endRehearsal();
    expect(games.state().nextRaffleAt).not.toBeNull();
  });
});
