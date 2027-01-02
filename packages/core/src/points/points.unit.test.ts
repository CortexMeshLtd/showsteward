/**
 * Viewer points (S-50, D-09; decision record 60): sums at the limits, and each channel's balances kept apart. Earning,
 * spending and the leaderboard are in tests/features/viewers. The settings store and Activity are real.
 */
import { POINTS_LIMITS, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActivity } from "../activity/index.js";
import type { DeliveryMeta } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { gamesArea, pointsBetsArea, pointsResetArea, viewerPointsArea } from "./area.js";
import { createPoints, POINTS_REPLY_GAP_MS, POINTS_TICK_MS, type ImportedPoints, type PointsWho } from "./points.js";

const CHANNEL = "1001";
const MIN = 60_000;
const REAL: DeliveryMeta = { test: false };

interface World {
  stream: number | null;
  chatters: { id: string; login: string; displayName: string }[] | null;
  said: string[];
  money: string;
  /** The signed-in channel, or null. */
  channel: string | null;
  imported: ImportedPoints | null;
  /** Twitch's answer to who a login is (Helix Get Users); missing: Twitch isn't asked. */
  lookup?: (login: string) => Promise<PointsWho | null>;
  /** ShowSteward's own bot account's id. */
  bot?: string | null;
}

async function start(fs: MemoryFileSystem = createMemoryFileSystem(), world: Partial<World> = {}) {
  const time = createFakeTime();
  const w: World = { stream: 1, chatters: [], said: [], money: "GBP", channel: CHANNEL, imported: null, ...world };
  const channelWatchers = new Set<() => void>();
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [viewerPointsArea, pointsResetArea, gamesArea, pointsBetsArea],
    fs,
  });
  await settings.open();
  const activity = createActivity({ dataRoot: "/d", fs, clock: time.clock, logger: silentLogger, setTimer: () => () => undefined });
  await activity.load();
  const points = createPoints({
    settings,
    logger: silentLogger,
    clock: time.clock,
    channel: () => w.channel,
    watchChannel: (listener) => {
      channelWatchers.add(listener);
      return () => channelWatchers.delete(listener);
    },
    streamer: () => (w.channel === null ? null : { id: w.channel, login: "streamer", displayName: "Streamer" }),
    stream: () => w.stream,
    chatters: () => Promise.resolve(w.chatters ? { ok: true as const, chatters: w.chatters } : { ok: false as const, reason: "no" }),
    say: (text) => {
      w.said.push(text);
      return Promise.resolve();
    },
    money: () => w.money,
    activity,
    imported: () => w.imported,
    setTimer: (fn, ms) => time.schedule(fn, ms),
    ...(w.lookup ? { lookup: w.lookup } : {}),
    botAccount: () => w.bot ?? null,
  });
  points.start();
  /** Another channel signs in (or, with null, everyone signs out). */
  const signIn = async (id: string | null) => {
    w.channel = id;
    for (const listener of [...channelWatchers]) listener();
    await time.settle();
  };
  return { time, world: w, settings, activity, points, signIn };
}

let serial = 0;
const person = (name: string, roles: string[] = []) => ({ id: `id-${name.toLowerCase()}`, login: name.toLowerCase(), displayName: name, roles });
const event = (type: string, payload: Record<string, unknown>): StreamEvent => ({ id: `e${++serial}`, type, timestamp: 0, source: "twitch", payload });
const command = (name: string, word: string, args: string[] = [], roles: string[] = []) =>
  event("chat.command", { messageId: `m${++serial}`, user: person(name, roles), command: word, args, argsText: args.join(" ") });
const has = (points: { balance(id: string, c: string): number | null }, name: string, currency = "coins") =>
  points.balance(`id-${name.toLowerCase()}`, currency);

describe("earning", () => {
  it("pays a subscriber twice for chatting, and nothing to the streamer, a known bot, a test, a rehearsal, or while points are off", async () => {
    const { points } = await start();
    const chats = (name: string, roles: string[], meta: DeliveryMeta) =>
      points.heard(event("chat.message", { messageId: name, user: person(name, roles), text: "hi", fromShowSteward: false }), meta);
    chats("Alex", [], REAL);
    chats("Sam", ["subscriber"], REAL);
    chats("Nightbot", [], REAL);
    points.heard(event("chat.message", { messageId: "x", user: { ...person("Streamer"), id: CHANNEL }, text: "hi", fromShowSteward: false }), REAL);
    chats("Tester", [], { test: true });
    chats("Pretend", [], { test: false, rehearsal: true });
    await points.save({ on: false });
    chats("Bea", [], REAL);
    await points.save({ on: true });
    expect(["Alex", "Sam", "Nightbot", "Tester", "Pretend", "Bea"].map((name) => has(points, name) ?? 0)).toEqual([2, 4, 0, 0, 0, 0]);
    expect(points.balance(CHANNEL, "coins") ?? 0).toBe(0);
    await points.stop();
  });
});

describe("chat commands", () => {
  const settle = () => new Promise((r) => setImmediate(r));

  it("!points answers the same viewer again after its short wait", async () => {
    const { time, world, points } = await start();
    const asks = async () => (points.heard(command("Bea", "points"), REAL), settle());
    await asks();
    await asks();
    expect(world.said).toHaveLength(1);
    await time.advance(POINTS_REPLY_GAP_MS);
    await asks();
    expect(world.said).toHaveLength(2);
  });

  it("a mod's change says what really moved: no more taken than there was, no more given than there can be", async () => {
    const { world, points } = await start();
    points.heard(event("twitch.raid", { user: person("Bea"), viewers: 1 }), REAL);
    points.heard(command("Mod", "removepoints", ["@bea", "500"], ["moderator"]), REAL);
    await settle();
    expect(has(points, "Bea")).toBe(0);
    expect(world.said.pop()).toBe("Mod took 100 Coins from Bea.");
    const most = POINTS_LIMITS.points;
    points.heard(command("Mod", "setpoints", ["@bea", String(most - 5)], ["moderator"]), REAL);
    points.heard(command("Mod", "addpoints", ["@bea", "50"], ["moderator"]), REAL);
    await settle();
    expect(has(points, "Bea")).toBe(most);
    expect(world.said.pop()).toBe("Mod gave Bea 5 Coins.");
    points.heard(command("Mod", "setpoints", ["@bea", "9999999999999"], ["moderator"]), REAL);
    await settle();
    expect(world.said.pop()).toBe(`Mod set Bea's Coins to ${most.toLocaleString("en-GB")}.`);
  });

  it("!give to somebody at the most anyone can have takes only what was given, and says that", async () => {
    const { world, points } = await start();
    const most = POINTS_LIMITS.points;
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    points.heard(event("twitch.raid", { user: person("Bea"), viewers: 1 }), REAL);
    points.heard(command("Mod", "setpoints", ["@bea", String(most - 5)], ["moderator"]), REAL);
    await settle();
    points.heard(command("Alex", "give", ["@bea", "20"]), REAL);
    await settle();
    expect([has(points, "Alex"), has(points, "Bea")]).toEqual([95, most]);
    expect(world.said.pop()).toBe("Alex gave Bea 5 Coins.");
    points.heard(command("Alex", "give", ["@bea", "20"]), REAL);
    await settle();
    expect([has(points, "Alex"), has(points, "Bea")]).toEqual([95, most]);
    expect(world.said.pop()).toBe("Alex gave Bea 0 Coins.");
  });
});

describe("each channel's balances (lesson 41)", () => {
  it("gives the balances kept before to the first channel, keeps each channel's apart, and has each back on switching", async () => {
    // Version 2 kept one set of balances for every channel.
    const fs = createMemoryFileSystem({
      "/s/viewer-points.json": JSON.stringify({
        schemaVersion: 2,
        data: { on: true, currencies: [{ id: "coins", name: "Coins", balances: [{ userId: "id-alex", login: "alex", name: "Alex", points: 500 }] }] },
      }),
    });
    const { points, settings, signIn } = await start(fs);
    expect(has(points, "Alex")).toBe(500);
    expect(points.state()).toMatchObject({ balancesOf: "signed-in", totals: { coins: { viewers: 1, points: 500 } } });
    await points.flush();
    expect(settings.get(viewerPointsArea)).toMatchObject({ channel: CHANNEL, fromBefore: CHANNEL, elsewhere: [] });

    // Another channel: nobody has anything, and what they earn is theirs.
    await signIn("2002");
    expect(has(points, "Alex")).toBe(0);
    points.heard(event("twitch.raid", { user: person("Bea"), viewers: 1 }), REAL);
    expect(has(points, "Bea")).toBe(100);
    expect(settings.get(viewerPointsArea).elsewhere).toEqual([
      { channel: CHANNEL, held: { coins: [expect.objectContaining({ userId: "id-alex", points: 500 })] } },
    ]);

    // Back: Alex's 500, and Bea's 100 aside for the other channel.
    await signIn(CHANNEL);
    expect([has(points, "Alex"), has(points, "Bea")]).toEqual([500, 0]);
    expect(settings.get(viewerPointsArea).elsewhere).toEqual([
      { channel: "2002", held: { coins: [expect.objectContaining({ userId: "id-bea", points: 100 })] } },
    ]);

    // Nobody signed in: the last channel's stay, and the page says whose they are. A restart has the same.
    await signIn(null);
    expect(points.state().balancesOf).toBe("last");
    await points.stop();
    await settings.flush(); // as closing ShowSteward does, last
    const again = await start(fs, { channel: "2002" });
    expect([has(again.points, "Alex"), has(again.points, "Bea")]).toEqual([0, 100]);
    await again.points.stop();
  });

  it("changes nothing on a channel that signs in while something begun on another is still waiting", async () => {
    let answer: (who: PointsWho) => void = () => undefined;
    const { time, world, settings, points, signIn } = await start(undefined, { lookup: () => new Promise((resolve) => (answer = resolve)) });
    const bea: PointsWho = { id: "id-bea", login: "bea", name: "Bea" };
    await signIn("2002");
    points.give(bea, "coins", 100);
    await signIn(CHANNEL);
    points.give(bea, "coins", 500);

    // A mod's !addpoints, while Twitch is asked who that is.
    points.heard(command("Mod", "addpoints", ["@bea", "50"], ["moderator"]), REAL);
    await time.settle();
    world.channel = "2002";
    answer(bea);
    await time.settle();
    expect(has(points, "Bea")).toBe(100);

    // Reset everyone, while its copy is being kept: the other channel's balances had no copy, and went.
    await signIn(CHANNEL);
    const resetting = points.reset("coins");
    world.channel = "2002";
    expect(await resetting).toMatchObject({ ok: false });
    expect(has(points, "Bea")).toBe(100);
    expect(settings.get(pointsResetArea).last).toBeNull();

    // Undo, while the copy is being cleared: it was added to the other channel's.
    await signIn(CHANNEL);
    expect((await points.reset("coins")).ok).toBe(true);
    const undoing = points.undoReset();
    world.channel = "2002";
    expect(await undoing).toMatchObject({ ok: false });
    expect(has(points, "Bea")).toBe(100);
    await signIn(CHANNEL);
    expect((await points.undoReset()).ok).toBe(true);
    expect(has(points, "Bea")).toBe(500);
    await points.stop();
  });

  it("never pays one channel's chatters for watching on another that signs in while Twitch is asked", async () => {
    const { time, world, points } = await start(undefined, { chatters: [{ id: "id-alex", login: "alex", displayName: "Alex" }] });
    await time.advance(POINTS_TICK_MS);
    const chatters = world.chatters;
    // Signs in just as the list is asked for.
    Object.defineProperty(world, "chatters", { get: () => ((world.channel = "2002"), chatters) });
    await time.advance(5 * MIN);
    expect(world.channel).toBe("2002");
    expect(has(points, "Alex")).toBe(0);
    await points.stop();
  });

  it("the first currency can't be deleted, and two commands can't have the same word", async () => {
    const { points } = await start();
    const coins = points.state().currencies[0]!;
    expect(await points.removeCurrency("coins")).toMatchObject({ ok: false });
    expect(await points.saveCurrency({ ...coins, commands: { ...coins.commands, give: { ...coins.commands.give, word: "points" } } })).toMatchObject({
      ok: false,
    });
  });
});
