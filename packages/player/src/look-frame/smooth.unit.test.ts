import { LOOK_LIMITS } from "@showsteward/protocol/widget-look-rules";
import { describe, expect, it } from "vitest";
import { compareRates, countStanding } from "./smooth.js";

/** What it says for these counts in a row, and how many it took. The last goes on for ever. */
function standing(moving: number, counts: readonly number[]): { fps: number | undefined; taken: number } {
  let taken = 0;
  let fps: number | undefined;
  countStanding(
    (then) => then(counts[Math.min(taken++, counts.length - 1)]!),
    moving,
    (said) => (fps = said),
  );
  return { fps, taken };
}

/** What it says for these turns of [moving, still] in a row, and how many it took. */
function compared(...turns: readonly (readonly [moving: number, still: number])[]): { said: number[] | undefined; taken: number } {
  let taken = 0;
  let said: number[] | undefined;
  compareRates(
    (then) => then(turns[taken]![0]),
    (_, then) => then(turns[taken++]![1]),
    (...rates) => (said = rates),
  );
  return { said, taken };
}

describe("a look's frames while it moves, beside standing still", () => {
  it("are compared once where it keeps up", () => {
    expect(compared([60, 60])).toEqual({ said: [60, 60], taken: 1 });
  });

  it("aren't held against it where the PC's own rate goes up and down", () => {
    // GitHub's Mac, 2026-12-28: one box that slides, at 30 moving and 40 standing still.
    expect(compared([30, 40], [30, 30])).toEqual({ said: [30, 30], taken: 2 });
    expect(compared([30, 40], [29, 60], [42, 41])).toEqual({ said: [42, 40], taken: 3 });
  });

  it("are held against it when every turn says so", () => {
    expect(compared([19, 60], [8, 45], [12, 58])).toEqual({ said: [19, 45], taken: 3 });
  });
});

describe("a look's frames while it stands still", () => {
  it("are counted once where the browser keeps up", () => {
    expect(standing(60, [60])).toEqual({ fps: 60, taken: 1 });
    expect(standing(30, [29])).toEqual({ fps: 29, taken: 1 });
    expect(standing(4, [60])).toEqual({ fps: 60, taken: 1 });
  });

  it("are counted again while the browser is still painting what moved, and once more when it has caught up", () => {
    // GitHub's Mac, 2026-12-28: 19.2 while it moved, and 7.5 "standing still".
    expect(standing(19.2, [7.5, 2.5, 21, 60])).toEqual({ fps: 60, taken: 4 });
  });

  it("are counted so often and no more where it never catches up", () => {
    expect(standing(20, [5])).toEqual({ fps: 5, taken: LOOK_LIMITS.move.stills });
  });
});
