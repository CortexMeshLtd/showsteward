/**
 * S-01's sidebar groups that fold (decision 62, UX-028): which groups are open, remembered per group.
 *
 * The group holding the current page always opens when that page is reached, also after a link from Home or a
 * toast; it can be folded by hand for as long as the page stays. A group the streamer never folded or opened starts
 * folded, unless the window is taller than the whole sidebar unfolded (a portrait monitor), where every group fits.
 */
import type { StudioGroup } from "./studio-routes.js";

/** Where the open and folded groups are kept (the Studio window's own storage, so they outlast closing it). */
export const SIDEBAR_GROUPS_KEY = "showsteward.studio.sidebar-groups";

/** A window at least this tall has room for every group open with this many pages (all 41, under the title bar, are about 1,810 px). */
export const allOpenHeight = (pages: number): number => 340 + 36 * pages;

export type RememberedGroups = Partial<Record<StudioGroup, boolean>>;

/** The groups as stored; anything unreadable counts as nothing remembered. */
export function readGroups(text: string | null): RememberedGroups {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: RememberedGroups = {};
    for (const [group, open] of Object.entries(value as Record<string, unknown>)) if (typeof open === "boolean") out[group as StudioGroup] = open;
    return out;
  } catch {
    return {};
  }
}

/**
 * Whether a group is open. `current` is the current page's group; `foldedHere` is true when the streamer folded
 * that group by hand while on this page. `roomForAll`: the window has room for every group open, or Features (S-65) is, where
 * each switch shows in the menu.
 */
export function groupOpen(
  group: StudioGroup,
  { remembered, current, foldedHere, roomForAll }: { remembered: RememberedGroups; current: StudioGroup | null; foldedHere: boolean; roomForAll: boolean },
): boolean {
  if (group === current) return !foldedHere;
  return remembered[group] ?? roomForAll;
}
