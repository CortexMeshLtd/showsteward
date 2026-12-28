/**
 * What each of the overlay's own themes is, apart from its HTML (packages/player/src/themes/<id>, decision 91): its name,
 * its settings as the quick edit screen has them, the settings only it has, its fonts and how its alerts come and go.
 *
 * Everything that lists the themes reads them from here. A new one is an id in OVERLAY_THEME_IDS, an entry here, and its
 * HTML; nothing else names a theme.
 */
import { MARQUEE_THEME_COLOURS } from "./animation-look.js";
import type { OwnThemeFont, OwnThemeParts } from "./overlay-player.js";
import { themeParts, type OverlayThemeInfo, type ThemeFacts } from "./theme-facts.js";
import { OVERLAY_THEME_IDS, OWN_THEME_PARTS, THEME_GAMES, type OverlayThemeId, type ThemeGame } from "./theme-ids.js";
import { AMMO_CRATE } from "./themes/ammo-crate.js";
import { PAINTBALL } from "./themes/paintball.js";
import { STANDING_STONE } from "./themes/standing-stone.js";
import { STAINED_GLASS } from "./themes/stained-glass.js";
import { PATCHWORK } from "./themes/patchwork.js";
import { BLUEPRINT } from "./themes/blueprint.js";
import { NIGHT_TAPE } from "./themes/night-tape.js";
import { BRAMBLE } from "./themes/bramble.js";
import { PIT_BOARD } from "./themes/pit-board.js";
import { HERITAGE_STRIPES } from "./themes/heritage-stripes.js";

export { themeParts, type OverlayThemeInfo, type ThemeAlertSet, type ThemeFacts } from "./theme-facts.js";

/** Words and edges for a widget that takes little of the stream. Alerts and tags keep theirs. */
const COMPACT = { size: 70, corners: 12, borderWidth: 2 } as const;
const COMPACT_NOW_PLAYING = { size: 62 } as const;
/** The same for a theme that says no more than that: one from scratch. */
export const COMPACT_SIZES = { widgets: { size: COMPACT.size }, chat: { size: COMPACT.size }, "now-playing": COMPACT_NOW_PLAYING } as const;
const COMPACT_SHADOWS = {
  soft: { box: "0 3px 14px #00000073", text: "0 2px 5px #000000e6, 0 0 14px #00000099" },
  glow: { box: "0 0 18px color-mix(in srgb, var(--ss-main) 60%, transparent)", text: "0 0 10px var(--ss-main)" },
  hard: { box: "5px 5px 0 #00000073", text: "2px 2px 0 #000000b3" },
} as const satisfies OverlayThemeInfo["widgetShadows"];

const THEMES: Readonly<Record<OverlayThemeId, ThemeFacts>> = {
  marquee: {
    name: "Marquee",
    line: "Cinema sign: dark card, pink and cyan lights, wide capitals.",
    game: "any",
    accents: [
      { colour: "#ff5fa8", name: "Pink" },
      { colour: "#ffb347", name: "Amber" },
      { colour: "#6fd8ee", name: "Cyan" },
      { colour: "#a98bff", name: "Violet" },
    ],
    parts: (accent) =>
      themeParts(
        {
          text: "#ffffff",
          accent: "#6fd8ee",
          corners: 21,
          borderWidth: 4,
          borderColour: accent,
          shadow: "glow",
          fill: "gradient",
          colour: "#150a18",
          top: "#200c22",
          bottom: "#100713",
          opacity: 94,
        },
        {
          alerts: { corners: 23 },
          widgets: COMPACT,
          "now-playing": { ...COMPACT, ...COMPACT_NOW_PLAYING },
          chat: { accent, size: COMPACT.size, corners: 5, borderWidth: 0, shadow: "none" },
        },
      ),
    knobs: [
      { key: "name", label: "Names on alerts", kind: "font", value: "bungee" },
      { key: "bulbs", label: "Warm lights", kind: "colour", value: "#ffe6b0" },
    ],
    alertWay: null,
    alertSet: {
      title: "Marquee Lights",
      description: "Matches the Marquee theme. Cinema sign, pink and cyan lights.",
      blurb: "Cinema sign, bright lights",
      sounds: { subscription: "curtain-up", resub: "curtain-up", gift: "ticket-booth", "catch-up": "curtain-up" },
      colours: MARQUEE_THEME_COLOURS,
    },
    shadows: {
      glow: { box: "0 0 46px color-mix(in srgb, var(--ss-main) 45%, transparent)", alert: "0 0 92px color-mix(in srgb, var(--ss-main) 45%, transparent)" },
    },
    widgetShadows: COMPACT_SHADOWS,
  },
  clean: {
    name: "Clean",
    line: "Minimal and see-through. White text with a soft shadow; works over any game.",
    game: "any",
    accents: [
      { colour: "#ffffff", name: "White" },
      { colour: "#ff5fa8", name: "Pink" },
      { colour: "#6fd8ee", name: "Cyan" },
      { colour: "#f2b84b", name: "Amber" },
    ],
    parts: (accent) => themeParts({ text: "#ffffff", accent, shadow: "soft", borderColour: accent, colour: "#1b2b3a" }, COMPACT_SIZES),
    knobs: [
      { key: "line", label: "Line beside the words", kind: "slider", value: 6, min: 0, max: 20, unit: "px" },
      { key: "glass", label: "Dark parts of the wheel", kind: "colour", value: "#121216" },
      { key: "second", label: "Second outcome of a prediction", toldTo: "widgets", kind: "colour", value: "#9fd8ff" },
    ],
    alertWay: null,
    alertSet: {
      title: "Soft Pop",
      description: "Matches the Clean theme. White text, soft shadow, works over any game.",
      blurb: "See-through, quiet",
      colours: { accent: "#ffffff", "accent-2": "#e6ecf5", text: "#ffffff", card: "#1b2b3a" },
    },
    widgetShadows: COMPACT_SHADOWS,
  },
  neon: {
    name: "Neon",
    line: "Saturated glow outlines, bold italic type, high energy.",
    game: "any",
    accents: [
      { colour: "#39f3ff", name: "Electric blue" },
      { colour: "#ff4fd8", name: "Hot pink" },
      { colour: "#7dff6b", name: "Lime" },
      { colour: "#ff8a3d", name: "Orange" },
    ],
    parts: (accent) =>
      themeParts(
        {
          text: "#ffffff",
          accent: "#ff4fd8",
          corners: 6,
          borderWidth: 6,
          borderColour: accent,
          shadow: "glow",
          fill: "colour",
          colour: "#060418",
          top: "#060418",
          bottom: "#060418",
          opacity: 76,
        },
        {
          alerts: { colour: "#0b1125", top: "#0b1125", bottom: "#0b1125", opacity: 100 },
          widgets: { ...COMPACT, corners: 5 },
          "now-playing": { ...COMPACT, ...COMPACT_NOW_PLAYING, corners: 5 },
          chat: { accent, size: COMPACT.size, corners: 4, borderWidth: 0, shadow: "none", opacity: 85 },
        },
      ),
    knobs: [
      { key: "number", label: "Big numbers", kind: "colour", value: "#f6ff5c" },
      { key: "name", label: "Names on alerts", kind: "font", value: "bungee" },
    ],
    alertWay: null,
    alertSet: {
      title: "Arcade",
      description: "Matches the Neon theme. Glowing outlines, bold italics, high energy.",
      blurb: "Glow, high energy",
      // The arcade: coins, tickets, the airhorn.
      sounds: {
        follow: "coin-drop",
        subscription: "fanfare",
        resub: "fanfare",
        gift: "ticket-booth",
        raid: "airhorn",
        reward: "coin-drop",
        "hype-train": "airhorn",
        "catch-up": "fanfare",
        "small-cheer": "coin-drop",
        "gift-storm": "airhorn",
        milestone: "coin-drop",
      },
      colours: { accent: "#39f3ff", "accent-2": "#f6ff5c", text: "#ffffff", card: "#080a1e" },
    },
    shadows: {
      glow: {
        box: "0 0 31px var(--ss-main), inset 0 0 27px color-mix(in srgb, var(--ss-main) 35%, transparent)",
        alert: "0 0 61px var(--ss-main), inset 0 0 27px color-mix(in srgb, var(--ss-main) 35%, transparent)",
      },
    },
    widgetShadows: { ...COMPACT_SHADOWS, glow: { box: "0 0 13px var(--ss-main), inset 0 0 12px color-mix(in srgb, var(--ss-main) 35%, transparent)" } },
  },
  cosy: {
    name: "Cosy",
    line: "Soft pastel cards, rounded type, gentle motion.",
    game: "any",
    accents: [
      { colour: "#d9779a", name: "Rose" },
      { colour: "#6fa88a", name: "Sage" },
      { colour: "#d98a3a", name: "Honey" },
      { colour: "#7f8fd9", name: "Bluebell" },
    ],
    parts: (accent) =>
      themeParts(
        {
          text: "#5a4636",
          accent,
          corners: 46,
          borderColour: "#ecc3a8",
          shadow: "soft",
          fill: "colour",
          colour: "#fff4ea",
          top: "#fff4ea",
          bottom: "#f3ddcb",
        },
        {
          alerts: { corners: 69 },
          widgets: { size: COMPACT.size, corners: 17 },
          "now-playing": { ...COMPACT_NOW_PLAYING, corners: 17 },
          chat: { size: COMPACT.size, corners: 15, shadow: "hard" },
        },
      ),
    knobs: [
      { key: "edge", label: "Lower edge", kind: "colour", value: "#f0cdb0" },
      { key: "track", label: "Empty part of a bar", kind: "colour", value: "#f3ddcb" },
      { key: "second", label: "Second outcome of a prediction", toldTo: "widgets", kind: "colour", value: "#7fb69a" },
    ],
    alertWay: null,
    alertSet: {
      title: "Fireside",
      description: "Matches the Cosy theme. Soft pastel cards and gentle movement.",
      blurb: "Soft and gentle",
      colours: { accent: "#d9779a", "accent-2": "#7fb69a", text: "#5a4636", card: "#fff4ea" },
    },
    shadows: { soft: { box: "0 11px 0 var(--ss-x-edge), 0 27px 46px #32190f47" }, hard: { box: "0 7px 0 var(--ss-x-edge)" } },
    widgetShadows: { ...COMPACT_SHADOWS, soft: { box: "0 4px 0 var(--ss-x-edge), 0 6px 12px #32190f47" }, hard: { box: "0 3px 0 var(--ss-x-edge)" } },
  },
  "ammo-crate": AMMO_CRATE,
  paintball: PAINTBALL,
  "standing-stone": STANDING_STONE,
  "stained-glass": STAINED_GLASS,
  patchwork: PATCHWORK,
  blueprint: BLUEPRINT,
  "night-tape": NIGHT_TAPE,
  bramble: BRAMBLE,
  "pit-board": PIT_BOARD,
  "heritage-stripes": HERITAGE_STRIPES,
};

export const overlayTheme = (id: OverlayThemeId): OverlayThemeInfo => ({ id, ...THEMES[id] });
/** Every theme, in the order the Themes page has them. */
export const OVERLAY_THEMES: readonly OverlayThemeInfo[] = OVERLAY_THEME_IDS.map(overlayTheme);

const GAME_NAMES: Readonly<Record<ThemeGame, string>> = {
  any: "Any game",
  shooters: "Shooters",
  fantasy: "Fantasy",
  cosy: "Cosy games",
  horror: "Horror",
  racing: "Racing",
};
/** The built-in themes by the kind of game they are made for: at most a handful in each. */
export const THEMES_BY_GAME: readonly { readonly game: ThemeGame; readonly name: string; readonly themes: readonly OverlayThemeInfo[] }[] = THEME_GAMES.map(
  (game) => ({
    game,
    name: GAME_NAMES[game],
    themes: OVERLAY_THEMES.filter((t) => t.game === game),
  }),
);

/** The accent each theme draws in (S-O01's first swatch). */
export const BUILT_IN_ACCENTS = Object.fromEntries(OVERLAY_THEMES.map((t) => [t.id, t.accents[0]!.colour])) as Readonly<Record<OverlayThemeId, string>>;

/** Its parts as the streamer has them on its card: with their accent, and their font in place of its own. */
export function themePartsOf(id: OverlayThemeId, accent: string | null, font: OwnThemeFont | null): OwnThemeParts {
  const parts = THEMES[id].parts((accent ?? BUILT_IN_ACCENTS[id]).toLowerCase());
  return font === null ? parts : (Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, { ...parts[p], font }])) as OwnThemeParts);
}
