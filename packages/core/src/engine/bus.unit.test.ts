import { fail, ok, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createEventBus } from "./bus.js";
import type { EventCatalogue } from "./events.js";
import { createFakeTime } from "./fake-time.js";

/** Stands in for the protocol catalogue: knows two types, and strips unknown keys as zod does. */
const catalogue: EventCatalogue = {
  check(type, payload) {
    const p = payload as { bits?: unknown };
    if (type === "twitch.cheer") return typeof p.bits === "number" && p.bits > 0 ? ok({ bits: p.bits }) : fail("payload of twitch.cheer: bits must be above 0");
    if (type === "chat.message") return ok(payload);
    return fail(`"${type}" is not a known event type`);
  },
};

function setup(recentLimit = 3) {
  const time = createFakeTime();
  let n = 0;
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue, recentLimit, newId: () => `e${++n}` });
  return { bus, time };
}

describe("event bus: validation at the edge", () => {
  it("delivers good events with an id and time, and refuses bad ones with a reason before any subscriber sees them", () => {
    const { bus, time } = setup();
    const seen: StreamEvent[] = [];
    bus.subscribe((e) => void seen.push(e));

    const good = bus.publish({ type: "twitch.cheer", source: "twitch", payload: { bits: 100, extra: "dropped" } });
    expect(good).toEqual({ ok: true, value: { id: "e1", type: "twitch.cheer", timestamp: time.now(), source: "twitch", payload: { bits: 100 } } });

    const refusals = [
      bus.publish({ type: "twitch.cheer", source: "twitch", payload: { bits: 0 } }),
      bus.publish({ type: "twitch.unknown", source: "twitch", payload: {} }),
      bus.publish({ type: "NotAType", source: "twitch", payload: {} }),
      bus.publish({ type: "chat.message", source: "Twitch Chat", payload: {} }),
      bus.publish({ type: "chat.message", source: "twitch", payload: { text: "x".repeat(70_000) } }),
    ];
    expect(refusals.map((r) => (r.ok ? "delivered" : r.error))).toEqual([
      "payload of twitch.cheer: bits must be above 0",
      '"twitch.unknown" is not a known event type',
      'event: type: event type must look like "area.name"',
      "event: source: event source must be a lower-case word",
      expect.stringContaining("too large"),
    ]);
    expect(seen.map((e) => e.id)).toEqual(["e1"]);
    expect(bus.stats()).toMatchObject({ published: 1, rejected: 5 });
  });

  it("hands every subscriber the same frozen copy, so one cannot change what another sees", () => {
    const { bus } = setup();
    const payload = { bits: 5 };
    const seen: StreamEvent[] = [];
    bus.subscribe((e) => {
      expect(() => ((e.payload as { bits: number }).bits = 1)).toThrow();
    });
    bus.subscribe((e) => void seen.push(e));
    bus.publish({ type: "twitch.cheer", source: "twitch", payload });
    payload.bits = 99; // the publisher's object is not shared either
    expect(seen[0]?.payload).toEqual({ bits: 5 });
  });
});

describe("event bus: delivery", () => {
  it("keeps delivering when a subscriber throws or rejects, and counts the failures", async () => {
    const { bus } = setup();
    const got: string[] = [];
    bus.subscribe(() => {
      throw new Error("boom");
    });
    bus.subscribe(() => Promise.reject(new Error("late boom")));
    bus.subscribe((e) => void got.push(e.id));
    bus.publish({ type: "twitch.cheer", source: "twitch", payload: { bits: 1 } });
    bus.publish({ type: "twitch.cheer", source: "twitch", payload: { bits: 2 } });
    await Promise.resolve();
    expect(got).toEqual(["e1", "e2"]);
    expect(bus.stats().listenerFailures).toBe(4);
  });

  it("delivers events published from a subscriber after the current one, so every subscriber sees one order", () => {
    const { bus } = setup();
    const a: number[] = [];
    const b: number[] = [];
    bus.subscribe((e) => {
      const bits = (e.payload as { bits: number }).bits;
      a.push(bits);
      if (bits === 1) bus.publish({ type: "twitch.cheer", source: "twitch", payload: { bits: 2 } });
    });
    bus.subscribe((e) => void b.push((e.payload as { bits: number }).bits));
    bus.publish({ type: "twitch.cheer", source: "twitch", payload: { bits: 1 } });
    expect(a).toEqual([1, 2]);
    expect(b).toEqual([1, 2]);
  });
});
