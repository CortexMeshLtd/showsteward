import { describe, expect, it } from "vitest";
import { createRamp } from "./ramp.js";

/** Timers that each come this much late, as on a busy computer. */
function lateBy(late: number) {
  let now = 0;
  let waiting: { run: () => void; ms: number } | null = null;
  const ramp = createRamp(
    (run, ms) => {
      const mine = (waiting = { run, ms });
      return () => {
        if (waiting === mine) waiting = null;
      };
    },
    () => now,
  );
  /** Runs what waits until nothing does: when each level was said, and which. */
  const all = (): void => {
    while (waiting) {
      const { run, ms } = waiting;
      waiting = null;
      now += ms + late;
      run();
    }
  };
  return { ramp, all, now: () => now };
}

describe("a level that moves a little at a time", () => {
  it("takes as long as it should however late each step comes", () => {
    for (const late of [0, 7, 60, 400]) {
      const { ramp, all, now } = lateBy(late);
      const said: { at: number; level: number }[] = [];
      let over = 0;
      ramp.run(
        1,
        0,
        3,
        (level) => said.push({ at: now(), level }),
        () => (over = now()),
      );
      all();
      expect(over, `${late} ms late each time`).toBeGreaterThanOrEqual(3_000);
      expect(over, `${late} ms late each time`).toBeLessThanOrEqual(3_000 + late);
      for (const { at, level } of said) expect(level).toBeCloseTo(Math.max(0, 1 - at / 3_000), 6);
      expect(said.at(-1)!.level).toBe(0);
      expect(ramp.moving).toBe(false);
    }
  });

  it("is there at once when it is given no time, and stops where it is when it is called off", () => {
    const { ramp, all } = lateBy(0);
    const said: number[] = [];
    ramp.run(1, 0.2, 0, (level) => said.push(level));
    expect(said).toEqual([0.2]);
    ramp.run(0.2, 1, 1, (level) => said.push(level));
    ramp.cancel();
    all();
    expect(said).toEqual([0.2]);
  });
});
