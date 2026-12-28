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

/** What only ShowSteward draws, so nobody's HTML can be asked for it: they hold a picture or a video, or are a drawing worked out as it moves. */
export const PAGE_KINDS = ["image", "sounds", "wheel", "name-tag", "replay", "emote-combo"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];
export type ThemeKind = LookType | PageKind;
/** A widget of this type is drawn by the theme's HTML. */
export const isThemeKind = (type: string): type is ThemeKind => isLookType(type) || (PAGE_KINDS as readonly string[]).includes(type);

/** A widget that draws itself but for one part, which is a kind of its own. */
const PART_OF: Readonly<Record<string, PageKind>> = { "emote-wall": "emote-combo" };
/** What of a widget of this type is drawn by the theme's HTML; null for one that draws all of itself. */
export const themeKindOf = (type: string): ThemeKind | null => (isThemeKind(type) ? type : (PART_OF[type] ?? null));
/** Which of a theme's parts, each set on its own on the quick edit screen (S-O06), a kind is drawn with. */
export const partOfKind = (kind: ThemeKind): OwnThemePart =>
  kind === "chat" || kind === "now-playing" ? kind : kind === "alert" || kind === "sound-alert" ? "alerts" : kind === "name-tag" ? "tags" : "widgets";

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
