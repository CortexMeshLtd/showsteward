/** End credits on the overlay page (O-26): what rolls, when it ends, the last card, and starting again. */
import { describe, expect, it } from "vitest";
import { END_CREDITS_SAMPLE } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import { endCredits } from "./end-credits.js";
const harness = () => {
  const h = drawnHarness([endCredits]);
  return {
    ...h,
    /** Each group's heading, and the lines under it. */
    groups: () => (h.says("c").lists?.group ?? []).map(({ texts, lines }) => [texts.label, ...(lines?.names ?? []).map((l) => l.text + (l.detail ?? ""))]),
    /** Whether they roll, and which time round it is. */
    at: () => [h.says("c").classes.join(), h.says("c").start?.run],
  };
};

describe("the End credits widget (O-26)", () => {
  it("with less movement, says each second how much of their time has gone, and gives every boxful long enough to read", () => {
    const h = harness();
    (h.doc as unknown as { defaultView: unknown }).defaultView = {
      getComputedStyle: () => ({ getPropertyValue: (name: string) => (name === "--ss-calm" ? "1" : "") }),
    };
    h.place("c", "end-credits", { credits: END_CREDITS_SAMPLE, speed: 30 });
    const { "--length": length, "--share": share } = h.says("c").vars;
    expect([h.says("c").classes, share]).toEqual([["rolling", "still"], 0]);
    expect(length).toBeGreaterThanOrEqual(30);
    h.timers.advance(length! * 500);
    expect(h.says("c").vars["--share"]).toBeCloseTo(0.5, 1);
    h.timers.advance(length! * 500);
    expect(h.says("c").classes).toEqual(["over"]);
    expect(h.timers.pending()).toBe(0);
  });

  it("says what is wrong with credits it can't read", () => {
    const h = harness();
    h.place("c", "end-credits", { credits: { followers: "everyone" } });
    expect(h.reports.at(-1)).toContain("credits must be this stream's people");
  });
});
