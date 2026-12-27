/** The warnings' shapes (D-45, S-42, S-48): settings an older file still reads, waiting scenes found by name, and the deck key. */
import { describe, expect, it } from "vitest";
import { deckButtonLook, warningsKeyLook } from "./deck.js";
import { readRemoteState } from "./remote-actions.js";
import { obsWarningsOff, waitingScenesIn, warningsSettingsSchema, WARNINGS_STARTING_SETTINGS } from "./warnings.js";

describe("the warnings' settings", () => {
  it("start as S-42 and S-48 draw them, and fill in what an older file leaves out", () => {
    expect(WARNINGS_STARTING_SETTINGS).toMatchObject({
      micSilent: { on: true, minutes: 2 },
      waitingScene: { on: true, minutes: 10, scenes: null },
      windows: true,
      voice: false,
      ads: { switchScene: false, scene: null, onlyFrom: [], tellBefore: 60 },
    });
    expect(warningsSettingsSchema.parse({ micSilent: { on: false, minutes: 5 } }).ads.tellBefore).toBe(60);
    expect(warningsSettingsSchema.safeParse({ micSilent: { on: true, minutes: 0 } }).success).toBe(false);
    expect(obsWarningsOff({ ...WARNINGS_STARTING_SETTINGS, pc: { on: false } })).toEqual(["render-lag", "encoder-lag", "cpu-high", "disk-low"]);
  });

  it("finds waiting scenes by whole words in their names", () => {
    expect(waitingScenesIn(["Gameplay", "Be Right Back", "BRB 2", "Starting soon!", "Breakfast", "Intermission", "Chat"])).toEqual([
      "Be Right Back",
      "BRB 2",
      "Starting soon!",
      "Intermission",
    ]);
  });
});

describe("the Warnings deck key (D-45)", () => {
  it("says All good, the one thing wrong, or how many", () => {
    expect(warningsKeyLook({ count: 0, first: null })).toEqual({ lit: false, note: null, says: { label: "All good", icon: "check", warn: false } });
    expect(warningsKeyLook({ count: 1, first: { code: "mic-silent", short: "Mic silent", icon: "micoff" } })).toEqual({
      lit: true,
      note: "Press to see",
      says: { label: "Mic silent", icon: "micoff", warn: true },
    });
    expect(warningsKeyLook({ count: 3, first: { code: "mic-silent", short: "Mic silent", icon: "micoff" } }).says?.label).toBe("3 problems");
    // Shown whether or not the button asks to show its state, and unknown while an older ShowSteward sends no warnings.
    const button = { action: "warnings.show" as const, input: {}, label: "Warnings", icon: "check", colour: "plain" as const, showState: false };
    const state = readRemoteState({ at: 1, warnings: { count: 1, first: { code: "mic-muted", short: "Mic muted", icon: "micoff" } } });
    expect(deckButtonLook(button as never, state).says?.label).toBe("Mic muted");
    expect(readRemoteState({ at: 1, shield: true })?.warnings).toBeNull();
  });
});
