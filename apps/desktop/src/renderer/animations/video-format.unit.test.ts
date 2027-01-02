import { describe, expect, it } from "vitest";
import { boxFor, PLACE_SIZES, PLACES, placeOf } from "./video-format.js";

const STAGE = { width: 1920, height: 1080 };

describe("where a video shows", () => {
  it("is known again from the box, at every size", () => {
    for (const { place } of PLACES)
      for (const shape of [16 / 9, 1, 9 / 16])
        for (const size of [0.1, 0.37, PLACE_SIZES[place]]) {
          const box = boxFor(place, size, STAGE, shape);
          const was = placeOf(box, STAGE, shape);
          expect(was?.place, `${place} ${size} ${shape}`).toBe(place);
          expect(boxFor(place, was!.size, STAGE, shape)).toEqual(box);
        }
  });

  it("stays on the screen when it is taller than it is wide", () => {
    expect(boxFor("corner", 1, STAGE, 9 / 16)!.y).toBeGreaterThanOrEqual(0);
  });

  it("is nobody's choice when it was put somewhere else", () => {
    expect(placeOf({ x: 100, y: 100, width: 300, height: 900 }, STAGE, 1)).toBeNull();
  });
});
