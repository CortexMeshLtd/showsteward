import type { StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createActionRegistry, pickWeighted, startRun, type ActionDefinition, type RunRequest } from "./actions.js";
import { eventVariables } from "./events.js";
import { createFakeTime, seededRandom } from "./fake-time.js";
import { parseActionNode } from "./rules.js";
import { renderTemplate } from "./template.js";

const resub: StreamEvent = {
  id: "ev-1",
  type: "twitch.resub",
  timestamp: 0,
  source: "twitch",
  payload: { user: { id: "1", login: "sam", displayName: "Sam" }, tier: 1, months: 7, streakMonths: null, message: "hi" },
};

interface ProbeParams {
  name: string;
  ms: number;
  fail: boolean;
}

function setup(seed = 1) {
  const time = createFakeTime(0);
  const timeline: string[] = [];
  const seen: { test: boolean; text: string }[] = [];
  const aborted: string[] = [];
  const registry = createActionRegistry();
  const probe: ActionDefinition<ProbeParams> = {
    name: "test.probe",
    label: "Probe",
    parse(p) {
      if (typeof p.name !== "string") throw new Error("name must be text");
      return { name: p.name, ms: typeof p.ms === "number" ? p.ms : 0, fail: p.fail === true };
    },
    async run(p, ctx) {
      timeline.push(`${p.name} start ${time.now()}`);
      ctx.signal.addEventListener("abort", () => aborted.push(p.name));
      if (p.fail) throw new Error(`${p.name} broke`);
      if (await ctx.sleep(p.ms)) timeline.push(`${p.name} end ${time.now()}`);
    },
  };
  registry.register(probe);
  registry.register<{ template: string }>({
    name: "test.say",
    label: "Say",
    parse: (p) => ({ template: String(p.template) }),
    run: (p, ctx) => void seen.push({ test: ctx.test, text: ctx.render(p.template) }),
  });
  registry.register({ name: "test.stuck", label: "Never finishes", timeoutMs: 1000, parse: () => null, run: () => new Promise<void>(() => undefined) });

  function run(tree: unknown, options: Partial<RunRequest> = {}) {
    return startRun(
      { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: seededRandom(seed) },
      {
        runId: "run-1",
        tree: parseActionNode(tree),
        event: resub,
        rule: { id: "rule-1", name: "Resub alert", kind: "alert" },
        test: false,
        variables: eventVariables(resub),
        ...options,
      },
    );
  }
  return { time, timeline, seen, aborted, registry, run };
}

const probe = (name: string, ms = 0, more: Record<string, unknown> = {}) => ({ type: "action", action: "test.probe", params: { name, ms, ...more } });
const seq = (...steps: unknown[]) => ({ type: "sequence", steps });

describe("actions: timing", () => {
  it("runs sequences in order and parallels together, with waits on the schedule", async () => {
    const { time, timeline, run } = setup();
    const handle = run(
      seq(
        probe("A", 100),
        { type: "wait", ms: 50 },
        { type: "parallel", branches: [probe("B", 200), seq({ type: "wait", ms: 50 }, probe("C", 100))] },
        probe("D"),
      ),
    );
    await time.advance(1000);
    expect(timeline).toEqual(["A start 0", "A end 100", "B start 150", "C start 200", "C end 300", "B end 350", "D start 350", "D end 350"]);
    await expect(handle.done).resolves.toMatchObject({ status: "completed", failures: [], actionsRun: 4, startedAt: 0, endedAt: 350 });
  });
});

describe("actions: failures do not jam the rest", () => {
  it("reports a throwing, missing, misconfigured or stuck action and carries on", async () => {
    const { time, timeline, run } = setup();
    const handle = run(
      seq(
        probe("A", 0, { fail: true }),
        { type: "action", action: "obs.scene", params: {} },
        { type: "action", action: "test.probe", params: {} },
        { type: "parallel", branches: [{ type: "action", action: "test.stuck", params: {} }, probe("B", 10)] },
        probe("C"),
      ),
    );
    await time.advance(5000);
    expect(timeline).toEqual(["A start 0", "B start 0", "B end 10", "C start 1000", "C end 1000"]);
    const report = await handle.done;
    expect(report.status).toBe("completed-with-failures");
    expect(report.failures).toEqual([
      { path: "actions.steps[0]", action: "test.probe", reason: "A broke" },
      { path: "actions.steps[1]", action: "obs.scene", reason: 'No action called "obs.scene" is installed in this copy of ShowSteward.' },
      { path: "actions.steps[2]", action: "test.probe", reason: "Its settings are not valid: name must be text" },
      {
        path: "actions.steps[3].branches[0]",
        action: "test.stuck",
        reason: "It took longer than 1 second, so ShowSteward stopped waiting for it.",
        unsure: true,
      },
    ]);
  });

  it("stops a sequence at the first failure only when asked", async () => {
    const { time, timeline, run } = setup();
    const handle = run({ type: "sequence", stopOnError: true, steps: [probe("A", 0, { fail: true }), probe("B")] });
    await time.advance(10);
    expect(timeline).toEqual(["A start 0"]);
    expect((await handle.done).failures).toHaveLength(1);
  });
});

describe("actions: each failure belongs to its own step", () => {
  it("marks only the step that failed, and a sequence that stops on an error is not stopped by one beside it", async () => {
    const { time, timeline, run } = setup();
    const careful = { type: "sequence", stopOnError: true, steps: [probe("A", 50), probe("B", 50)] };
    const handle = run({ type: "parallel", branches: [careful, seq({ type: "wait", ms: 10 }, probe("X", 0, { fail: true }))] });
    await time.advance(1000);
    expect(timeline).toContain("B end 100");
    const { steps } = await handle.done;
    expect(steps.filter((s) => s.type === "action").map((s) => [s.path, s.status])).toEqual([
      ["actions.branches[0].steps[0]", "done"],
      ["actions.branches[1].steps[1]", "failed"],
      ["actions.branches[0].steps[1]", "done"],
    ]);
  });
});

describe("actions: cancellation", () => {
  it("ends waits at once, tells running actions, starts nothing more and leaves no timers", async () => {
    const { time, timeline, aborted, run } = setup();
    const handle = run(seq({ type: "parallel", branches: [probe("A", 1000), seq({ type: "wait", ms: 500 }, probe("B"))] }, probe("C")));
    await time.advance(300);
    handle.cancel();
    await time.settle();
    const report = await handle.done;
    expect(report).toMatchObject({ status: "cancelled", endedAt: 300 });
    expect(timeline).toEqual(["A start 0"]);
    expect(aborted).toEqual(["A"]);
    expect(time.pending()).toBe(0);
  });
});

describe("actions: random, variables and the test flag", () => {
  it("picks by weight, never picks a zero weight, and repeats exactly with the same seed", async () => {
    const random = seededRandom(42);
    const counts = { a: 0, b: 0, never: 0 };
    const choices = [
      { weight: 3, key: "a" as const },
      { weight: 1, key: "b" as const },
      { weight: 0, key: "never" as const },
    ];
    for (let i = 0; i < 4000; i++) counts[pickWeighted(choices, random())?.key ?? "never"]++;
    expect(counts.never).toBe(0);
    expect(counts.a / 4000).toBeCloseTo(0.75, 1);

    const tree = { type: "random", choices: ["x", "y", "z"].map((name) => ({ weight: 1, action: probe(name) })) };
    const picks = async (seed: number): Promise<string[]> => {
      const out: string[] = [];
      for (let i = 0; i < 5; i++) {
        const s = setup(seed + i);
        s.run(tree);
        await s.time.advance(1);
        out.push(...s.timeline.filter((l) => l.includes("start")));
      }
      return out;
    };
    expect(await picks(9)).toEqual(await picks(9));
  });

  it("fills templates from the event and earlier steps, safely, and tells actions about test runs", async () => {
    const { time, seen, run } = setup();
    const tree = seq(
      { type: "set", name: "greeting", template: "{user} just subscribed for {months} months" },
      { type: "action", action: "test.say", params: { template: "{greeting}! {nope} {{literal}}" } },
    );
    run(tree, { variables: { ...eventVariables(resub), user: "{months}\nEvil" }, test: true });
    await time.advance(1);
    expect(seen).toEqual([{ test: true, text: "{months} Evil just subscribed for 7 months! {nope} {literal}" }]);
    expect(renderTemplate("{constructor}{toString}", {})).toBe("{constructor}{toString}");
    expect(renderTemplate("{user} gave {amount}", { user: "Jo\u202E", amount: "£10.00" })).toBe("Jo gave £10.00");
    // A Hype Train's "Level {level}".
    expect(eventVariables({ ...resub, type: "twitch.hype_train.level_up", payload: { level: 3 } }).level).toBe("3");
    // Decision record 60's big wins: numbers as viewers read them, the currency's name, not a money code.
    const user = { id: "9006", login: "kettle_kat", displayName: "Kettle_Kat" };
    expect(eventVariables({ ...resub, type: "points.slots_jackpot", payload: { user, won: 12000, bet: 1500, currency: "Coins" } })).toMatchObject({
      user: "Kettle_Kat",
      won: "12,000",
      bet: "1,500",
      currency: "Coins",
    });
    expect(
      eventVariables({
        ...resub,
        type: "points.big_heist",
        payload: { user, won: 6400, currency: "Gems", crew: 3, winners: "alexplays, mossy_owl and Rookwood" },
      }),
    ).toMatchObject({ won: "6,400", currency: "Gems", crew: "3", winners: "alexplays, mossy_owl and Rookwood" });
    // Decision 68: a giveaway's {giveaway}, {prize} and the winner's {place}.
    const giveaway = { id: "gv-key123", name: "Elden Ring key", prize: "Elden Ring key (Steam)" };
    expect(eventVariables({ ...resub, type: "giveaway.drawn", payload: { giveaway, user, place: 2, inDraw: 209 } })).toMatchObject({
      user: "Kettle_Kat",
      giveaway: "Elden Ring key",
      prize: "Elden Ring key (Steam)",
      place: "2",
    });
    expect(eventVariables({ ...resub, type: "giveaway.closed", payload: { giveaway, count: 214 } })).toMatchObject({
      giveaway: "Elden Ring key",
      count: "214",
    });
    // Decision record 65: a gift to chat's {count} and {item}, and a gift draw's {duration} and {winners}.
    const gift = { provider: "fourthwall", donorName: "Dee", amount: { value: 25, currency: "GBP" }, message: "", count: 5, item: "Hoodie" };
    expect(eventVariables({ ...resub, type: "donation.chat_gift", payload: gift })).toMatchObject({
      user: "Dee",
      count: "5",
      item: "Hoodie",
      service: "Fourthwall",
      amount: "£25.00",
    });
    expect(
      eventVariables({ ...resub, type: "supporter.gift_draw_started", payload: { provider: "fourthwall", item: "Hoodie", count: 5, durationSeconds: 120 } }),
    ).toMatchObject({ item: "Hoodie", count: "5", duration: "2 minutes", service: "Fourthwall" });
    expect(
      eventVariables({
        ...resub,
        type: "supporter.gift_draw_ended",
        payload: { provider: "fourthwall", item: "Hoodie", count: 2, winners: ["Ann", "Bo"], winnersText: "Ann and Bo" },
      }),
    ).toMatchObject({ winners: "Ann and Bo", count: "2" });
  });
});

describe("actions: registry", () => {
  it("refuses duplicate or malformed names, and lists problems in a tree for the editor", () => {
    const { registry } = setup();
    const note: ActionDefinition<null> = {
      name: "test.note",
      label: "Note",
      parse: () => {
        throw new Error("message must be text");
      },
      run: () => undefined,
    };
    registry.register(note);
    expect(() => registry.register({ ...note })).toThrow('An action called "test.note" is already registered.');
    expect(() => registry.register({ ...note, name: "Bad Name" })).toThrow();
    const problems = registry.check(
      parseActionNode(seq(probe("ok"), { type: "action", action: "music.play", params: {} }, { type: "action", action: "test.note", params: {} })),
    );
    expect(problems).toEqual([
      { path: "actions.steps[1]", action: "music.play", reason: 'No action called "music.play" is installed in this copy of ShowSteward.' },
      { path: "actions.steps[2]", action: "test.note", reason: "Its settings are not valid: message must be text" },
    ]);
  });
});
