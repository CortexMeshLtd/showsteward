/** What a theme says of itself, and how its five parts are written down (overlay-themes.ts has the four classics, themes/ the rest). */
import type { LookOwnWay } from "./alert-look-rules.js";
import type { SetSoundKey } from "./animation-catalogue.js";
import type { ThemeColours } from "./animation-look.js";
import type { OwnThemeParts, OwnThemePartStyle, OwnThemeShadow } from "./overlay-player.js";
import { OWN_THEME_PARTS, type OverlayThemeId, type OwnThemePart, type ThemeGame } from "./theme-ids.js";
import type { ThemeKnob } from "./theme-knobs.js";

export interface OverlayThemeInfo {
  readonly id: OverlayThemeId;
  readonly name: string;
  /** S-O01's line under the name. */
  readonly line: string;
  /** The kind of game it is made for. */
  readonly game: ThemeGame;
  /** S-O01's four swatches, the theme's own first. */
  readonly accents: readonly { readonly colour: string; readonly name: string }[];
  /** Its five parts in this accent. */
  readonly parts: (accent: string) => OwnThemeParts;
  /** The colours, fonts and sizes only this theme has: `--ss-x-<key>` in its CSS. */
  readonly knobs: readonly ThemeKnob[];
  /** How long its alerts take to come in and to go, by the theme's own CSS. Null: they move as the animation says. */
  readonly alertWay: LookOwnWay | null;
  readonly alertSet: ThemeAlertSet;
  /** What "Soft", "Glow" and "Hard" are in this theme, where they aren't the usual ones: behind a card (`alert`: an alert's, which is bigger), and on words with none. */
  readonly shadows?: Partial<Readonly<Record<OwnThemeShadow, { readonly box?: string; readonly alert?: string; readonly text?: string }>>>;
  /** The same on a widget's own card, where that is far smaller than an alert's and has little room round it. */
  readonly widgetShadows?: Partial<Readonly<Record<OwnThemeShadow, { readonly box?: string; readonly text?: string }>>>;
}

/** Its set of alert animations (O-01), beside the card in them, which is its HTML. */
export interface ThemeAlertSet {
  /** S-A01's name and line for it, and S-10's few words. */
  readonly title: string;
  readonly description: string;
  readonly blurb: string;
  /** The sounds its animations bring, where they aren't the usual gentle ones (animation-catalogue.ts). */
  readonly sounds?: Partial<Readonly<Record<SetSoundKey, string>>>;
  /** Its colours for a set of the streamer's own (S-A15). */
  readonly colours: ThemeColours;
}

/** An entry: the id is its key. */
export type ThemeFacts = Omit<OverlayThemeInfo, "id">;

const part = (base: Partial<OwnThemePartStyle> & Pick<OwnThemePartStyle, "text" | "accent">): OwnThemePartStyle => ({
  font: "nunito",
  size: 100,
  corners: 0,
  borderWidth: 0,
  borderColour: base.accent,
  shadow: "none",
  fill: "none",
  colour: "#000000",
  top: "#000000",
  bottom: "#000000",
  fit: "fill",
  opacity: 100,
  ...base,
});
/** Every part made the same way: `more` says what one has that the others don't. */
export const themeParts = (
  base: Partial<OwnThemePartStyle> & Pick<OwnThemePartStyle, "text" | "accent">,
  more: Partial<Readonly<Record<OwnThemePart, Partial<OwnThemePartStyle>>>> = {},
): OwnThemeParts => Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, part({ ...base, ...more[p] })])) as OwnThemeParts;
