/**
 * Counters with fakes: an in-memory settings store, the real engine and rule store for the
 * moderator-only command, and startRun for the actions on their own.
 */
import { type PlayerState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, parseActionNode, rulesArea, startRun } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { COUNTER_ACTIONS } from "./actions.js";
import { createCounters } from "./counters.js";
import { COUNTER_LIMITS, countersArea, parseCounter, parseCountersSettings } from "./definitions.js";
import { withCounterValues } from "./overlay.js";

async function setup() {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [countersArea, rulesArea], fs: createMemoryFileSystem() });
  await settings.open();
  const counters = createCounters({ settings, logger: silentLogger, clock: time.clock });
  return { time, settings, counters };
}

const event: StreamEvent = { id: "e1", type: "manual.fired", timestamp: 0, source: "test", payload: {} };

describe("counter settings", () => {
  it("fill in what a saved counter lacks, and refuse bad counters", () => {
    expect(parseCountersSettings({ counters: [{ id: "deaths", name: " Deaths " }] }).counters).toEqual([
      {
        id: "deaths",
        name: "Deaths",
        label: "Deaths",
        value: 0,
        step: 1,
        min: 0,
        startAt: null,
        chat: { enabled: true, command: "deaths", changeBy: "moderators", askBy: "everyone", reply: "Deaths so far: {count}", waitSeconds: 5 },
        last: null,
        inCompact: true,
      },
    ]);
    // A saved value below the counter's lowest value is brought up to it.
    expect(parseCountersSettings({ counters: [{ id: "lives", name: "Lives", value: -4, min: 1 }] }).counters[0]?.value).toBe(1);

    const bad = (...counters: unknown[]) => expect(() => parseCountersSettings({ counters }), JSON.stringify(counters)).toThrow();
    for (const more of [
      { id: "Deaths!" },
      { name: "" },
      { step: 0 },
      { value: 1.5 },
      { label: "x".repeat(41) },
      { chat: { reply: "/ban {user}" } },
      { chat: { reply: "{game} deaths" } },
      { chat: { changeBy: "admins" } },
      { inCompact: "yes" },
    ])
      bad({ id: "deaths", name: "Deaths", ...more });
    bad({ id: "a", name: "Deaths" }, { id: "b", name: "Wins", chat: { command: "!Deaths" } });
    bad({ id: "a", name: "Deaths" }, { id: "b", name: "deaths" });
  });
});

describe("counters", () => {
  it("make ids from names, which a new name leaves alone, and stop at the highest number", async () => {
    const { counters } = await setup();
    expect((await counters.create({ name: "Boss attempts!" })).id).toBe("boss_attempts");
    expect((await counters.set("boss_attempts", COUNTER_LIMITS.maxValue + 50)).value).toBe(COUNTER_LIMITS.maxValue);
    expect(await counters.rename("boss_attempts", "Attempts")).toMatchObject({ id: "boss_attempts", name: "Attempts", value: COUNTER_LIMITS.maxValue });
    expect(counters.get("attempts")?.id).toBe("boss_attempts"); // by name, case ignored
    expect(counters.health()).toEqual({ state: "ok", reason: "1 counter." });
  });

  it("leave a pretend change that comes after the rehearsal alone", async () => {
    const { counters } = await setup();
    await counters.create({ name: "Deaths", value: 4 });
    await counters.add("deaths", 1, { pretend: true });
    expect(counters.get("deaths")?.value).toBe(4);
  });
});

describe("counter actions", () => {
  async function withActions() {
    const h = await setup();
    const registry = createActionRegistry();
    h.counters.registerActions(registry);
    await h.counters.create({ name: "Deaths", value: 4 });
    const run = async (action: string, params: Record<string, unknown>, options: { test?: boolean; variables?: Record<string, string> } = {}) => {
      const handle = startRun(
        { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: "run-1",
          tree: parseActionNode({ type: "action", action, params }),
          event,
          rule: { id: "r1", name: "Deaths", kind: "custom" },
          test: options.test === true,
          variables: options.variables ?? {},
        },
      );
      await h.time.advance(0);
      const report = await handle.done;
      return report.failures.map((f) => f.reason);
    };
    return { ...h, registry, run };
  }

  it("take their amounts from what a viewer typed", async () => {
    const { counters, run } = await withActions();
    expect(await run(COUNTER_ACTIONS.subtract, { counter: "DEATHS", amount: "{1}" }, { variables: { "1": "2" } })).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(2);
    expect(await run(COUNTER_ACTIONS.set, { counter: "deaths", value: "{1}" }, { variables: { "1": "12" } })).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(12);
  });

  it("change nothing when a rule is only tested, so a reset keeps the count", async () => {
    const { counters, run } = await withActions();
    expect(await run(COUNTER_ACTIONS.reset, { counter: "deaths" }, { test: true })).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(4);
  });

  it("say why they can't: a counter that isn't there, or words that are no number", async () => {
    const { counters, run } = await withActions();
    expect(await run(COUNTER_ACTIONS.add, { counter: "lives" })).toEqual(['There is no counter called "lives". Check the name on the Counters screen.']);
    expect(await run(COUNTER_ACTIONS.set, { counter: "deaths", value: "{1}" }, { variables: { "1": "lots" } })).toEqual([
      'The value came out as "lots", which is not a whole number.',
    ]);
    expect(counters.get("deaths")?.value).toBe(4);
  });
});

describe("counters on the overlay", () => {
  it("leave a widget whose counter is gone empty", () => {
    const widget = { type: "counter", x: 0, width: 400, height: 160, layer: 1, visible: true } as const;
    const state: PlayerState = {
      layout: {
        canvas: { width: 1920, height: 1080 },
        widgets: [
          { ...widget, id: "d", y: 0, props: { counter: "deaths", value: 999 } },
          { ...widget, id: "g", y: 200, props: { counter: "gone", label: "Old", value: 3 } },
        ],
      },
    };
    const out = withCounterValues(state, [parseCounter({ id: "deaths", name: "Deaths", value: 7 })]);
    expect(out.layout.widgets.map(({ props, live }) => [props, live])).toEqual([
      [{ counter: "deaths" }, { label: "Deaths", value: 7 }],
      [{ counter: "gone" }, undefined],
    ]);
  });
});
