/**
 * Playlists kept on the Plex server ("Show Plex playlists"). They show beside ShowSteward's own, and a
 * change made to one is made on the server.
 *
 * Listing them and reading one are the trial's calls. Every change (rename, delete, add, remove, move)
 * is in Plex's documentation but was not tried on a real server, so each one is checked: the playlist
 * is read again, and only a change that is really there is called done. When that can't be found out,
 * it says so (lesson 11).
 */
import { MUSIC_LIMITS } from "@showsteward/protocol";
import type { PlaylistSource, SourcePlaylist, TrackRef } from "../music/index.js";
import { container, isRow, numberOf, pageOf, PlexCallError, textOf, type CallOptions, type Row } from "./api.js";
import { parseTrackId, ratingKeyOf, readTrack, trackId } from "./tracks.js";

/** A plain sentence for the streamer. */
export class PlexPlaylistError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlexPlaylistError";
  }
}

const WORDS = {
  gone: "That playlist is no longer on your Plex server.",
  changed: "That playlist has changed on your Plex server. Look at it again, then try once more.",
  smart: "This is a smart playlist: Plex chooses its tracks by rules, so they can't be changed here. Change its rules in Plex.",
  none: "Only tracks from this Plex server can be added to a playlist kept on it.",
  refused: "Your Plex server didn't make that change. Playlists on a server shared with you may not be yours to change.",
  unsure: "Plex didn't answer in time, so ShowSteward can't tell whether the change was made. Look at the playlist again in a moment.",
  read: "Your Plex server couldn't give that playlist just now. Try again in a moment.",
} as const;

export interface PlaylistsDeps {
  json(path: string, options?: CallOptions): Promise<unknown>;
  send(path: string, options?: CallOptions): Promise<void>;
  /** The server in use; null when there is none, it can't be reached, or they are switched off. `secret` signs artwork keys. */
  server(): { id: string; machineId: string; secret: string } | null;
  /** Why the server can't be asked, in plain words. */
  whyNot(): string;
  /** The library a track was read from; null when it is in none that is included. */
  sourceOf(trackId: string): string | null;
}

interface Item {
  itemId: string | null;
  track: TrackRef;
}

const PAGE = 500;
const IDS_AT_ONCE = 100;

export interface PlexPlaylists extends PlaylistSource {
  /** Reads the list again. Never throws. */
  refresh(): Promise<void>;
  /** Forgets it (signed out, another server, switched off). */
  clear(): void;
}

export function createPlexPlaylists(deps: PlaylistsDeps): PlexPlaylists {
  let lists: SourcePlaylist[] = [];
  let seen = "";
  let asked = 0;
  const listeners = new Set<() => void>();

  const set = (next: SourcePlaylist[]): void => {
    lists = next;
    const key = JSON.stringify(next);
    if (key === seen) return;
    seen = key;
    for (const listener of [...listeners]) listener();
  };

  function here(): { id: string; machineId: string; secret: string } {
    const server = deps.server();
    if (!server) throw new PlexPlaylistError(deps.whyNot());
    return server;
  }

  /** The playlist's own key on the server. */
  function keyOf(id: string, server: { id: string }): string {
    const [provider, owner, key = "", ...rest] = id.split("/");
    if (provider !== "plex" || owner !== server.id || !/^\d{1,18}$/.test(key) || rest.length > 0) throw new PlexPlaylistError(WORDS.gone);
    return key;
  }

  async function readList(): Promise<SourcePlaylist[]> {
    const server = here();
    const { items } = pageOf(await deps.json("/playlists", { query: { playlistType: "audio" } }));
    return items
      .map((row): SourcePlaylist | null => {
        const key = ratingKeyOf(row);
        if (key === null) return null;
        return {
          id: `plex/${server.id}/${key}`,
          name: textOf(row.title, MUSIC_LIMITS.playlistName) || "Playlist",
          count: numberOf(row.leafCount) ?? 0,
          durationMs: numberOf(row.duration) ?? 0,
          fixed: row.smart === true || row.smart === 1 || row.smart === "1",
        };
      })
      .filter((p): p is SourcePlaylist => p !== null)
      .slice(0, MUSIC_LIMITS.playlists);
  }

  function itemFrom(row: Row, server: { id: string; secret: string }): Item | null {
    const read = readTrack(row, server.id, server.secret);
    if (!read) return null;
    const { track } = read;
    const itemId = typeof row.playlistItemID === "number" ? String(row.playlistItemID) : textOf(row.playlistItemID, 30);
    return {
      itemId: /^\d+$/.test(itemId) ? itemId : null,
      track: {
        provider: "plex",
        id: track.id,
        source: deps.sourceOf(track.id),
        metadata: {
          title: track.title,
          artist: track.artist,
          album: track.album,
          durationMs: track.durationMs,
          artwork: track.artwork ? `/music-art/${track.artwork}` : null,
        },
      },
    };
  }

  async function readItems(key: string, offset: number, limit: number): Promise<{ items: (Item | null)[]; total: number }> {
    const server = here();
    const { items, total } = pageOf(
      await deps.json(`/playlists/${key}/items`, { query: { "X-Plex-Container-Start": offset, "X-Plex-Container-Size": limit }, timeoutMs: 20_000 }),
    );
    // A server that gives the whole list whatever was asked for: the page is cut from it here.
    const whole = items.length > limit ? items.slice(offset, offset + limit) : items;
    return { items: whole.map((row) => itemFrom(row, server)), total: Math.max(total, offset + whole.length) };
  }

  async function allItems(key: string): Promise<(Item | null)[]> {
    const out: (Item | null)[] = [];
    while (out.length < 20_000) {
      const { items, total } = await readItems(key, out.length, PAGE);
      out.push(...items);
      if (items.length === 0 || out.length >= total) break;
    }
    return out;
  }

  /** Reading, with failures in plain words. */
  async function reading<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof PlexPlaylistError) throw err;
      const failure = err instanceof PlexCallError ? err.failure : null;
      if (failure === "missing") throw new PlexPlaylistError(WORDS.gone);
      throw new PlexPlaylistError(deps.server() ? WORDS.read : deps.whyNot());
    }
  }

  /** One change: asked for, then looked for. `there` reads the server again and says whether it was made. */
  async function changing(ask: () => Promise<void>, there: () => Promise<boolean>): Promise<void> {
    let late = false;
    try {
      await ask();
    } catch (err) {
      if (!(err instanceof PlexCallError)) throw err;
      if (err.failure === "missing") throw new PlexPlaylistError(WORDS.gone);
      late = err.failure === "timeout" || err.failure === "network";
      if (!late) throw new PlexPlaylistError(WORDS.refused);
    }
    let made: boolean;
    try {
      made = await there();
    } catch {
      throw new PlexPlaylistError(WORDS.unsure);
    } finally {
      void refresh();
    }
    if (!made) throw new PlexPlaylistError(late ? WORDS.unsure : WORDS.refused);
  }

  async function refresh(): Promise<void> {
    const mine = ++asked;
    if (!deps.server()) return;
    try {
      const next = await readList();
      if (mine === asked) set(next);
    } catch {
      // Kept as last read: "could not read" is not "there are none".
    }
  }

  const known = (id: string): SourcePlaylist => {
    const found = lists.find((p) => p.id === id);
    if (!found) throw new PlexPlaylistError(WORDS.gone);
    return found;
  };
  const changeable = (id: string): string => {
    const key = keyOf(id, here());
    if (known(id).fixed) throw new PlexPlaylistError(WORDS.smart);
    return key;
  };
  const same = (a: { id: string } | undefined, b: { provider: string; id: string }): boolean => b.provider === "plex" && a?.id === b.id;

  return {
    provider: "plex",
    has: (id) => id.startsWith("plex/"),
    list: () => lists,
    refresh,
    clear() {
      asked++;
      set([]);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async page(id, offset, limit) {
      return reading(async () => {
        const { items, total } = await readItems(keyOf(id, here()), offset, limit);
        const playlist = { ...known(id), count: total };
        const tracks = items.map((item, i) => (item ? { index: offset + i, track: item.track } : null)).filter((t) => t !== null);
        return { playlist, tracks };
      });
    },

    async rename(id, name) {
      const key = keyOf(id, here());
      known(id);
      await changing(
        () => deps.send(`/playlists/${key}`, { method: "PUT", query: { title: name } }),
        async () => (await readList()).find((p) => p.id === id)?.name === textOf(name, MUSIC_LIMITS.playlistName),
      );
    },

    async delete(id) {
      const key = keyOf(id, here());
      known(id);
      await changing(
        () => deps.send(`/playlists/${key}`, { method: "DELETE" }),
        async () => !(await readList()).some((p) => p.id === id),
      );
    },

    async add(id, tracks) {
      const server = here();
      const key = changeable(id);
      const ours = tracks.map((t) => (t.provider === "plex" ? parseTrackId(t.id) : null)).filter((t) => t !== null && t.server === server.id);
      if (ours.length === 0) throw new PlexPlaylistError(WORDS.none);
      const before = await reading(() => allItems(key));
      const have = new Set(before.map((item) => item?.track.id));
      const wanted = [...new Set(ours.map((t) => t?.ratingKey ?? ""))].filter((rk) => !have.has(trackId(server.id, rk)));
      for (let i = 0; i < wanted.length; i += IDS_AT_ONCE) {
        const some = wanted.slice(i, i + IDS_AT_ONCE);
        await changing(
          () =>
            deps.send(`/playlists/${key}/items`, {
              method: "PUT",
              query: { uri: `server://${server.machineId}/com.plexapp.plugins.library/library/metadata/${some.join(",")}` },
              timeoutMs: 20_000,
            }),
          async () => {
            const now = new Set((await allItems(key)).map((item) => item?.track.id));
            return some.every((rk) => now.has(trackId(server.id, rk)));
          },
        );
      }
      return wanted.length;
    },

    async remove(id, items) {
      const key = changeable(id);
      const before = await reading(() => allItems(key));
      const going = items.map(({ index, track }) => {
        const item = before[index];
        if (!item?.itemId || !same(item.track, track)) throw new PlexPlaylistError(WORDS.changed);
        return item.itemId;
      });
      const gone = new Set(going);
      await changing(
        async () => {
          for (const itemId of gone) await deps.send(`/playlists/${key}/items/${itemId}`, { method: "DELETE" });
        },
        async () => !(await allItems(key)).some((item) => item?.itemId && gone.has(item.itemId)),
      );
    },

    async move(id, from, to, track) {
      const key = changeable(id);
      const before = await reading(() => allItems(key));
      const item = before[from];
      if (!item?.itemId || !same(item.track, track)) throw new PlexPlaylistError(WORDS.changed);
      const rest = before.filter((_, i) => i !== from);
      const at = Math.min(to, rest.length);
      if (at === from) return;
      // Put after the one before its new place; to the top without one.
      const previous = at === 0 ? null : rest[at - 1]?.itemId;
      if (previous === undefined) throw new PlexPlaylistError(WORDS.changed);
      await changing(
        () => deps.send(`/playlists/${key}/items/${item.itemId}/move`, { method: "PUT", ...(previous === null ? {} : { query: { after: previous } }) }),
        async () => (await allItems(key))[at]?.itemId === item.itemId,
      );
    },
  };
}

/** A server's answer about one track. */
export async function readMetadata(json: (path: string) => Promise<unknown>, ratingKey: string): Promise<Row> {
  const [row] = (container(await json(`/library/metadata/${ratingKey}`)).Metadata as unknown[] | undefined) ?? [];
  if (!isRow(row)) throw new PlexCallError("missing");
  return row;
}
