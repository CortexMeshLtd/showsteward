/** How a theme looks, in the words of its page: "Chat's border" is "6 px, green". Read from a saved theme, and from what the overlay draws. */
import { expect } from "vitest";
import {
  builtInThemeParts,
  OVERLAY_THEMES,
  OWN_THEME_FONT_LABELS,
  OWN_THEME_PART_LABELS,
  OWN_THEME_PARTS,
  type OverlayThemeId,
  type OwnThemeFont,
  type OwnThemePart,
  type OwnThemeParts,
  type OwnThemePartStyle,
} from "../../../packages/protocol/src/index.js";

/** Its picture and its font are by their names. `from`: the theme of ShowSteward's that it is drawn from. */
export interface ThemeLook {
  readonly from: OverlayThemeId;
  readonly parts: OwnThemeParts;
  readonly picture: string | null;
  readonly font: string | null;
}

/** The colours a scenario has a word for. The others are as they are written: "#6fd8ee". */
export const COLOURS: Readonly<Record<string, string>> = {
  red: "#e02424",
  green: "#2fa84f",
  blue: "#2f6fe0",
  gold: "#f2c14b",
  white: "#ffffff",
  black: "#000000",
};
const accentsOf = (theme: OverlayThemeId): Record<string, string> =>
  Object.fromEntries(OVERLAY_THEMES.find(({ id }) => id === theme)!.accents.map(({ name, colour }) => [name, colour]));
export function colourOf(said: string, theme: OverlayThemeId): string {
  const colour = COLOURS[said] ?? accentsOf(theme)[said] ?? said;
  if (!/^#[0-9a-f]{6}$/i.test(colour))
    throw new Error(`"${said}" is no colour. There are: ${[...Object.keys(COLOURS), ...Object.keys(accentsOf(theme))].join(" · ")}`);
  return colour.toLowerCase();
}
/** `like`: how a scenario says it, where one colour has two names. */
export const inWords = (colour: string, theme: OverlayThemeId, like = ""): string => {
  if (like.toLowerCase() === colour.toLowerCase()) return like;
  const names = Object.entries({ ...COLOURS, ...accentsOf(theme), [colour]: colour }).filter(([, is]) => is.toLowerCase() === colour.toLowerCase());
  return (names.find(([name]) => name === like) ?? names[0])![0];
};

/** One of ShowSteward's fonts by its name; any other name is that of the theme's own font. */
export const fontOf = (said: string): OwnThemeFont => (Object.entries(OWN_THEME_FONT_LABELS).find(([, name]) => name === said)?.[0] ?? "own") as OwnThemeFont;

type Style = OwnThemePartStyle;
interface Part {
  get(style: Style, look: ThemeLook): string;
  set(is: string, theme: OverlayThemeId): Partial<Style>;
}
const number = (is: string): number => {
  const found = /^(\d+) ?(?:px|%)?$/.exec(is);
  if (!found) throw new Error(`"${is}" is no number of px or %`);
  return Number(found[1]);
};
const SETTINGS: Readonly<Record<string, Part>> = {
  accent: { get: ({ accent }, { from }) => inWords(accent, from), set: (is, from) => ({ accent: colourOf(is, from) }) },
  text: { get: ({ text }, { from }) => inWords(text, from), set: (is, from) => ({ text: colourOf(is, from) }) },
  font: {
    get: ({ font }, look) => (font === "own" ? (look.font ?? "a font that isn't there") : OWN_THEME_FONT_LABELS[font]),
    set: (is) => ({ font: fontOf(is) }),
  },
  size: { get: ({ size }) => `${size}%`, set: (is) => ({ size: number(is) }) },
  corners: { get: ({ corners }) => `${corners} px`, set: (is) => ({ corners: number(is) }) },
  border: {
    get: ({ borderWidth, borderColour }, { from }) => `${borderWidth} px, ${inWords(borderColour, from)}`,
    set: (is, from) => {
      const [width = "", colour] = is.split(", ");
      return { borderWidth: number(width), ...(colour ? { borderColour: colourOf(colour, from) } : {}) };
    },
  },
  shadow: { get: ({ shadow }) => shadow, set: (is) => ({ shadow: is.toLowerCase() as Style["shadow"] }) },
  opacity: { get: ({ opacity }) => `${opacity}%`, set: (is) => ({ opacity: number(is) }) },
  fill: {
    get: ({ fill }) => ({ none: "nothing", colour: "a plain colour", gradient: "two colours", picture: "a picture" })[fill],
    set: (is) => ({ fill: ({ nothing: "none", "a plain colour": "colour", "two colours": "gradient" } as const)[is] ?? "picture" }),
  },
  /** What one plain colour behind its words is. */
  "fill colour": { get: ({ colour }, { from }) => inWords(colour, from), set: (is, from) => ({ fill: "colour", colour: colourOf(is, from) }) },
  picture: {
    get: ({ fill }, { picture }) => (fill === "picture" && picture ? picture : "none"),
    set: (is) => ({ fill: is === "none" ? "colour" : "picture" }),
  },
};

/** "Chat's border", "Widgets' accent"; and "Border" alone, of the part that its page opens at. */
export function settingOf(what: string): { part: OwnThemePart; name: string } | null {
  for (const part of OWN_THEME_PARTS) {
    const label = OWN_THEME_PART_LABELS[part];
    const its = `${label}${label.endsWith("s") ? "'" : "'s"} `;
    if (what.startsWith(its)) return known(part, what.slice(its.length));
  }
  return known("alerts", what);
}
/** Null: it is no part of how the theme looks. Whoever knows it says so (steps/shared/my-themes.ts). */
function known(part: OwnThemePart, what: string): { part: OwnThemePart; name: string } | null {
  // What the card of a built-in theme calls it.
  const name = { Colour: "accent", "text colour": "text", fill: "fill" }[what] ?? what.toLowerCase();
  return name in SETTINGS ? { part, name } : null;
}
export const partCalled = (label: string): OwnThemePart | undefined => OWN_THEME_PARTS.find((part) => OWN_THEME_PART_LABELS[part] === label);

export const setIn = (parts: OwnThemeParts, part: OwnThemePart, name: string, is: string, from: OverlayThemeId): OwnThemeParts => ({
  ...parts,
  [part]: { ...parts[part], ...SETTINGS[name]!.set(is, from) },
});
/** What it says of one setting, in as many words as `like` has: "6 px", or "6 px, green". "Neon's own": as that theme comes. */
export function saysOf(look: ThemeLook, part: OwnThemePart, name: string, like: string): string {
  const says = (one: ThemeLook): string => {
    const is = SETTINGS[name]!.get(one.parts[part], one);
    if (name === "picture" && !/\.\w+/.test(like)) return is.replace(/\.\w+$/, "");
    return name === "border" && !like.includes(",") ? is.split(", ")[0]! : is;
  };
  const is = says(look);
  const [, theirs] = /^(.*)'s own$/.exec(like) ?? [];
  if (theirs === undefined) return is;
  const theme = OVERLAY_THEMES.find((one) => one.name === theirs);
  if (!theme) throw new Error(`ShowSteward has no theme "${theirs}"`);
  expect(look.from).toBe(theme.id);
  return is === says({ ...look, parts: builtInThemeParts(theme.id) }) ? like : is;
}
