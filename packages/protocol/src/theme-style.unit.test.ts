import { describe, expect, it } from "vitest";
import type { PlayerTheme } from "./overlay-player.js";
import { scratchThemeParts } from "./overlay-own-themes.js";
import { alertThemeOf } from "./theme-style.js";

describe("the theme an alert is drawn in", () => {
  const own: PlayerTheme = { look: "marquee", accent: null, font: "theme", own: { parts: scratchThemeParts(), picture: null, font: null } };
  it("is the page's when the alert is of its set, with the accent and font it has there", () => {
    const page: PlayerTheme = { look: "neon", accent: "#ff0000", font: "system" };
    expect(alertThemeOf(page, "neon")).toBe(page);
  });
  it("has the streamer's own colours in the shapes of the set", () => {
    expect(alertThemeOf(own, "clean")).toEqual({ ...own, look: "clean" });
  });
  it("is the set's own with nothing changed on a page in another built-in theme, or in none", () => {
    const plain = { look: "cosy", accent: null, font: "theme" };
    expect(alertThemeOf({ look: "neon", accent: "#ff0000", font: "system" }, "cosy")).toEqual(plain);
    expect(alertThemeOf(null, "cosy")).toEqual(plain);
  });
});
