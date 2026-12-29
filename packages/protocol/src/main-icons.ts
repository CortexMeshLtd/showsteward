/**
 * The icons in the main window's bar (D-62, decision 95): the streamer chooses which of these are there. Each opens a
 * small panel beside the bar (D-63 to D-70). Kept by the Core in the `main-icons` settings area, the same for every
 * profile, and in backups and set-up files.
 */
import type { DashboardPanelId } from "./dashboard-layout.js";

/** Every icon that can be chosen, in the order the menu lists them and the bar shows them. Each is a dashboard panel too. */
export const MAIN_ICONS = [
  "music",
  "mixer",
  "counters",
  "chatters",
  "rewards",
  "stream-info",
  "running-order",
  "giveaway",
] as const satisfies readonly DashboardPanelId[];
export type MainIconId = (typeof MAIN_ICONS)[number];

/** Awake only while live or rehearsing: the running order and the giveaway do nothing before that. */
export const MAIN_ICONS_WHILE_LIVE: readonly MainIconId[] = ["running-order", "giveaway"];

export interface MainIconsSettings {
  /** The ones in the bar, always in MAIN_ICONS order. */
  icons: MainIconId[];
}

/** "I choose, starts with two" (owner). */
export const DEFAULT_MAIN_ICONS: MainIconsSettings = { icons: ["music", "mixer"] };

const inOrder = (chosen: (id: MainIconId) => boolean): MainIconsSettings => ({ icons: MAIN_ICONS.filter(chosen) });

/** Puts one in the bar, or takes it out. */
export const toggleMainIcon = (settings: MainIconsSettings, id: MainIconId): MainIconsSettings =>
  inOrder((other) => settings.icons.includes(other) !== (other === id));

/** The area's checker: an icon this version doesn't know (from a newer copy) or one listed twice is left out. */
export function parseMainIcons(data: unknown): MainIconsSettings {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("the main window's icons must be an object");
  const { icons } = data as { icons?: unknown };
  if (icons === undefined) return { icons: [...DEFAULT_MAIN_ICONS.icons] };
  if (!Array.isArray(icons)) throw new Error("the main window's icons must be a list");
  return inOrder((id) => icons.includes(id));
}
