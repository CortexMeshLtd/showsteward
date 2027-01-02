/** The warnings' shapes (D-45, S-42, S-48): settings an older file still reads, waiting scenes found by name, and the deck key. */
import { describe, expect, it } from "vitest";
import { readRemoteState } from "./remote-actions.js";
import { waitingScenesIn, warningsSettingsSchema } from "./warnings.js";

describe("the warnings' settings", () => {
  it("fill in what an older file leaves out", () => {
    expect(warningsSettingsSchema.parse({ micSilent: { on: false, minutes: 5 } }).ads.tellBefore).toBe(60);
    expect(warningsSettingsSchema.safeParse({ micSilent: { on: true, minutes: 0 } }).success).toBe(false);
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

it("a deck knows of no warnings while an older ShowSteward sends none", () => {
  expect(readRemoteState({ at: 1, shield: true })?.warnings).toBeNull();
});
