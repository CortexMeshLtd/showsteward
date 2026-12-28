import { describe, expect, it } from "vitest";
import { largestThatFits } from "./fit-box.js";
import { SCROLL, scrollMs } from "./scroll-once.js";

describe("words that are too long", () => {
  it("are drawn at the largest size that fits, and at the smallest when none does", () => {
    for (const fits of [16, 17, 30, 43]) expect(largestThatFits(16, 43, (px) => px <= fits)).toBe(fits);
    expect(largestThatFits(16, 43, () => false)).toBe(16);
    expect(largestThatFits(16, 12, () => true)).toBe(16);
  });

  it("scroll at a reading pace, or faster where the card goes before that, but never in a flash", () => {
    expect(scrollMs(300, 20, null)).toBe(5_000);
    expect(scrollMs(300, 20, 60_000)).toBe(5_000);
    expect(scrollMs(300, 20, 4_000)).toBe(4_000 - SCROLL.holdMs - SCROLL.outMs);
    expect([scrollMs(300, 20, 100), scrollMs(2, 20, null)]).toEqual([SCROLL.leastMs, SCROLL.leastMs]);
  });
});
