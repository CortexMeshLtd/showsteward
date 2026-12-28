/**
 * Giveaways (decision 68): entering by each route and once each, the free checks (Twitch that can't say lets them in),
 * a Coins price, cancelling with everything given back, the reward's refunds, the draw (fair, still in chat, one at a
 * time or all at once, Draw again, the claim timer), a restart with a giveaway open, mods' !giveaway, and a pretend run
 * that sends nothing. The settings are real (in memory); Twitch, the rewards and viewer points are fakes; time is the test's.
 */
import {
  GIVEAWAY_CARD_PROP,
  GIVEAWAY_CARD_WIDGET,
  GIVEAWAY_DRAW_MS,
  GIVEAWAY_EVENTS,
  newGiveaway,
  type GiveawayOnStream,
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
import { createGiveaways, RESTORE_OPEN_MS, type GiveawayNote, type GiveawaysDeps } from "./giveaways.js";
import { YOU } from "./types.js";

const REAL: DeliveryMeta = { test: false };
const DAY = 86_400_000;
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
        return Promise.resolve({ done: ids.filter((i) => !refuse.has(i)).length });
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
const layout = { layout: { canvas: { width: 1920, height: 1080 }, widgets: [{ id: "g", type: GIVEAWAY_CARD_WIDGET, props: {} }] } } as unknown as PlayerState;
const card = (ctx: Ctx) => ctx.giveaways.withGiveaway(layout).layout.widgets[0]!.live?.[GIVEAWAY_CARD_PROP] as GiveawayOnStream;

describe("entering", () => {
  it("lets people in by the command, the reward and a word anywhere (whole word, any capitals), once each across routes", async () => {
    const ctx = await start();
    await saved(ctx, (g) => ({
      ...g,
      enter: { command: { on: true, word: "join" }, reward: { on: true, title: "Enter", cost: 500, id: null }, anywhere: { on: true, word: "Elden" } },
    }));
    expect((await ctx.giveaways.run("gv-elden01")).ok).toBe(true);
    expect(ctx.rewardCalls).toEqual(["make", "change reward-1 on"]);
    join(ctx, "mossy_owl");
    ctx.giveaways.heard(message("Kettle_Kat", "is this for ELDEN ring?"), REAL);
    ctx.giveaways.heard(message("Rookwood", "eldenring please"), REAL); // not the whole word
    ctx.giveaways.heard(redeemed("new_neighbour"), REAL);
    await flush();
    expect(entered(ctx)).toBe(3);
    expect(
      ctx.giveaways
        .find("")
        .map((e) => `${e.user.name} ${e.via}`)
        .sort(),
    ).toEqual(["Kettle_Kat word", "mossy_owl command", "new_neighbour reward"]);
    // A second way in for somebody already in: nothing, and a second redemption is refunded at once.
    join(ctx, "Kettle_Kat");
    ctx.giveaways.heard(redeemed("mossy_owl"), REAL);
    await flush();
    expect(entered(ctx)).toBe(3);
    expect(ctx.resolved).toEqual([{ rewardId: "reward-1", ids: [expect.stringMatching(/^r\d+$/)], status: "canceled" }]);
    expect(ctx.published.filter((p) => p.type === GIVEAWAY_EVENTS.entered)).toHaveLength(3);
  });

  it("never lets in the streamer, the bot account, known bots or S-62's list", async () => {
    const ctx = await start();
    await saved(ctx);
    await ctx.giveaways.saveSettings({ modCommands: true, neverEnter: ["myfriend"], sharedChat: false });
    await ctx.giveaways.run("gv-elden01");
    for (const name of ["comedymonkey", "monkeybot", "Nightbot", "MyFriend", "mossy_owl"]) join(ctx, name);
    await flush();
    expect(ctx.giveaways.find("").map((e) => e.user.name)).toEqual(["mossy_owl"]);
    expect(refusals(ctx)).toEqual(["MyFriend: neverEnters", "Nightbot: neverEnters", "monkeybot: neverEnters", "comedymonkey: neverEnters"]);
  });

  it("asks Twitch once on entry and lets in somebody Twitch can't answer for", async () => {
    const now = Date.UTC(2026, 11, 22, 20, 0);
    const ctx = await start({
      followedAt: (id) => (id === idOf("Rookwood") ? null : id === idOf("Kettle_Kat") ? now - 2 * DAY : id === idOf("mossy_owl") ? now - 30 * DAY : undefined),
      createdAt: (id) => (id === idOf("mossy_owl") ? now - 400 * DAY : id === idOf("new_neighbour") ? now - 3 * DAY : undefined),
    });
    await saved(ctx, (g) => ({ ...g, who: { ...g.who, who: "followers", followDays: 7, accountDays: 30 } }));
    await ctx.giveaways.run("gv-elden01");
    for (const name of ["mossy_owl", "Kettle_Kat", "Rookwood", "new_neighbour", "quiet_quill"]) join(ctx, name);
    await flush();
    // new_neighbour: Twitch couldn't say whether they follow, so in that far; their account is too new.
    // quiet_quill: Twitch could say nothing at all, so they are in.
    expect(
      ctx.giveaways
        .find("")
        .map((e) => e.user.name)
        .sort(),
    ).toEqual(["mossy_owl", "quiet_quill"]);
    expect(refusals(ctx).sort()).toEqual(["Kettle_Kat: followAge", "Rookwood: notFollowing", "new_neighbour: accountAge"]);
    expect(ctx.asked.filter((a) => a.endsWith(idOf("mossy_owl")))).toEqual([`follow ${idOf("mossy_owl")}`, `created ${idOf("mossy_owl")}`]);
  });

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

  it("takes a Coins price when the entry counts, and nothing from somebody who can't pay", async () => {
    const ctx = await start({ balances: { [idOf("mossy_owl")]: 500, [idOf("Rookwood")]: 50 } });
    await saved(ctx, (g) => ({ ...g, price: { amount: 100, currency: "coins" } }));
    await ctx.giveaways.run("gv-elden01");
    join(ctx, "mossy_owl");
    join(ctx, "Rookwood");
    join(ctx, "mossy_owl");
    await flush();
    expect(ctx.balances.get(idOf("mossy_owl"))).toBe(400);
    expect(ctx.balances.get(idOf("Rookwood"))).toBe(50);
    expect(refusals(ctx)).toEqual(["Rookwood: cantPay"]);
    // Kept with the entry on disk, so a restart can still give it back.
    expect(ctx.settings.get(giveawayNowArea).now?.entries.map((e) => e.paid)).toEqual([{ currency: "coins", amount: 100 }]);
  });

  it("refunds a redemption on every way it doesn't count: a check, can't pay, closed, not open", async () => {
    const ctx = await start({ followedAt: (id) => (id === idOf("Rookwood") ? null : undefined), balances: { [idOf("Kettle_Kat")]: 0 } });
    await saved(ctx, (g) => ({
      ...g,
      enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } },
      who: { ...g.who, who: "followers" },
      price: { amount: 10, currency: "coins" },
    }));
    await ctx.giveaways.run("gv-elden01");
    ctx.giveaways.heard(redeemed("Rookwood"), REAL);
    ctx.giveaways.heard(redeemed("Kettle_Kat"), REAL);
    await flush();
    await ctx.giveaways.close(YOU);
    ctx.giveaways.heard(redeemed("mossy_owl"), REAL);
    await flush();
    await ctx.giveaways.cancel(YOU);
    ctx.giveaways.heard(redeemed("sprout_sam"), REAL);
    await flush();
    expect(ctx.resolved.map((r) => r.status)).toEqual(["canceled", "canceled", "canceled", "canceled"]);
    expect(entered(ctx)).toBe(0);
  });

  it("lets another channel's viewer in only with S-62's switch on", async () => {
    const ctx = await start();
    await saved(ctx);
    await ctx.giveaways.run("gv-elden01");
    ctx.giveaways.heardOther({ messageId: "o1", user: { id: "777", login: "guest", name: "Guest" }, text: "!join" });
    await flush();
    expect(refusals(ctx)).toEqual(["Guest: otherChannel"]);
    await ctx.giveaways.saveSettings({ modCommands: true, neverEnter: [], sharedChat: true });
    ctx.giveaways.heardOther({ messageId: "o2", user: { id: "777", login: "guest", name: "Guest" }, text: "!join" });
    await flush();
    expect(entered(ctx)).toBe(1);
  });
});

describe("cancelling", () => {
  it("keeps a price paid on another channel for that channel, and says so, instead of paying it into the one signed in", async () => {
    const channel = { id: "1001" };
    const later: unknown[] = [];
    const balances = new Map([[idOf("mossy_owl"), 100], [idOf("Rookwood"), 100]]); // prettier-ignore
    const ctx = await start({
      deps: {
        points: {
          on: () => true,
          currency: () => ({ name: "Coins" }),
          currencies: () => [{ id: "coins", name: "Coins" }],
          take: (who, _c, amount) => (balances.set(who.id, balances.get(who.id)! - amount), { ok: true, left: 0 }),
          give: (who, _c, amount) => (balances.set(who.id, balances.get(who.id)! + amount), 0),
          bookOwner: () => channel.id,
          giveBackLater: (_run, owed) => Promise.resolve(void later.push(...owed.map((o) => [o.user.name, o.amount, o.channel]))),
        },
      },
    });
    await saved(ctx, (g) => ({ ...g, price: { amount: 50, currency: "coins" } }));
    await ctx.giveaways.run("gv-elden01");
    join(ctx, "mossy_owl");
    await flush();
    expect(ctx.settings.get(giveawayNowArea).now?.entries[0]?.paid).toEqual({ currency: "coins", amount: 50, channel: "1001" });
    channel.id = "2002";
    join(ctx, "Rookwood");
    await flush();
    expect(ctx.giveaways.state().now?.giveBack).toMatchObject({ coins: 50, people: 1 });
    const cancelled = await ctx.giveaways.cancel(YOU);
    expect(cancelled.ok && cancelled.message).toBe(
      "Elden Ring key is cancelled. 50 Coins were paid on another channel, and go back once it's signed in again.",
    );
    expect(later).toEqual([["mossy_owl", 50, "1001"]]);
    expect([balances.get(idOf("mossy_owl")), balances.get(idOf("Rookwood"))]).toEqual([50, 100]);
  });

  it("gives back every Coins price at once and refunds every redemption, naming any Twitch refuses", async () => {
    const ctx = await start({ balances: { [idOf("mossy_owl")]: 100, [idOf("Rookwood")]: 100, [idOf("new_neighbour")]: 100, [idOf("sprout_sam")]: 100 } });
    await saved(ctx, (g) => ({
      ...g,
      price: { amount: 50, currency: "coins" },
      enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } },
    }));
    await ctx.giveaways.run("gv-elden01");
    join(ctx, "mossy_owl");
    join(ctx, "Rookwood");
    ctx.giveaways.heard(redeemed("new_neighbour"), REAL);
    ctx.giveaways.heard(redeemed("sprout_sam"), REAL);
    await flush();
    expect(entered(ctx)).toBe(4);
    const kept = ctx.settings.get(giveawayNowArea).now!.entries;
    ctx.refuse.add(kept.find((e) => e.user.name === "new_neighbour")!.redemption!.redemptionId);
    // The Cancel question names how much goes back before the yes (D-55): four prices of 50 and the two redemptions.
    expect(ctx.giveaways.state().now?.giveBack).toEqual({ coins: 200, people: 4, rewards: 2 });
    const cancelled = await ctx.giveaways.cancel(YOU);
    expect(cancelled.ok && cancelled.message).toBe("Elden Ring key is cancelled. 1 redemption couldn't be refunded: new_neighbour.");
    expect([...ctx.balances.values()]).toEqual([100, 100, 100, 100]);
    expect(ctx.giveaways.state().now?.cancelled).toEqual({ coins: 200, people: 4, rewards: 1, refused: ["new_neighbour"] });
    expect(ctx.giveaways.state().now?.giveBack).toEqual({ coins: 0, people: 0, rewards: 0 });
    expect(ctx.notes.at(-1)).toMatchObject({ warn: true });
    expect(ctx.notes.at(-1)!.words.flat().join("")).toContain("Twitch refused to refund new_neighbour");
    expect(ctx.giveaways.history()[0]).toMatchObject({ outcome: "cancelled", givenBack: { coins: 4, rewards: 1, refused: 1 } });
    expect(ctx.published.at(-1)?.type).toBe(GIVEAWAY_EVENTS.cancelled);
    expect(ctx.settings.get(giveawayNowArea).now).toBeNull();
  });
});

describe("Close entries by itself (85.13)", () => {
  it("closes after its real minutes, not a moment sooner; Open again starts them afresh with the same list", async () => {
    for (const closeMinutes of [1, 5]) {
      const ctx = await start();
      await saved(ctx, (g) => ({ ...g, timer: { closeMinutes, remindMinutes: null } }));
      await ctx.giveaways.run("gv-elden01");
      join(ctx, "mossy_owl");
      await flush();
      const opened = ctx.time.clock.now().getTime();
      expect(ctx.giveaways.state().now).toMatchObject({ phase: "open", endsAt: opened + closeMinutes * 60_000 });
      await ctx.time.advance(closeMinutes * 60_000 - 1);
      expect(ctx.giveaways.state().now).toMatchObject({ phase: "open" });
      await ctx.time.advance(1);
      expect(ctx.giveaways.state().now).toMatchObject({ phase: "closed", endsAt: null, count: 1 });

      await ctx.giveaways.reopen();
      const again = ctx.time.clock.now().getTime();
      expect(ctx.giveaways.state().now).toMatchObject({ phase: "open", count: 1, endsAt: again + closeMinutes * 60_000 });
      await ctx.time.advance(closeMinutes * 60_000 - 1);
      expect(ctx.giveaways.state().now).toMatchObject({ phase: "open" });
      await ctx.time.advance(1);
      expect(ctx.giveaways.state().now).toMatchObject({ phase: "closed" });
    }
  });

  it("closes a Try it by itself too, after the same minutes", async () => {
    const ctx = await start();
    await saved(ctx, (g) => ({ ...g, timer: { closeMinutes: 1, remindMinutes: null } }));
    await ctx.giveaways.tryIt("gv-elden01");
    await ctx.time.advance(59_999);
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "open" });
    await ctx.time.advance(1);
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "closed" });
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

  it("closes entries, shuffles on the card for a few seconds, then shows the winner everywhere at once", async () => {
    const names = ["alexplays", "BrambleBee", "cobble_carl", "DeeDeeBricks", "fernfox"];
    const ctx = await withEntrants({ picks: [2] }, names);
    const result = await ctx.giveaways.draw({ look: null }, YOU);
    expect(result.ok && result.message).toBe("Drawing from 5 in the draw.");
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "drawing", winners: [] });
    const drawing = card(ctx);
    if (drawing?.phase !== "drawing") throw new Error("not drawing");
    expect(drawing.winner).toBe("cobble_carl");
    // The card's names come from the fair draw: never in the order they entered.
    expect([...drawing.shuffle].sort()).toEqual([...names].sort());
    expect(drawing.shuffle).not.toEqual(names);
    expect(ctx.said.some((s) => s.includes("cobble_carl"))).toBe(false);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "winner", winners: [{ place: 1, user: { name: "cobble_carl" }, state: "waiting", inDraw: 5 }] });
    expect(ctx.said.at(-1)).toBe("cobble_carl wins Elden Ring key (Steam)!");
    expect(ctx.published.filter((p) => p.type === GIVEAWAY_EVENTS.drawn).map((p) => p.payload.inDraw)).toEqual([5]);
    expect(ctx.notes.at(-1)!.words.flat().join("")).toBe("Drew cobble_carl from 5 in the draw · by you");
  });

  it("cancelled, or closed, while its names are on the wheel: the wheel stops, and nobody is named", async () => {
    for (const how of ["cancel", "stop"] as const) {
      let cancelled = 0;
      let land = (_landed: boolean): void => undefined;
      const deps = {
        wheelOnAir: () => true,
        spinNames: () => ({ ok: true as const, done: new Promise<boolean>((resolve) => (land = resolve)), cancel: () => void cancelled++ }),
      };
      const ctx = await withEntrants({ deps }, ["alexplays", "BrambleBee"]);
      await ctx.giveaways.draw({ look: "wheel" }, YOU);
      expect(ctx.giveaways.state().now?.phase).toBe("drawing");
      await ctx.giveaways[how]();
      expect(cancelled, how).toBe(1);
      const before = ctx.said.length;
      land(false);
      await ctx.time.advance(GIVEAWAY_DRAW_MS);
      expect(ctx.said.slice(before)).toEqual([]);
      expect(ctx.published.some((p) => p.type === GIVEAWAY_EVENTS.drawn)).toBe(false);
    }
  });

  it("leaves out who has left chat, and nobody when Twitch can't say who is in chat", async () => {
    const inChat = await withEntrants({ chatters: () => [{ id: idOf("Rookwood"), login: "rookwood", name: "Rookwood" }] }, [
      "mossy_owl",
      "Rookwood",
      "Kettle_Kat",
    ]);
    await inChat.giveaways.draw({ look: null }, YOU);
    await inChat.time.advance(GIVEAWAY_DRAW_MS);
    expect(inChat.giveaways.state().now).toMatchObject({ stillInChat: 1, winners: [{ user: { name: "Rookwood" }, inDraw: 1, facts: { inChat: true } }] });

    const unknown = await withEntrants({ picks: [2] }, ["mossy_owl", "Rookwood", "Kettle_Kat"]);
    await unknown.giveaways.draw({ look: null }, YOU);
    await unknown.time.advance(GIVEAWAY_DRAW_MS);
    expect(unknown.giveaways.state().now).toMatchObject({
      stillInChat: null,
      inChatAsked: true,
      winners: [{ user: { name: "Kettle_Kat" }, inDraw: 3, facts: { inChat: null } }],
    });
  });

  it("Draw again leaves out the one passed over, until nobody is left", async () => {
    const ctx = await withEntrants({}, ["mossy_owl", "Rookwood"]);
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect((await ctx.giveaways.redraw({ place: null }, YOU)).ok).toBe(true);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.giveaways.state().now!.winners.map((w) => `${w.user.name} ${w.state}`)).toEqual(["mossy_owl redrawn", "Rookwood waiting"]);
    expect(ctx.notes.some((n) => n.words.flat().join("") === "Drew again: mossy_owl was passed over · by you")).toBe(true);
    const none = await ctx.giveaways.redraw({ place: null }, YOU);
    expect(none.ok ? "" : none.reason).toBe("Nobody left to draw.");
    expect(ctx.giveaways.state().now!.winners.at(-1)?.state).toBe("waiting");
  });

  it("runs the claim timer: any message answers, and when it runs out nothing is drawn again by itself", async () => {
    const ctx = await withEntrants({ picks: [0] }, ["mossy_owl", "Rookwood"], (g) => ({ ...g, winners: { ...g.winners, claimSeconds: 60 } }));
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.said.at(-1)).toBe("mossy_owl wins Elden Ring key (Steam)! @mossy_owl, type anything in chat in the next 60 seconds.");
    ctx.giveaways.heard(message("mossy_owl", "omg me!"), REAL);
    expect(ctx.giveaways.state().now!.winners[0]).toMatchObject({ state: "answered", chatSince: [{ text: "omg me!" }] });
    await ctx.giveaways.redraw({ place: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.time.advance(60_000);
    const winners = ctx.giveaways.state().now!.winners;
    expect(winners.map((w) => `${w.user.name} ${w.state}`)).toEqual(["mossy_owl redrawn", "Rookwood timedOut"]);
    // Accept anyway, after the time ran out.
    const accepted = await ctx.giveaways.accept({ place: null }, YOU);
    expect(accepted.ok && accepted.message).toBe("Rookwood won Elden Ring key (Steam).");
    expect(ctx.giveaways.state().now?.phase).toBe("done");
    expect(ctx.giveaways.history()[0]).toMatchObject({ outcome: "done", winners: [{ name: "Rookwood" }], redrawn: [{ name: "mossy_owl" }] });
  });

  it("draws several winners one at a time, or all at once with Accept all", async () => {
    const one = await withEntrants({}, ["a_one", "b_two", "c_three", "d_four"], (g) => ({ ...g, winners: { ...g.winners, count: 2, mode: "oneByOne" } }));
    await one.giveaways.draw({ look: null }, YOU);
    await one.time.advance(GIVEAWAY_DRAW_MS);
    const early = await one.giveaways.draw({ look: null }, YOU);
    expect(early.ok ? "" : early.reason).toBe("Accept a_one or draw again first.");
    expect((await one.giveaways.accept({ place: null }, YOU)).ok).toBe(true);
    expect(one.giveaways.state().now?.phase).toBe("closed");
    await one.giveaways.draw({ look: null }, YOU);
    await one.time.advance(GIVEAWAY_DRAW_MS);
    await one.giveaways.accept({ place: null }, YOU);
    expect(one.giveaways.history()[0]!.winners.map((w) => w.name)).toEqual(["a_one", "b_two"]);

    const all = await withEntrants({ picks: [3, 0, 1] }, ["a_one", "b_two", "c_three", "d_four"], (g) => ({
      ...g,
      winners: { ...g.winners, count: 3, mode: "allAtOnce" },
    }));
    await all.giveaways.draw({ look: null }, YOU);
    await all.time.advance(GIVEAWAY_DRAW_MS);
    expect(all.giveaways.state().now!.winners.map((w) => `${w.place} ${w.user.name}`)).toEqual(["1 d_four", "2 a_one", "3 c_three"]);
    const accepted = await all.giveaways.accept({ place: null }, YOU);
    expect(accepted.ok && accepted.message).toBe("d_four, a_one and c_three won Elden Ring key (Steam).");
    expect(all.giveaways.state().now?.phase).toBe("done");
  });

  it("ends early with the winners accepted so far, and marks waiting redemptions done", async () => {
    const ctx = await start();
    await saved(ctx, (g) => ({
      ...g,
      winners: { ...g.winners, count: 3 },
      enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } },
    }));
    await ctx.giveaways.run("gv-elden01");
    ctx.giveaways.heard(redeemed("mossy_owl"), REAL);
    ctx.giveaways.heard(redeemed("Rookwood"), REAL);
    await flush();
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.accept({ place: null }, YOU);
    const ended = await ctx.giveaways.end(YOU);
    expect(ended.ok && ended.message).toBe("Elden Ring key ended with 1 winner.");
    expect(ctx.resolved.at(-1)).toMatchObject({ status: "fulfilled", ids: [expect.any(String), expect.any(String)] });
    expect(ctx.rewardCalls.at(-1)).toBe("change reward-1 paused");
    expect(ctx.giveaways.winnerIds()).toEqual(new Set([idOf("mossy_owl")]));
    expect(ctx.giveaways.viewer(idOf("mossy_owl"))).toMatchObject({ entered: 1, won: [{ prize: "Elden Ring key (Steam)" }] });
  });

  it("Pick someone in chat now draws from Twitch's list with the same checks, and History says so", async () => {
    const ctx = await start({
      chatters: () => [
        { id: idOf("mossy_owl"), login: "mossy_owl", name: "mossy_owl" },
        { id: "2002", login: "monkeybot", name: "monkeybot" },
        { id: idOf("Rookwood"), login: "rookwood", name: "Rookwood" },
      ],
      followedAt: (id) => (id === idOf("mossy_owl") ? null : Date.UTC(2026, 0, 1)),
    });
    const picked = await ctx.giveaways.pick({ prize: "", draw: true, who: { ...newGiveaway("gv-x00000").who, who: "followers" } }, YOU);
    expect(picked.ok && picked.message).toBe("Drawing from 2 in the draw.");
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    expect(ctx.giveaways.state().now!.winners[0]!.user.name).toBe("Rookwood");
    await ctx.giveaways.accept({ place: null }, YOU);
    expect(ctx.giveaways.history()[0]).toMatchObject({ prize: "Picked from chat", kind: "pick", entered: 2 });
  });
});

describe("a restart", () => {
  it("opens a giveaway again with its entries, the time it had left starting again; one closed long ago comes back closed", async () => {
    const fs = createMemoryFileSystem();
    const first = await start({ fs });
    await saved(first);
    await first.giveaways.run("gv-elden01");
    join(first, "mossy_owl");
    join(first, "Rookwood");
    await flush();
    await first.time.advance(60_000);
    await first.giveaways.stop();
    await first.settings.flush();

    const again = await start({ fs });
    const now = again.time.clock.now().getTime();
    expect(again.giveaways.state().now).toMatchObject({ phase: "open", count: 2, restored: true, endsAt: now + 4 * 60_000 });
    join(again, "Kettle_Kat");
    await flush();
    expect(entered(again)).toBe(3);
    await again.time.advance(4 * 60_000);
    // Closed by itself now: D-57's "brought back" banner is for one that came back closed.
    expect(again.giveaways.state().now).toMatchObject({ phase: "closed", restored: false });

    const later = createFakeTime(Date.UTC(2026, 11, 22, 20, 1) + RESTORE_OPEN_MS + 60_000);
    const settings = createSettings({
      root: "/s2",
      clock: later.clock,
      logger: silentLogger,
      areas: [giveawaysArea, giveawayHistoryArea, giveawayNowArea],
      fs: createMemoryFileSystem(),
    });
    await settings.open();
    await settings.set(giveawaysArea, first.settings.get(giveawaysArea));
    await settings.set(giveawayNowArea, { now: { ...first.settings.get(giveawayNowArea).now!, savedAt: Date.UTC(2026, 11, 22, 20, 1) } });
    const old = createGiveaways({
      settings,
      bus: { publish: (input) => ({ ok: true, value: input as unknown as StreamEvent }) },
      clock: later.clock,
      logger: silentLogger,
      streamer: () => null,
      bot: () => null,
      live: () => true,
      rehearsing: () => false,
      say: () => Promise.resolve(),
      raffleRunning: () => false,
      wheelOnAir: () => false,
      cardLayouts: () => 0,
      cardWinnerSeconds: () => null,
      setTimer: (fn, ms) => later.schedule(fn, ms),
    });
    await old.start();
    expect(old.state().now).toMatchObject({ phase: "closed", count: 2, endsAt: null, restored: true });
    // It is drawn like any other, with nobody signed in to Twitch.
    const drawn = await old.draw({ look: null }, YOU);
    expect(drawn.ok ? "" : drawn.reason).toBe("");
    await later.advance(GIVEAWAY_DRAW_MS);
    expect(old.state().now?.phase).toBe("winner");
  });

  it("refunds redemptions made while ShowSteward was closed when the giveaway isn't open, and enters them when it is", async () => {
    /** Run, closed with ShowSteward, and brought back with a redemption waiting. */
    const broughtBack = async (closeFirst: boolean): Promise<Ctx> => {
      const fs = createMemoryFileSystem();
      const first = await start({ fs });
      await saved(first, (g) => ({ ...g, enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } } }));
      await first.giveaways.run("gv-elden01");
      if (closeFirst) await first.giveaways.close(YOU);
      await first.giveaways.stop();
      expect(first.rewardCalls.at(-1)).toBe("change reward-1 paused");
      const again = await start({ fs, waiting: [{ redemptionId: "late-1", user: { id: "4242", login: "latecomer", name: "latecomer" } }] });
      await flush();
      return again;
    };
    const closed = await broughtBack(true);
    expect(closed.giveaways.state().now?.phase).toBe("closed");
    expect(closed.resolved).toEqual([{ rewardId: "reward-1", ids: ["late-1"], status: "canceled" }]);
    expect(closed.giveaways.find("")).toEqual([]);
    expect(closed.rewardCalls).not.toContain("change reward-1 on");

    const open = await broughtBack(false);
    expect(open.giveaways.find("").map((e) => e.user.name)).toEqual(["latecomer"]);
    expect(open.resolved).toEqual([]);
    expect(open.rewardCalls).toContain("change reward-1 on");
  });
});

describe("!giveaway in chat", () => {
  it("lets mods and the streamer open, close and draw; a viewer, or with the switch off, does nothing", async () => {
    const ctx = await start();
    await saved(ctx);
    ctx.giveaways.heard(command("mossy_owl", "giveaway", ["open"]), REAL);
    await flush();
    expect(ctx.giveaways.state().now).toBeNull();
    ctx.giveaways.heard(command("PixelWarden", "giveaway", ["open", "elden"], ["moderator"]), REAL);
    await flush();
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "open", by: "PixelWarden (!giveaway open)" });
    expect(ctx.published.find((p) => p.type === GIVEAWAY_EVENTS.opened)?.payload.mod).toEqual({ login: "pixelwarden", name: "PixelWarden" });
    expect(ctx.notes.at(-1)).toMatchObject({ mod: { login: "pixelwarden", name: "PixelWarden", how: "!giveaway" } });
    join(ctx, "mossy_owl");
    await flush();
    ctx.giveaways.heard(command("comedymonkey", "giveaway", ["close"], ["broadcaster"]), REAL);
    await flush();
    expect(ctx.giveaways.state().now?.phase).toBe("closed");
    await ctx.giveaways.saveSettings({ modCommands: false, neverEnter: [], sharedChat: false });
    ctx.giveaways.heard(command("PixelWarden", "giveaway", ["draw"], ["moderator"]), REAL);
    await flush();
    expect(ctx.giveaways.state().now?.phase).toBe("closed");
    await ctx.giveaways.saveSettings({ modCommands: true, neverEnter: [], sharedChat: false });
    ctx.giveaways.heard(command("PixelWarden", "giveaway", ["draw"], ["moderator"]), REAL);
    await flush();
    expect(ctx.giveaways.state().now?.phase).toBe("drawing");
  });

  it("answers a mod in chat when it can't, and says so in Activity", async () => {
    const ctx = await start();
    ctx.giveaways.heard(command("PixelWarden", "giveaway", ["close"], ["moderator"]), REAL);
    await flush();
    expect(ctx.said).toEqual(["@PixelWarden No giveaway is running."]);
    expect(ctx.notes.at(-1)).toMatchObject({ warn: true, mod: { name: "PixelWarden" } });
  });
});

describe("pretend runs", () => {
  it("Try it brings pretend entrants and sends nothing: no chat, no Twitch, no Coins, no History", async () => {
    const ctx = await start();
    await saved(ctx, (g) => ({
      ...g,
      price: { amount: 100, currency: "coins" },
      enter: { ...g.enter, reward: { on: true, title: "Enter", cost: 500, id: null } },
    }));
    ctx.rewardCalls.length = 0;
    await ctx.giveaways.tryIt("gv-elden01");
    await ctx.time.advance(10_000);
    expect(entered(ctx)).toBeGreaterThan(6);
    const ids = ctx.giveaways.find("").map((e) => e.user.id);
    expect(ids.every((id) => /^rehearsal-\d+$/.test(id))).toBe(true);
    join(ctx, "mossy_owl"); // a real viewer never enters a pretend one
    // Nothing was spent, so a Cancel would give nothing back.
    expect(ctx.giveaways.state().now?.giveBack).toEqual({ coins: 0, people: 0, rewards: 0 });
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.accept({ place: null }, YOU);
    expect(ctx.said).toEqual([]);
    expect(ctx.asked).toEqual([]);
    expect(ctx.rewardCalls).toEqual([]);
    expect(ctx.resolved).toEqual([]);
    expect(ctx.giveaways.history()).toEqual([]);
    expect(ctx.settings.get(giveawayNowArea).now).toBeNull();
    expect(ctx.published.every((p) => (p.options as { test?: boolean } | undefined)?.test === true)).toBe(true);
    expect(card(ctx)).toMatchObject({ phase: "accepted", test: true });
  });

  it("a rehearsal's giveaway brings pretend entrants, takes only the pretend audience and says nothing in chat", async () => {
    const ctx = await start({ rehearsing: () => true });
    await saved(ctx);
    await ctx.giveaways.run("gv-elden01");
    // The pretend audience never types the entry word by itself, so pretend entrants come in as for Try it.
    expect(entered(ctx)).toBe(6);
    ctx.giveaways.heard(command("pretend_penny", "join"), { test: false, rehearsal: true });
    join(ctx, "mossy_owl");
    await flush();
    const ids = ctx.giveaways.find("").map((e) => e.user.id);
    expect(ids[0]).toBe(idOf("pretend_penny"));
    // The real viewer, not the pretend entrant who shares the name.
    expect(ids).not.toContain(idOf("mossy_owl"));
    expect(entered(ctx)).toBe(7);
    expect(ctx.said).toEqual([]);
    expect(ctx.published[0]?.options).toEqual({ test: false, rehearsal: true });
  });

  it("a rehearsal's giveaway is cancelled when the rehearsal ends; Try it and a real one are left alone", async () => {
    const ctx = await start({ rehearsing: () => true });
    await saved(ctx);
    await ctx.giveaways.run("gv-elden01");
    await ctx.giveaways.endRehearsal();
    expect(ctx.giveaways.state().now).toMatchObject({ phase: "done", pretend: true, cancelled: { coins: 0 } });
    expect(ctx.giveaways.isOpen()).toBe(false);
    await ctx.giveaways.dismiss();
    await ctx.giveaways.tryIt("gv-elden01");
    await ctx.giveaways.endRehearsal();
    expect(ctx.giveaways.state().now?.phase).toBe("open");
  });

  it("the streamer never enters by their badge, also typing while rehearsing with no Twitch signed in", async () => {
    const ctx = await start({ rehearsing: () => true, deps: { streamer: () => null } });
    await saved(ctx);
    await ctx.giveaways.run("gv-elden01");
    const before = entered(ctx);
    ctx.giveaways.heard(command("You", "join", [], ["broadcaster"]), { test: false, rehearsal: true });
    await flush();
    expect(entered(ctx)).toBe(before);
    expect(ctx.giveaways.state().now?.recent[0]).toMatchObject({ user: { name: "You" }, refused: { kind: "neverEnters" } });
  });
});

describe("saved giveaways", () => {
  it("refuses an entry word a command or a sound has, and a save from an older copy", async () => {
    const ctx = await start({
      deps: {
        words: {
          owner: () => null,
          taken: (words) => (words.includes("hug") ? { word: "hug", owner: { kind: "command", id: "r1", name: "!hug" } } : null),
        },
        soundNamed: (name) => name === "airhorn",
      },
    });
    const hug = await ctx.giveaways.save({
      giveaway: { ...newGiveaway("gv-hug001", "Hug", "A hug"), enter: { ...newGiveaway("gv-x").enter, command: { on: true, word: "hug" } } },
      base: null,
    });
    expect(hug.ok ? "" : hug.reason).toBe("!hug is already used by the command !hug. Choose another word, or rename that.");
    const horn = await ctx.giveaways.save({
      giveaway: { ...newGiveaway("gv-horn01", "Horn", "A horn"), enter: { ...newGiveaway("gv-x").enter, command: { on: true, word: "airhorn" } } },
      base: null,
    });
    expect(horn.ok ? "" : horn.reason).toBe("!airhorn is the name of a sound. Choose another word.");
    const g = await saved(ctx);
    expect((await ctx.giveaways.save({ giveaway: { ...g, name: "Newer" }, base: g.version })).ok).toBe(true);
    const stale = await ctx.giveaways.save({ giveaway: { ...g, name: "Older" }, base: g.version });
    expect(stale.ok ? null : stale.changedElsewhere).toBe(true);
  });

  it("takes a deleted viewer out of History", async () => {
    const ctx = await start();
    await saved(ctx);
    await ctx.giveaways.run("gv-elden01");
    join(ctx, "mossy_owl");
    join(ctx, "Rookwood");
    await flush();
    await ctx.giveaways.draw({ look: null }, YOU);
    await ctx.time.advance(GIVEAWAY_DRAW_MS);
    await ctx.giveaways.accept({ place: null }, YOU);
    const run = ctx.giveaways.history()[0]!.run;
    await ctx.giveaways.forgetViewer(idOf("mossy_owl"));
    expect(ctx.giveaways.history()[0]!.winners).toEqual([]);
    expect(ctx.giveaways.entrants(run).entrants?.map((e) => e.user.name)).toEqual(["Rookwood"]);
    expect(ctx.giveaways.winnerIds().size).toBe(0);
  });
});
