/**
 * How a theme's settings reach its HTML (decision 91): the values of the CSS variables every widget and alert is drawn
 * with, worked out here and nowhere else. The overlay page, a look in its closed frame, the Studio's previews and an
 * exported theme page all read these, so a colour picked on the quick edit screen is the same colour in all of them.
 *
 * Only checked colours, whole numbers, font lists of ShowSteward's own and the theme's shadows go in. A picture is named by
 * its asset id, never a path.
 */
import type { OverlayThemeInfo } from "./overlay-themes.js";
import { overlayTheme, themePartsOf } from "./overlay-themes.js";
import type { OverlayThemeId } from "./theme-ids.js";
import type { OwnThemeFont, OwnThemePart, OwnThemePartStyle, OwnThemeParts, PlayerOwnLook, PlayerTheme } from "./overlay-player.js";
import { THEME_FONTS, themeFont, themeFontAlias } from "./theme-fonts.js";
import { knobValue, type ThemeKnob, type ThemeKnobValue, type ThemeKnobValues } from "./theme-knobs.js";
import type { LookState, LookStyle } from "./widget-look-rules.js";

const NUNITO = '"ss-builtin-nunito", "Nunito", "Segoe UI", sans-serif';
const STACKS: Readonly<Partial<Record<OwnThemeFont, string>>> = {
  system: 'system-ui, "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "ss-builtin-nunito", "Nunito", sans-serif',
  condensed: '"Bahnschrift SemiCondensed", "Bahnschrift Condensed", "Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", sans-serif',
  typewriter: '"American Typewriter", "Courier Prime", "Courier New", ui-monospace, monospace',
  nunito: NUNITO,
};

/** The name a theme's own font file is loaded under (FontFace), on the page and in the window: the same as an animation's font file (player.ts). */
export const ownFontAlias = (asset: string): string => `ss-font-${asset}`;

/** A font as a CSS font list. A theme's own file falls back to Nunito until it loads, or when it is gone. */
export function ownFontStack(font: OwnThemeFont, own: PlayerOwnLook["font"]): string {
  if (font === "own") return own ? `"${ownFontAlias(own.asset)}", ${NUNITO}` : NUNITO;
  const file = STACKS[font] === undefined ? themeFont(font) : undefined;
  return STACKS[font] ?? (file ? `"${themeFontAlias(file.id)}", "${file.name}", ${NUNITO}` : NUNITO);
}
const isFont = (id: string): boolean => Object.hasOwn(STACKS, id) || THEME_FONTS.some((f) => f.id === id);

/** What one of a theme's own settings is now, as the quick edit screen and assistants show it. "own" is the font file of the streamer's theme. */
export const knobNow = (knob: ThemeKnob, values: ThemeKnobValues | undefined, hasOwnFont: boolean): ThemeKnobValue =>
  knobValue(knob, values, (id) => isFont(id) || (id === "own" && hasOwnFont));

/** A theme as it is drawn: one of ShowSteward's as the streamer has set it, or one of theirs. */
export interface DrawnTheme {
  readonly info: OverlayThemeInfo;
  readonly parts: OwnThemeParts;
  readonly picture: string | null;
  readonly font: PlayerOwnLook["font"];
  /** Its own settings, each with its value: a font as a font list, a size with its unit. */
  readonly knobs: Readonly<Record<`--ss-x-${string}`, string>>;
}

export function drawnTheme({ look, accent, font, own }: PlayerTheme): DrawnTheme {
  const info = overlayTheme(look);
  const all = font === "theme" ? null : font;
  const knobs = Object.fromEntries(
    info.knobs.map((knob) => {
      // A font picked for the whole theme is in its big words too.
      const value = knob.kind === "font" && !own && all ? all : knobNow(knob, own?.knobs, !!own?.font);
      const said =
        knob.kind === "font" ? ownFontStack(value as OwnThemeFont, own?.font ?? null) : knob.kind === "slider" ? `${value}${knob.unit}` : String(value);
      return [`--ss-x-${knob.key}`, said];
    }),
  );
  return { info, parts: own?.parts ?? themePartsOf(look, accent, all), picture: own?.picture ?? null, font: own?.font ?? null, knobs };
}

const withOpacity = (hex: string, percent: number): string =>
  `${hex.toLowerCase()}${
    percent >= 100
      ? ""
      : Math.round((percent / 100) * 255)
          .toString(16)
          .padStart(2, "0")
  }`;

/** What stands behind a part's words. A picture's opacity can't be in its colours, so it has a value of its own. */
function background(s: OwnThemePartStyle, picture: string | null): Pick<LookStyle, "--ss-card" | "--ss-card-opacity"> {
  const one = (card: string): Pick<LookStyle, "--ss-card" | "--ss-card-opacity"> => ({ "--ss-card": card, "--ss-card-opacity": "1" });
  if (s.fill === "none") return one("none");
  if (s.fill === "gradient") return one(`linear-gradient(180deg, ${withOpacity(s.top, s.opacity)}, ${withOpacity(s.bottom, s.opacity)})`);
  if (s.fill === "colour" || picture === null) return one(withOpacity(s.colour, s.opacity));
  const how = s.fit === "tile" ? "0 0 / auto repeat" : "center / cover no-repeat";
  return { "--ss-card": `url("${picture}") ${how}, ${s.colour.toLowerCase()}`, "--ss-card-opacity": String(s.opacity / 100) };
}

/** What each choice of shadow is, unless the theme says otherwise (OverlayThemeInfo.shadows). With no card there, it is on the words. */
const SHADOWS = {
  none: { box: "none", text: "none" },
  soft: { box: "0 8px 30px #00000073", text: "0 4px 10px #000000e6, 0 0 31px #00000099" },
  glow: { box: "0 0 46px color-mix(in srgb, var(--ss-main) 60%, transparent)", text: "0 0 19px var(--ss-main)" },
  hard: { box: "12px 12px 0 #00000073", text: "4px 4px 0 #000000b3" },
} as const satisfies OverlayThemeInfo["shadows"];

export interface StyleOf {
  readonly part: OwnThemePart;
  /** Beside the theme's own for this part; null: just as large. */
  readonly size: number | null;
  /** `size` is the whole of it, whatever the theme's is. */
  readonly exact?: true | undefined;
  readonly align: string;
  /** The side its card keeps to, where that isn't the words' side. */
  readonly side?: string | undefined;
  /** An alert's card, whose shadow may be another (OverlayThemeInfo.shadows). */
  readonly alert?: true;
  /** The colour of its words, for a widget that has one of its own. */
  readonly colour?: string | undefined;
  /** What is being tried in the Studio (S-O33 "Easy settings"). */
  readonly trial?: { readonly accent?: string | undefined; readonly font?: OwnThemeFont | undefined; readonly size?: number | undefined } | undefined;
}

/** `asset`: the address of one in the media library; null where it can't be asked for, as in a closed frame. */
export function themeStyle(
  theme: DrawnTheme,
  { part, size, exact, align, side = align, alert, colour, trial = {} }: StyleOf,
  asset: ((id: string) => string) | null,
): LookStyle & LookState["style"] {
  const s = theme.parts[part];
  const boxed = s.fill !== "none";
  const own = theme.info.shadows?.[s.shadow];
  const onWidget = part === "alerts" || part === "tags" ? undefined : theme.info.widgetShadows?.[s.shadow];
  const shadow = { ...SHADOWS[s.shadow], ...own, ...onWidget, ...(alert && own?.alert ? { box: own.alert } : {}) };
  const lined = s.borderWidth > 0;
  const fill = s.fill === "gradient" ? [s.top, s.bottom] : [s.colour, s.colour];
  return {
    ...theme.knobs,
    "--ss-accent": (trial.accent ?? s.accent).toLowerCase(),
    "--ss-main": (trial.accent ?? (lined ? s.borderColour : s.accent)).toLowerCase(),
    "--ss-font": ownFontStack(trial.font ?? s.font, theme.font),
    ...background(s, theme.picture !== null && asset ? asset(theme.picture) : null),
    "--ss-card-text": (colour ?? s.text).toLowerCase(),
    "--ss-size": String(Math.round((trial.size ?? size ?? 1) * (exact ? 1 : s.size / 100) * 1000) / 1000),
    "--ss-align": align,
    "--ss-side": side,
    "--ss-border": lined ? `${s.borderWidth}px solid ${s.borderColour.toLowerCase()}` : "0 solid transparent",
    "--ss-border-width": `${s.borderWidth}px`,
    "--ss-border-colour": s.borderColour.toLowerCase(),
    "--ss-corners": `${s.corners}px`,
    "--ss-shadow": boxed ? shadow.box : "none",
    "--ss-text-shadow": boxed ? "none" : shadow.text,
    "--ss-fill-top": boxed ? withOpacity(fill[0]!, s.opacity) : "transparent",
    "--ss-fill-bottom": boxed ? withOpacity(fill[1]!, s.opacity) : "transparent",
  };
}

/**
 * The theme an alert is drawn in, by the set it is of: the page's, where that is the set's own or one of the streamer's
 * (its colours and fonts, in the shapes of the set), and otherwise the set's with nothing changed.
 */
export const alertThemeOf = (page: PlayerTheme | null | undefined, set: OverlayThemeId): PlayerTheme =>
  page?.look === set ? page : page?.own ? { ...page, look: set } : { look: set, accent: null, font: "theme" };
