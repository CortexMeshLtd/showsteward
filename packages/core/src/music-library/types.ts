/**
 * The music library's shared store (decision record 50): one SQLite index that music folders and
 * Plex libraries are both read into, so browsing, search and playlists mix them.
 *
 * `LibraryStore` is what the other music modules use. The folders module and the Plex module write
 * through `LibraryWriter`; the player and the windows' methods read. It can always be rebuilt from
 * the folders and the server, except the favourites, excluded tracks and play history, which are the streamer's.
 */
import type { MusicLabel, MusicSelection, MusicTrack, MusicTrackKey } from "@showsteward/protocol";
import type { LibraryStanding, TrackRef } from "../music/index.js";

/** Where tracks are read from: one watched folder, or one Plex library. `id` as `MusicSource.id` ("local/…", "plex/…"). */
export interface LibrarySource {
  id: string;
  provider: "local" | "plex";
  name: string;
}

/** One track as its reader found it. */
export interface LibraryTrack {
  /** The provider's own stable id (TrackRef.id). A moved file keeps its id when it is recognised. */
  id: string;
  /** The folder it is in, inside its source, with "/" between the parts; "" at the top. For Plex: "". */
  folder: string;
  /** The file's name, or the title for Plex. */
  file: string;
  title: string;
  artist: string;
  /** The album's own artist, when it differs; null: the track's. Albums are grouped by this and the title. */
  albumArtist: string | null;
  album: string | null;
  year: number | null;
  disc: number | null;
  number: number | null;
  durationMs: number;
  /** "FLAC", "MP3"; null when not known. */
  format: string | null;
  /** A key for `LibraryStore.artwork`, or null. */
  artwork: string | null;
  /** Milliseconds since the Unix epoch. */
  addedAt: number;
}

/** Writes one source's tracks. Each call is one transaction, so a list read meanwhile is never half done. */
export interface LibraryWriter {
  /** Adds tracks, or changes the ones with the same id. Favourites, excluded tracks and play counts stay, and why one can't be played. */
  upsert(tracks: readonly LibraryTrack[]): void;
  /** Takes tracks out. Their favourites, play counts and whether they were excluded are kept for if they come back, unless the streamer removed them (`forget`). */
  remove(ids: readonly string[], options?: { forget?: boolean }): void;
  /** They are still in the library but can't be played, for `why` in plain words; null: they can again. */
  setUnavailable(ids: readonly string[] | "all", why: string | null): void;
  /** Every id this source has now, for finding what has gone. */
  ids(): string[];
}

/** Pictures. Kept by what is in them, so one album cover is stored once. Served at `/music-art/<key>`. */
export interface LibraryArtwork {
  /** Keeps a picture (made smaller when large) and returns its key; null when it is not a picture. */
  put(bytes: Uint8Array): Promise<string | null>;
  /**
   * For pictures fetched when first wanted (Plex): keys starting `<prefix>-` are read with `load` and
   * kept. An address or a token never reaches a page, only the key. null means "not now": it is asked again.
   */
  later(prefix: string, load: (key: string) => Promise<Uint8Array | null>): () => void;
}

export interface LibraryStore {
  source(source: LibrarySource): LibraryWriter;
  /**
   * Takes out a source and its tracks (a library no longer included, signed out of Plex). Their favourites,
   * excluded tracks and play counts are kept for if it comes back, unless the streamer removed it (`forget`).
   */
  removeSource(id: string, options?: { forget?: boolean }): void;
  readonly artwork: LibraryArtwork;

  /** The tracks a window's button acts on, in the order the streamer sees them. Playlists are the player's: it fills those in. */
  select(selection: Exclude<MusicSelection, { kind: "playlist" }>): TrackRef[];
  /** One row for each key, in order, with its label, favourite, availability and whether it is excluded; null for a track the library no longer has. */
  rows(keys: readonly MusicTrackKey[]): (MusicTrack | null)[];
  /** Whether it has a single track, without listing them. */
  any(): boolean;
  /** The whole library in order, for carrying on when the queue runs out. */
  all(provider: "local" | "plex"): TrackRef[];
  /** Where every track stands, from one look: for asking about the whole library at once. */
  standing(): LibraryStanding[];
  /** The label that applies to a track: its nearest folder's own label, or its source's. "stream" when nothing was set. */
  label(track: MusicTrackKey): MusicLabel;
  /** Whether the streamer excluded it: it never plays by itself (S-M18). */
  excluded(track: MusicTrackKey): boolean;
  /** Excludes tracks, or puts them back. Returns how many were not so already. `onChange` is called. */
  setExcluded(params: { tracks: readonly MusicTrackKey[]; on: boolean }): number;
  /** A whole source's own label ("plex/…"); "stream" when nothing was set, also for a source it does not have. */
  sourceLabel(source: string): MusicLabel;
  /** Sets it. The same label `musicLibrary.setLabel` sets for a whole source, kept in one place. `onChange` is called. */
  setSourceLabel(source: string, label: MusicLabel): void;
  /** It was played (S-M01 "Recently played"). */
  played(track: MusicTrackKey, at: number): void;
  /** Called after the contents change, at most a few times a second. */
  onChange(listener: (changed: LibraryChange) => void): () => void;
}

/** `tracks`: not only favourites and play counts changed, but which tracks there are, their details, labels, or whether they can play, excluded ones included. */
export interface LibraryChange {
  tracks: boolean;
}
