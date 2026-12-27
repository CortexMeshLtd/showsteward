/**
 * Colours that follow the overlay's theme, and the fonts an animation can name (animation
 * documents, version 2; mock-ups S-A03, S-A05, S-A10, S-A13).
 *
 * Theme colours (S-A05 "Colours: Match my theme"): a colour in a document is either written out
 * ("#ff5fa8") or names one of a small fixed set of roles ({ theme: "accent" }). The overlay page
 * takes each role from its theme's custom properties on `.ss-stage` (packages/player/page/
 * player.css), so an animation made with theme colours changes with the theme. Pure code (the
 * flashing check, editor swatches) uses the Marquee theme's values, which are also the page's
 * defaults.
 *
 * Fonts (S-A10's font menu, S-A03's Fonts tab, S-A13): a text layer's font is one of
 * - "built-in": a font that ships with ShowSteward (S-A03 "Built-in · open licence · can be
 *   shared"). Their files are built-in assets, with their credits and licence on record (decision
 *   record 15): the page loads them from /assets/<id> before showing text in them, and asks for
 *   the family by name as well, so a file that will not load falls back to an installed copy.
 * - "system": a font on this computer (S-A13: "It cannot be packed in, so people without it will
 *   see Nunito instead").
 * - "asset": a font file of the streamer's own in the media library (S-A03 "BlockyCraft.ttf").
 */

/** The theme colour roles, in the order S-A05 shows its swatches. */
export const THEME_COLOUR_ROLES = ["accent", "accent-2", "text", "card"] as const;
export type ThemeColourRole = (typeof THEME_COLOUR_ROLES)[number];

/** A colour for each role, "#rrggbb". */
export type ThemeColours = Readonly<Record<ThemeColourRole, string>>;

export interface ThemeColourInfo {
  readonly role: ThemeColourRole;
  /** What the editor calls it. */
  readonly label: string;
  /** The overlay page's custom property that holds it (player.css, on .ss-stage). */
  readonly property: string;
}

export const THEME_COLOUR_INFO: readonly ThemeColourInfo[] = [
  { role: "accent", label: "Accent", property: "--ss-accent" },
  { role: "accent-2", label: "Second accent", property: "--ss-accent-2" },
  { role: "text", label: "Text", property: "--ss-card-fg" },
  { role: "card", label: "Card", property: "--ss-card" },
];

/** The Marquee theme (O-01; S-A05's swatches: lights, small line, name, card). Also the page's defaults. */
export const MARQUEE_THEME_COLOURS: ThemeColours = {
  accent: "#ff5fa8",
  "accent-2": "#6fd8ee",
  text: "#ffffff",
  card: "#150a18",
};

/** A colour as a document holds it: written out, or a theme role with an optional opacity. */
export type ColourValue = string | { readonly theme: ThemeColourRole; readonly alpha?: number | undefined };

const HEX = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const hex2 = (v: number) =>
  Math.round(Math.min(255, Math.max(0, v)))
    .toString(16)
    .padStart(2, "0");

/** "#rrggbb" or "#rrggbbaa" for a document colour, with theme roles taken from `theme`. */
export function resolveColour(colour: ColourValue, theme: ThemeColours = MARQUEE_THEME_COLOURS): string {
  if (typeof colour === "string") return colour.toLowerCase();
  const base = (HEX.test(theme[colour.theme]) ? theme[colour.theme] : MARQUEE_THEME_COLOURS[colour.theme]).toLowerCase().slice(0, 7);
  const alpha = colour.alpha;
  return alpha === undefined || alpha >= 1 ? base : `${base}${hex2(alpha * 255)}`;
}

/** [r, g, b, a], each 0 to 1, of a "#rrggbb" or "#rrggbbaa" colour. */
export function colourChannels(hex: string): [number, number, number, number] {
  const v = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return [v(1), v(3), v(5), hex.length >= 9 ? v(7) : 1];
}

/** WCAG relative luminance of a colour, 0 (black) to 1 (white); its own opacity is ignored. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = colourChannels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * S-A05 "Match my theme": the role a written-out colour matches in this theme (same red, green and
 * blue; its own opacity is kept as `alpha`), or the colour unchanged.
 */
export function matchThemeColour(colour: ColourValue, theme: ThemeColours = MARQUEE_THEME_COLOURS): ColourValue {
  if (typeof colour !== "string") return colour;
  const rgb = colour.toLowerCase().slice(0, 7);
  const role = THEME_COLOUR_ROLES.find((r) => theme[r].toLowerCase().slice(0, 7) === rgb);
  if (!role) return colour;
  const alpha = colour.length === 9 ? Math.round((parseInt(colour.slice(7, 9), 16) / 255) * 1000) / 1000 : undefined;
  return alpha === undefined || alpha >= 1 ? { theme: role } : { theme: role, alpha };
}

// ---- Fonts ----

export interface BuiltInFont {
  readonly id: string;
  /** The family name, as S-A10's menu shows it and as the page asks for it. */
  readonly family: string;
  /**
   * The upright font file in the built-in assets (served at /assets/<id>), or null while none is
   * bundled. A file is added only with its credits and licence on record (packages/core/src/assets/built-in.ts).
   */
  readonly asset: string | null;
  /** The italic file, or null: the font has no italic, so the editor offers none and text stays upright. */
  readonly italicAsset: string | null;
  /**
   * The weights the files cover, lowest and highest, as the page declares them to the browser. A
   * variable font is one file for its whole range; outside it (or for a one-weight font) the
   * browser makes the weight itself.
   */
  readonly weightRange: readonly [number, number];
  /** SPDX id of the font's licence (the file's OFL text ships beside it). */
  readonly licence: string;
  /** Who made it, as they ask to be credited. */
  readonly designer: string;
  /** Weights the family offers (the page lets the browser make others). */
  readonly weights: readonly number[];
}

/**
 * The built-in fonts the mock-ups name (S-A03 and S-A10: Bungee and Nunito, "open licence · can
 * be shared"; S-A13: Bungee is packed into an export, and Nunito is what people without a
 * computer's font see). Nunito is a variable font: one file covers every weight from 200 to 1000.
 */
export const BUILT_IN_FONTS: readonly BuiltInFont[] = [
  {
    id: "bungee",
    family: "Bungee",
    asset: "bungee.ttf",
    italicAsset: null,
    weightRange: [400, 400],
    licence: "OFL-1.1",
    designer: "David Jonathan Ross",
    weights: [400],
  },
  {
    id: "nunito",
    family: "Nunito",
    asset: "nunito.ttf",
    italicAsset: "nunito-italic.ttf",
    weightRange: [200, 1000],
    licence: "OFL-1.1",
    designer: "Vernon Adams, Cyreal and Jacques Le Bailly",
    weights: [200, 300, 400, 500, 600, 700, 800, 900],
  },
];
export const BUILT_IN_FONT_IDS = ["bungee", "nunito"] as const;
export type BuiltInFontId = (typeof BUILT_IN_FONT_IDS)[number];

/** S-A13: what people see when a font is not on their computer. */
export const FALLBACK_FONT: BuiltInFontId = "nunito";

export function builtInFont(id: string): BuiltInFont | undefined {
  return BUILT_IN_FONTS.find((f) => f.id === id);
}

/**
 * Whether a font has an italic of its own: a built-in font does when it ships an italic file
 * (Bungee does not). Null when it is not known here: a font on the computer or a streamer's own
 * file. Italic text in a font without one stays upright; its letters are never slanted for it.
 */
export function fontHasItalic(face: { readonly kind: string; readonly id?: string }): boolean | null {
  if (face.kind !== "built-in") return null;
  const font = builtInFont(face.id ?? "");
  return font ? font.italicAsset !== null : null;
}
