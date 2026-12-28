/**
 * A theme's own settings (decision 91): what the quick edit screen has for one theme and no other, such as Paintball's
 * three paints or the font of a theme's big words. Each is `--ss-x-<key>` in that theme's CSS, and only a colour, a font
 * of ShowSteward's or a whole number can ever be in one.
 */
import type { OwnThemeFont } from "./overlay-player.js";
import type { OwnThemePart } from "./theme-ids.js";

interface Knob {
  /** Lower-case letters, digits and dashes. */
  readonly key: string;
  /** "Second paint". */
  readonly label: string;
  /** A part whose widget takes it itself, so that no CSS there names it. */
  readonly toldTo?: OwnThemePart;
}
export type ThemeKnob =
  | (Knob & { readonly kind: "colour"; readonly value: string })
  | (Knob & { readonly kind: "font"; readonly value: OwnThemeFont })
  /** `unit`: what its number is in the CSS; "" for a plain one. */
  | (Knob & { readonly kind: "slider"; readonly value: number; readonly min: number; readonly max: number; readonly unit: "px" | "%" | "" });
export type ThemeKnobValue = string | number;

export const THEME_KNOBS_MAX = 16;
export const THEME_KNOB_KEY = /^[a-z][a-z0-9-]{0,23}$/;
export const THEME_KNOB_COLOUR_OR_FONT = /^(?:#[0-9a-fA-F]{6}|[a-z][a-z0-9-]{0,31})$/;
/** A slider's number is no further from nothing than this. */
export const THEME_KNOB_NUMBER = 9_999;

/** What a streamer's theme keeps of them, by key (overlay-player.ts themeKnobValuesSchema). */
export type ThemeKnobValues = Record<string, ThemeKnobValue>;

/** The knob as it is set, or as the theme has it where that can't be used. `isFont`: whether a font of this name is there. */
export function knobValue(knob: ThemeKnob, values: ThemeKnobValues | undefined, isFont: (id: string) => boolean): ThemeKnobValue {
  const set = values && Object.hasOwn(values, knob.key) ? values[knob.key] : undefined;
  switch (knob.kind) {
    case "colour":
      return typeof set === "string" && /^#[0-9a-f]{6}$/i.test(set) ? set.toLowerCase() : knob.value;
    case "font":
      return typeof set === "string" && isFont(set) ? set : knob.value;
    case "slider":
      return typeof set === "number" ? Math.min(knob.max, Math.max(knob.min, set)) : knob.value;
  }
}
