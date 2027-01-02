/**
 * A theme's HTML and CSS (decision 91). Every widget, alert and small thing the overlay draws has one here for every theme,
 * and nothing about how it looks is anywhere else. What each is told (its values, lists, classes and numbers) is the
 * protocol's LOOK_KINDS, the same as for a streamer's own HTML; its colours, fonts and sizes are the theme's settings
 * (protocol theme-style.ts), so the quick edit screen works on all of them.
 *
 * Only words, no code that draws, so it has an entry point of its own for the Core, the Studio and an exported theme page:
 * `@showsteward/player/theme-html`.
 *
 * Written with `html` and `css`, which are the words as they stand: they only tell an editor what is in them.
 */
import type { OwnThemePart } from "@showsteward/protocol";
import { isLookType, type LookType } from "@showsteward/protocol/widget-look-rules";

/** What a theme has HTML for: everything a streamer can give their own HTML too (decision 96). */
export type ThemeKind = LookType;
/** A widget of this type is drawn by the theme's HTML. */
export const isThemeKind = isLookType;

/** Which of a theme's parts, each set on its own on the quick edit screen (S-O06), a kind is drawn with. */
export const partOfKind = (kind: ThemeKind): OwnThemePart => {
  if (kind === "chat" || kind === "now-playing") return kind;
  if (kind === "alert" || kind === "sound-alert") return "alerts";
  return kind === "name-tag" || kind === "replay" ? "tags" : "widgets";
};

export interface ThemeHtml {
  readonly html: string;
  readonly css: string;
  /** CSS a streamer's copy of it has after that: it is drawn in a closed frame, where nothing can stick out of its box. */
  readonly copied?: string;
}
export type ThemeKinds = Readonly<Record<ThemeKind, ThemeHtml>>;

const asItIs = (parts: TemplateStringsArray, ...values: readonly (string | number)[]): string => String.raw({ raw: parts.raw }, ...values);
export const html = asItIs;
export const css = asItIs;

/** A Text widget's words that don't fit even at the smallest: the lines there is room for, each of them whole, and "…". */
export const WHOLE_LINES = (words: string): string => css`
.too-long ${words} {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--text-lines);
}
`;
