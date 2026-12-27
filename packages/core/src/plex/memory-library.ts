/**
 * A music library in memory: for this module's tests. The real store is packages/core/src/music-library.
 */
import type { MusicLabel, MusicTrack } from "@showsteward/protocol";
import type { LibraryChange, LibrarySource, LibraryStore, LibraryTrack } from "../music-library/index.js";
import type { TrackRef } from "../music/index.js";

type HeldTrack = LibraryTrack & { why: string | null };
interface Held {
  source: LibrarySource;
  tracks: Map<string, HeldTrack>;
}

export interface MemoryLibrary extends LibraryStore {
  /** Reads a picture as a page asking for it would. */
  picture(key: string): Promise<Uint8Array | null>;
  /** Why a Plex track can't be played; null: it can. undefined: not in the library. */
  why(id: string): string | null | undefined;
  titles(source: string): string[];
  /** How many tracks each upsert had, in order. */
  readonly writes: number[];
}

export function createMemoryLibrary(): MemoryLibrary {
  const sources = new Map<string, Held>();
  const labels = new Map<string, MusicLabel>();
  const readers = new Map<string, (key: string) => Promise<Uint8Array | null>>();
  const listeners = new Set<(changed: LibraryChange) => void>();
  const writes: number[] = [];
  const changed = (): void => {
    for (const listener of [...listeners]) listener({ tracks: true });
  };
  const find = (provider: string, id: string): { held: Held; track: HeldTrack } | null => {
    for (const held of sources.values()) {
      const track = held.source.provider === provider ? held.tracks.get(id) : undefined;
      if (track) return { held, track };
    }
    return null;
  };
  const picturePath = (t: LibraryTrack): string | null => (t.artwork ? `/music-art/${t.artwork}` : null);
  const ref = (held: Held, t: LibraryTrack): TrackRef => ({
    provider: held.source.provider,
    id: t.id,
    source: held.source.id,
    metadata: { title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs, artwork: picturePath(t) },
  });
  const sourceLabel = (id: string): MusicLabel => labels.get(id) ?? "stream";

  return {
    writes,
    source(source) {
      const held = sources.get(source.id) ?? { source, tracks: new Map<string, HeldTrack>() };
      held.source = source;
      sources.set(source.id, held);
      return {
        upsert(tracks) {
          writes.push(tracks.length);
          for (const t of tracks) held.tracks.set(t.id, { ...t, why: held.tracks.get(t.id)?.why ?? null });
          changed();
        },
        remove(ids) {
          for (const id of ids) held.tracks.delete(id);
          changed();
        },
        setUnavailable(ids, why) {
          for (const id of ids === "all" ? [...held.tracks.keys()] : ids) {
            const t = held.tracks.get(id);
            if (t) t.why = why;
          }
          changed();
        },
        ids: () => [...held.tracks.keys()],
      };
    },
    removeSource(id) {
      sources.delete(id);
      changed();
    },
    artwork: {
      put: () => Promise.resolve(null),
      later(prefix, load) {
        readers.set(prefix, load);
        return () => void readers.delete(prefix);
      },
    },
    select: (selection) =>
      selection.kind === "tracks"
        ? selection.tracks
            .map((k) => find(k.provider, k.id))
            .filter((f) => f !== null)
            .map((f) => ref(f.held, f.track))
        : [],
    rows: (keys) =>
      keys.map((key): MusicTrack | null => {
        const found = find(key.provider, key.id);
        if (!found) return null;
        const { held, track } = found;
        return {
          provider: held.source.provider,
          id: track.id,
          source: held.source.id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          albumId: null,
          artistId: null,
          durationMs: track.durationMs,
          artwork: picturePath(track),
          label: sourceLabel(held.source.id),
          available: track.why === null,
          why: track.why,
          favourite: false,
          excluded: false,
        };
      }),
    any: () => [...sources.values()].some((held) => held.tracks.size > 0),
    all: (provider) =>
      [...sources.values()].filter((held) => held.source.provider === provider).flatMap((held) => [...held.tracks.values()].map((t) => ref(held, t))),
    standing: () =>
      [...sources.values()].flatMap((held) =>
        [...held.tracks.values()].map((t) => ({ provider: held.source.provider, id: t.id, label: sourceLabel(held.source.id), why: t.why, excluded: false })),
      ),
    label: (key) => {
      const found = find(key.provider, key.id);
      return found ? sourceLabel(found.held.source.id) : "stream";
    },
    excluded: () => false,
    setExcluded: () => 0,
    sourceLabel,
    setSourceLabel(id, label) {
      labels.set(id, label);
      changed();
    },
    played: () => undefined,
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    picture: (key) => readers.get(key.split("-")[0] ?? "")?.(key) ?? Promise.resolve(null),
    why: (id) => find("plex", id)?.track.why,
    titles: (source) => [...(sources.get(source)?.tracks.values() ?? [])].map((t) => t.title),
  };
}
