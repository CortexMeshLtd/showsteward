import { describe, expect, it } from "vitest";
import { frameFolded, studioPageBefore } from "./frame-shape.js";

describe("the music frame", () => {
  it("folds its sidebar under 1,000 px wide (UX-036)", () => {
    expect([720, 864, 999.5, 1000, 1080, 1920].map(frameFolded)).toEqual([true, true, true, false, false, false]);
  });

  it("goes back to the Studio page it was opened from, past every music page, or to Alerts (UX-093)", () => {
    expect(studioPageBefore(["#alerts", "#queues", "#music/settings", "#music/search", "#music/queue"], 4)).toBe("#queues");
    // Back in the history: the page before the place it is now, not the newest one.
    expect(studioPageBefore(["#commands", "#music", "#queues", "#music/albums"], 1)).toBe("#commands");
    expect(studioPageBefore(["#overlays/layout/main", "#music"], 1)).toBe("#overlays/layout/main");
    // Studio Home has no hash of its own.
    expect(studioPageBefore(["", "#music"], 1)).toBe("#home");
    expect(studioPageBefore(["#music", "#music/search"], 1)).toBe("#alerts");
    expect(studioPageBefore([], 0)).toBe("#alerts");
  });
});
