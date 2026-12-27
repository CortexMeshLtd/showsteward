/**
 * The order of "Add to playlist" (UX-090, mock-up docs/v2/audit/mockups/music-queue.html): New playlist
 * first, a filter box once there are more than 8 playlists, the 3 the streamer added to last, then
 * the rest by name. Pure, so it is tested alone; track-menu.tsx draws it.
 */

/** A filter box shows when there are more playlists than this. */
export const PLAYLIST_FILTER_OVER = 8;
/** How many of the last used lead the list. */
export const RECENT_SHOWN = 3;
/** How many last used are remembered: more than are shown, so one that is deleted leaves the next in its place. */
export const RECENT_KEPT = 10;

export interface PlaylistOrder<P> {
  /** The last used that match, newest first, at most RECENT_SHOWN. */
  readonly recent: readonly P[];
  /** Every other one that matches, by name. */
  readonly rest: readonly P[];
}

const byName = new Intl.Collator("en-GB", { sensitivity: "base", numeric: true });

/** Splits the playlists for the menu. `recent`: ids, the last used first; `query`: what is typed in the filter box. */
export function playlistOrder<P extends { readonly id: string; readonly name: string }>(
  playlists: readonly P[],
  recent: readonly string[],
  query: string,
): PlaylistOrder<P> {
  const words = query.trim().toLocaleLowerCase("en-GB");
  const matches = (p: P): boolean => !words || p.name.toLocaleLowerCase("en-GB").includes(words);
  const lead = recent
    .map((id) => playlists.find((p) => p.id === id))
    .filter((p): p is P => p !== undefined && matches(p))
    .slice(0, RECENT_SHOWN);
  const rest = playlists.filter((p) => matches(p) && !lead.includes(p)).sort((a, b) => byName.compare(a.name, b.name));
  return { recent: lead, rest };
}

/** The last used list after adding to `id`: it goes first, once. */
export const usedPlaylist = (recent: readonly string[], id: string): string[] => [id, ...recent.filter((r) => r !== id)].slice(0, RECENT_KEPT);

/** The kept list as it was read back: only strings, at most RECENT_KEPT; anything else is an empty list. */
export function readRecentPlaylists(text: string | null): string[] {
  try {
    const kept: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string").slice(0, RECENT_KEPT) : [];
  } catch {
    return [];
  }
}
