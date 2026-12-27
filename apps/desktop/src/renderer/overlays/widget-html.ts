/**
 * What a widget's own page and an alert's say of how they look (S-O77): which HTML the theme in use gives them, and why the
 * built-in one shows in its place. How it looks is only ever changed in the theme editor. Pure, so it is tested alone.
 */
import {
  isLookWidgetType,
  lookPlaceKey,
  OVERLAY_THEMES,
  type AlertLookNow,
  type LookFault,
  type LookListState,
  type LookPlace,
  type LookSummary,
  type LookType,
} from "@showsteward/protocol";
import type { PreviewedLook } from "./look-preview.js";
import { LOOK_KIND_WORDS } from "./look-routes.js";
import { faultWords } from "./looks-format.js";
import { typePlace } from "./theme-places.js";

/** The HTML a widget has in the theme in use. */
export interface WidgetHtml {
  /** Null: the built-in HTML. */
  readonly look: LookSummary | null;
  /** The built-in one shows in its place: it failed, waits to be looked at, or doesn't pass the checks. */
  readonly instead: boolean;
  /** Where in the theme it is changed. */
  readonly place: LookPlace;
  readonly theme: LookListState["theme"];
}

const isOff = (look: LookSummary): boolean => look.held || !look.passes || look.fault !== null;

/** Its own in the theme in use, else its kind's. One that is off isn't passed over: the built-in one shows, as on stream. */
export function htmlOf({ id, type }: { readonly id: string; readonly type: LookType }, { looks, theme }: LookListState): WidgetHtml {
  const kind = typePlace(type);
  const own: LookPlace | null = isLookWidgetType(type) ? { kind: "widget", type, widget: id } : null;
  const at = (place: LookPlace): LookSummary | undefined =>
    looks.find((l) => l.named && l.home.theme === theme.id && lookPlaceKey(l.home.place) === lookPlaceKey(place));
  const mine = own && at(own);
  const look = mine ?? at(kind) ?? null;
  return { look, instead: look !== null && isOff(look), place: mine ? own : kind, theme };
}

/** What a preview draws of it: what the overlay does. */
export const htmlDrawn = (html: Pick<WidgetHtml, "look"> | null): PreviewedLook => {
  const look = html?.look;
  return look && !isOff(look) ? { id: look.id, hash: look.hash } : "built-in";
};

type Theme = LookListState["theme"];
type OwnHtml = "kind" | "one" | "line" | null;

/** "From your theme, My Marquee, which has its own HTML for goal bars." */
export function fromTheme({ name, own }: Pick<Theme, "name" | "own">, type: LookType, has: OwnHtml): string {
  if (!own) return `From your theme, ${name}, which is built in.`;
  if (has === null) return `From your theme, ${name}, with the built-in HTML.`;
  const { each, many } = LOOK_KIND_WORDS[type];
  return `From your theme, ${name}, which has ${has === "kind" ? `its own HTML for ${many}` : has === "one" ? `HTML just for this ${each}` : "HTML just for this line"}.`;
}
export const widgetHtmlWords = ({ look, place, theme }: Pick<WidgetHtml, "look" | "place" | "theme">, type: LookType): string =>
  fromTheme(theme, type, look && (place.kind === "type" ? "kind" : "one"));

// ---------------------------------------------------------------- alerts

const OF_ALERTS: Readonly<Record<AlertLookNow["from"], OwnHtml>> = { variation: "line", alert: "one", theme: "kind", "built-in": null };
export const alertHtmlWords = ({ id, name }: Pick<Theme, "id" | "name">, { from }: Pick<AlertLookNow, "from">): string =>
  fromTheme({ name, own: !OVERLAY_THEMES.some((t) => t.id === id) }, "alert", OF_ALERTS[from]);

/** Where in the theme the HTML an alert or a line has now is changed. */
export const alertPlace = ({ from }: Pick<AlertLookNow, "from">, alert: string, variation: number | null = null): LookPlace =>
  from === "variation" ? { kind: "alert", alert, variation } : from === "alert" ? { kind: "alert", alert, variation: null } : typePlace("alert");

/** Under a line of variations: "Same as Cheer", or what is its own. */
export const lineHtmlWords = ({ from }: Pick<AlertLookNow, "from">, label: string): string => (from === "variation" ? "HTML of its own" : `Same as ${label}`);

// ---------------------------------------------------------------- off, or failed

/** Why the built-in one is showing; null when it isn't. */
export function offWords(
  look: { readonly held: boolean; readonly passes: boolean; readonly fault: LookFault | null },
  now: number,
): { title: string; text: string } | null {
  if (look.held)
    return { title: "Its HTML stays off until you have looked at it", text: "It came from a file or a backup. The built-in one shows until then." };
  if (!look.passes) return { title: "Its HTML doesn't pass the checks, so the built-in one is showing", text: "Open it to see what has to change." };
  return look.fault && faultWords(look.fault, now);
}
