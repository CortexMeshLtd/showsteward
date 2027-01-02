/** D-45, S-42 and S-48 as the windows draw them. */
import { WARNINGS_STARTING_SETTINGS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { adBreaksWords, voiceToPlay } from "./warnings-format.js";

describe("the warnings on the dashboard (D-45, S-48)", () => {
  it("plays a voice once, in the window it is for, only while it is fresh", () => {
    const voice = { id: "v1", asset: "a", window: "dashboard" as const, device: "Headphones", at: 1_000 };
    expect(voiceToPlay(voice, "dashboard", new Set(), 2_000)).toBe(voice);
    expect(voiceToPlay(voice, "studio", new Set(), 2_000)).toBeNull();
    expect(voiceToPlay(voice, "dashboard", new Set(["v1"]), 2_000)).toBeNull();
    expect(voiceToPlay(voice, "dashboard", new Set(), 60_000)).toBeNull();
  });

  it("says that no scene is chosen yet for the ad breaks", () => {
    expect(adBreaksWords({ ...WARNINGS_STARTING_SETTINGS.ads, switchScene: true })).toBe("Tells you 1 minute before. Switches scene once one is chosen.");
  });
});
