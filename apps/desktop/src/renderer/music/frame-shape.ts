/**
 * The music frame's shape and its way out (UX-036, UX-086, UX-093).
 *
 *   frameFolded(width)                 under 1,000 px the sidebar is a rail of icons (app.css @container mus-frame)
 *   studioPageBefore(hashes, at)       where "Studio" at the top of the music sidebar goes back to
 */
import { studioRouteOf } from "../studio/studio-routes.js";

/** Under this width of the music frame the sidebar folds to a rail and the player bar is compact. app.css uses the same line. */
export const FOLD_WIDTH = 1000;

export const frameFolded = (width: number): boolean => width < FOLD_WIDTH;

/**
 * The Studio page the music frame was opened from: the newest page before `at` in the window's
 * history that is not a music page (UX-093). Studio Home is "#home"; with none, Alerts.
 */
export function studioPageBefore(hashes: readonly string[], at: number): string {
  for (let i = Math.min(at, hashes.length - 1); i >= 0; i--) {
    const hash = hashes[i] ?? "";
    if (studioRouteOf(hash) === "music") continue;
    return hash === "" || hash === "#" ? "#home" : hash;
  }
  return "#alerts";
}

/** The window's history as hashes, and where it is now, from the Navigation API (Chromium); null where there is none. */
function historyHashes(): { hashes: string[]; at: number } | null {
  const nav = (globalThis as { navigation?: Navigation }).navigation;
  const now = nav?.currentEntry;
  if (!nav || !now) return null;
  return { hashes: nav.entries().map((entry) => (entry.url ? new URL(entry.url).hash : "")), at: now.index };
}

/** Where "Studio" goes now. */
export function studioReturnHref(): string {
  const history = historyHashes();
  return history ? studioPageBefore(history.hashes, history.at) : "#alerts";
}
