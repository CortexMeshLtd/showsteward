/**
 * What a widget's own page says of how it looks (S-O77): which HTML the theme in use gives it, and why the built-in one shows
 * in its place. How it looks is only ever changed in the theme. Pure, so it is tested alone.
 */
import { isLookWidgetType, lookPlaceKey, type LookFault, type LookListState, type LookPlace, type LookSummary, type LookType } from "@showsteward/protocol";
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

/** "From your theme, My Marquee, which has its own HTML for goal bars." */
export function widgetHtmlWords({ look, place, theme: { name, own } }: Pick<WidgetHtml, "look" | "place" | "theme">, type: LookType): string {
  if (!own) return `From your theme, ${name}, which is built in.`;
  if (!look) return `From your theme, ${name}, with the built-in HTML.`;
  const { each, many } = LOOK_KIND_WORDS[type];
  return `From your theme, ${name}, which has ${place.kind === "type" ? `its own HTML for ${many}` : `HTML just for this ${each}`}.`;
}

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
