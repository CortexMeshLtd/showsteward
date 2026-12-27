/** The Core started again when it goes without being asked to (CORE-8): not when quitting or updating, and not for ever. */
import { describe, expect, it } from "vitest";
import { CORE_GONE_MS, keepCore, MAX_RESTARTS, RESTART_WINDOW_MS } from "./keep-core.js";

function setup() {
  let now = 0;
  let timer: { fn: () => void; ms: number } | null = null;
  let listener: () => void = () => undefined;
  const client = { state: "connected", onStateChange: (l: () => void) => ((listener = l), () => undefined) };
  const t = { expected: false, starts: 0, gaveUp: 0, how: "started" as "started" | "found", fail: false };
  const set = (state: string): void => {
    client.state = state;
    listener();
  };
  const keep = keepCore({
    client,
    expected: () => t.expected,
    start: () => {
      t.starts++;
      return t.fail ? Promise.reject(new Error("no")) : Promise.resolve(t.how);
    },
    gaveUp: () => t.gaveUp++,
    log: () => undefined,
    now: () => now,
    setTimer: (fn, ms) => {
      timer = { fn, ms };
      return () => (timer = null);
    },
  });
  return {
    t,
    keep,
    set,
    pass: (ms: number) => (now += ms),
    waiting: () => timer?.ms ?? null,
    fire: async () => {
      const due = timer;
      timer = null;
      due?.fn();
      await new Promise((resolve) => setImmediate(resolve));
    },
    crash: async () => {
      set("connecting");
      const due = timer;
      timer = null;
      due?.fn();
      await new Promise((resolve) => setImmediate(resolve));
      set("connected");
    },
  };
}

describe("a Core that goes", () => {
  it("is started again after a moment, but not when the connection comes back, ShowSteward quits or an update replaces it", async () => {
    const s = setup();
    s.set("connecting");
    expect(s.waiting()).toBe(CORE_GONE_MS);
    s.set("connected"); // only a blip
    expect(s.waiting()).toBeNull();
    s.t.expected = true;
    s.set("connecting");
    await s.fire();
    expect(s.t.starts).toBe(0);
    s.t.expected = false;
    s.set("connected");
    s.set("connecting");
    await s.fire();
    expect(s.t.starts).toBe(1);
  });

  it("is left after a few times in a short while, until asked again; one that was still there is not counted", async () => {
    const s = setup();
    s.t.how = "found";
    for (let i = 0; i < 5; i++) await s.crash();
    expect(s.t.gaveUp).toBe(0);
    s.t.how = "started";
    s.t.fail = true; // failed starts count too
    for (let i = 0; i < MAX_RESTARTS; i++) await s.crash();
    s.t.fail = false;
    s.t.starts = 0;
    s.set("connecting");
    await s.fire();
    expect([s.t.starts, s.t.gaveUp]).toEqual([0, 1]);
    s.keep.again();
    await s.fire();
    expect(s.t.starts).toBe(1);
    s.set("connected");

    for (let i = 0; i < MAX_RESTARTS - 1; i++) await s.crash();
    s.pass(RESTART_WINDOW_MS + 1);
    s.t.starts = 0;
    await s.crash();
    expect([s.t.starts, s.t.gaveUp]).toEqual([1, 1]);
  });
});
