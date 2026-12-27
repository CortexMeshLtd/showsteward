import { describe, expect, it } from "vitest";
import { defaultSplit, readLayout } from "./timeline-layout.js";

describe("the Timeline view's layout, kept between visits (UX-022, UX-023)", () => {
  it("reads what was kept, keeping it within bounds, and falls back on the defaults", () => {
    expect(readLayout(JSON.stringify({ namesWidth: 900.4, split: 0.05, helpSeen: true }))).toEqual({ namesWidth: 480, split: 0.2, helpSeen: true });
    expect(readLayout(JSON.stringify({ namesWidth: 300, split: 0.5 }))).toEqual({ namesWidth: 300, split: 0.5, helpSeen: false });
    expect(readLayout("not json")).toEqual({ namesWidth: 240, split: null, helpSeen: false });
    expect(readLayout(null)).toEqual({ namesWidth: 240, split: null, helpSeen: false });
  });

  it("untouched, gives the timeline what it needs for about nine rows or 44% of the height, and the stage 40% to 60%", () => {
    // 1920 x 1080: 990 px; the timeline's 44% is more than the 380 it needs.
    expect(defaultSplit(990, 380)).toBeCloseTo(0.56, 5);
    // 1366 x 768: 678 px; the timeline needs 380, so the stage gets the other 298.
    expect(defaultSplit(678, 380)).toBeCloseTo(298 / 678, 5);
    // A low window: the stage keeps 40%.
    expect(defaultSplit(500, 380)).toBe(0.4);
    expect(defaultSplit(0, 380)).toBe(0.5);
  });
});
