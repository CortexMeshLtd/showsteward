/**
 * A library kept in memory, for tests. The real store is the `music-library` module.
 */
import path from "node:path";
import type { MusicLabel, MusicTrack, MusicTrackKey } from "@showsteward/protocol";
import type { LibraryChange, LibrarySource, LibraryStore, LibraryTrack } from "../music-library/index.js";
import type { TrackRef } from "./types.js";

export interface MemoryLibrary extends LibraryStore {
  /** A label for a whole source, or for one folder in it ("My albums/Live"). null: the same as what it is in. */
  setLabel(source: string, label: MusicLabel | null, folder?: string): void;
  setFavourite(track: MusicTrackKey, on: boolean): void;
  /** Finds a playlist's files as the folders do: by path, then by a name only one file has. */
  findFiles(paths: readonly string[]): (TrackRef | null)[];
  /** Every play it was told about. */
  readonly plays: { track: MusicTrackKey; at: number }[];
}

interface Held {
  source: LibrarySource;
  track: LibraryTrack;
  why: string | null;
}

const keyOf = (t: MusicTrackKey): string => `${t.provider}\u0000${t.id}`;
const slug = (text: string): string => text.trim().toLowerCase().slice(0, 64);

export function createMemoryLibrary(): MemoryLibrary {
  const held = new Map<string, Held>();
  const labels = new Map<string, MusicLabel>();
  const favourites = new Set<string>();
  const excluded = new Set<string>();
  const listeners = new Set<(changed: LibraryChange) => void>();
  const plays: { track: MusicTrackKey; at: number }[] = [];
  const changed = (tracks = true): void => [...listeners].forEach((l) => l({ tracks }));

  const artist = (h: Held): string => h.track.albumArtist ?? h.track.artist;
  const albumId = (h: Held): string | null => (h.track.album ? slug(`${artist(h)} ${h.track.album}`) : null);
  const artistId = (h: Held): string | null => (artist(h) ? slug(artist(h)) : null);

  const ref = (h: Held): TrackRef => ({
    provider: h.source.provider,
    id: h.track.id,
    source: h.source.id,
    metadata: {
      title: h.track.title,
      artist: h.track.artist,
      album: h.track.album,
      durationMs: h.track.durationMs,
      artwork: h.track.artwork ? `/music-art/${h.track.artwork}` : null,
    },
  });

  function labelOf(h: Held | undefined): MusicLabel {
    if (!h) return "stream";
    const parts = h.track.folder ? h.track.folder.split("/") : [];
    for (let n = parts.length; n >= 0; n -= 1) {
      const own = labels.get(`${h.source.id}\u0000${parts.slice(0, n).join("/")}`);
      if (own) return own;
    }
    return "stream";
  }

  const row = (h: Held): MusicTrack => ({
    provider: h.source.provider,
    id: h.track.id,
    source: h.source.id,
    title: h.track.title,
    artist: h.track.artist,
    album: h.track.album,
    albumId: albumId(h),
    artistId: artistId(h),
    durationMs: h.track.durationMs,
    artwork: h.track.artwork ? `/music-art/${h.track.artwork}` : null,
    label: labelOf(h),
    available: h.why === null,
    why: h.why,
    favourite: favourites.has(keyOf({ provider: h.source.provider, id: h.track.id })),
    excluded: excluded.has(keyOf({ provider: h.source.provider, id: h.track.id })),
  });

  const where = (test: (h: Held) => boolean): TrackRef[] => [...held.values()].filter(test).map(ref);

  function setLabel(source: string, label: MusicLabel | null, folder = ""): void {
    if (label === null) labels.delete(`${source}\u0000${folder}`);
    else labels.set(`${source}\u0000${folder}`, label);
    changed();
  }

  return {
    plays,
    source(source) {
      const key = (id: string): string => keyOf({ provider: source.provider, id });
      return {
        upsert(tracks) {
          for (const track of tracks) held.set(key(track.id), { source, track, why: held.get(key(track.id))?.why ?? null });
          changed();
        },
        remove(ids) {
          for (const id of ids) held.delete(key(id));
          changed();
        },
        setUnavailable(ids, why) {
          for (const h of held.values()) if (h.source.id === source.id && (ids === "all" || ids.includes(h.track.id))) h.why = why;
          changed();
        },
        ids: () => [...held.values()].filter((h) => h.source.id === source.id).map((h) => h.track.id),
      };
    },
    removeSource(id) {
      for (const [key, h] of held) if (h.source.id === id) held.delete(key);
      changed();
    },
    artwork: { put: () => Promise.resolve(null), later: () => () => undefined },
    select(selection) {
      switch (selection.kind) {
        case "tracks":
          return selection.tracks.flatMap((t) => {
            const h = held.get(keyOf(t));
            return h ? [ref(h)] : [];
          });
        case "album":
          return where((h) => albumId(h) === selection.id);
        case "artist":
          return where((h) => artistId(h) === selection.id);
        case "folder":
          return where(
            (h) =>
              h.source.id === selection.source &&
              (selection.path === "" || h.track.folder === selection.path || h.track.folder.startsWith(`${selection.path}/`)),
          );
        case "favourites":
          return where((h) => favourites.has(keyOf({ provider: h.source.provider, id: h.track.id })));
      }
    },
    rows: (keys) =>
      keys.map((k) => {
        const h = held.get(keyOf(k));
        return h ? row(h) : null;
      }),
    any: () => held.size > 0,
    all: (provider) => where((h) => h.source.provider === provider),
    standing: () => [...held].map(([key, h]) => ({ provider: h.source.provider, id: h.track.id, label: labelOf(h), why: h.why, excluded: excluded.has(key) })),
    excluded: (track) => excluded.has(keyOf(track)),
    setExcluded({ tracks, on }) {
      const keys = tracks.map(keyOf).filter((key) => excluded.has(key) !== on && (!on || held.has(key)));
      for (const key of keys)
        if (on) excluded.add(key);
        else excluded.delete(key);
      if (keys.length > 0) changed();
      return keys.length;
    },
    label: (track) => labelOf(held.get(keyOf(track))),
    findFiles(paths) {
      const local = [...held.values()].filter((h) => h.source.provider === "local");
      const same = (a: string): string => path.normalize(a).toLowerCase();
      const full = new Map(local.map((h) => [same(path.join(h.source.name, h.track.folder, h.track.file)), h]));
      const byName = new Map<string, Held | null>();
      for (const h of local) byName.set(h.track.file.toLowerCase(), byName.has(h.track.file.toLowerCase()) ? null : h);
      return paths.map((p) => {
        const h = full.get(same(p)) ?? byName.get(path.basename(p).toLowerCase());
        return h ? ref(h) : null;
      });
    },
    played: (track, at) => void plays.push({ track: { provider: track.provider, id: track.id }, at }),
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setLabel,
    sourceLabel: (source) => labels.get(`${source}\u0000`) ?? "stream",
    setSourceLabel: (source, label) => setLabel(source, label),
    setFavourite(track, on) {
      if (on) favourites.add(keyOf(track));
      else favourites.delete(keyOf(track));
      changed(false);
    },
  };
}
