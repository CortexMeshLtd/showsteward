import { describe, expect, it } from "vitest";
import { APPEARANCE_DEFAULTS, automaticTextPercent, readAppearance } from "@showsteward/protocol";
import { appearanceMarks } from "./appearance.js";

describe("S-19 Appearance on a window", () => {
  it("marks <html> for the design system, working out Match Windows from Windows itself", () => {
    expect(appearanceMarks(APPEARANCE_DEFAULTS, false)).toEqual({
      theme: "dark",
      density: "comfortable",
      accent: "pink",
      motion: null,
      chatText: "same",
      dotNames: null,
    });
    const mine = {
      ...APPEARANCE_DEFAULTS,
      theme: "system",
      density: "compact",
      accent: "amber",
      reduceMotion: "on",
      chatText: "largest",
      dotNames: true,
    } as const;
    expect(appearanceMarks(mine, false)).toEqual({
      theme: "light",
      density: "compact",
      accent: "amber",
      motion: "reduce",
      chatText: "largest",
      dotNames: "on",
    });
    expect(appearanceMarks(mine, true).theme).toBe("dark");
    expect(appearanceMarks({ ...mine, reduceMotion: "off" }, true).motion).toBe("full");
  });

  it("reads what a window kept or was sent leniently: a part it can't use is the usual one", () => {
    expect(readAppearance({ theme: "light", accent: "nope", textPercent: 999 })).toEqual({ ...APPEARANCE_DEFAULTS, theme: "light" });
    expect(readAppearance("junk")).toEqual(APPEARANCE_DEFAULTS);
  });

  it("is the usual size until a window is very wide (decision 98)", () => {
    expect([800, 1920, 2400, 2560, 3440, 3840].map(automaticTextPercent)).toEqual([100, 100, 100, 110, 110, 125]);
  });
});
