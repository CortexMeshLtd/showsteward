/** The Studio's menu and the pages that can be left out of it (decision 85; W-29, S-65, S-66). Pure, so it is tested alone. */
import { FEATURE_GROUPS, isFeature, type FeatureId } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { foldsSidebar, STUDIO_SIDEBAR, studioRouteOf, type SidebarEntry, type StudioGroup } from "./studio-routes.js";

/** Each of W-29's cards and its icon. */
export const GROUP_LOOK: Readonly<Record<string, IconName>> = {
  music: "music",
  mixer: "sliders",
  sounds: "volume",
  safe: "shield",
  chat: "chat",
  games: "dice",
  viewers: "users",
  show: "calendar",
  services: "heart",
  "game-looks": "monitor",
  buttons: "keyboard",
  automatic: "sparkle",
};

/** The cards ticked for these pages: a card is ticked while any of its pages is in the menu. */
export const cardsShown = (shown: readonly FeatureId[]): ReadonlySet<string> =>
  new Set(FEATURE_GROUPS.filter((g) => g.features.some((id) => shown.includes(id))).map((g) => g.id));

/** What the cards pressed change. A card left as it was changes nothing, so one with some of its pages keeps just those. */
export function cardsChanged(now: ReadonlySet<string>, pressed: ReadonlyMap<string, boolean>): { show: FeatureId[]; hide: FeatureId[] } {
  const pages = (on: boolean): FeatureId[] => FEATURE_GROUPS.filter((g) => pressed.get(g.id) === on && now.has(g.id) !== on).flatMap((g) => [...g.features]);
  return { show: pages(true), hide: pages(false) };
}

const featureOf = (entry: SidebarEntry): FeatureId | null => (entry.route && isFeature(entry.route) ? entry.route : null);

export type StudioMenu = readonly { group: StudioGroup; entries: readonly SidebarEntry[] }[];

/** S-01's groups with the pages in the menu; a group with none is left out. null, before the Core has said: only the pages that are always there. */
export function studioMenu(shown: readonly FeatureId[] | null): StudioMenu {
  return STUDIO_SIDEBAR.map(({ group, entries }) => ({
    group,
    entries: entries.filter((e) => {
      const feature = featureOf(e);
      return feature === null || shown?.includes(feature);
    }),
  })).filter(({ entries }) => entries.length > 0);
}

/** S-65's "Always in your menu". */
export const ALWAYS: readonly SidebarEntry[] = STUDIO_SIDEBAR.flatMap(({ entries }) => entries.filter((e) => featureOf(e) === null));

/** A feature's entry in the menu: its name and icon. */
export const entryOf = (id: FeatureId): SidebarEntry => STUDIO_SIDEBAR.flatMap(({ entries }) => entries).find((e) => e.route === id)!;

/**
 * S-66: the page this address opens, when it isn't in the menu. Not on the editors, where the menu is folded away, and in the
 * music library only on its settings, which is what the Studio's menu opens: the library has its own way in, on the dashboard.
 */
export function missingFromMenu(hash: string, shown: readonly FeatureId[] | null): FeatureId | null {
  const route = studioRouteOf(hash);
  if (!shown || !isFeature(route) || shown.includes(route) || foldsSidebar(hash)) return null;
  return route === "music" && hash !== "#music/settings" ? null : route;
}
