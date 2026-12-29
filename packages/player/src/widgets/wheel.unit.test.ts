/** The Wheel widget on the overlay page (O-25): where it stops, its words, its result card, and that the clock drives it. */
import { describe, expect, it } from "vitest";
import { WHEEL_SHOWN_MS, WHEEL_TIMES, wheelAt, wheelSlices, wheelTurn, type WheelOnStream } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import { wheel, wheelTones } from "./wheel.js";

const harness = () => {
  const h = drawnHarness([wheel]);
  /** What the HTML of any theme draws the wheel from. */
  const slices = () => h.items("w", "slice");
  const words = () => slices().flatMap(({ texts }) => texts.choice || []);
  return { ...h, slices, words, turn: () => Number(h.says("w").vars["--turn"]), classes: () => h.shows("w")?.classes };
};
const choices = (n: number, label = (i: number) => `Choice ${i + 1}`) => Array.from({ length: n }, (_, i) => ({ label: label(i), shares: 1 }));
const spin = (over: Partial<WheelOnStream> = {}): WheelOnStream => ({
  id: "s1",
  wheel: "Forfeits",
  choices: [
    { label: "Hardcore for an hour", shares: 2 },
    { label: "No armour", shares: 1 },
    { label: "Swap keys", shares: 3 },
  ],
  landed: 1,
  spot: 0.25,
  turns: 5,
  by: "tin_can_tom",
  startedAt: 0,
  test: false,
  ...over,
});

describe("the Wheel widget (O-25)", () => {
  it("comes in, turns on frames only while it spins, and stops with the landed slice under the pointer", () => {
    const h = harness();
    const s = spin();
    h.place("w", "wheel", { spin: s });
    expect(h.classes()).toEqual(["coming", "few"]);
    expect(h.frameSource.pending()).toBe(0);
    expect(h.says("w").texts.result).toBe("");

    h.timers.advance(WHEEL_TIMES.inMs);
    expect(h.classes()).toEqual(["coming", "spinning", "few"]);
    expect(h.frameSource.pending()).toBe(1);
    h.timers.advance(WHEEL_TIMES.spinMs / 2);
    h.frameSource.frame(1);
    expect(h.turn()).toBeCloseTo(wheelAt(s, h.timers.now()).turn, 2);
    // Nothing it is told says what it will land on.
    expect([h.says("w").texts.result, h.slices().some((x) => x.classes.includes("won"))]).toEqual(["", false]);

    h.timers.advance(WHEEL_TIMES.spinMs / 2);
    h.frameSource.frame(2);
    expect(h.classes()).toEqual(["coming", "landed", "few"]);
    expect(h.slices().map((x) => x.classes.includes("won"))).toEqual([false, true, false]);
    expect(h.frameSource.pending()).toBe(0);
    const turn = h.turn();
    expect(turn).toBeCloseTo(wheelTurn(s), 2);
    // The wheel turned clockwise by `turn`: what is under the pointer at the top was at 360 - turn.
    const under = (360 - (turn % 360)) % 360;
    const slice = wheelSlices(s.choices.map((c) => c.shares))[s.landed];
    expect(under).toBeGreaterThan(slice?.start ?? NaN);
    expect(under).toBeLessThan(slice?.end ?? NaN);
    expect(h.says("w").texts.result).toBe("No armour");
  });

  it("says who spun it and what it landed on, whole, with the Test tag on a test", () => {
    const h = harness();
    const long = "A".repeat(80);
    h.place("w", "wheel", {
      spin: spin({
        choices: [
          { label: long, shares: 1 },
          { label: "No", shares: 1 },
        ],
        landed: 0,
        test: true,
      }),
    });
    h.timers.advance(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs);
    expect(h.says("w").texts).toEqual({ label: "tin_can_tom spun", result: long, test: "Test" });
    const { run } = h.says("w").start!;

    // Spun by the streamer or a rule: the wheel's name instead, and no tag when it is not a test.
    h.place("w", "wheel", { spin: spin({ id: "s2", by: null, startedAt: h.timers.now() - WHEEL_TIMES.inMs - WHEEL_TIMES.spinMs }) });
    expect(h.says("w")).toMatchObject({ texts: { label: "Forfeits", result: "No armour", test: "" }, start: { run: run + 1 } });
  });

  it("puts words on up to 16 slices, bigger on a few, and plain slices with more", () => {
    const h = harness();
    h.place("w", "wheel", { spin: spin({ choices: choices(6), landed: 0 }) });
    expect(h.words()).toEqual(choices(6).map((c) => c.label));
    expect(h.classes()).toContain("few");
    // The first slice is the top sixth: its words run along 30 degrees from the top.
    expect(h.slices()[0]).toMatchObject({ vars: { "--share": 0.166667, "--start": 0, "--middle": 30, "--end": 60 }, classes: ["first"] });
    expect(h.slices().map((x) => x.classes[0])).toEqual(["first", "between", "second", "between", "third", "between"]);

    h.place("w", "wheel", { spin: spin({ id: "s2", choices: choices(16), landed: 0 }) });
    expect(h.words()).toHaveLength(16);
    expect(h.classes()).not.toContain("few");

    h.place("w", "wheel", { spin: spin({ id: "s3", choices: choices(17), landed: 16 }) });
    expect([h.slices().length, h.words().length]).toEqual([17, 0]);
    h.timers.advance(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs);
    expect(h.says("w").texts.result).toBe("Choice 17");
  });

  it("colours every other slice, and two slices that meet never share a colour", () => {
    expect(wheelTones(6)).toEqual([0, "dark", 1, "dark", 2, "dark"]);
    for (let n = 2; n <= 50; n++) {
      const tones = wheelTones(n);
      tones.forEach((tone, i) => expect(tone).not.toBe(tones[(i + 1) % n]));
    }
  });

  it("shows nothing without a spin, plays its way out when the spin ends, and lets the page reload only then", () => {
    const h = harness();
    h.place("w", "wheel", {});
    expect(h.shows("w")).toBeNull();
    expect(h.host.busy()).toBe(false);

    h.place("w", "wheel", { spin: spin() });
    expect(h.host.busy()).toBe(true);
    h.timers.advance(WHEEL_SHOWN_MS);
    expect(h.classes()).toEqual(["coming", "going", "landed", "few"]);
    h.place("w", "wheel", { spin: null });
    expect(h.host.busy()).toBe(true);
    h.timers.advance(WHEEL_TIMES.outMs);
    expect(h.shows("w")).toBeNull();
    expect(h.host.busy()).toBe(false);
    expect(h.timers.pending()).toBe(0);
    expect(h.frameSource.pending()).toBe(0);
  });

  it("draws the same turn on a page that loads mid-spin, without coming in again", () => {
    const s = spin();
    const at = WHEEL_TIMES.inMs + 1_234;
    const a = harness();
    a.place("w", "wheel", { spin: s });
    a.timers.advance(at);
    a.frameSource.frame(1);
    const b = harness();
    b.timers.advance(at);
    b.place("w", "wheel", { spin: s });
    expect(a.turn()).toBeGreaterThan(0);
    expect(b.turn()).toBe(a.turn());
    expect(b.classes()).toEqual(["spinning", "few"]);

    // Long after it ended, a page that loads shows nothing.
    const c = harness();
    c.timers.advance(WHEEL_SHOWN_MS + 1);
    c.place("w", "wheel", { spin: s });
    expect(c.shows("w")).toBeNull();
  });

  it("spins a giveaway's names as wheels.spinNames sends them: one equal slice each, names up to 16, plain slices to 50 (O-33)", () => {
    // As the Core's spinNames makes it: the names in the fair draw's order, one share each, landing on the winner.
    const names = (n: number, w: number) => Array.from({ length: n }, (_, i) => ({ label: i === w ? "mossy_owl" : `viewer_number_${i}`, shares: 1 }));
    for (const n of [2, 12, 16, 17, 31, 50]) {
      const w = Math.min(3, n - 1);
      const h = harness();
      const s = spin({ wheel: "Elden Ring key (Steam)", choices: names(n, w), landed: w, by: null, names: true });
      h.place("w", "wheel", { spin: s });
      const slices = wheelSlices(s.choices.map((c) => c.shares));
      // Every slice the same size: one entry each, the same chance.
      for (const slice of slices) expect(slice.end - slice.start).toBeCloseTo(360 / n, 6);
      expect(h.words(), String(n)).toHaveLength(n <= 16 ? n : 0);
      if (n <= 16) expect(h.words()[w]).toBe("mossy_owl");
      h.timers.advance(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs);
      h.frameSource.frame(1);
      // Landed: the winner under the pointer, and under the wheel in words, however many slices.
      const turn = h.turn();
      const under = (360 - (turn % 360)) % 360;
      expect(under).toBeGreaterThan(slices[w]!.start);
      expect(under).toBeLessThan(slices[w]!.end);
      expect(h.says("w").texts).toEqual({ label: "Giveaway winner", result: "mossy_owl", test: "" });
    }
  });

  it("stands where it landed for as long as the Studio's previews ask it to", () => {
    const h = harness();
    h.place("w", "wheel", { spin: spin(), stopped: true });
    expect([h.classes(), h.turn()]).toEqual([["landed", "few"], wheelTurn(spin())]);
    h.timers.advance(WHEEL_SHOWN_MS * 3);
    expect(h.says("w").texts.result).toBe("No armour");
    expect([h.timers.pending(), h.frameSource.pending()]).toEqual([0, 0]);
    h.place("w", "wheel", { spin: null });
    h.timers.advance(WHEEL_TIMES.outMs);
    expect(h.shows("w")).toBeNull();
  });

  it("says what is wrong with a spin it can't read", () => {
    const h = harness();
    h.place("w", "wheel", { spin: spin({ landed: 7 }) });
    expect(h.reports.at(-1)).toContain("spin must land on one of its choices");
  });
});
