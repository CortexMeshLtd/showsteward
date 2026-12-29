import { describe, expect, it } from "vitest";
import { boxFor, fileWords, PLACE_SIZES, PLACES, placeOf } from "./video-format.js";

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

  it("is the whole screen, along the bottom or a little way in from the corner", () => {
    expect(boxFor("whole", 1, STAGE, 1)).toBeNull();
    expect(boxFor("bottom", 0.5, STAGE, 1)).toEqual({ x: 0, y: 540, width: 1920, height: 540 });
    expect(boxFor("corner", 0.25, STAGE, 16 / 9)).toEqual({ x: 1400, y: 770, width: 480, height: 270 });
    // One taller than it is wide stays on the screen.
    expect(boxFor("corner", 1, STAGE, 9 / 16)!.y).toBeGreaterThanOrEqual(0);
  });

  it("is nobody's choice when it was put somewhere else", () => {
    expect(placeOf({ x: 100, y: 100, width: 300, height: 900 }, STAGE, 1)).toBeNull();
  });
});

it("says what the file is", () => {
  expect(fileWords({ name: "party-parrot.webm", durationMs: 6500, alpha: true })).toBe("party-parrot.webm · 6.5 s · see-through");
  expect(fileWords({ name: "clip.mp4", durationMs: null, alpha: false })).toBe("clip.mp4");
});
