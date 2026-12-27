/**
 * The `plex` settings area: what the streamer chose, and how far each library has been read. Nothing
 * secret and no address: the sign-in, the server's own token and its addresses are in the secret
 * store (session.ts). Servers are named by a short hash of Plex's id for them, never the id itself.
 * A library's label is not here: the music library keeps every source's label.
 */
import { defineArea } from "../settings/index.js";

export interface PlexAccountRecord {
  /** A hash of the account's id, to tell "the same account again" from another one. */
  id: string;
  name: string;
  /** Set when Plex ended the sign-in: plain words for the streamer. The token is gone. */
  lapsed: string | null;
}

export interface PlexServerRecord {
  id: string;
  name: string;
  owned: boolean;
  /** Whether it was last reached on the home network. */
  local: boolean;
  lastSeenAt: number | null;
}

export interface PlexLibraryRecord {
  /** Plex's own key for it on that server. */
  key: string;
  name: string;
  included: boolean;
  /** As the server last counted them. */
  tracks: number;
  artists: number;
  /** As the server last counted them (W-13); 0 in a record kept before albums were counted, until the next count. */
  albums: number;
  /** Where the first read has got to, so it carries on there after a break. */
  done: number;
  total: number;
  /** The whole library has been read once; from then on only changes are asked for. */
  complete: boolean;
  syncedAt: number | null;
  /** The newest change read so far, in Plex's own seconds. */
  newest: number;
  /** Tracks the server counts that could not be read into the library, so a matching count can be told from a real change. */
  unread: number;
}

export interface PlexSettings {
  account: PlexAccountRecord | null;
  server: PlexServerRecord | null;
  libraries: PlexLibraryRecord[];
  tellPlex: boolean;
  showPlaylists: boolean;
}

/** Both switches are on in S-M08. */
export const PLEX_DEFAULTS: PlexSettings = { account: null, server: null, libraries: [], tellPlex: true, showPlaylists: true };

export const MAX_LIBRARIES = 100;
/** A library's key goes into addresses, so only what Plex uses: digits (letters allowed for safety). */
export const LIBRARY_KEY = /^[A-Za-z0-9]{1,64}$/;

export const newLibrary = (key: string, name: string): PlexLibraryRecord => ({
  key,
  name,
  included: false,
  tracks: 0,
  artists: 0,
  albums: 0,
  done: 0,
  total: 0,
  complete: false,
  syncedAt: null,
  newest: 0,
  unread: 0,
});

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);
const time = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);

function parseLibrary(v: unknown): PlexLibraryRecord | null {
  if (!isObject(v) || typeof v.key !== "string" || !LIBRARY_KEY.test(v.key)) return null;
  return {
    key: v.key,
    name: text(v.name, 200) || "Music",
    included: v.included === true,
    tracks: whole(v.tracks),
    artists: whole(v.artists),
    albums: whole(v.albums),
    done: whole(v.done),
    total: whole(v.total),
    complete: v.complete === true,
    syncedAt: time(v.syncedAt),
    newest: whole(v.newest),
    unread: whole(v.unread),
  };
}

export const plexArea = defineArea<PlexSettings>({
  name: "plex",
  version: 1,
  defaults: PLEX_DEFAULTS,
  parse(data) {
    if (!isObject(data)) throw new Error("plex settings must be an object");
    const a = data.account;
    const s = data.server;
    return {
      account: isObject(a) && text(a.id, 64) ? { id: text(a.id, 64), name: text(a.name, 100), lapsed: text(a.lapsed, 300) || null } : null,
      server:
        isObject(s) && text(s.id, 100)
          ? { id: text(s.id, 100), name: text(s.name, 200), owned: s.owned !== false, local: s.local === true, lastSeenAt: time(s.lastSeenAt) }
          : null,
      libraries: Array.isArray(data.libraries)
        ? data.libraries
            .map(parseLibrary)
            .filter((l): l is PlexLibraryRecord => l !== null)
            .slice(0, MAX_LIBRARIES)
        : [],
      tellPlex: data.tellPlex !== false,
      showPlaylists: data.showPlaylists !== false,
    };
  },
});
