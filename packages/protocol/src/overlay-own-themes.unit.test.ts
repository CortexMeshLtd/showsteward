import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ACCENTS,
  builtInThemeParts,
  coloursInTheme,
  drawnTheme,
  freeThemeName,
  OVERLAY_THEME_IDS,
  OWN_THEME_FONTS,
  ownThemePartsSchema,
  ownThemeSchema,
  playerThemeSchema,
  resolveOverlayTheme,
  scratchThemeParts,
  themeFileName,
  themeFileSettingsSchema,
  THEME_FONTS,
  themeStyle,
  type OverlayThemeId,
  type OwnTheme,
  type OwnThemePart,
  type PlayerOwnLook,
} from "./index.js";

const theme = (over: Partial<OwnTheme> = {}): OwnTheme => ({
  id: "own-t1",
  name: "Creeper Cosy",
  madeFrom: "Cosy",
  look: "cosy",
  alertSet: "cosy",
  parts: builtInThemeParts("cosy"),
  origin: builtInThemeParts("cosy"),
  picture: null,
  font: null,
  created: 1,
  updated: 1,
  ...over,
});

describe("themes of your own: settings", () => {
  it("starts every copy and a theme from scratch with settings the schema takes, with the card's accent and font", () => {
    for (const id of OVERLAY_THEME_IDS) {
      expect(ownThemePartsSchema.safeParse(builtInThemeParts(id)).success, id).toBe(true);
      expect(builtInThemeParts(id).chat.accent).toBe(BUILT_IN_ACCENTS[id]);
    }
    const tweaked = builtInThemeParts("cosy", { accent: "#6FA88A", font: "rounded" });
    expect(tweaked.alerts).toMatchObject({ accent: "#6fa88a", font: "rounded" });
    // S-O08: dark see-through cards, white text, small rounded corners, a soft shadow, no border, the System font.
    expect(scratchThemeParts().widgets).toMatchObject({
      text: "#ffffff",
      fill: "colour",
      opacity: 86,
      corners: 15,
      shadow: "soft",
      borderWidth: 0,
      font: "system",
    });
    expect(ownThemeSchema.safeParse(theme()).success).toBe(true);
    // Refused: a colour that isn't one, sizes out of range, a picture by path.
    const bad = (alerts: object) =>
      ownThemePartsSchema.safeParse({ ...builtInThemeParts("clean"), alerts: { ...builtInThemeParts("clean").alerts, ...alerts } }).success;
    expect(bad({ text: "red" })).toBe(false);
    expect(bad({ size: 400 })).toBe(false);
    expect(bad({ borderWidth: 13 })).toBe(false);
    expect(
      ownThemeSchema.safeParse(theme({ picture: { asset: "../../secret.png", name: "x", format: "png", bytes: 1, width: 1, height: 1, added: 1 } })).success,
    ).toBe(false);
    expect(
      themeFileSettingsSchema.safeParse({
        format: "showsteward-theme",
        version: 1,
        name: "x",
        madeFrom: null,
        look: "cosy",
        alertSet: "cosy",
        parts: builtInThemeParts("cosy"),
        picture: null,
        font: null,
        code: "alert(1)",
      }).success,
    ).toBe(false);
  });

  it("reach a widget's CSS as the values every theme is drawn with, its own settings among them", () => {
    const parts = builtInThemeParts("cosy");
    parts.alerts = { ...parts.alerts, fill: "picture", fit: "tile", font: "own", borderWidth: 4, borderColour: "#23461A", shadow: "hard", size: 110 };
    parts.chat = { ...parts.chat, fill: "none", shadow: "soft" };
    const style = (own: PlayerOwnLook, part: OwnThemePart) =>
      themeStyle(drawnTheme({ look: "cosy", accent: null, font: "theme", own }), { part, size: null, align: "left" }, (id) => `/assets/${id}`);
    const own = { parts, picture: "abc.png", font: { asset: "f1.ttf", family: "BlockyCraft" }, knobs: { edge: "#23461A", sparkle: 3 } };
    expect(style(own, "alerts")).toMatchObject({
      "--ss-card": 'url("/assets/abc.png") 0 0 / auto repeat, #fff4ea',
      "--ss-border": "4px solid #23461a",
      // Cosy's own hard shadow, in the colour its edge has been given.
      "--ss-shadow": "0 7px 0 var(--ss-x-edge)",
      "--ss-size": "1.1",
      "--ss-text-shadow": "none",
      "--ss-x-edge": "#23461a",
      // Not set, so as Cosy has it. One Cosy hasn't got goes nowhere.
      "--ss-x-track": "#f3ddcb",
    });
    expect(style(own, "alerts")).not.toHaveProperty("--ss-x-sparkle");
    expect(style(own, "alerts")["--ss-font"]).toMatch(/^"ss-font-f1\.ttf", /);
    // With no card behind the words, the shadow falls on the words.
    expect(style(own, "chat")).toMatchObject({ "--ss-card": "none", "--ss-shadow": "none", "--ss-text-shadow": "0 4px 10px #000000e6, 0 0 31px #00000099" });
    expect(style(own, "now-playing")["--ss-card"]).toBe("#fff4ea");
    // A picture that has gone draws the part's colour.
    expect(style({ parts, picture: null, font: null }, "alerts")["--ss-card"]).toBe("#fff4ea");
  });

  it("draw a widget's words as large as the theme has them, a widget's own size as a share of that, and plain words just as large as they are set", () => {
    const size = (look: OverlayThemeId, more: { part?: OwnThemePart; size?: number; exact?: true } = {}) =>
      themeStyle(drawnTheme({ look, accent: null, font: "theme" }), { part: "widgets", size: null, align: "left", ...more }, null)["--ss-size"];
    expect([size("marquee"), size("marquee", { part: "now-playing" }), size("marquee", { part: "alerts" }), size("pit-board")]).toEqual([
      "0.7",
      "0.62",
      "1",
      "1",
    ]);
    expect([size("marquee", { size: 1.5 }), size("pit-board", { size: 1.5 }), size("marquee", { size: 1.25, exact: true })]).toEqual(["1.05", "1.5", "1.25"]);
  });

  it("have a smaller shadow behind a widget's card than behind an alert's, which is far bigger", () => {
    const shadow = (part: OwnThemePart) =>
      themeStyle(drawnTheme({ look: "cosy", accent: null, font: "theme" }), { part, size: null, align: "left" }, null)["--ss-shadow"];
    expect([shadow("widgets"), shadow("alerts")]).toEqual([
      "0 4px 0 var(--ss-x-edge), 0 6px 12px #32190f47",
      "0 11px 0 var(--ss-x-edge), 0 27px 46px #32190f47",
    ]);
  });

  it("have every font a theme is drawn in to choose from", () => {
    const own = OWN_THEME_FONTS.filter((f) => !["system", "rounded", "condensed", "typewriter", "own"].includes(f));
    expect(THEME_FONTS.map((f) => f.id)).toEqual(own);
  });

  it("lists the theme's colours once each, names files and free names, and resolves the theme in use", () => {
    expect(coloursInTheme(builtInThemeParts("clean"))).toEqual(["#FFFFFF"]);
    expect(coloursInTheme(builtInThemeParts("cosy"))).toEqual(["#5A4636", "#D9779A", "#FFF4EA"]);
    expect(themeFileName("Creeper Cosy")).toBe("creeper-cosy.showsteward-theme");
    expect(themeFileName("!!!")).toBe("theme.showsteward-theme");
    const taken = new Set(["Midnight Arcade", "Midnight Arcade (2)"]);
    expect(freeThemeName("Midnight Arcade", (n) => taken.has(n))).toBe("Midnight Arcade (3)");

    const mine = theme();
    const resolved = resolveOverlayTheme({ theme: mine.id, tweaks: {}, picks: {} }, [mine]);
    expect(resolved).toMatchObject({ look: "cosy", own: { parts: mine.parts, picture: null, font: null } });
    expect(playerThemeSchema.safeParse(resolved).success).toBe(true);
    // One that has been deleted draws as Marquee.
    expect(resolveOverlayTheme({ theme: "own-gone", tweaks: {}, picks: {} }, [mine])).toMatchObject({ look: "marquee" });
  });
});
