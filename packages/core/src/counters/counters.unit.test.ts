/**
 * Counters with fakes: an in-memory settings store, the real engine and rule store for the
 * moderator-only command, and startRun for the actions on their own.
 */
import { eventCatalogue, type PlayerState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, parseActionNode, rulesArea, startRun } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createRehearsal } from "../rehearsal/index.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { COUNTER_ACTIONS } from "./actions.js";
import { createCounters, CountersError } from "./counters.js";
import { COUNTER_LIMITS, countersArea, parseCounter, parseCountersSettings } from "./definitions.js";
import { counterVariables, withCounterValues } from "./overlay.js";

async function setup(fs: SettingsFileSystem = createMemoryFileSystem()) {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [countersArea, rulesArea], fs });
  await settings.open();
  const counters = createCounters({ settings, logger: silentLogger, clock: time.clock });
  return { fs, time, settings, counters };
}

const event: StreamEvent = { id: "e1", type: "manual.fired", timestamp: 0, source: "test", payload: {} };

describe("counter settings", () => {
  it("fill in defaults and refuse bad counters with plain errors", () => {
    expect(parseCountersSettings({ counters: [{ id: "deaths", name: " Deaths " }] }).counters).toEqual([
      {
        id: "deaths",
        name: "Deaths",
        label: "Deaths",
        value: 0,
        step: 1,
        min: 0,
        startAt: null,
        // Decision 36's defaults: the command from the name, mods change it, everyone asks, a 5-second wait.
        chat: { enabled: true, command: "deaths", changeBy: "moderators", askBy: "everyone", reply: "Deaths so far: {count}", waitSeconds: 5 },
        last: null,
        inCompact: true,
      },
    ]);
    // A saved value below the counter's lowest value is brought up to it.
    expect(parseCountersSettings({ counters: [{ id: "lives", name: "Lives", value: -4, min: 1 }] }).counters[0]?.value).toBe(1);

    const error = (counters: unknown[]) => {
      try {
        parseCountersSettings({ counters });
        return "";
      } catch (err) {
        return (err as Error).message;
      }
    };
    expect(error([{ id: "Deaths!", name: "Deaths" }])).toBe(
      'Counter "Deaths": the counter has no valid id. An id is a lower-case letter followed by up to 23 lower-case letters, digits or _.',
    );
    expect(error([{ id: "deaths", name: "" }])).toBe("Counter 1: the name cannot be empty.");
    expect(error([{ id: "deaths", name: "Deaths", step: 0 }])).toBe(`Counter "Deaths": the step must be a whole number from 1 to ${COUNTER_LIMITS.maxStep}.`);
    expect(error([{ id: "deaths", name: "Deaths", value: 1.5 }])).toMatch(/the value must be a whole number/);
    expect(error([{ id: "deaths", name: "Deaths", label: "x".repeat(41) }])).toMatch(/at most 40 characters/);
    expect(error([{ id: "deaths", name: "Deaths", chat: { reply: "/ban {user}" } }])).toMatch(/cannot start with \/ or \./);
    expect(error([{ id: "deaths", name: "Deaths", chat: { reply: "{game} deaths" } }])).toBe(
      'Counter "Deaths": the reply uses {game}, which ShowSteward cannot fill in here. You can use {count}, {user} and {label}. Write {{ or }} for a brace.',
    );
    expect(error([{ id: "deaths", name: "Deaths", chat: { changeBy: "admins" } }])).toMatch(/who can change it must be one of everyone/);
    // D-27 "Show in compact mode" (D-03) is on or off, and on when a saved counter has none.
    expect(error([{ id: "deaths", name: "Deaths", inCompact: "yes" }])).toBe('Counter "Deaths": show in compact mode must be on or off (true or false).');
    expect(parseCountersSettings({ counters: [{ id: "deaths", name: "Deaths", inCompact: false }] }).counters[0]?.inCompact).toBe(false);
    expect(
      error([
        { id: "a", name: "Deaths" },
        { id: "b", name: "Wins", chat: { command: "!Deaths" } },
      ]),
    ).toBe('Counter "Wins": another counter already uses !deaths. Each counter needs its own command.');
    expect(
      error([
        { id: "a", name: "Deaths" },
        { id: "b", name: "deaths" },
      ]),
    ).toBe('There are two counters called "deaths". Each counter needs its own name.');
  });
});

describe("counters", () => {
  it("add, take away and set within the limits, and make ids from names", async () => {
    const { counters } = await setup();
    const deaths = await counters.create({ name: "Deaths" });
    const attempts = await counters.create({ name: "Boss attempts!", step: 5, label: "Attempts" });
    expect([deaths.id, attempts.id]).toEqual(["deaths", "boss_attempts"]);
    await expect(counters.create({ name: "DEATHS" })).rejects.toThrow('There is already a counter called "DEATHS".');

    await counters.add("deaths");
    await counters.add("deaths", 2);
    expect(counters.get("deaths")?.value).toBe(3);
    expect((await counters.subtract("deaths", 10)).value).toBe(0); // stops at the lowest value
    expect((await counters.add("boss_attempts")).value).toBe(5); // the counter's own step
    expect((await counters.set("deaths", COUNTER_LIMITS.maxValue + 50)).value).toBe(COUNTER_LIMITS.maxValue);
    expect((await counters.reset("deaths")).value).toBe(0);
    // Reset goes to the lowest value (decision 36).
    await counters.update("deaths", { min: 2 });
    await counters.add("deaths", 5);
    expect((await counters.reset("deaths")).value).toBe(2);
    await counters.update("deaths", { min: 0 });

    // Changing the lowest value keeps the count inside it; renaming keeps the count.
    await counters.set("boss_attempts", 2);
    expect((await counters.update("boss_attempts", { min: 3 })).value).toBe(3);
    expect(await counters.rename("boss_attempts", "Attempts")).toMatchObject({ id: "boss_attempts", name: "Attempts", value: 3 });
    expect(counters.get("attempts")?.id).toBe("boss_attempts"); // by name, case ignored
    // D-27 "Show in compact mode": off and on again, the count kept.
    expect(await counters.update("boss_attempts", { inCompact: false })).toMatchObject({ inCompact: false, value: 3 });
    expect(counters.get("boss_attempts")?.inCompact).toBe(false);

    await expect(counters.add("nope")).rejects.toThrow(
      new CountersError("not-found", 'There is no counter called "nope". Check the name on the Counters screen.'),
    );
    await counters.remove("deaths");
    expect(counters.list().map((c) => c.id)).toEqual(["boss_attempts"]);
  });

  it("keep every rapid change and the last value across a restart on the same store", async () => {
    const { fs, settings, counters } = await setup();
    const seen: number[] = [];
    counters.subscribe((list) => seen.push(list[0]?.value ?? -1));
    await counters.create({ name: "Deaths" });
    // Not awaited one by one: each builds on the last, and the store coalesces the saves.
    const changes = Array.from({ length: 20 }, () => counters.add("deaths"));
    await counters.stop();
    await Promise.all(changes);
    expect(seen.slice(-1)).toEqual([20]);
    await settings.flush();

    const again = await setup(fs);
    expect(again.counters.get("Deaths")).toMatchObject({ id: "deaths", value: 20 });
    expect(again.counters.health()).toEqual({ state: "ok", reason: "1 counter." });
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

  it("change a counter named by id or by name, with amounts from templates", async () => {
    const { counters, registry, run } = await withActions();
    expect(registry.list().map((a) => [a.name, a.outsideEffects])).toEqual([
      [COUNTER_ACTIONS.add, false],
      [COUNTER_ACTIONS.subtract, false],
      [COUNTER_ACTIONS.set, false],
      [COUNTER_ACTIONS.reset, false],
    ]);
    expect(await run(COUNTER_ACTIONS.add, { counter: "deaths" })).toEqual([]);
    expect(await run(COUNTER_ACTIONS.add, { counter: "DEATHS", amount: 3 })).toEqual([]);
    expect(await run(COUNTER_ACTIONS.subtract, { counter: "Deaths", amount: "{1}" }, { variables: { "1": "2" } })).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(6);
    expect(await run(COUNTER_ACTIONS.set, { counter: "deaths", value: "{1}" }, { variables: { "1": "12" } })).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(12);

    // A test run changes nothing.
    expect(await run(COUNTER_ACTIONS.reset, { counter: "deaths" }, { test: true })).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(12);
    expect(await run(COUNTER_ACTIONS.reset, { counter: "deaths" })).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(0);
  });

  it("fail with plain reasons for an unknown counter or bad settings", async () => {
    const { counters, registry, run } = await withActions();
    expect(await run(COUNTER_ACTIONS.add, { counter: "lives" })).toEqual(['There is no counter called "lives". Check the name on the Counters screen.']);
    expect(await run(COUNTER_ACTIONS.set, { counter: "deaths", value: "{1}" }, { variables: { "1": "lots" } })).toEqual([
      'The value came out as "lots", which is not a whole number.',
    ]);
    expect(registry.check(parseActionNode({ type: "action", action: COUNTER_ACTIONS.add, params: { amount: 1 } }))[0]?.reason).toBe(
      "Its settings are not valid: counter must be the id or name of a counter (1 to 40 characters)",
    );
    expect(registry.check(parseActionNode({ type: "action", action: COUNTER_ACTIONS.add, params: { counter: "deaths", amount: 0 } }))[0]?.reason).toBe(
      "Its settings are not valid: amount must be a whole number from 1 to 1000000",
    );
    expect(registry.check(parseActionNode({ type: "action", action: COUNTER_ACTIONS.set, params: { counter: "deaths" } }))[0]?.reason).toMatch(
      /value is needed/,
    );
    expect(counters.get("deaths")?.value).toBe(4);
  });

  it("run from a chat command only moderators and the broadcaster may use", async () => {
    const { time, settings, counters, registry } = await withActions();
    const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
    const rules = createRuleStore({ settings, clock: time.clock, logger: silentLogger });
    await rules.add({
      name: "!death",
      kind: "command",
      triggers: [{ event: "chat.command", command: { name: "death", aliases: [] } }],
      conditions: [{ kind: "role", anyOf: ["moderator", "broadcaster"], minTier: null, ifFollowerUnknown: "deny" }],
      actions: { type: "action", action: COUNTER_ACTIONS.add, params: { counter: "Deaths" } },
    });
    const engine = createEngine({ bus, rules, actions: registry, clock: time.clock, schedule: time.schedule, logger: silentLogger });
    engine.start();
    const say = (name: string, roles: string[]) =>
      bus.publish({
        type: "chat.message",
        source: "twitch",
        payload: { messageId: `m-${name}`, user: { id: `id-${name}`, login: name, displayName: name, roles }, text: "!death", fromShowSteward: false },
      });

    say("viewer", []);
    say("vip", ["vip"]);
    await time.advance(0);
    expect(counters.get("deaths")?.value).toBe(4);
    say("mod", ["moderator"]);
    say("host", ["broadcaster"]);
    await time.advance(0);
    expect(counters.get("deaths")?.value).toBe(6);
    engine.stop();
  });
});

describe("counters during a rehearsal (D-47, REH4-3)", () => {
  it("show a pretend change while it runs without saving it, save real changes, and drop the pretend ones when it ends", async () => {
    const time = createFakeTime();
    const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [countersArea], fs: createMemoryFileSystem() });
    await settings.open();
    const rehearsal = createRehearsal();
    const counters = createCounters({ settings, logger: silentLogger, clock: time.clock, rehearsal });
    await counters.create({ name: "Deaths", value: 4 });
    const registry = createActionRegistry();
    counters.registerActions(registry);
    const saved = () => settings.get(countersArea).counters.find((c) => c.id === "deaths")?.value;
    const runAdd = async (rehearsalRun: boolean) => {
      const handle = startRun(
        { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: `run-${String(rehearsalRun)}`,
          tree: parseActionNode({ type: "action", action: COUNTER_ACTIONS.add, params: { counter: "deaths", amount: 10 } }),
          event,
          rule: { id: "r1", name: "Deaths", kind: "custom" },
          test: false,
          ...(rehearsalRun ? { rehearsal: true } : {}),
          variables: {},
        },
      );
      await time.advance(0);
      return (await handle.done).failures;
    };
    const shown: number[] = [];
    counters.subscribe((list) => void shown.push(list.find((c) => c.id === "deaths")!.value));

    // Not rehearsing: a pretend change does nothing.
    await counters.add("deaths", 1, { pretend: true });
    expect(counters.get("deaths")?.value).toBe(4);

    rehearsal.set(true);
    expect(await runAdd(true)).toEqual([]);
    expect(counters.get("deaths")?.value).toBe(14);
    expect(saved()).toBe(4);
    // The streamer's own press meanwhile is real: saved, and shown on top of the pretend change.
    await counters.add("deaths", 1);
    expect(saved()).toBe(5);
    expect(counters.get("deaths")?.value).toBe(15);
    // A real rule's run during the rehearsal is real too.
    expect(await runAdd(false)).toEqual([]);
    expect(saved()).toBe(15);
    expect(counters.get("deaths")?.value).toBe(25);

    rehearsal.set(false);
    expect(counters.get("deaths")?.value).toBe(15);
    expect(shown.at(-1)).toBe(15);
    await counters.stop();
  });
});

describe("counters on the overlay", () => {
  it("fill counter widgets with the label and value, and leave a widget whose counter is gone empty", () => {
    const state: PlayerState = {
      layout: {
        canvas: { width: 1920, height: 1080 },
        widgets: [
          { id: "d", type: "counter", x: 0, y: 0, width: 400, height: 160, layer: 1, visible: true, props: { counter: "deaths", value: 999 } },
          { id: "g", type: "counter", x: 0, y: 200, width: 400, height: 160, layer: 1, visible: true, props: { counter: "gone", label: "Old", value: 3 } },
          { id: "chat", type: "chat", x: 0, y: 400, width: 400, height: 400, layer: 1, visible: true, props: {} },
        ],
      },
    };
    const list = [parseCounter({ id: "deaths", name: "Deaths", value: 7 })];
    const out = withCounterValues(state, list);
    expect(out.layout.widgets.map(({ props, live }) => [props, live])).toEqual([
      [{ counter: "deaths" }, { label: "Deaths", value: 7 }],
      [{ counter: "gone" }, undefined],
      [{}, undefined],
    ]);
    expect(out.layout.widgets[2]).toBe(state.layout.widgets[2]);
    expect(state.layout.widgets[0]?.props).toEqual({ counter: "deaths", value: 999 }); // the saved state is not changed
    expect(counterVariables(list)).toEqual({ counter_deaths: "7" });
  });
});
