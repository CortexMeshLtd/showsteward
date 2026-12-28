import { LOOK_LIMITS } from "@showsteward/protocol/widget-look-rules";
import { describe, expect, it } from "vitest";
import { countStanding } from "./smooth.js";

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
