/**
 * What no scenario shows of giveaways: who may enter when Twitch has to be asked about badges, two presses at the same
 * moment, a press while Twitch is asked or a name is on the card, and what a restart keeps. The rest is in
 * tests/features/viewers. The settings are real (in memory); Twitch, the rewards and viewer points are fakes; time is the test's.
 */
import {
  GIVEAWAY_CARD_PROP,
  GIVEAWAY_CARD_WIDGET,
  GIVEAWAY_DRAW_MS,
  GIVEAWAY_EVENTS,
  newGiveaway,
  type GiveawayPerson,
  type GiveawaySetup,
  type PlayerState,
  type StreamEvent,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { DeliveryMeta } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { giveawayHistoryArea, giveawayNowArea, giveawaysArea } from "./area.js";
import type { FairDraw } from "./draw.js";
import { createGiveaways, type GiveawayNote, type GiveawaysDeps } from "./giveaways.js";
import { YOU } from "./types.js";

const REAL: DeliveryMeta = { test: false };
const settle = () => new Promise((r) => setImmediate(r));
async function flush(times = 6): Promise<void> {
  for (let i = 0; i < times; i++) await settle();
}

interface Options {
  fs?: MemoryFileSystem;
  /** Indexes the fair draw gives, in turn; 0 when they run out. */
  picks?: number[];
  followedAt?: (id: string) => number | null | undefined;
  createdAt?: (id: string) => number | undefined;
  roles?: (id: string) => { mod: boolean; vip: boolean } | undefined;
  chatters?: () => GiveawayPerson[] | null;
  /** Redemption ids Twitch refuses to change. */
  refuse?: string[];
  balances?: Record<string, number>;
  watch?: Record<string, number>;
  live?: boolean;
  rehearsing?: () => boolean;
  waiting?: { redemptionId: string; user: GiveawayPerson }[];
  deps?: Partial<GiveawaysDeps>;
}

async function start(o: Options = {}) {
  const fs = o.fs ?? createMemoryFileSystem();
  const time = createFakeTime(Date.UTC(2026, 11, 22, 20, 0));
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [giveawaysArea, giveawayHistoryArea, giveawayNowArea], fs });
  await settings.open();
  const said: string[] = [];
  const published: { type: string; payload: Record<string, unknown>; options: unknown }[] = [];
  const notes: GiveawayNote[] = [];
  const asked: string[] = [];
  const resolved: { rewardId: string; ids: string[]; status: string }[] = [];
  const rewardCalls: string[] = [];
  const balances = new Map(Object.entries(o.balances ?? {}));
  const picks = [...(o.picks ?? [])];
  const draw: FairDraw = { index: (count) => Math.min(count - 1, picks.shift() ?? 0) };
  const refuse = new Set(o.refuse ?? []);
  const giveaways = createGiveaways({
    settings,
    bus: {
      publish: (input, options) => {
        published.push({ type: input.type, payload: input.payload as Record<string, unknown>, options });
        return { ok: true, value: input as unknown as StreamEvent };
      },
    },
    clock: time.clock,
    logger: silentLogger,
    streamer: () => ({ id: "1001", login: "comedymonkey", name: "comedymonkey" }),
    bot: () => ({ id: "2002", login: "monkeybot" }),
    live: () => o.live ?? true,
    rehearsing: o.rehearsing ?? (() => false),
    say: (text) => {
      said.push(text);
      return Promise.resolve();
    },
    twitch: {
      followedAt: (id) => {
        asked.push(`follow ${id}`);
        return Promise.resolve(o.followedAt ? o.followedAt(id) : undefined);
      },
      createdAt: (id) => {
        asked.push(`created ${id}`);
        return Promise.resolve(o.createdAt ? o.createdAt(id) : undefined);
      },
      roles: (id) => {
        asked.push(`roles ${id}`);
        return Promise.resolve(o.roles ? o.roles(id) : undefined);
      },
      chatters: () => {
        asked.push("chatters");
        return Promise.resolve(o.chatters ? o.chatters() : null);
      },
      canHaveRewards: () => true,
    },
    rewards: {
      make: () => {
        rewardCalls.push("make");
        return Promise.resolve("reward-1");
      },
      change: (id, f) => {
        rewardCalls.push(`change ${id} ${f.paused === undefined ? "" : f.paused ? "paused" : "on"}`.trim());
        return Promise.resolve();
      },
      remove: (id) => {
        rewardCalls.push(`remove ${id}`);
        return Promise.resolve();
      },
      resolve: (rewardId, ids, status) => {
        resolved.push({ rewardId, ids: [...ids], status });
        const left = ids.filter((i) => refuse.has(i));
        return Promise.resolve({ done: ids.length - left.length, left });
      },
      waiting: () => Promise.resolve(o.waiting ?? []),
    },
    points: {
      on: () => true,
      currency: (id) => (id === "coins" ? { name: "Coins" } : null),
      currencies: () => [{ id: "coins", name: "Coins" }],
      take: (who, _c, amount) => {
        const has = balances.get(who.id) ?? 0;
        if (has < amount) return { ok: false, balance: has };
        balances.set(who.id, has - amount);
        return { ok: true, left: has - amount };
      },
      give: (who, _c, amount) => {
        balances.set(who.id, (balances.get(who.id) ?? 0) + amount);
        return balances.get(who.id)!;
      },
      flush: () => Promise.resolve(),
    },
    watchMinutes: (id) => o.watch?.[id] ?? null,
    rolesOf: () => [],
    roleName: () => null,
    raffleRunning: () => false,
    wheelOnAir: () => false,
    cardLayouts: () => 1,
    cardWinnerSeconds: () => null,
    note: (line) => notes.push(line),
    draw,
    setTimer: (fn, ms) => time.schedule(fn, ms),
    ...o.deps,
  });
  await giveaways.start();
  return { fs, time, settings, giveaways, said, published, notes, asked, resolved, rewardCalls, balances, refuse };
}

type Ctx = Awaited<ReturnType<typeof start>>;

/** Saves a giveaway made from the new-giveaway defaults with `change` on top. */
async function saved(ctx: Ctx, change: (g: GiveawaySetup) => GiveawaySetup = (g) => g, id = "gv-elden01"): Promise<GiveawaySetup> {
  const g = change(newGiveaway(id, "Elden Ring key", "Elden Ring key (Steam)"));
  const result = await ctx.giveaways.save({ giveaway: g, base: null });
  if (!result.ok) throw new Error(result.reason);
  return ctx.giveaways.state().saved.find((x) => x.id === id)!;
}

let serial = 0;
/** A chat user. `roles` left out: the event says nothing of their badges (a redemption), so Twitch is asked. */
const user = (name: string, roles?: string[]) => ({
  id: `${1000 + [...name].reduce((a, c) => a + c.charCodeAt(0), 0)}${name.length}`,
  login: name.toLowerCase(),
  displayName: name,
  ...(roles ? { roles } : {}),
});
const idOf = (name: string) => user(name).id;
const command = (name: string, word: string, args: string[] = [], roles?: string[]): StreamEvent => ({
  id: `e${++serial}`,
  type: "chat.command",
  timestamp: 0,
  source: "twitch",
  payload: { messageId: `m${serial}`, user: user(name, roles), command: word, args, argsText: args.join(" ") },
});
const message = (name: string, text: string, roles?: string[]): StreamEvent => ({
  id: `e${++serial}`,
  type: "chat.message",
  timestamp: 0,
  source: "twitch",
  payload: { messageId: `m${serial}`, user: user(name, roles), text, fromShowSteward: false },
});
const redeemed = (name: string, rewardId = "reward-1"): StreamEvent => ({
  id: `e${++serial}`,
  type: "twitch.reward.redeemed",
  timestamp: 0,
  source: "twitch",
  payload: { redemptionId: `r${serial}`, reward: { id: rewardId, title: "Enter the giveaway", cost: 1000 }, input: "", user: user(name) },
});
const join = (ctx: Ctx, name: string, roles?: string[]) => ctx.giveaways.heard(command(name, "join", [], roles), REAL);
const entered = (ctx: Ctx) => ctx.giveaways.state().now?.count ?? 0;
const refusals = (ctx: Ctx) => (ctx.giveaways.state().now?.recent ?? []).filter((r) => r.refused).map((r) => `${r.user.name}: ${r.refused!.kind}`);

describe("entering", () => {
  it("checks this stream's watch time from ShowSteward's own record, and Only… mods, VIPs or roles", async () => {
    const ctx = await start({
      watch: { [idOf("mossy_owl")]: 25, [idOf("Rookwood")]: 4 },
      roles: (id) => (id === idOf("Kettle_Kat") ? { mod: false, vip: true } : id === idOf("tin_can_tom") ? { mod: false, vip: false } : undefined),
    });
    await saved(ctx, (g) => ({ ...g, who: { ...g.who, who: "only", only: { mods: true, vips: true, roles: [] }, watchMinutes: 10 } }));
    await ctx.giveaways.run("gv-elden01");
    join(ctx, "mossy_owl", ["moderator"]); // a mod by their badge, watched 25
    join(ctx, "Rookwood", ["vip"]); // watched only 4
    join(ctx, "Kettle_Kat"); // no badges in the event: Twitch says VIP; no watch time kept, so 0
    join(ctx, "tin_can_tom", []); // no mod or VIP badge
    join(ctx, "sprout_sam"); // Twitch can't say: let in so far, then watch time
    await flush();
    expect(ctx.giveaways.find("").map((e) => e.user.name)).toEqual(["mossy_owl"]);
    expect(refusals(ctx).sort()).toEqual(["Kettle_Kat: watchTime", "Rookwood: watchTime", "sprout_sam: watchTime", "tin_can_tom: notInRoles"]);
  });

  it("refunds a redemption by somebody who can't pay the Coins price as well", async () => {
    const ctx = await start({ balances: { [idOf("Kettle_Kat")]: 0 } });
    await saved(ctx, (g) => ({
      ...g,
      enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } },
      price: { amount: 10, currency: "coins" },
    }));
    await ctx.giveaways.run("gv-elden01");
    ctx.giveaways.heard(redeemed("Kettle_Kat"), REAL);
    await flush();
    expect(ctx.resolved.map((r) => r.status)).toEqual(["canceled"]);
    expect(entered(ctx)).toBe(0);
  });
});

describe("what goes back, and what is marked done", () => {
  it("counts and names what Twitch won't refund, and has nothing left to give back after a cancel", async () => {
    const ctx = await start({ balances: { [idOf("mossy_owl")]: 100, [idOf("sprout_sam")]: 100 } });
    await saved(ctx, (g) => ({
      ...g,
      price: { amount: 50, currency: "coins" },
      enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } },
    }));
    await ctx.giveaways.run("gv-elden01");
    for (const name of ["mossy_owl", "sprout_sam"]) ctx.giveaways.heard(redeemed(name), REAL);
    await flush();
    expect(ctx.published.filter((p) => p.type === GIVEAWAY_EVENTS.entered)).toHaveLength(2);
    ctx.refuse.add(ctx.settings.get(giveawayNowArea).now!.entries.find((e) => e.user.name === "sprout_sam")!.redemption!.redemptionId);
    await ctx.giveaways.cancel(YOU);
    expect(ctx.giveaways.state().now).toMatchObject({
      cancelled: { coins: 100, people: 2, rewards: 1, refused: ["sprout_sam"] },
      giveBack: { coins: 0, people: 0, rewards: 0 },
    });
    expect(ctx.notes.at(-1)!.words.flat().join("")).toContain("Twitch refused to refund sprout_sam");
    expect(ctx.giveaways.history()[0]).toMatchObject({ givenBack: { rewards: 1, refused: 1 } });
  });

  it("keeps a price paid on another channel for that channel, and says so", async () => {
    let channel = "1001";
    const given: string[] = [];
    const later: unknown[] = [];
    const ctx = await start({
      deps: {
        points: {
          on: () => true,
          currency: () => ({ name: "Coins" }),
          currencies: () => [{ id: "coins", name: "Coins" }],
          take: () => ({ ok: true, left: 0 }),
          give: (who) => (given.push(who.name), 0),
          bookOwner: () => channel,
          giveBackLater: (_run, owed) => Promise.resolve(void later.push(...owed.map((o) => [o.user.name, o.amount, o.channel]))),
        },
      },
    });
    await saved(ctx, (g) => ({ ...g, price: { amount: 50, currency: "coins" } }));
    await ctx.giveaways.run("gv-elden01");
    join(ctx, "mossy_owl");
    await flush();
    channel = "2002";
    expect(ctx.giveaways.state().now?.giveBack).toMatchObject({ coins: 0 });
    expect(await ctx.giveaways.cancel(YOU)).toMatchObject({
      message: "Elden Ring key is cancelled. 50 Coins were paid on another channel, and go back once it's signed in again.",
    });
    expect([given, later]).toEqual([[], [["mossy_owl", 50, "1001"]]]);
  });

  it("the reward stays off after a restart when entries had closed", async () => {
    const fs = createMemoryFileSystem();
    const first = await start({ fs });
    await saved(first, (g) => ({ ...g, enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } } }));
    await first.giveaways.run("gv-elden01");
    await first.giveaways.close(YOU);
    await first.giveaways.stop();
    const again = await start({ fs });
    await flush();
    expect(again.rewardCalls).not.toContain("change reward-1 on");
  });

  it("waits for the next draw once a winner is accepted, and an early end marks every redemption done", async () => {
    const ctx = await start();
    await saved(ctx, (g) => ({
      ...g,
      winners: { ...g.winners, count: 3, mode: "oneByOne" },
      enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } },
    }));
    await ctx.giveaways.run("gv-elden01");
    for (const name of ["mossy_owl", "Rookwood"]) ctx.giveaways.heard(redeemed(name), REAL);
    await flush();
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.accept({ place: null }, YOU);
    expect(ctx.giveaways.state().now?.phase).toBe("closed");
    await ctx.giveaways.end(YOU);
    expect(ctx.resolved.at(-1)).toMatchObject({ status: "fulfilled", ids: [expect.any(String), expect.any(String)] });
  });
});

describe("who is let in and who may run it", () => {
  it("the streamer runs one from chat, entries opened again close by themselves again, and the streamer never enters", async () => {
    const ctx = await start();
    await saved(ctx, (g) => ({ ...g, timer: { closeMinutes: 1, remindMinutes: null } }));
    ctx.giveaways.heard(command("You", "giveaway", ["open"], ["broadcaster"]), REAL);
    await flush();
    join(ctx, "You", ["broadcaster"]);
    join(ctx, "mossy_owl");
    await flush();
    expect([ctx.giveaways.state().now?.phase, entered(ctx)]).toEqual(["open", 1]);
    await ctx.time.advance(60_000);
    await ctx.giveaways.reopen();
    await ctx.time.advance(59_999);
    expect(ctx.giveaways.state().now?.phase).toBe("open");
    await ctx.time.advance(1);
    expect(ctx.giveaways.state().now?.phase).toBe("closed");
  });

  it("nobody is kept out when Twitch can't say how old their account is", async () => {
    const ctx = await start();
    await saved(ctx, (g) => ({ ...g, who: { ...g.who, accountDays: 30 } }));
    await ctx.giveaways.run("gv-elden01");
    join(ctx, "mossy_owl");
    await flush();
    expect(entered(ctx)).toBe(1);
  });

  it("a save from an older copy doesn't write over the newer one", async () => {
    const ctx = await start();
    const g = await saved(ctx);
    expect(await ctx.giveaways.save({ giveaway: { ...g, name: "Newer" }, base: g.version })).toMatchObject({ ok: true });
    expect(await ctx.giveaways.save({ giveaway: { ...g, name: "Older" }, base: g.version })).toMatchObject({ ok: false, changedElsewhere: true });
  });

  it.each(["Try it", "a rehearsal"])("%s says nothing in chat, asks Twitch nothing and lets no real viewer in", async (how) => {
    const ctx = await start({ rehearsing: () => how !== "Try it" });
    await saved(ctx);
    await (how === "Try it" ? ctx.giveaways.tryIt("gv-elden01") : ctx.giveaways.run("gv-elden01"));
    await ctx.time.advance(10_000);
    const before = entered(ctx);
    join(ctx, "mossy_owl");
    await flush();
    expect(entered(ctx)).toBe(before);
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.accept({ place: null }, YOU);
    expect([ctx.said, ctx.asked]).toEqual([[], []]);
    const marked = how === "Try it" ? { test: true } : { test: false, rehearsal: true };
    expect(ctx.published.map((p) => p.options)).toEqual(ctx.published.map(() => marked));
  });
});

describe("the draw", () => {
  async function withEntrants(o: Options, names: string[], change?: (g: GiveawaySetup) => GiveawaySetup) {
    const ctx = await start(o);
    await saved(ctx, change);
    await ctx.giveaways.run("gv-elden01");
    for (const name of names) join(ctx, name);
    await flush();
    return ctx;
  }

  it("lands the card on the winner, and names everybody who won", async () => {
    const ctx = await withEntrants({ picks: [2, 0] }, ["a_one", "b_two", "c_three"], (g) => ({
      ...g,
      winners: { ...g.winners, count: 2, mode: "allAtOnce" },
    }));
    await ctx.giveaways.draw({ look: null }, YOU);
    const card = ctx.giveaways.withGiveaway({
      layout: { canvas: { width: 1920, height: 1080 }, widgets: [{ id: "g", type: GIVEAWAY_CARD_WIDGET, props: {} }] },
    } as unknown as PlayerState).layout.widgets[0]!.live?.[GIVEAWAY_CARD_PROP];
    expect(card).toMatchObject({ phase: "drawing", winner: "c_three" });
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(await ctx.giveaways.accept({ place: null }, YOU)).toMatchObject({ message: "c_three and a_one won Elden Ring key (Steam)." });
  });

  it("History says somebody was picked from chat, and from how many", async () => {
    const ctx = await start({ chatters: () => ["mossy_owl", "Rookwood"].map((name) => ({ id: idOf(name), login: name.toLowerCase(), name })) });
    await ctx.giveaways.pick({ prize: "", draw: true, who: newGiveaway("gv-x00000").who }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.accept({ place: null }, YOU);
    expect(ctx.giveaways.history()[0]).toMatchObject({ kind: "pick", entered: 2 });
  });

  it("two draws asked for at the same moment draw one winner, whether for the first time or again", async () => {
    const ctx = await withEntrants({ picks: [0, 1] }, ["mossy_owl", "Rookwood", "Kettle_Kat"]);
    const refusedOf = (results: Awaited<ReturnType<Ctx["giveaways"]["draw"]>>[]) => results.map((r) => (r.ok ? "drawn" : r.reason));
    // Entries are open still, and Twitch is asked who is in chat: neither draw has begun to show when the other is asked for.
    const both = await Promise.all([ctx.giveaways.draw({ look: null }, YOU), ctx.giveaways.draw({ look: null }, { kind: "deck" })]);
    expect(refusedOf(both)).toEqual(["drawn", "A winner is being drawn now."]);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "winner", winners: [{ place: 1, user: { name: "mossy_owl" } }] });
    expect(ctx.giveaways.state().now!.winners).toHaveLength(1);
    expect(ctx.said.filter((s) => s.includes(" wins "))).toEqual(["mossy_owl wins Elden Ring key (Steam)!"]);

    const again = await Promise.all([ctx.giveaways.redraw({ place: null }, YOU), ctx.giveaways.redraw({ place: null }, { kind: "deck" })]);
    expect(refusedOf(again)).toEqual(["drawn", "A winner is being drawn now."]);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.giveaways.state().now!.winners.map((w) => w.state)).toEqual(["redrawn", "waiting"]);
    expect(ctx.said.filter((s) => s.includes(" wins "))).toHaveLength(2);
  });

  it("nothing else changes a giveaway while Twitch is asked about its draw, and a cancel ends it for good", async () => {
    let answerChat = (_: GiveawayPerson[] | null): void => undefined;
    const twitch = {
      followedAt: () => Promise.resolve(undefined),
      createdAt: () => Promise.resolve(undefined),
      roles: () => Promise.resolve(undefined),
      chatters: () => new Promise<GiveawayPerson[] | null>((resolve) => (answerChat = resolve)),
      canHaveRewards: () => true,
    };
    const ctx = await withEntrants({ deps: { twitch } }, ["mossy_owl", "Rookwood"]);
    await ctx.giveaways.close(YOU);
    const drawing = ctx.giveaways.draw({ look: null }, YOU);
    const reopened = await ctx.giveaways.reopen(YOU);
    expect(reopened.ok ? "" : reopened.reason).toBe("A winner is being drawn now.");
    expect((await ctx.giveaways.cancel(YOU)).ok).toBe(true);
    answerChat(null);
    expect((await drawing).ok).toBe(false);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "done", winners: [] });
    expect(ctx.said.some((s) => s.includes(" wins "))).toBe(false);
  });

  it("an Accept or End while the next one is on the card waits for them to show, and names nobody early", async () => {
    const ctx = await withEntrants({}, ["a_one", "b_two", "c_three"], (g) => ({ ...g, winners: { ...g.winners, count: 2, mode: "allAtOnce" } }));
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.redraw({ place: 2 }, YOU);
    for (const press of [() => ctx.giveaways.accept({ place: 1 }, { kind: "deck" }), () => ctx.giveaways.end(YOU)]) {
      const early = await press();
      expect(early.ok ? "" : early.reason).toBe("A winner is being drawn now.");
    }
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.giveaways.state().now!.winners.map((w) => `${w.place} ${w.user.name} ${w.state}`)).toEqual([
      "1 a_one waiting",
      "2 b_two redrawn",
      "2 c_three waiting",
    ]);
  });

  it("a Draw again that finds nobody leaves the winner as they were: out of time, answered, or with their time still running", async () => {
    const claim = (g: GiveawaySetup): GiveawaySetup => ({ ...g, winners: { ...g.winners, claimSeconds: 60 } });
    for (const was of ["timedOut", "answered", "waiting"] as const) {
      let inChat = ["mossy_owl", "Rookwood"];
      const chatters = () => inChat.map((name) => ({ id: idOf(name), login: name.toLowerCase(), name }));
      const ctx = await withEntrants({ chatters }, ["mossy_owl", "Rookwood"], claim);
      await ctx.giveaways.draw({ look: null }, YOU);
      await ctx.time.advance(GIVEAWAY_DRAW_MS);
      if (was === "timedOut") await ctx.time.advance(60_000);
      if (was === "answered") ctx.giveaways.heard(message("mossy_owl", "omg me!"), REAL);
      inChat = ["mossy_owl"];
      const none = await ctx.giveaways.redraw({ place: null }, YOU);
      expect(none.ok ? "" : none.reason).toBe("Nobody left to draw.");
      expect(ctx.giveaways.state().now!.winners.map((w) => `${w.user.name} ${w.state}`)).toEqual([`mossy_owl ${was}`]);
      // Nobody was passed over, so Activity doesn't say so.
      expect(ctx.notes.some((n) => n.words[0] === "Drew again: ")).toBe(false);
      await ctx.time.advance(60_000);
      expect(ctx.giveaways.state().now!.winners[0]!.state).toBe(was === "answered" ? "answered" : "timedOut");
    }
  });

  it("History keeps why each one was passed over: no answer in time, or their answer passed over", async () => {
    const ctx = await withEntrants({}, ["mossy_owl", "Rookwood", "Kettle_Kat"], (g) => ({ ...g, winners: { ...g.winners, claimSeconds: 60 } }));
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS + 60_000);
    await ctx.giveaways.redraw({ place: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    const second = ctx.giveaways.state().now!.winners.at(-1)!.user.name;
    ctx.giveaways.heard(message(second, "omg me!"), REAL);
    await ctx.giveaways.redraw({ place: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.accept({ place: null }, YOU);
    expect(ctx.giveaways.history()[0]!.redrawn).toMatchObject([
      { name: "mossy_owl", why: "noAnswer" },
      { name: second, why: "passedOver" },
    ]);
  });
});

describe("a restart", () => {
  it("opens entries again with the reward it has, never a second one: the one made at Run, before a restart or after", async () => {
    const fs = createMemoryFileSystem();
    let connected = false;
    let made = 0;
    const changes: string[] = [];
    const rewards = {
      make: () => (connected ? Promise.resolve(`reward-${++made}`) : Promise.reject(new Error("Twitch isn't connected"))),
      change: (id: string, f: { paused?: boolean }) => (changes.push(`${id} ${f.paused ? "paused" : "on"}`), Promise.resolve()),
      remove: () => Promise.resolve(),
      resolve: () => Promise.resolve({ done: 0, left: [] }),
      waiting: () => Promise.resolve([]),
    };
    const first = await start({ fs, deps: { rewards } });
    // Saved before Twitch was connected, so its reward is made at Run.
    await saved(first, (g) => ({ ...g, enter: { ...g.enter, reward: { ...g.enter.reward, on: true } } }));
    connected = true;
    await first.giveaways.run("gv-elden01");
    await first.giveaways.close(YOU);
    await first.giveaways.reopen(YOU);
    await first.giveaways.close(YOU);
    await first.giveaways.stop();
    await first.settings.flush();
    const again = await start({ fs, deps: { rewards } });
    await again.giveaways.reopen(YOU);
    expect(made).toBe(1);
    expect(changes.every((c) => c.startsWith("reward-1 "))).toBe(true);
    expect(changes.at(-1)).toBe("reward-1 on");
  });

  it("keeps who can be picked: Draw again after a restart still picks only from followers, and anyone who was in chat at the pick", async () => {
    const fs = createMemoryFileSystem();
    const names = ["mossy_owl", "Rookwood", "Kettle_Kat"];
    const people = names.map((name) => ({ id: idOf(name), login: name.toLowerCase(), name }));
    const followedAt = (id: string) => (id === idOf("Rookwood") ? null : Date.UTC(2026, 0, 1));
    const first = await start({ fs, followedAt, chatters: () => people });
    await first.giveaways.pick({ prize: "", draw: true, who: { ...newGiveaway("gv-x00000").who, who: "followers" } }, YOU);
    await first.time.advance(GIVEAWAY_DRAW_MS);
    expect(first.giveaways.state().now!.winners[0]!.user.name).toBe("mossy_owl");
    await first.giveaways.stop();
    await first.settings.flush();

    // Kettle_Kat has left chat meanwhile: a pick is from who was there when it was made.
    const again = await start({ fs, followedAt, chatters: () => people.slice(0, 2) });
    expect(again.giveaways.state().now).toMatchObject({ kind: "pick", whoWords: "Followers", inChatAsked: false });
    expect((await again.giveaways.redraw({ place: null }, YOU)).ok).toBe(true);
    await again.time.advance(GIVEAWAY_DRAW_MS);
    expect(again.giveaways.state().now!.winners.map((w) => `${w.user.name} ${w.state}`)).toEqual(["mossy_owl redrawn", "Kettle_Kat waiting"]);

    // One kept before the whole giveaway was: it still comes back, and a pick doesn't ask who is in chat again.
    await again.settings.set(giveawayNowArea, { now: { ...again.settings.get(giveawayNowArea).now!, setup: null } });
    await again.settings.flush();
    const older = await start({ fs });
    expect(older.giveaways.state().now).toMatchObject({ kind: "pick", inChatAsked: false, winners: [{ state: "redrawn" }, { state: "waiting" }] });
  });

  it("goes on as it was run, not as its saved giveaway was changed since: who, the price and still in chat", async () => {
    const fs = createMemoryFileSystem();
    const first = await start({ fs, balances: { [idOf("mossy_owl")]: 500 } });
    const run = await saved(first, (g) => ({ ...g, price: { amount: 100, currency: "coins" }, who: { ...g.who, who: "followers" } }));
    await first.giveaways.run("gv-elden01");
    const base = first.giveaways.state().saved[0]!;
    await first.giveaways.save({
      giveaway: { ...base, price: null, who: { ...base.who, who: "anyone" }, winners: { ...base.winners, inChat: false } },
      base: base.version,
    });
    const before = first.giveaways.state().now!;
    expect(before).toMatchObject({ price: { amount: 100, currency: "Coins" }, whoWords: "Followers", inChatAsked: run.winners.inChat });
    await first.giveaways.stop();
    await first.settings.flush();
    const again = await start({ fs });
    const { price, whoWords, inChatAsked } = again.giveaways.state().now!;
    expect({ price, whoWords, inChatAsked }).toEqual({ price: before.price, whoWords: before.whoWords, inChatAsked: before.inChatAsked });
  });

  it("says only the one who was being drawn when it closed, and none of the winners there were already", async () => {
    const fs = createMemoryFileSystem();
    const first = await start({ fs });
    await saved(first, (g) => ({ ...g, winners: { ...g.winners, count: 2, mode: "allAtOnce", claimSeconds: null } }));
    await first.giveaways.run("gv-elden01");
    for (const name of ["mossy_owl", "Rookwood", "Kettle_Kat"]) join(first, name);
    await flush();
    await first.giveaways.draw({ look: null }, YOU);
    await first.time.advance(GIVEAWAY_DRAW_MS + 1_000);
    await first.giveaways.redraw({ place: 2 }, YOU);
    await first.giveaways.stop();
    await first.settings.flush();

    const again = await start({ fs });
    await flush();
    const [, second] = again.giveaways.state().now!.winners.filter((w) => w.state !== "redrawn");
    expect(again.said.filter((line) => line.includes("wins"))).toEqual([`${second!.user.name} wins Elden Ring key (Steam)!`]);
  });
});
