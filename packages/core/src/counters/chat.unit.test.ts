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
  startCounterChat({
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
  return { time, counters, bus, replies, asked, type };
}

describe("a counter's chat command", () => {
  it("tells the count only to those who may ask, in words of my own", async () => {
    const { counters, replies, type } = await setup();
    await counters.create({ name: "Deaths", value: 20, label: "", chat: { askBy: "vips", reply: "{user}: {label} {count}" } });
    await type("mossy_owl", [], "how many?");
    expect(replies).toEqual([]);
    await type("rookwood", ["vip"], "");
    expect(replies).toEqual([{ text: "rookwood: Deaths 20", replyTo: "m2" }]);
  });

  it("leaves the count alone when a command is only a test", async () => {
    const { counters, replies, type } = await setup();
    await counters.create({ name: "Deaths", value: 21 });
    await type("PixelWarden", ["moderator"], "+", { test: true });
    expect([counters.get("deaths")?.value, replies]).toEqual([21, []]);
  });

  it("asks Twitch about following only when it has to, and lets nobody in when Twitch can't say", async () => {
    const yes = await setup(true);
    await yes.counters.create({ name: "Deaths", chat: { changeBy: "followers", waitSeconds: 0 } });
    await yes.type("sub", ["subscriber"], "+"); // a sub is above Followers: no need to ask
    await yes.type("fan", [], "+");
    expect(yes.asked).toEqual(["id-fan"]);
    expect(yes.counters.get("deaths")?.value).toBe(2);

    const unknown = await setup(undefined);
    await unknown.counters.create({ name: "Deaths", chat: { changeBy: "followers" } });
    await unknown.type("fan", [], "+");
    expect(unknown.counters.get("deaths")?.value).toBe(0);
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
  it("show or hide a counter on stream: the other way, on or off, not in a test, and only pretend in a rehearsal", async () => {
    const { time, counters } = await setup();
    await counters.create({ name: "Deaths" });
    const registry = createActionRegistry();
    let shown = false;
    const asked: boolean[] = [];
    registry.register(
      createCounterShowAction({
        resolve: (ref) => {
          const counter = counters.get(ref);
          if (!counter) throw new Error("none");
          return counter;
        },
        isShown: () => shown,
        show: (_id, on, pretend) => {
          asked.push(pretend);
          if (!pretend) shown = on;
          return Promise.resolve();
        },
      }),
    );
    const event: StreamEvent = { id: "e", type: "manual.fired", timestamp: 0, source: "test", payload: { ruleId: "r1", from: "deck" } };
    const run = async (to?: string, kind: { test?: boolean; rehearsal?: boolean } = {}) => {
      const params = { counter: "deaths", ...(to ? { to } : {}) };
      const handle = startRun(
        { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: "r",
          tree: parseActionNode({ type: "action", action: COUNTER_ACTIONS.show, params }),
          event,
          rule: { id: "r1", name: "R", kind: "custom" },
          test: false,
          variables: {},
          ...kind,
        },
      );
      await time.advance(0);
      expect((await handle.done).failures).toEqual([]);
      return shown;
    };
    expect(await run(undefined, { test: true })).toBe(false);
    expect([await run(), await run("on"), await run("off")]).toEqual([true, true, false]);
    asked.length = 0;
    expect(await run("on", { rehearsal: true })).toBe(false);
    expect(asked).toEqual([true]);
  });
});
