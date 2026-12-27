/**
 * The sums behind the track lists' ticks and column headers (UX-087, UX-094). Pure, so they are tested alone;
 * shared.tsx draws them.
 */
import type { MusicTrack } from "@showsteward/protocol";

// ---------- ticks ----------

/**
 * Which rows are ticked. `all`: every row is, but those in `keys` (so rows read later count too);
 * otherwise only those in `keys`. `anchor` is the row ticked last, where Shift and click starts.
 */
export interface Ticks {
  all: boolean;
  keys: ReadonlySet<string>;
  anchor: string | null;
}

export const NO_TICKS: Ticks = { all: false, keys: new Set(), anchor: null };
export const ALL_TICKED: Ticks = { all: true, keys: new Set(), anchor: null };

export const isTicked = (ticks: Ticks, key: string | null): boolean => key !== null && ticks.all !== ticks.keys.has(key);

/**
 * The ticks once row `index` is ticked (`on`) or unticked, with every row from the last one ticked to it when
 * `range` (Shift was held). `keyAt` gives a row's key where it is now; null while it is being read, and then
 * it is passed over.
 */
export function tickRow(ticks: Ticks, count: number, keyAt: (index: number) => string | null, index: number, on: boolean, range: boolean): Ticks {
  let before = -1;
  if (range && ticks.anchor !== null) {
    for (let i = 0; i < count; i++) {
      if (keyAt(i) === ticks.anchor) {
        before = i;
        break;
      }
    }
  }
  const from = before < 0 ? index : Math.min(before, index);
  const to = before < 0 ? index : Math.max(before, index);
  const keys = new Set(ticks.keys);
  for (let i = from; i <= to; i++) {
    const key = keyAt(i);
    if (key === null) continue;
    // With every row ticked, the set holds the ones that are not.
    if (on !== ticks.all) keys.add(key);
    else keys.delete(key);
  }
  return { all: ticks.all, keys, anchor: keyAt(index) };
}

/** The places of the rows ticked, in the order shown. */
export function tickedPlaces(ticks: Ticks, count: number, keyAt: (index: number) => string | null): number[] {
  if (!ticks.all && ticks.keys.size === 0) return [];
  const places: number[] = [];
  for (let i = 0; i < count; i++) if (isTicked(ticks, keyAt(i))) places.push(i);
  return places;
}

// ---------- the column headers ----------

/** "name": a row's own name, a file's on S-M02 (given by `own`). */
export const TRACK_SORTS = ["number", "name", "title", "artist", "album", "length"] as const;
export type TrackSortBy = (typeof TRACK_SORTS)[number];
export interface TrackSort {
  by: TrackSortBy;
  /** Z to A, or the longest first. */
  down: boolean;
}

const words = new Intl.Collator("en-GB", { sensitivity: "base", numeric: true });

/** What a row is sorted by; null (unknown) goes last whichever way it is sorted. */
function valueOf(track: MusicTrack, by: TrackSortBy, index: number): string | number | null {
  switch (by) {
    case "number":
      return index + 1;
    case "name":
    case "title":
      return track.title || null;
    case "artist":
      return track.artist || null;
    case "album":
      return track.album || null;
    case "length":
      return track.durationMs > 0 ? track.durationMs : null;
  }
}

/** A row's own value for a column, where it is not the track's: an album's track number, a file's name. undefined: the track's. */
export type OwnValue<T> = (row: T, by: TrackSortBy) => string | number | null | undefined;

/**
 * The rows in the order a column heading asks for; `sort` null keeps the list's own order. Rows that are the
 * same by that column keep their own order. "#" is a row's place in the list, unless `own` says otherwise.
 */
export function sortedRows<T>(rows: readonly T[], trackOf: (row: T) => MusicTrack, sort: TrackSort | null, own?: OwnValue<T>): T[] {
  if (!sort) return [...rows];
  const keyed = rows.map((row, index) => {
    const mine = own?.(row, sort.by);
    return { row, index, value: mine === undefined ? valueOf(trackOf(row), sort.by, index) : mine };
  });
  keyed.sort((a, b) => {
    if (a.value === null || b.value === null) return a.value === b.value ? a.index - b.index : a.value === null ? 1 : -1;
    const order = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : words.compare(String(a.value), String(b.value));
    return (sort.down ? -order : order) || a.index - b.index;
  });
  return keyed.map((k) => k.row);
}

/** A header pressed: A to Z, then Z to A, then the list's own order again. */
export function nextSort(sort: TrackSort | null, by: TrackSortBy): TrackSort | null {
  if (sort?.by !== by) return { by, down: false };
  return sort.down ? null : { by, down: true };
}
