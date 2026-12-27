/**
 * The routes into a theme (S-O75: `#overlay-themes/<theme>/<place>/<tab>`), and what the rest of ShowSteward says of HTML that
 * failed. Apart from looks-format.ts, which brings the overlay's player with it: the title bar, the sidebar and the health
 * pop-over need only this.
 */
import { lookPlaceKey, lookPlaceOf, type LookListState, type LookPlace, type LookType } from "@showsteward/protocol";

/** The health check that speaks for them (packages/core/src/app/parts/widget-looks.ts). */
export const LOOKS_CHECK = "widget HTML";

/** Each kind's name, several of them, and one of them in a sentence. */
export const LOOK_KIND_WORDS: Readonly<Record<LookType, { one: string; many: string; each: string }>> = {
  goal: { one: "Goal bar", many: "goal bars", each: "goal bar" },
  counter: { one: "Counter", many: "counters", each: "counter" },
  "latest-follower": { one: "Latest follower", many: "latest follower widgets", each: "latest follower" },
  "latest-donation": { one: "Latest donation", many: "latest donation widgets", each: "latest donation" },
  chat: { one: "Chat", many: "chat boxes", each: "chat box" },
  poll: { one: "Poll", many: "polls", each: "poll" },
  prediction: { one: "Prediction", many: "predictions", each: "prediction" },
  "hype-train": { one: "Hype train bar", many: "hype train bars", each: "hype train bar" },
  "chat-highlight": { one: "Chat highlight", many: "chat highlights", each: "chat highlight" },
  "giveaway-card": { one: "Giveaway card", many: "giveaway cards", each: "giveaway card" },
  "heist-card": { one: "Heist card", many: "heist cards", each: "heist card" },
  "event-list": { one: "Event list", many: "event lists", each: "event list" },
  leaderboard: { one: "Leaderboard", many: "leaderboards", each: "leaderboard" },
  "stream-tops": { one: "Top of the stream", many: "Top of the stream widgets", each: "Top of the stream widget" },
  "now-playing": { one: "Now playing", many: "now playing widgets", each: "now playing widget" },
  "next-stream": { one: "Next stream", many: "next stream widgets", each: "next stream widget" },
  countdown: { one: "Countdown", many: "countdowns", each: "countdown" },
  "text-label": { one: "Text", many: "text widgets", each: "text widget" },
  "end-credits": { one: "End credits", many: "end credits", each: "end credits widget" },
  alert: { one: "Alerts", many: "alerts", each: "alert" },
  "sound-alert": { one: "Sound alert", many: "sound alerts", each: "sound alert" },
};

// ---------------------------------------------------------------- routes

export const THEMES_ROUTE = "#overlay-themes";

/** A place's three pages. Name tags and the theme's files have only the first. */
export type EditorTab = "style" | "html" | "versions";
/** What is open in the theme editor: a kind of widget, one widget or alert, the name tags, or the theme's files. */
export type EditorAt = LookPlace | "tags" | "files";

export const atKey = (at: EditorAt): string => (typeof at === "string" ? at : lookPlaceKey(at));

/** The theme editor; without a tab it opens on the one it was last on. */
export const themeRoute = (theme: string, at: EditorAt | null = null, tab: EditorTab | null = null): string =>
  [`${THEMES_ROUTE}/${theme}`, at && atKey(at), at && typeof at !== "string" && tab].filter(Boolean).join("/");

/** The theme open in the theme editor, and what of it; null on S-O01. */
export function themeEditorRouteOf(hash: string): { id: string; at: EditorAt | null; tab: EditorTab | null } | null {
  const [page, id = "", ...rest] = hash.split("/");
  if (page !== THEMES_ROUTE || !/^own-[a-z0-9-]{1,36}$/.test(id)) return null;
  if (rest.length === 0) return { id, at: null, tab: null };
  if (rest.length === 1 && (rest[0] === "tags" || rest[0] === "files")) return { id, at: rest[0], tab: null };
  const last = rest.at(-1);
  const tab = last === "style" || last === "html" || last === "versions" ? last : null;
  const place = lookPlaceOf((tab ? rest.slice(0, -1) : rest).join("/"));
  return place && { id, at: place, tab };
}

// ---------------------------------------------------------------- S-O39, outside the theme editor

/** D-04 and S-23: a widget whose HTML failed, and where to see why. Alerts have news of their own (alert-looks/alert-look-routes.ts). */
export function lookFaults(state: LookListState | null): { look: string; title: string; route: string }[] {
  return (state?.looks ?? []).flatMap((l) =>
    l.fault && l.usedBy[0] && l.type !== "alert"
      ? [{ look: l.id, title: `${l.name} went back to the built-in HTML`, route: themeRoute(l.home.theme, l.home.place, "html") }]
      : [],
  );
}
