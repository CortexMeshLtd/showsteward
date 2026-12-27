/**
 * Playlists kept somewhere other than ShowSteward: the Plex server's (S-M05). They are listed
 * beside the streamer's own, and changes to them are saved there.
 */
import type { TrackRef } from "./types.js";

/** A playlist kept somewhere else than in ShowSteward, as a row on a list. */
export interface SourcePlaylist {
  /** Never the same as one of ShowSteward's own ("plex/<server>/<key>"). Up to 100 characters. */
  id: string;
  name: string;
  count: number;
  durationMs: number;
  /** A smart playlist: its tracks are chosen by rules on the server, so they can't be changed here. */
  fixed: boolean;
}

/**
 * Where playlists that are not ShowSteward's own are kept. Errors carry a plain sentence for the
 * streamer, never a token or an address. `index` is the place in the whole playlist; with a track it
 * guards against the list having changed since it was drawn.
 */
export interface PlaylistSource {
  readonly provider: "plex";
  /** Whether a playlist's id belongs here. */
  has(id: string): boolean;
  /** Empty while the server can't be reached for the first time, or they are switched off; after that, as last read. */
  list(): SourcePlaylist[];
  /** Entries that can't be read are left out, so there can be fewer than asked for before the end. */
  page(id: string, offset: number, limit: number): Promise<{ playlist: SourcePlaylist; tracks: { index: number; track: TrackRef }[] }>;
  rename(id: string, name: string): Promise<void>;
  delete(id: string): Promise<void>;
  /** Adds those of `tracks` that are on this server and not in it yet; how many that was. */
  add(id: string, tracks: readonly { provider: string; id: string }[]): Promise<number>;
  remove(id: string, items: readonly { index: number; track: { provider: string; id: string } }[]): Promise<void>;
  move(id: string, from: number, to: number, track: { provider: string; id: string }): Promise<void>;
  /** Called after `list()` changes. Returns a function that stops it. */
  onChange(listener: () => void): () => void;
}
