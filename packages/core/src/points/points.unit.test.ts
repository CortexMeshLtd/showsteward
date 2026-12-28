/**
 * Viewer points (S-50, D-09; decision record 60): earning while live, the chat commands, changes by hand,
 * Reset everyone and its undo, currencies and the leaderboard, with the real settings store and Activity.
 */
import { LEADERBOARD_WIDGET, type PlayerState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActivity } from "../activity/index.js";
import type { DeliveryMeta } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { gamesArea, pointsBetsArea, pointsResetArea, viewerPointsArea } from "./area.js";
import { BOARD_EVERY_MS, createPoints, POINTS_REPLY_GAP_MS, POINTS_TICK_MS, type ImportedPoints, type PointsWho } from "./points.js";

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
const chat = (name: string, roles: string[] = []) =>
  event("chat.message", { messageId: `m${++serial}`, user: person(name, roles), text: "hi", fromShowSteward: false });
const command = (name: string, word: string, args: string[] = [], roles: string[] = []) =>
  event("chat.command", { messageId: `m${++serial}`, user: person(name, roles), command: word, args, argsText: args.join(" ") });
const has = (points: { balance(id: string, c: string): number | null }, name: string, currency = "coins") =>
  points.balance(`id-${name.toLowerCase()}`, currency);

describe("earning", () => {
  it("pays watching every 5 minutes to everyone in chat, twice as much to subscribers, and only while live", async () => {
    const { time, world, points } = await start(undefined, {
      chatters: [
        { id: "id-alex", login: "alex", displayName: "Alex" },
        { id: "id-sam", login: "sam", displayName: "Sam" },
      ],
    });
    // Sam is a subscriber: ShowSteward has seen their badge.
    points.heard(chat("Sam", ["subscriber"]), REAL);
    expect(has(points, "Sam")).toBe(4); // chatting: 2, twice for a sub
    await time.advance(POINTS_TICK_MS); // the stream's watching is counted from here
    await time.advance(5 * MIN);
    expect(has(points, "Alex")).toBe(10);
    expect(has(points, "Sam")).toBe(4 + 20);
    world.stream = null;
    await time.advance(10 * MIN);
    expect(has(points, "Alex")).toBe(10);
    await points.stop();
  });

  it("pays chatting at most once in 5 minutes, and never to the streamer, Nightbot, a test or the pretend audience", async () => {
    const { time, points } = await start();
    points.heard(chat("Alex"), REAL);
    points.heard(chat("Alex"), REAL);
    expect(has(points, "Alex")).toBe(2);
    await time.advance(5 * MIN);
    points.heard(chat("Alex"), REAL);
    expect(has(points, "Alex")).toBe(4);
    points.heard(event("chat.message", { messageId: "x", user: { ...person("Streamer"), id: CHANNEL }, text: "hi", fromShowSteward: false }), REAL);
    points.heard(chat("Nightbot"), REAL);
    points.heard(chat("Tester"), { test: true });
    points.heard(chat("Pretend"), { test: false, rehearsal: true });
    expect(points.balance(CHANNEL, "coins")).toBe(0);
    expect(has(points, "Nightbot")).toBe(0);
    expect(has(points, "Tester")).toBe(0);
    expect(has(points, "Pretend")).toBe(0);
    await points.stop();
  });

  it("pays each way of supporting once, to who did it; anonymous gifts and cheers earn nothing", async () => {
    const { points } = await start();
    points.heard(event("twitch.follow", { user: person("F") }), REAL);
    points.heard(event("twitch.sub", { user: person("S"), tier: 1, isGift: false }), REAL);
    points.heard(event("twitch.sub", { user: person("Given"), tier: 1, isGift: true }), REAL);
    points.heard(event("twitch.gift.batch", { user: person("G"), count: 5 }), REAL);
    points.heard(event("twitch.gift.batch", { user: null, count: 5 }), REAL);
    points.heard(event("twitch.cheer", { user: person("C"), bits: 250 }), REAL);
    points.heard(event("twitch.cheer", { user: null, bits: 1000 }), REAL);
    points.heard(event("twitch.raid", { user: person("R"), viewers: 12 }), REAL);
    expect([has(points, "F"), has(points, "S"), has(points, "Given"), has(points, "G"), has(points, "C"), has(points, "R")]).toEqual([
      50, 250, 0, 500, 20, 100,
    ]);
  });

  it("counts bits spent on a Power-up as cheered bits", async () => {
    const { points } = await start();
    points.heard(event("twitch.power_up", { user: person("P"), bits: 250, kind: "celebration", message: null, emote: null }), REAL);
    expect(has(points, "P")).toBe(20);
  });

  it("pays a donation in your currency to the viewer whose login it names", async () => {
    const { points } = await start();
    points.heard(chat("Alex"), REAL);
    points.heard(event("donation.received", { provider: "kofi", donorName: "alex", amount: { value: 5.5, currency: "GBP" }, message: "" }), REAL);
    points.heard(event("donation.received", { provider: "kofi", donorName: "alex", amount: { value: 5, currency: "USD" }, message: "" }), REAL);
    points.heard(event("donation.received", { provider: "kofi", donorName: "Someone", amount: { value: 5, currency: "GBP" }, message: "" }), REAL);
    expect(has(points, "Alex")).toBe(2 + 5 * 20);
  });

  it("earns nothing with viewer points off, and the commands say nothing", async () => {
    const { world, points } = await start();
    points.heard(chat("Alex"), REAL);
    await points.save({ on: false });
    points.heard(chat("Bea"), REAL);
    points.heard(command("Alex", "points"), REAL);
    await new Promise((r) => setImmediate(r));
    expect(has(points, "Bea")).toBe(null);
    expect(world.said).toEqual([]);
    await points.save({ on: true });
    expect(has(points, "Alex")).toBe(2);
    expect(has(points, "Bea")).toBe(0);
  });
});

describe("chat commands", () => {
  const settle = () => new Promise((r) => setImmediate(r));

  it("answers !points to each viewer at most once in a while, so nobody fills the chat lane (PTS5-6)", async () => {
    const { time, world, points } = await start();
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    for (let i = 0; i < 5; i++) points.heard(command("Alex", "points", [`x${i}`]), REAL);
    points.heard(command("Bea", "points"), REAL);
    for (let i = 0; i < 3; i++) points.heard(command("Alex", "give", ["nope"]), REAL);
    await settle();
    expect(world.said).toEqual(["Alex has 100 Coins, 1st of 1.", expect.stringMatching(/^Bea has no Coins yet/), expect.stringContaining("Alex")]);
    await time.advance(POINTS_REPLY_GAP_MS);
    points.heard(command("Alex", "points"), REAL);
    await settle();
    expect(world.said).toHaveLength(4);
  });

  it("!setpoints @name 0 sets them to nothing (PTS5-9: 0 was refused)", async () => {
    const { world, points } = await start();
    points.heard(event("twitch.raid", { user: person("Bea"), viewers: 1 }), REAL);
    points.heard(command("Mod", "setpoints", ["@bea", "0"], ["moderator"]), REAL);
    await settle();
    expect(has(points, "Bea")).toBe(0);
    expect(world.said.pop()).toMatch(/^Mod set Bea's Coins to 0/);
  });

  it("asks Twitch who a login is: reaches someone with no points yet, and never a renamed login's old owner (PTS5-5, PTS5-11)", async () => {
    const accounts: Record<string, PointsWho> = {
      newbie: { id: "id-newbie", login: "newbie", name: "Newbie" },
      // Bea renamed; somebody else has "bea" now.
      bea: { id: "id-new-bea", login: "bea", name: "NewBea" },
    };
    const { points } = await start(undefined, { lookup: (login) => Promise.resolve(accounts[login] ?? null) });
    points.heard(event("twitch.raid", { user: person("Bea"), viewers: 1 }), REAL);
    points.heard(command("Mod", "addpoints", ["@newbie", "10"], ["moderator"]), REAL);
    points.heard(command("Mod", "addpoints", ["@bea", "5"], ["moderator"]), REAL);
    await settle();
    expect(has(points, "Newbie")).toBe(10);
    expect(points.balance("id-new-bea", "coins")).toBe(5);
    expect(has(points, "Bea")).toBe(100);
  });

  it("!give to somebody who has never had points gives to them as Twitch has them, and says so when Twitch has nobody by that name", async () => {
    let twitchDown = false;
    const accounts: Record<string, PointsWho> = { newbie: { id: "id-newbie", login: "newbie", name: "Newbie" } };
    const { world, points } = await start(undefined, {
      lookup: (login) => (twitchDown ? Promise.reject(new Error("Twitch isn't answering")) : Promise.resolve(accounts[login] ?? null)),
    });
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    points.heard(command("Alex", "give", ["@newbie", "20"]), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex gave Newbie 20 Coins.");
    expect([has(points, "Alex"), has(points, "Newbie")]).toEqual([80, 20]);
    points.heard(command("Alex", "give", ["@not_a_person", "5"]), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex, there's nobody on Twitch called not_a_person.");
    // Twitch can't be asked: somebody with points is still found by the login last seen; anybody else is not.
    twitchDown = true;
    points.heard(command("Alex", "give", ["@newbie", "5"]), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex gave Newbie 5 Coins.");
    points.heard(command("Alex", "give", ["@somebody_else", "5"]), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex, Twitch couldn't be asked who somebody_else is just now. Try again in a minute.");
    expect(has(points, "Alex")).toBe(75);
  });

  it("pays ShowSteward's own bot account nothing (PTS5-10)", async () => {
    const { points } = await start(undefined, { bot: "id-botty" });
    points.heard(chat("Botty"), REAL);
    points.heard(event("twitch.raid", { user: person("Botty"), viewers: 1 }), REAL);
    expect(has(points, "Botty")).toBe(0);
    expect(points.list({ currency: "coins", find: "", order: "most" }).rows).toEqual([]);
  });

  it("!points says the balance and place; !give moves points, never more than they have", async () => {
    const { world, points } = await start();
    points.heard(event("twitch.follow", { user: person("Alex") }), REAL);
    points.heard(event("twitch.raid", { user: person("Bea"), viewers: 1 }), REAL);
    points.heard(command("Alex", "points"), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex has 50 Coins, 2nd of 2.");
    points.heard(command("Alex", "give", ["@bea", "20"]), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex gave Bea 20 Coins.");
    expect([has(points, "Alex"), has(points, "Bea")]).toEqual([30, 120]);
    points.heard(command("Alex", "give", ["bea", "500"]), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex, you have 30 Coins, not enough to give 500.");
    // Twitch isn't asked in this test, and nobody with points has the name: it says Twitch couldn't be asked.
    points.heard(command("Alex", "give", ["@nobody_here", "5"]), REAL);
    await settle();
    expect(world.said.pop()).toBe("Alex, Twitch couldn't be asked who nobody_here is just now. Try again in a minute.");
  });

  it("!addpoints is for mods and the streamer only, and is listed in Activity with who did it", async () => {
    const { world, points, activity } = await start();
    points.heard(event("twitch.follow", { user: person("Bea") }), REAL);
    points.heard(command("Alex", "addpoints", ["@bea", "100"]), REAL);
    await settle();
    expect(has(points, "Bea")).toBe(50);
    points.heard(command("Mod", "addpoints", ["@bea", "100"], ["moderator"]), REAL);
    await settle();
    expect(has(points, "Bea")).toBe(150);
    expect(world.said.pop()).toBe("Mod gave Bea 100 Coins.");
    const line = activity.list().find((e) => e.id.startsWith("points:"));
    expect(line?.words.map((x) => x.text).join("")).toBe("Mod gave Bea 100 Coins");
    expect(line?.detail).toBe("They have 150");
  });

  it("a change by hand is saved at once and listed as yours", async () => {
    const fs = createMemoryFileSystem();
    const first = await start(fs);
    const result = await first.points.change({ currency: "coins", who: { id: "id-kat", login: "kat", name: "Kat" }, how: "set", amount: 7315 });
    expect(result.ok).toBe(true);
    expect(
      first.activity
        .list()[0]
        ?.words.map((x) => x.text)
        .join(""),
    ).toBe("You set Kat's Coins to 7,315");
    const again = await start(fs);
    expect(has(again.points, "Kat")).toBe(7315);
  });
});

describe("the follow bonus (PTS5-1)", () => {
  it("is paid once per viewer, however often they follow again, after a reset and a restart too (PTS5-1: every follow paid)", async () => {
    const fs = createMemoryFileSystem();
    const { points } = await start(fs);
    points.heard(event("twitch.follow", { user: person("F") }), REAL);
    points.heard(event("twitch.follow", { user: person("F") }), REAL);
    expect(has(points, "F")).toBe(50);
    expect((await points.reset("coins")).ok).toBe(true);
    points.heard(event("twitch.follow", { user: person("F") }), REAL);
    expect(has(points, "F")).toBe(0);
    await points.flush();
    const again = await start(fs);
    again.points.heard(event("twitch.follow", { user: person("F") }), REAL);
    expect(has(again.points, "F")).toBe(0);
  });
});

/** A disk that refuses to save the balances while `refuse.on` is set. */
function refusing(): { fs: MemoryFileSystem; refuse: { on: boolean } } {
  const fs = createMemoryFileSystem();
  const refuse = { on: false };
  return {
    refuse,
    fs: {
      ...fs,
      writeAtomic: (path, text) => (refuse.on && path.includes("viewer-points.") ? Promise.reject(new Error("ENOSPC")) : fs.writeAtomic(path, text)),
    },
  };
}

describe("a change that can't be saved (PTS5-8)", () => {
  it("is put back, so pressing again adds once, not twice (PTS5-8: it stayed in memory and was saved later)", async () => {
    const { fs, refuse } = refusing();
    const { points, activity } = await start(fs);
    const kat = { id: "id-kat", login: "kat", name: "Kat" };
    expect((await points.change({ currency: "coins", who: kat, how: "add", amount: 50 })).ok).toBe(true);
    refuse.on = true;
    expect((await points.change({ currency: "coins", who: kat, how: "add", amount: 50 })).ok).toBe(false);
    expect(has(points, "Kat")).toBe(50);
    refuse.on = false;
    expect((await points.change({ currency: "coins", who: kat, how: "add", amount: 50 })).ok).toBe(true);
    expect(has(points, "Kat")).toBe(100);
    // Only what was kept is in Activity.
    expect(activity.list().filter((e) => e.id.startsWith("points:"))).toHaveLength(2);
  });

  it("a reset that can't be saved leaves everyone as they were and no copy to undo (PTS5-8)", async () => {
    const { fs, refuse } = refusing();
    const { points, settings } = await start(fs);
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    refuse.on = true;
    expect((await points.reset("coins")).ok).toBe(false);
    expect(has(points, "Alex")).toBe(100);
    expect(settings.get(pointsResetArea).last).toBe(null);
  });
});

describe("Reset everyone", () => {
  it("undoes once, however often Undo is pressed while it runs (PTS5-2: a second press doubled balances)", async () => {
    const { points } = await start();
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    await points.reset("coins");
    const answers = await Promise.all([points.undoReset(), points.undoReset()]);
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(has(points, "Alex")).toBe(100);
  });

  it("keeps a copy first; Undo adds it back to what they have earned since, once", async () => {
    const fs = createMemoryFileSystem();
    const { points, settings } = await start(fs);
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    const reset = await points.reset("coins");
    expect(reset.ok).toBe(true);
    expect(has(points, "Alex")).toBe(0);
    expect(settings.get(pointsResetArea).last?.balances.map((b) => [b.userId, b.points])).toEqual([["id-alex", 100]]);
    expect(reset.state.lastReset).toMatchObject({ currency: "coins", viewers: 1 });
    points.heard(event("twitch.follow", { user: person("Alex") }), REAL);
    const undone = await points.undoReset();
    expect(undone.ok).toBe(true);
    expect(has(points, "Alex")).toBe(150);
    expect((await points.undoReset()).ok).toBe(false);
    // Saved: a restart has the same.
    await points.flush();
    const again = await start(fs);
    expect(has(again.points, "Alex")).toBe(150);
  });
});

describe("currencies", () => {
  it("adds one with its commands off and earning nothing; names are unique; the first can't be deleted", async () => {
    const { points } = await start();
    const added = await points.addCurrency("Gems");
    expect(added.ok && added.message).toBe("Gems added. It earns nothing until you set it");
    const gems = added.state.currencies[1]!;
    expect(gems.id).toBe("gems");
    expect(gems.earn.amount).toBe(0);
    expect(gems.commands.points).toEqual({ word: "gems", who: "everyone", on: false });
    expect((await points.addCurrency("gems")).ok).toBe(false);
    expect((await points.removeCurrency("coins")).ok).toBe(false);
    expect((await points.removeCurrency("gems")).ok).toBe(true);
  });

  it("a command word can't be used twice", async () => {
    const { points } = await start();
    const coins = points.state().currencies[0]!;
    const result = await points.saveCurrency({ ...coins, commands: { ...coins.commands, give: { ...coins.commands.give, word: "points" } } });
    expect(result.ok).toBe(false);
  });
});

describe("the leaderboard (O-29)", () => {
  const layout = (props: Record<string, unknown>): PlayerState =>
    ({ layout: { canvas: { width: 1920, height: 1080 }, widgets: [{ id: "w1", type: LEADERBOARD_WIDGET, props }] } }) as unknown as PlayerState;
  const board = (state: PlayerState) =>
    state.layout.widgets[0]!.live?.board as { rows: { user: { login: string }; balance: number }[]; movedUp: { userId: string } | null };

  it("shows the top few, leaves out mods when asked, and lights whoever moves up", async () => {
    const { time, points } = await start();
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    points.heard(event("twitch.follow", { user: person("Bea") }), REAL);
    points.heard(chat("Mod", ["moderator"]), REAL);
    points.heard(event("twitch.sub", { user: person("Mod"), tier: 1, isGift: false }), REAL);
    const first = board(points.withBoards(layout({ howMany: 3, leaveOutMods: true })));
    expect(first.rows.map((r) => r.user.login)).toEqual(["alex", "bea"]);
    expect(board(points.withBoards(layout({ howMany: 3 }))).rows.map((r) => r.user.login)).toEqual(["mod", "alex", "bea"]);
    points.heard(event("twitch.sub", { user: person("Bea"), tier: 1, isGift: false }), REAL);
    // At most one change every few seconds: this one is due now, as nothing changed in the last few.
    await time.advance(10);
    const next = board(points.withBoards(layout({ howMany: 3, leaveOutMods: true })));
    expect(next.rows.map((r) => r.user.login)).toEqual(["bea", "alex"]);
    expect(next.movedUp?.userId).toBe("id-bea");
    await points.reset("coins");
    await time.advance(BOARD_EVERY_MS);
    expect(board(points.withBoards(layout({ howMany: 3, leaveOutMods: true }))).rows).toEqual([]);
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

  it("undoes a reset only for the channel it was of, and the import banner only over the balances it went into", async () => {
    const { points, signIn, world } = await start();
    points.heard(event("twitch.raid", { user: person("Alex"), viewers: 1 }), REAL);
    world.imported = { at: 5, channel: CHANNEL, currency: "Coins", viewers: 1, watch: { amount: 5, everyMinutes: 5 } };
    expect((await points.reset("coins")).ok).toBe(true);
    expect(points.state().imported).toMatchObject({ viewers: 1 });

    await signIn("2002");
    expect(points.state()).toMatchObject({ lastReset: null, imported: null });
    expect(await points.undoReset()).toMatchObject({ ok: false, reason: "That reset was of another channel's balances. Sign in to that channel to undo it." });

    await signIn(CHANNEL);
    expect(points.state().lastReset).toMatchObject({ currency: "coins", viewers: 1 });
    expect((await points.undoReset()).ok).toBe(true);
    expect(has(points, "Alex")).toBe(100);
    await points.stop();
  });
});
