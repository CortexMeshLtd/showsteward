import { describe, expect, it } from "vitest";
import { placeOf, readWhole } from "./counters-format.js";

describe("counters words (S-27, S-28, D-27)", () => {
  it("finds a counter's place by the Core's own sums, and reads a number typed with a comma or a minus", () => {
    // A 538 × 226 box at the top right of 1920 × 1080, and one moved by hand.
    expect(placeOf({ x: 1920 - 538 - 24, y: 24, width: 538, height: 226 }, { width: 1920, height: 1080 })).toBe("top-right");
    expect(placeOf({ x: 300, y: 24, width: 538, height: 226 }, { width: 1920, height: 1080 })).toBe("custom");
    expect([readWhole(" 1,250 "), readWhole("−3"), readWhole("1.5"), readWhole("")]).toEqual([1250, -3, null, null]);
  });
});
