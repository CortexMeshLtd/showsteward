import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Wheel, WheelEntry, WheelsResult } from "@showsteward/protocol";
import { createWheelKeeper, type WheelKeeper } from "./wheel-keeper.js";
import { setChoice, setWheel } from "./wheels-format.js";

const start = (): Wheel => ({
  id: "wh-forfeits1",
  name: "Forfeits",
  on: true,
  choices: [
    { id: "wc-aaaaaaaa", label: "Yes", shares: 1, off: false },
    { id: "wc-bbbbbbbb", label: "No", shares: 1, off: false },
  ],
  command: { on: false, word: "spin", who: "everyone", waitSeconds: 300 },
  reward: { on: false, id: null, title: "", cost: 0 },
  say: { on: true, text: "{user} spun the wheel: {result}!" },
  takeOff: false,
});

/** The Core's side: refuses an older revision, as `wheels.save` does. */
function fakeCore() {
  let entry: WheelEntry = { wheel: start(), rev: 1 };
  const core = {
    sends: 0,
    away: false,
    get entry() {
      return entry;
    },
    elsewhere(change: (wheel: Wheel) => Wheel) {
      entry = { wheel: change(entry.wheel), rev: entry.rev + 1 };
    },
    send(rev: number, wheel: Wheel): Promise<WheelsResult> {
      core.sends++;
      if (core.away) return Promise.reject(Object.assign(new Error("away"), { code: "unavailable" }));
      const changedElsewhere = rev !== entry.rev;
      if (!changedElsewhere) entry = { wheel, rev: entry.rev + 1 };
      const state = { wheels: [entry], spinning: null, waiting: [] };
      return Promise.resolve<WheelsResult>(
        changedElsewhere
          ? { ok: false, state, reason: "This wheel was changed somewhere else, so here it is as it is now.", changedElsewhere }
          : { ok: true, state, id: wheel.id },
      );
    },
  };
  return core;
}

describe("the wheel's keeper", () => {
  let core: ReturnType<typeof fakeCore>;
  let keeper: WheelKeeper;
  beforeEach(() => {
    vi.useFakeTimers();
    core = fakeCore();
    keeper = createWheelKeeper(core.entry, { send: (rev, wheel) => core.send(rev, wheel), changed: () => undefined });
  });
  afterEach(() => vi.useRealTimers());

  it("follows the Core's newest, and not an older copy", () => {
    core.elsewhere((w) => ({ ...w, name: "Newer" }));
    keeper.follow(core.entry);
    expect(keeper.now().name).toBe("Newer");
    keeper.follow({ wheel: start(), rev: 0 });
    expect(keeper.now().name).toBe("Newer");
  });
});

describe("changes made while something else happens", () => {
  let core: ReturnType<typeof fakeCore>;
  let keeper: WheelKeeper;
  beforeEach(() => {
    vi.useFakeTimers();
    core = fakeCore();
    keeper = createWheelKeeper(core.entry, { send: (rev, wheel) => core.send(rev, wheel), changed: () => undefined });
  });
  afterEach(() => vi.useRealTimers());

  it("keeps both when another window saved first, and sends typing as one save", async () => {
    core.elsewhere((w) => ({ ...w, takeOff: true }));
    keeper.change(setChoice("wc-aaaaaaaa", { shares: 3 }));
    expect(await keeper.settle()).toBe(true);
    expect([core.entry.wheel.takeOff, core.entry.wheel.choices[0]!.shares]).toEqual([true, 3]);
    const before = core.sends;
    keeper.change(setWheel({ name: "F" }), { key: "name", typing: true });
    keeper.change(setWheel({ name: "Forfeits two" }), { key: "name", typing: true });
    expect([core.sends, keeper.now().name]).toEqual([before, "Forfeits two"]);
    await vi.advanceTimersByTimeAsync(700);
    expect([core.sends, core.entry.wheel.name, keeper.dirty()]).toEqual([before + 1, "Forfeits two", false]);
  });

  it("holds them while the Core is away, and sends them when it is back", async () => {
    keeper.connected(false);
    keeper.change(setWheel({ takeOff: true }));
    expect([core.sends, keeper.dirty()]).toEqual([0, true]);
    keeper.connected(true);
    await vi.advanceTimersByTimeAsync(0);
    expect([core.entry.wheel.takeOff, keeper.dirty()]).toEqual([true, false]);
  });
});
