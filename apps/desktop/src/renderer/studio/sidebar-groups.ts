/**
 * The groups of the Studio's menu (decisions 62 and 94): which are open, as the streamer left them, kept between starts.
 *
 * Arriving at a page opens its group and closes none; a group is folded only by hand. The first time the Studio is
 * opened, every group is open when the window has room for them all, and only the current page's when it hasn't.
 */
import { STUDIO_SIDEBAR, type StudioGroup } from "./studio-routes.js";

/** Where the open and folded groups are kept (the Studio window's own storage, so they outlast closing it). */
export const SIDEBAR_GROUPS_KEY = "showsteward.studio.sidebar-groups";

/** A window at least this tall has room for every group open with this many pages (all 40, under the title bar, are about 1,850 px). */
export const allOpenHeight = (pages: number): number => 410 + 36 * pages;

export type OpenGroups = Partial<Record<StudioGroup, boolean>>;

/** The groups as stored; anything unreadable counts as nothing remembered. */
export function readGroups(text: string | null): OpenGroups {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: OpenGroups = {};
    for (const [group, open] of Object.entries(value as Record<string, unknown>)) if (typeof open === "boolean") out[group as StudioGroup] = open;
    return out;
  } catch {
    return {};
  }
}

/** Every group with an answer: those the streamer has left one way or the other as they are, the rest as the window has room. */
export const startingGroups = (left: OpenGroups, roomForAll: boolean): OpenGroups =>
  Object.fromEntries(STUDIO_SIDEBAR.map(({ group }) => [group, left[group] ?? roomForAll]));

/** The groups after arriving at a page in this group; the same object when nothing changes. */
export const withOpen = (groups: OpenGroups, ...open: readonly StudioGroup[]): OpenGroups =>
  open.every((group) => groups[group]) ? groups : { ...groups, ...Object.fromEntries(open.map((group) => [group, true])) };
