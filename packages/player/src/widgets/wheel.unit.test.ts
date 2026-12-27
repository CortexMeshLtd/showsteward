/** The Wheel widget on the overlay page (O-25): where it stops, its words, its result card, and that the clock drives it. */
import { describe, expect, it } from "vitest";
import { WHEEL_SHOWN_MS, WHEEL_TIMES, wheelAt, wheelSlices, wheelTurn, type WheelOnStream } from "@showsteward/protocol";
import { widgetHarness } from "../testing/fake-dom.js";
import { wheel, wheelTones } from "./wheel.js";

const harness = () => widgetHarness([wheel]);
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
const deg = (value: string | undefined) => Number((value ?? "").replace("deg", ""));

describe("the Wheel widget (O-25)", () => {
  it("comes in, turns on frames only while it spins, and stops with the landed slice under the pointer", () => {
    const h = harness();
    const s = spin();
    h.place("w", "wheel", { look: "neon", spin: s });
    const root = h.root("w");
    const stage = root.one("ss-wheel__stage");
    const face = root.one("ss-wheel__face");
    expect(root.dataset.look).toBe("neon");
    expect(stage?.dataset.phase).toBe("coming");
    expect(stage?.className).toContain("is-coming");
    expect(h.frameSource.pending()).toBe(0);
    expect(root.one("ss-wheel__result")?.hidden).toBe(true);

    h.timers.advance(WHEEL_TIMES.inMs);
    expect(stage?.dataset.phase).toBe("spinning");
    expect(h.frameSource.pending()).toBe(1);
    h.timers.advance(WHEEL_TIMES.spinMs / 2);
    h.frameSource.frame(1);
    expect(deg(face?.styles.get("--ss-wheel-turn"))).toBeCloseTo(wheelAt(s, h.timers.now()).turn, 2);

    h.timers.advance(WHEEL_TIMES.spinMs / 2);
    h.frameSource.frame(2);
    expect(stage?.dataset.phase).toBe("landed");
    expect(h.frameSource.pending()).toBe(0);
    const turn = deg(face?.styles.get("--ss-wheel-turn"));
    expect(turn).toBeCloseTo(wheelTurn(s), 2);
    // The wheel turned clockwise by `turn`: what is under the pointer at the top was at 360 - turn.
    const under = (360 - (turn % 360)) % 360;
    const slice = wheelSlices(s.choices.map((c) => c.shares))[s.landed];
    expect(under).toBeGreaterThan(slice?.start ?? NaN);
    expect(under).toBeLessThan(slice?.end ?? NaN);
    expect(root.one("ss-wheel__result")?.hidden).toBe(false);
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
    const root = h.root("w");
    expect(root.one("ss-wheel__result")?.hidden).toBe(false);
    expect(root.one("ss-wheel__who")?.textContent).toBe("tin_can_tom spun");
    expect(root.one("ss-wheel__landed")?.textContent).toBe(long);
    expect(root.one("ss-live__test")?.textContent).toBe("Test");

    // Spun by the streamer or a rule: the wheel's name instead, and no tag when it is not a test.
    h.place("w", "wheel", { spin: spin({ id: "s2", by: null, startedAt: h.timers.now() - WHEEL_TIMES.inMs - WHEEL_TIMES.spinMs }) });
    expect(root.find("ss-wheel__stage")).toHaveLength(1);
    expect(root.one("ss-wheel__who")?.textContent).toBe("Forfeits");
    expect(root.one("ss-live__test")).toBeUndefined();
  });

  it("puts words on up to 16 slices, bigger on a few, and plain slices with more", () => {
    const h = harness();
    h.place("w", "wheel", { spin: spin({ choices: choices(6), landed: 0 }) });
    const root = h.root("w");
    expect(root.find("ss-wheel__words").map((w) => w.textContent)).toEqual(choices(6).map((c) => c.label));
    expect(root.one("ss-wheel__face")?.dataset.few).toBe("");
    // The first slice is the top sixth: its words run along 30deg from the top, -60deg in CSS.
    expect(root.one("ss-wheel__label")?.styles.get("--ss-wheel-at")).toBe("-60deg");

    h.place("w", "wheel", { spin: spin({ id: "s2", choices: choices(16), landed: 0 }) });
    expect(root.find("ss-wheel__label")).toHaveLength(16);
    expect(root.one("ss-wheel__face")?.dataset.few).toBeUndefined();

    h.place("w", "wheel", { spin: spin({ id: "s3", choices: choices(17), landed: 16 }) });
    expect(root.find("ss-wheel__label")).toHaveLength(0);
    h.timers.advance(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs);
    expect(root.one("ss-wheel__landed")?.textContent).toBe("Choice 17");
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
    const root = h.root("w");
    expect(root.find("ss-wheel__stage")).toHaveLength(0);
    expect(h.host.busy()).toBe(false);

    h.place("w", "wheel", { spin: spin() });
    expect(h.host.busy()).toBe(true);
    h.timers.advance(WHEEL_SHOWN_MS);
    expect(root.one("ss-wheel__stage")?.className).toContain("is-going");
    h.place("w", "wheel", { spin: null });
    expect(h.host.busy()).toBe(true);
    h.timers.advance(WHEEL_TIMES.outMs);
    expect(root.find("ss-wheel__stage")).toHaveLength(0);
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
    const turn = (h: ReturnType<typeof harness>) => h.root("w").one("ss-wheel__face")?.styles.get("--ss-wheel-turn");
    expect(turn(b)).toBe(turn(a));
    expect(b.root("w").one("ss-wheel__stage")?.className).not.toContain("is-coming");

    // Long after it ended, a page that loads shows nothing.
    const c = harness();
    c.timers.advance(WHEEL_SHOWN_MS + 1);
    c.place("w", "wheel", { spin: s });
    expect(c.root("w").find("ss-wheel__stage")).toHaveLength(0);
  });

  it("spins a giveaway's names as wheels.spinNames sends them: one equal slice each, names up to 16, plain slices to 50 (O-33)", () => {
    // As the Core's spinNames makes it: the names in the fair draw's order, one share each, landing on the winner.
    const names = (n: number, w: number) => Array.from({ length: n }, (_, i) => ({ label: i === w ? "mossy_owl" : `viewer_number_${i}`, shares: 1 }));
    for (const n of [2, 12, 16, 17, 31, 50]) {
      const w = Math.min(3, n - 1);
      const h = harness();
      const s = spin({ wheel: "Elden Ring key (Steam)", choices: names(n, w), landed: w, by: null, names: true });
      h.place("w", "wheel", { spin: s });
      const root = h.root("w");
      const slices = wheelSlices(s.choices.map((c) => c.shares));
      // Every slice the same size: one entry each, the same chance.
      for (const slice of slices) expect(slice.end - slice.start).toBeCloseTo(360 / n, 6);
      expect(root.find("ss-wheel__label"), String(n)).toHaveLength(n <= 16 ? n : 0);
      if (n <= 16) expect(root.find("ss-wheel__words")[w]?.textContent).toBe("mossy_owl");
      h.timers.advance(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs);
      h.frameSource.frame(1);
      // Landed: the winner under the pointer, and under the wheel in words, however many slices.
      const turn = deg(root.one("ss-wheel__face")?.styles.get("--ss-wheel-turn"));
      const under = (360 - (turn % 360)) % 360;
      expect(under).toBeGreaterThan(slices[w]!.start);
      expect(under).toBeLessThan(slices[w]!.end);
      expect(root.one("ss-wheel__result")?.hidden).toBe(false);
      expect(root.one("ss-wheel__landed")?.textContent).toBe("mossy_owl");
      expect(root.one("ss-wheel__who")?.textContent).toBe("Giveaway winner");
    }
  });

  it("says what is wrong with a spin it can't read", () => {
    const h = harness();
    h.place("w", "wheel", { spin: spin({ landed: 7 }) });
    expect(h.reports.at(-1)).toContain("spin must land on one of its choices");
  });
});
