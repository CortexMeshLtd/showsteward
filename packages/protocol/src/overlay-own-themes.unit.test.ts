import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ACCENTS,
  builtInThemeParts,
  coloursInTheme,
  freeThemeName,
  OVERLAY_THEME_IDS,
  ownThemeCssVars,
  ownThemePartsSchema,
  ownThemeSchema,
  playerThemeSchema,
  resolveOverlayTheme,
  scratchThemeParts,
  themeFileName,
  themeFileSettingsSchema,
  type OwnTheme,
} from "./index.js";

const units = { px: (n: number) => `${n}px`, asset: (id: string) => `/assets/${id}` };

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

  it("draws each part from custom properties, the page's and the window's alike", () => {
    const parts = builtInThemeParts("cosy");
    parts.alerts = { ...parts.alerts, fill: "picture", fit: "tile", font: "own", borderWidth: 4, borderColour: "#23461A", shadow: "hard", size: 110 };
    parts.chat = { ...parts.chat, fill: "none", shadow: "soft" };
    const vars = ownThemeCssVars({ parts, picture: "abc.png", font: { asset: "f1.ttf", family: "BlockyCraft" } }, units);
    expect(vars).toMatchObject({
      "--ss-own-alerts-bg": 'url("/assets/abc.png") 0 0 / auto repeat, #fff4ea',
      "--ss-own-alerts-border": "4px solid #23461a",
      "--ss-own-alerts-shadow": "12px 12px 0 #00000073",
      "--ss-own-alerts-scale": "1.1",
      "--ss-own-chat-bg": "none",
      "--ss-own-chat-shadow": "none",
      "--ss-own-np-bg": "#fff4ea",
    });
    expect(vars["--ss-own-alerts-font"]).toMatch(/^"ss-font-f1\.ttf", /);
    // With no card behind the words, the shadow falls on the words.
    expect(vars["--ss-own-chat-text-shadow"]).toBe("0 4px 10px #000000e6, 0 0 31px #00000099");
    expect(vars["--ss-own-alerts-text-shadow"]).toBe("none");
    // A picture that has gone draws the part's colour.
    expect(ownThemeCssVars({ parts, picture: null, font: null }, units)["--ss-own-alerts-bg"]).toBe("#fff4ea");
  });

  it("lists the theme's colours once each, names files and free names, and resolves the theme in use", () => {
    expect(coloursInTheme(builtInThemeParts("clean"))).toEqual(["#FFFFFF"]);
    expect(coloursInTheme(builtInThemeParts("cosy"))).toEqual(["#5A4636", "#D9779A", "#FFF4EA"]);
    expect(themeFileName("Creeper Cosy")).toBe("creeper-cosy.showsteward-theme");
    expect(themeFileName("!!!")).toBe("theme.showsteward-theme");
    const taken = new Set(["Midnight Arcade", "Midnight Arcade (2)"]);
    expect(freeThemeName("Midnight Arcade", (n) => taken.has(n))).toBe("Midnight Arcade (3)");

    const mine = theme();
    const resolved = resolveOverlayTheme({ theme: mine.id, tweaks: {} }, [mine]);
    expect(resolved).toMatchObject({ look: "cosy", own: { parts: mine.parts, picture: null, font: null } });
    expect(playerThemeSchema.safeParse(resolved).success).toBe(true);
    // One that has been deleted draws as Marquee.
    expect(resolveOverlayTheme({ theme: "own-gone", tweaks: {} }, [mine])).toMatchObject({ look: "marquee" });
  });
});
