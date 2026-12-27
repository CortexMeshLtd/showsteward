/**
 * A command's price (S-13 "Costs points"; decision record 60) through the real rule engine: paid only if it
 * runs, a refused command uses no cooldown and says its line, and a run by hand is free. And the simple form
 * reads the price back from the command's rule.
 */
import { commandPriceShortLine } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActivity } from "../activity/index.js";
import { COMMAND_REPLY_ACTION, commandRuleParts, parseCommand, readCommand } from "../commands/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea, type Rule, type RuleInput } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { gamesArea, pointsBetsArea, pointsResetArea, viewerPointsArea } from "./area.js";
import { createGames } from "./games.js";
import { createPoints } from "./points.js";
import { createPointsTakeAction, runPlays, type PriceRefunds } from "./price.js";

const NO_SHARED = { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 };
const price = { on: true, amount: 100, currency: "coins", short: commandPriceShortLine("hype") };

describe("the simple form", () => {
  it("reads a price back from the command's rule, on or switched off", () => {
    for (const p of [price, { ...price, on: false }, null]) {
      const command = parseCommand({ id: "c1", name: "hype", reply: "Hype!", cooldownSeconds: 30, userCooldownSeconds: 0, price: p });
      const rule = { id: "c1", ...commandRuleParts(command, NO_SHARED), meta: { tags: [], createdAt: 0, updatedAt: 0 } } as unknown as Rule;
      const read = readCommand(rule, NO_SHARED);
      expect(read.editable).toBe(true);
      expect(read.command.price).toEqual(p);
      // The price check is the last: nothing else is stopped by it.
      expect(rule.conditions.at(-1)?.kind === "points").toBe(p?.on === true);
    }
  });
});

/** `signedIn`: the Twitch channel signed in, which a test may change. */
async function setup(refunds?: Omit<PriceRefunds, "refund">, signedIn = { id: "1001" }) {
  const time = createFakeTime();
  const fs = createMemoryFileSystem();
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [rulesArea, viewerPointsArea, pointsResetArea, gamesArea, pointsBetsArea],
    fs,
  });
  await settings.open();
  const said: string[] = [];
  const activity = createActivity({ dataRoot: "/d", fs, clock: time.clock, logger: silentLogger, setTimer: () => () => undefined });
  const points = createPoints({
    settings,
    logger: silentLogger,
    clock: time.clock,
    channel: () => signedIn.id,
    streamer: () => null,
    stream: () => 1,
    chatters: () => Promise.resolve({ ok: true as const, chatters: [] }),
    say: (text) => {
      said.push(text);
      return Promise.resolve();
    },
    money: () => "GBP",
    activity,
    imported: () => null,
    setTimer: (fn, ms) => time.schedule(fn, ms),
  });
  const watchers = new Set<() => void>();
  const games = createGames({
    settings,
    points,
    bus: { publish: () => ({ ok: false, error: "not in this test" }) },
    logger: silentLogger,
    clock: time.clock,
    stream: () => 1,
    say: () => Promise.resolve(),
    bigHeistOnlyFor: () => 5000,
    heistResultSeconds: () => null,
    flush: () => points.flush(),
    watchChannel: (listener) => (watchers.add(listener), () => void watchers.delete(listener)),
    setTimer: (fn, ms) => time.schedule(fn, ms),
  });
  await games.start();
  const signIn = async (id: string): Promise<void> => {
    signedIn.id = id;
    for (const listener of [...watchers]) listener();
    await time.settle();
  };
  const store = createRuleStore({ settings, clock: time.clock, logger: silentLogger, newId: () => "c1" });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const actions = createActionRegistry();
  const replies: string[] = [];
  actions.register<{ text: string }>({
    name: COMMAND_REPLY_ACTION,
    label: "Reply",
    parse: (p) => ({ text: String(p.text) }),
    run: (p) => void replies.push(p.text),
  });
  actions.register(createPointsTakeAction(points, refunds && { ...refunds, refund: (paid) => games.refundPrice(paid) }));
  const engine = createEngine({
    bus,
    rules: store,
    actions,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
    points: { balance: (u, c) => points.balance(u, c), short: (p, e) => points.short(p, e) },
  });
  engine.start();
  const command = parseCommand({ id: "c1", name: "hype", reply: "Hype!", cooldownSeconds: 30, userCooldownSeconds: 0, price });
  await store.add({ id: "c1", ...commandRuleParts(command, NO_SHARED) } as RuleInput);
  const use = (name: string) =>
    bus.publish({
      type: "chat.command",
      source: "twitch",
      payload: { messageId: `m-${name}`, user: { id: `id-${name}`, login: name, displayName: name, roles: [] }, command: "hype", args: [], argsText: "" },
    });
  return { time, settings, points, engine, use, replies, said, signIn };
}

describe("paying for a command", () => {
  it("takes the price only when it runs; refused, it says so and uses no cooldown; by hand it is free", async () => {
    const { time, points, engine, use, replies, said } = await setup();

    use("alex");
    await time.advance(0);
    expect(replies).toEqual([]);
    expect(said).toEqual(["alex, !hype costs 100 Coins. You have 0."]);

    points.give({ id: "id-bea", login: "bea", name: "bea" }, "coins", 250);
    use("bea"); // the refusal above started no cooldown
    await time.advance(0);
    expect(replies).toEqual(["Hype!"]);
    expect(points.balance("id-bea", "coins")).toBe(150);

    // A deck button: the streamer's, free.
    const byHand = engine.runRule(
      "c1",
      { id: "x", type: "manual.fired", timestamp: 0, source: "showsteward", payload: { ruleId: "c1", from: "deck" } },
      { now: true },
    );
    expect(byHand.fired).toBe(true);
    await time.advance(0);
    expect(replies).toEqual(["Hype!", "Hype!"]);
    expect(points.balance("id-bea", "coins")).toBe(150);

    // With viewer points off, it is free.
    await points.save({ on: false });
    await time.advance(31_000);
    use("alex");
    await time.advance(0);
    expect(replies).toHaveLength(3);
    engine.stop();
  });

  it("gives the price back when nothing it played was seen, and says so (PTS5-4: a refused play still took the points)", async () => {
    const notes: unknown[] = [];
    let plays: "shown" | "dropped" = "dropped";
    const { time, points, engine, use } = await setup({ plays: () => Promise.resolve(plays), refunded: (note) => void notes.push(note) });
    points.give({ id: "id-bea", login: "bea", name: "bea" }, "coins", 250);
    use("bea");
    await time.advance(0);
    expect(points.balance("id-bea", "coins")).toBe(250);
    expect(notes).toEqual([{ who: { id: "id-bea", login: "bea", name: "bea" }, amount: 100, currency: "coins", command: "!hype", when: "now" }]);
    plays = "shown";
    await time.advance(31_000);
    use("bea");
    await time.advance(0);
    expect(points.balance("id-bea", "coins")).toBe(150);
    expect(notes).toHaveLength(1);
    engine.stop();
  });

  it("gives the price back to the channel it was paid on, when another has signed in before the run is over", async () => {
    // The bug this catches: the refund went into the balances of whichever channel was signed in by then.
    const notes: { when: string }[] = [];
    let over: (plays: "dropped") => void = () => undefined;
    const { time, settings, points, engine, use, signIn } = await setup({
      plays: () => new Promise((resolve) => (over = resolve)),
      refunded: (note) => void notes.push(note),
    });
    points.give({ id: "id-bea", login: "bea", name: "bea" }, "coins", 250);
    use("bea");
    await time.advance(0);
    expect(points.balance("id-bea", "coins")).toBe(150);
    await signIn("2002");
    over("dropped");
    await time.settle();
    expect(points.balance("id-bea", "coins")).toBe(0);
    expect(notes.map((n) => n.when)).toEqual(["later"]);
    expect(settings.get(pointsBetsArea).bets).toMatchObject([{ game: "price", userId: "id-bea", amount: 100, channel: "1001" }]);
    await signIn("1001");
    await signIn("1001");
    expect(points.balance("id-bea", "coins")).toBe(250);
    expect(settings.get(pointsBetsArea).bets).toEqual([]);
    engine.stop();
  });

  it("counts a run as seen when one play had its turn, and as dropped when none did or Panic stopped it first", () => {
    expect(runPlays(["dropped", null, "played", null], "completed")).toBe("shown");
    expect(runPlays(["bundled", null, null, null], "completed")).toBe("shown");
    expect(runPlays(["dropped", "timed-out", "not-shown", null], "completed-with-failures")).toBe("dropped");
    expect(runPlays([null, null, null, null], "cancelled")).toBe("dropped");
    // A command with nothing on stream (a reply sent straight away) is not refunded.
    expect(runPlays([null, null, null, null], "completed")).toBe("none");
  });
});
