import type { LookItem, LookLists, LookPiece, LookValues } from "@showsteward/protocol";

/** What a widget's own look is told now (values.ts, or the widget itself where only it knows: WidgetInstance.shows). */
export interface LookNow {
  readonly texts: Readonly<Record<string, string>>;
  readonly vars: Readonly<Record<string, number>>;
  readonly classes: readonly string[];
  /** Another one than before puts `.new` on for a moment; null where nothing is ever new. */
  readonly newness: string | null;
  /** The easy settings that aren't in the page's own style: the size beside the usual one (null: the theme decides), and the side. */
  readonly size: number | null;
  readonly align: string;
  /** The theme's part it is drawn in, for one that isn't its Widgets part. */
  readonly part?: "chat" | "now-playing" | "alerts";
  /** The colour of its words, for a widget that has one of its own. */
  readonly colour?: string;
  readonly newest?: "top" | "bottom";
  /** Pictures in place of a text (LookPiece). */
  readonly pieces?: Readonly<Record<string, readonly LookPiece[]>>;
  /** What is in its lists, for one that has them all in its settings. */
  readonly lists?: LookLists;
  /** The colours a viewer chose or the theme gives, for its CSS. */
  readonly colours?: LookValues["colours"];
  /** Which card this is, for one that comes and goes: another one than before comes in, `.coming` for a moment. */
  readonly card?: string;
  /** LookState.start. */
  readonly start?: { readonly run: number; readonly vars: Readonly<Record<string, number>> };
}

/** A list's item of plain words. */
export const lookItem = (key: string, texts: Readonly<Record<string, string>>, classes: readonly string[] = [], newness?: string): LookItem => ({
  key,
  texts,
  vars: {},
  classes,
  pulse: [],
  ...(newness === undefined ? {} : { newness }),
});
