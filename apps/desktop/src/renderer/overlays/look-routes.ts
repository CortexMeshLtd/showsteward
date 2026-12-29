/**
 * The routes into a theme (its tabs, and `#overlay-themes/<theme>/<place>/<page>` in its Look), and what the rest of ShowSteward says of HTML that
 * failed. Apart from looks-format.ts, which brings the overlay's player with it: the title bar, the sidebar and the health
 * pop-over need only this.
 */
import { isBuiltInOverlayTheme, lookPlaceKey, lookPlaceOf, themePickKeySchema, type LookListState, type LookPlace, type LookType } from "@showsteward/protocol";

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
  alert: { one: "Alert card", many: "alerts", each: "alert" },
  "sound-alert": { one: "Sound alert", many: "sound alerts", each: "sound alert" },
  image: { one: "Image", many: "images", each: "image" },
  sounds: { one: "Sounds", many: "Sounds widgets", each: "Sounds widget" },
  wheel: { one: "Wheel", many: "wheels", each: "wheel" },
  "emote-wall": { one: "Emote wall", many: "emote walls", each: "emote wall" },
  "name-tag": { one: "Name tag", many: "name tags", each: "name tag" },
  replay: { one: "Instant replay", many: "instant replays", each: "instant replay" },
};

// ---------------------------------------------------------------- routes

export const THEMES_ROUTE = "#overlay-themes";

/** The four tabs inside a theme (decision 92). */
export type ThemeTab = "look" | "alerts" | "animations" | "files";

/** A place's three pages. */
export type EditorTab = "style" | "html" | "versions";

/** A theme's Look; without a place it opens on the alerts. */
export const themeRoute = (theme: string, at: LookPlace | null = null, page: EditorTab | null = null): string =>
  [`${THEMES_ROUTE}/${theme}`, at && lookPlaceKey(at), at && page].filter(Boolean).join("/");

/** One of a theme's tabs. `alert`: in its Alerts, the alert or variation to show (themePickKey). */
export const themeTabRoute = (theme: string, tab: ThemeTab, alert: string | null = null): string =>
  [`${THEMES_ROUTE}/${theme}`, tab !== "look" && tab, tab === "alerts" && alert].filter(Boolean).join("/");

export interface ThemeRoute {
  readonly id: string;
  readonly tab: ThemeTab;
  /** In its Look: what is open; null for the first. */
  readonly at: LookPlace | null;
  /** Null: its settings. */
  readonly page: EditorTab | null;
  /** In its Alerts: the alert or variation to show. */
  readonly alert: string | null;
}

const isTheme = (id: string): boolean => isBuiltInOverlayTheme(id) || /^own-[a-z0-9-]{1,36}$/.test(id);

/**
 * The theme an address opens, and what of it. Null on the Themes page, on the folders of animations (`/animations`) and on one
 * animation of a theme (`/<theme>/animations/<id>`), which are pages of their own.
 */
export function themeRouteOf(hash: string): ThemeRoute | null {
  const [page, id = "", ...rest] = hash.split("/");
  if (page !== THEMES_ROUTE || !isTheme(id)) return null;
  const theme: ThemeRoute = { id, tab: "look", at: null, page: null, alert: null };
  const [first, ...more] = rest;
  if (first === undefined) return theme;
  if (first === "alerts") {
    const alert = more.join("/");
    if (alert === "") return { ...theme, tab: "alerts" };
    return themePickKeySchema.safeParse(alert).success ? { ...theme, tab: "alerts", alert } : null;
  }
  if (more.length === 0 && (first === "animations" || first === "files")) return { ...theme, tab: first };
  // The part, as links to it had it before a name tag had HTML of its own.
  if (more.length === 0 && first === "tags") return { ...theme, at: { kind: "type", type: "name-tag" } };
  const last = rest.at(-1);
  const tab = last === "style" || last === "html" || last === "versions" ? last : null;
  const place = lookPlaceOf((tab ? rest.slice(0, -1) : rest).join("/"));
  return place && { ...theme, at: place, page: tab };
}

// ---------------------------------------------------------------- S-O39, outside a theme

/** D-04 and S-23: a widget whose HTML failed, and where to see why. Alerts have news of their own (alert-looks/alert-look-routes.ts). */
export function lookFaults(state: LookListState | null): { look: string; title: string; route: string }[] {
  return (state?.looks ?? []).flatMap((l) =>
    l.fault && l.usedBy[0] && l.type !== "alert"
      ? [{ look: l.id, title: `${l.name} went back to the built-in HTML`, route: themeRoute(l.home.theme, l.home.place, "html") }]
      : [],
  );
}
