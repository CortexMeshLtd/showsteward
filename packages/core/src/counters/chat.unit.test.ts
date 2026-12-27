/**
 * A counter's own chat command and "Start each stream at" (decision 36), with the real bus and an
 * in-memory settings store; and who a rule's change is recorded as.
 */
import { eventCatalogue, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEventBus, parseActionNode, startRun } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { COUNTER_ACTIONS, createCounterShowAction } from "./actions.js";
import { readCounterRequest, startCounterChat } from "./chat.js";
import { createCounters } from "./counters.js";
import { countersArea } from "./definitions.js";

async function setup(follows?: boolean) {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [countersArea], fs: createMemoryFileSystem() });
  await settings.open();
  const counters = createCounters({ settings, logger: silentLogger, clock: time.clock });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const replies: { text: string; replyTo: string | null }[] = [];
  const asked: string[] = [];
  const stop = startCounterChat({
    counters,
    bus,
    reply: (text, replyTo) => {
      replies.push({ text, replyTo });
      return Promise.resolve();
    },
    followerCheck: (id) => {
      asked.push(id);
      return Promise.resolve(follows);
    },
    clock: time.clock,
    logger: silentLogger,
  });
  let n = 0;
  const type = async (who: string, roles: string[], argsText: string, options: { test?: boolean; command?: string } = {}) => {
    n += 1;
    const result = bus.publish(
      {
        type: "chat.command",
        source: "twitch",
        payload: {
          messageId: `m${n}`,
          user: { id: `id-${who}`, login: who, displayName: who, roles },
          command: options.command ?? "deaths",
          args: argsText.split(" ").filter(Boolean),
          argsText,
        },
      },
      { test: options.test === true },
    );
    expect(result.ok).toBe(true);
    await time.settle();
  };
  return { time, counters, bus, replies, asked, stop, type };
}

describe("a counter's chat command", () => {
  it("reads the four forms, lets only those allowed change it, and replies with the count", async () => {
    const { time, counters, replies, type } = await setup();
    await counters.create({ name: "Deaths", value: 12 });

    await type("mossy_owl", [], "");
    expect(replies).toEqual([{ text: "Deaths so far: 12", replyTo: "m1" }]); // everyone can ask
    await type("tin_can_tom", [], "+"); // not a mod: ignored, no reply
    expect(counters.get("deaths")?.value).toBe(12);
    expect(replies).toHaveLength(1);

    await type("PixelWarden", ["moderator"], "+");
    expect(counters.get("deaths")).toMatchObject({ value: 13, last: { kind: "add", delta: 1, to: 13, by: "PixelWarden", via: "chat" } });
    expect(replies.at(-1)?.text).toBe("Deaths so far: 13");

    // A second mod typing + for the same death within the 5-second wait is not counted.
    await time.advance(2000);
    await type("Kettle_Kat", ["moderator"], "+");
    expect(counters.get("deaths")?.value).toBe(13);
    await time.advance(3000);
    await type("Kettle_Kat", ["moderator"], "+3");
    await time.advance(5000);
    await type("comedymonkey", ["broadcaster"], "- 2"); // the streamer always can
    await time.advance(5000);
    await type("PixelWarden", ["moderator"], "−");
    expect(counters.get("deaths")?.value).toBe(13);
    await time.advance(5000);
    await type("PixelWarden", ["moderator"], "20");
    expect(counters.get("deaths")).toMatchObject({ value: 20, last: { kind: "set", delta: 7 } });

    // Who can ask, the reply's other values, and no reply at all.
    await counters.update("deaths", { label: "", chat: { askBy: "vips", reply: "{user}: {label} {count}", changeBy: "everyone", waitSeconds: 0 } });
    replies.length = 0;
    await type("mossy_owl", [], "how many?");
    expect(replies).toEqual([]);
    await type("rookwood", ["vip"], "");
    expect(replies.at(-1)?.text).toBe("rookwood: Deaths 20");
    await counters.update("deaths", { chat: { reply: "" } });
    await type("mossy_owl", [], "+");
    expect(counters.get("deaths")?.value).toBe(21);
    expect(replies).toHaveLength(1);

    // Off, another command, or a test event: nothing happens.
    await counters.update("deaths", { chat: { reply: "{count}" } });
    await type("mossy_owl", [], "+", { test: true });
    await type("mossy_owl", [], "+", { command: "lurk" });
    await counters.update("deaths", { chat: { enabled: false } });
    await type("mossy_owl", [], "+");
    expect(counters.get("deaths")?.value).toBe(21);
  });

  it("asks Twitch about following only when it has to, and starts each stream at the chosen number", async () => {
    const yes = await setup(true);
    await yes.counters.create({ name: "Deaths", chat: { changeBy: "followers", waitSeconds: 0 } });
    await yes.type("sub", ["subscriber"], "+"); // a sub is above Followers: no need to ask
    await yes.type("fan", [], "+");
    expect(yes.asked).toEqual(["id-fan"]);
    expect(yes.counters.get("deaths")?.value).toBe(2);

    const unknown = await setup(undefined);
    await unknown.counters.create({ name: "Deaths", chat: { changeBy: "followers" } });
    await unknown.type("fan", [], "+"); // Twitch could not say: not allowed
    expect(unknown.counters.get("deaths")?.value).toBe(0);

    const { counters, bus, time, stop } = await setup();
    await counters.create({ name: "Deaths", value: 9, startAt: 0 });
    await counters.create({ name: "Wins", value: 4 });
    bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: time.clock.now().getTime() } }, { test: true });
    await time.settle();
    expect(counters.get("deaths")?.value).toBe(9); // a test changes nothing
    bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: time.clock.now().getTime() } });
    await time.settle();
    expect(counters.list().map((c) => [c.id, c.value, c.last?.via ?? null])).toEqual([
      ["deaths", 0, "stream"],
      ["wins", 4, null],
    ]);
    stop();
  });

  it("answers viewers asking again only once its wait is over, whoever asks, and always takes a change", async () => {
    const { time, counters, replies, type } = await setup();
    await counters.create({ name: "Deaths", value: 12 });
    await type("ann", [], "");
    await type("bob", [], "");
    await time.advance(4000);
    await type("ann", [], "");
    expect(replies).toHaveLength(1);
    await type("PixelWarden", ["moderator"], "+");
    expect(replies.map((r) => r.text)).toEqual(["Deaths so far: 12", "Deaths so far: 13"]);
    await time.advance(5000);
    await type("bob", [], "");
    expect(replies).toHaveLength(3);
  });

  it("carries on counting when the stream comes back after a drop, and starts again for one found running", async () => {
    const { counters, bus, time } = await setup();
    await counters.create({ name: "Deaths", value: 37, startAt: 0 });
    const start = async (more: object) => {
      bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 1, ...more } });
      await time.settle();
      return counters.get("deaths")?.value;
    };
    expect(await start({ newStream: false })).toBe(37);
    expect(await start({ late: true })).toBe(0);
  });

  it("refuses amounts it cannot use", () => {
    expect(["", "please", "+", "+3", "+ 3", "-", "-12", "–2", "20", "0", "+0", "+lots", "+99999999", "9999999999"].map(readCounterRequest)).toEqual([
      { kind: "ask" },
      { kind: "ask" },
      { kind: "add", amount: null },
      { kind: "add", amount: 3 },
      { kind: "add", amount: 3 },
      { kind: "subtract", amount: null },
      { kind: "subtract", amount: 12 },
      { kind: "subtract", amount: 2 },
      { kind: "set", value: 20 },
      { kind: "set", value: 0 },
      null,
      null,
      null,
      null,
    ]);
  });
});

describe("counter changes from rules, hotkeys and deck buttons", () => {
  it("record where each change came from, and show or hide a counter on stream", async () => {
    const { time, counters } = await setup();
    await counters.create({ name: "Deaths" });
    const registry = createActionRegistry();
    counters.registerActions(registry);
    let shown = false;
    const asked: boolean[] = [];
    registry.register(
      createCounterShowAction({
        resolve: (ref) =>
          counters.get(ref) ??
          (() => {
            throw new Error("none");
          })(),
        isShown: () => shown,
        show: (_id, on, pretend) => {
          asked.push(pretend);
          if (!pretend) shown = on;
          return Promise.resolve();
        },
      }),
    );
    const run = async (action: string, params: Record<string, unknown>, event: StreamEvent, test = false, rehearsal = false) => {
      const handle = startRun(
        { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: "r",
          tree: parseActionNode({ type: "action", action, params }),
          event,
          rule: { id: "r1", name: "R", kind: "custom" },
          test,
          rehearsal,
          variables: {},
        },
      );
      await time.advance(0);
      return (await handle.done).failures.map((f) => f.reason);
    };
    const fired = (from: string): StreamEvent => ({ id: `e-${from}`, type: "manual.fired", timestamp: 0, source: "test", payload: { ruleId: "r1", from } });
    const viewer: StreamEvent = {
      id: "e-chat",
      type: "chat.command",
      timestamp: 0,
      source: "twitch",
      payload: {
        messageId: "m",
        user: { id: "1", login: "pixelwarden", displayName: "PixelWarden", roles: ["moderator"] },
        command: "d",
        args: [],
        argsText: "",
      },
    };

    await run(COUNTER_ACTIONS.add, { counter: "Deaths" }, fired("hotkey"));
    expect(counters.get("deaths")?.last).toMatchObject({ via: "hotkey", by: null });
    await run(COUNTER_ACTIONS.add, { counter: "Deaths" }, fired("deck"));
    expect(counters.get("deaths")?.last?.via).toBe("deck");
    await run(COUNTER_ACTIONS.subtract, { counter: "Deaths" }, viewer);
    expect(counters.get("deaths")?.last).toMatchObject({ via: "chat", by: "PixelWarden", delta: -1 });
    await run(COUNTER_ACTIONS.reset, { counter: "Deaths" }, { ...viewer, type: "stream.started", payload: { startedAt: 0 } });
    expect(counters.get("deaths")?.last).toMatchObject({ via: "rule", kind: "reset", to: 0 });

    expect(await run(COUNTER_ACTIONS.show, { counter: "deaths" }, fired("deck"), true)).toEqual([]);
    expect(shown).toBe(false); // a test run shows nothing
    await run(COUNTER_ACTIONS.show, { counter: "deaths" }, fired("deck"));
    expect(shown).toBe(true);
    await run(COUNTER_ACTIONS.show, { counter: "deaths", to: "on" }, fired("deck"));
    expect(shown).toBe(true);
    await run(COUNTER_ACTIONS.show, { counter: "deaths", to: "off" }, fired("deck"));
    expect(shown).toBe(false);
    asked.length = 0;
    await run(COUNTER_ACTIONS.show, { counter: "deaths", to: "on" }, fired("deck"), false, true);
    expect([shown, asked]).toEqual([false, [true]]);
    expect(registry.check(parseActionNode({ type: "action", action: COUNTER_ACTIONS.show, params: { counter: "deaths", to: "up" } }))[0]?.reason).toBe(
      'Its settings are not valid: to must be "on", "off" or "toggle"',
    );
  });
});
