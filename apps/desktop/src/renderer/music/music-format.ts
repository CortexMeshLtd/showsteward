/**
 * The music screens' words, routes and small sums (S-M01 to S-M07, S-M14, S-M15 and the player bar).
 * Pure, so it is tested alone.
 */
import {
  MUSIC_PROVIDER_WORDS,
  type MusicPlaylist,
  type MusicProviderId,
  type MusicSource,
  type MusicStateView,
  type MusicTrack,
  type MusicTrackKey,
} from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

// ---------- words ----------

/** S-M02's typed folder, without the quotation marks File Explorer's "Copy as path" puts round it. */
export const typedFolder = (text: string): string =>
  text
    .trim()
    .replace(/^"(.*)"$/s, "$1")
    .trim();

/** A whole number as people read it: "10,702". */
export const numberWords = (n: number): string => n.toLocaleString("en-GB");

/** "1 track", "8,768 tracks". */
export const countWords = (n: number, one: string, many = `${one}s`): string => `${numberWords(n)} ${n === 1 ? one : many}`;

/** A place in a track, or its length: "3:31", "1:02:05". */
export function timeWords(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number): string => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** A track's length from its milliseconds: "3:31"; "" when it is not known yet. */
export const lengthWords = (ms: number): string => (ms > 0 ? timeWords(ms / 1000) : "");

/** How long a list of tracks lasts: "34 min", "2 h 31 min". */
export function lastsWords(ms: number): string {
  if (ms <= 0) return "0 min";
  const min = Math.round(ms / 60_000);
  if (min < 1) return "under a minute";
  const h = Math.floor(min / 60);
  if (h === 0) return `${min} min`;
  return min % 60 === 0 ? `${h} h` : `${h} h ${min % 60} min`;
}

/** "Local", "Plex", "Local and Plex". */
export const providersWords = (providers: readonly MusicProviderId[], join: " and " | ", " = " and "): string =>
  providers.map((p) => MUSIC_PROVIDER_WORDS[p]).join(join);

/** Where a playlist's tracks come from: "Local", or with how many from each, "31 Local, 11 Plex". */
export const fromWords = (from: MusicPlaylist["from"], counts = false): string =>
  counts && from.length > 1
    ? from.map((f) => `${numberWords(f.count)} ${MUSIC_PROVIDER_WORDS[f.provider]}`).join(", ")
    : providersWords(from.map((f) => f.provider));

/** A row's second line: "Hold Music Heroes · Evening Light". */
export const artistLine = (track: Pick<MusicTrack, "artist" | "album">, withAlbum = true): string =>
  [track.artist || "Unknown artist", withAlbum ? track.album : null].filter(Boolean).join(" · ");

/** A folder by its last part: "Stream music" for "D:\Music\Stream music". */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

/** A folder inside a source, written as the streamer's computer does: "D:\\Music\\Stream music\\Hold Music Heroes". */
export function fullPath(source: string, path: string): string {
  const sep = source.includes("\\") ? "\\" : "/";
  return path ? `${source.replace(/[\\/]+$/, "")}${sep}${path.split(/[\\/]/).join(sep)}` : source;
}

/** Every folder `path` is in, the nearest last, with itself at the end: "a", "a/b", "a/b/c". */
export function pathSteps(path: string): string[] {
  return [...path.matchAll(/[\\/]/g)].map((m) => path.slice(0, m.index)).concat(path ? [path] : []);
}

/** "just now", "2 minutes ago", "3 hours ago", "on 12 Dec". */
export function agoWords(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${countWords(min, "minute")} ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${countWords(h, "hour")} ago`;
  return `on ${dayWords(at)}`;
}

/** "12 Dec". */
export const dayWords = (at: number): string => new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });

/** When a track was excluded (S-M18): "Today, 20:46", "Yesterday", "12 December", and with the year when that isn't this one. */
export function excludedWhen(at: number, now: Date): string {
  const day = (daysAgo: number): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime();
  if (at >= day(0)) return `Today, ${timeOfDay(at)}`;
  if (at >= day(1)) return "Yesterday";
  const then = new Date(at);
  const year = then.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const };
  return then.toLocaleDateString(dateLocale(), { day: "numeric", month: "long", ...year });
}

/** S-M02's line under a watched folder. */
export function sourceWords(source: Pick<MusicSource, "status" | "tracks" | "label" | "held">, now: number): string {
  const { status } = source;
  if (source.held) return "On another computer. It came with a backup, so it hasn't been opened.";
  if (status.state === "unreachable") return status.why;
  if (status.state === "scanning")
    return status.total === null
      ? `Scanning · ${countWords(status.done, "file")} so far`
      : `Scanning · ${numberWords(status.done)} of ${countWords(status.total, "file")}`;
  const last =
    source.label === "listen-only"
      ? "skipped while you're live"
      : status.addedToday > 0
        ? `${numberWords(status.addedToday)} added today`
        : status.checkedAt !== null
          ? `checked ${agoWords(status.checkedAt, now)}`
          : null;
  return ["Up to date", countWords(source.tracks, "track"), last].filter(Boolean).join(" · ");
}

/** The default name for a queue saved as a playlist: "Thursday stream". */
export const queueName = (now: Date): string => `${now.toLocaleDateString(dateLocale(), { weekday: "long" })} stream`;

/** Whether "Save as playlist" has anything to save, with `next` tracks up next. */
export const canSaveQueue = (state: MusicStateView | null, next: number): boolean => next > 0 || state?.saves.current != null || (state?.saves.again ?? 0) > 0;

/** What "Save as playlist" saves, with `next` tracks up next: what the Core says it does (`saves`), never worked out here. */
export function saveQueueWords(state: MusicStateView | null, next: number): string {
  const { current, again } = state?.saves ?? { current: null, again: 0 };
  const parts = current === null ? [] : [current.playing ? "the track that's playing" : `"${current.title}"`];
  /** The first of them says they are tracks. */
  const some = (n: number, one: string, many: string): void => {
    if (n === 0) return;
    const first = parts.length === 0;
    parts.push(n === 1 ? `the ${first ? "track" : "one"} that ${one}` : `the ${numberWords(n)} ${first ? "tracks " : ""}that ${many}`);
  };
  some(next, "is up next", "are up next");
  some(again, "has played already", "have played already");
  const last = parts.pop() ?? "the queue";
  return `Saves ${parts.length > 0 ? `${parts.join(", ")} and ` : ""}${last}.`;
}

/** A text cut where `query`'s words are, for S-M07's bold matches. Every other part is a match, starting with one that is not. */
export function matchParts(text: string, query: string): string[] {
  const words = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return words.length === 0 ? [text] : text.split(new RegExp(`(${words.join("|")})`, "gi"));
}

// ---------- tracks ----------

export const trackKey = (track: MusicTrackKey): string => `${track.provider}:${track.id}`;
export const keyOf = (track: MusicTrackKey): MusicTrackKey => ({ provider: track.provider, id: track.id });
export const sameTrack = (a: MusicTrackKey | null | undefined, b: MusicTrackKey | null | undefined): boolean =>
  Boolean(a && b && a.provider === b.provider && a.id === b.id);

/** The mock-up's six picture colours, for music with no cover art. The same music always gets the same one. */
export const ART_COLOURS = ["", "a2", "a3", "a4", "a5", "a6"] as const;
export function artColour(of: string): (typeof ART_COLOURS)[number] {
  let h = 0;
  for (let i = 0; i < of.length; i++) h = (h * 31 + of.charCodeAt(i)) | 0;
  return ART_COLOURS[Math.abs(h) % ART_COLOURS.length]!;
}

/** Where a track is now: counted on from the last message while it plays, and never past its end. */
export function positionNow(state: Pick<MusicStateView, "status" | "positionSec" | "durationSec" | "at">, now: number): number {
  const on = state.status === "playing" ? Math.max(0, now - state.at) / 1000 : 0;
  const at = state.positionSec + on;
  return state.durationSec > 0 ? Math.min(at, state.durationSec) : at;
}

/** The track Exclude is for: the one playing or paused from the streamer's own music. A website's or another app's is not ShowSteward's to choose. */
export const excludable = (state: MusicStateView | null): MusicTrack | null =>
  state?.track &&
  state.status !== "idle" &&
  state.status !== "stopped" &&
  state.playingFrom !== "web" &&
  (state.track.provider === "local" || state.track.provider === "plex")
    ? state.track
    : null;

/** `list` with the item at `from` moved to `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

// ---------- routes ----------

/** Every page of Music. `songs` is #music itself, where the menu goes. */
export const MUSIC_PAGES = [
  "songs",
  "artists",
  "artist",
  "albums",
  "album",
  "playlists",
  "playlist",
  "favourites",
  "excluded",
  "folders",
  "plex-music",
  "queue",
  "missing",
  // The settings' pages, with Plex's a page of Sources, and the web player (setup/, web-player-page.tsx).
  "plex",
  "web",
  "sources",
  "settings",
  "routing",
  "connect-plex",
] as const;
export type MusicPage = (typeof MUSIC_PAGES)[number];

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

/** `#music/album/<id>` as its page and the rest of its parts. An unknown page (Home and Search, before decision 94) is Songs. */
export function musicRouteOf(hash: string): { page: MusicPage; id: string; path: string } {
  const [, page = "songs", id = "", path = ""] = hash.split("/");
  const known = (MUSIC_PAGES as readonly string[]).includes(page) ? (page as MusicPage) : "songs";
  // One artist, album or playlist needs its id: without one, its list.
  if (!id && (known === "artist" || known === "album" || known === "playlist")) return { page: `${known}s`, id: "", path: "" };
  return { page: known, id: decode(id), path: decode(path) };
}

export const albumHref = (id: string): string => `#music/album/${encodeURIComponent(id)}`;
export const artistHref = (id: string): string => `#music/artist/${encodeURIComponent(id)}`;
export const playlistHref = (id: string): string => `#music/playlist/${encodeURIComponent(id)}`;
/** S-M02 with a folder open: a source, and a folder inside it ("" for its top). */
export const folderHref = (source: string, path = ""): string => `#music/folders/${encodeURIComponent(source)}${path ? `/${encodeURIComponent(path)}` : ""}`;

export const musicHref = (page: MusicPage): string => (page === "songs" ? "#music" : `#music/${page}`);

/**
 * Library's parts, Music's tabs and its settings' parts (decision 94), each with its words. Library is for browsing and
 * playing: where music comes from is added, removed and labelled in Sources alone (decision 99).
 */
export const LIBRARY_PARTS = [
  ["songs", "Songs"],
  ["artists", "Artists"],
  ["albums", "Albums"],
  ["folders", "Folders"],
  ["plex-music", "Plex"],
] as const satisfies readonly (readonly [MusicPage, string])[];
export const SETTINGS_PARTS = [
  ["sources", "Sources"],
  ["settings", "Playing"],
  ["routing", "Audio routing"],
] as const satisfies readonly (readonly [MusicPage, string])[];
/** Each opens its first page. */
export const MUSIC_TABS = [
  ["songs", "Library"],
  ["playlists", "Playlists"],
  ["queue", "Queue"],
  ["web", "Web player"],
  ["sources", "Settings"],
] as const satisfies readonly (readonly [MusicPage, string])[];
export type MusicTab = (typeof MUSIC_TABS)[number][0];

const inParts = (parts: readonly (readonly [MusicPage, string])[], page: MusicPage): boolean => parts.some(([p]) => p === page);

/** The part of Settings a page is in: Plex's servers and libraries are a page of Sources. */
export const settingsPartOf = (page: MusicPage): MusicPage => (page === "plex" ? "sources" : page);

/** The tab a page is on; null for one below them (an album, the missing files), which has the Back bar instead. */
export function musicTabOf(page: MusicPage): MusicTab | null {
  if (inParts(LIBRARY_PARTS, page)) return "songs";
  if (inParts(SETTINGS_PARTS, settingsPartOf(page))) return "sources";
  return page === "playlists" || page === "queue" || page === "web" ? page : null;
}
