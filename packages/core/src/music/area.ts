/**
 * Two settings areas, both saved through the settings module (atomic writes, backups, export):
 *
 * - `music`: what the streamer set up. Volumes, shuffle, repeat, what happens when the queue runs
 *   out, everything on S-M11 to S-M13, and saved playlists. Labels are the library's, not kept here.
 * - `music-session`: where playback is. The queue, the tracks already played this time round,
 *   the current track and its position, and the playlist being played. Kept apart because it
 *   changes far more often.
 *
 * Neither ever holds a playable address (they expire) or anything secret. Parsing drops a bad
 * entry in a list rather than failing the whole area, as V1 did.
 */
import { MUSIC_SETTINGS_DEFAULTS, musicSettingsSchema, type MusicSettingsView as MusicPreferences } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
import type { AfterQueue, RepeatMode, TrackOrigin, TrackRef } from "./types.js";

export const MAX_QUEUE = 500;
export const MAX_PLAYLIST_TRACKS = 1000;
export const MAX_PLAYLISTS = 200;
export const MAX_PLAYLIST_NAME = 80;

export const REPEAT_MODES: readonly RepeatMode[] = ["off", "all", "one"];
export const AFTER_QUEUE: readonly AfterQueue[] = ["library", "stop"];
const ORIGINS: readonly TrackOrigin[] = ["queue", "direct", "library"];

/**
 * Version 1 could hold "radio" (similar tracks when the queue runs out, and a track it chose). Nothing in V2
 * offered it: it needed Epidemic Sound's connection, which decision record 50 left out. Version 2 reads it as
 * "library", the default, which is what carried on playing whenever radio found nothing.
 */
const fromRadio = (v: unknown): unknown => (v === "radio" ? "library" : v);
const radioToLibrary = (data: unknown): unknown => (isObject(data) ? { ...data, afterQueue: fromRadio(data.afterQueue) } : data);
const radioOriginToLibrary = (data: unknown): unknown =>
  isObject(data) && isObject(data.current) ? { ...data, current: { ...data.current, origin: fromRadio(data.current.origin) } } : data;

export interface StoredPlaylist {
  id: string;
  name: string;
  tracks: TrackRef[];
}

/** S-M11 to S-M13's settings (`musicSettingsSchema`), the player's own, and the playlists made here. */
export interface MusicSettings extends MusicPreferences {
  /** S-M01 "Send music to stream". Off: nothing goes to the stream, and Listen carries on. */
  sendToStream: boolean;
  streamVolume: number;
  listenVolume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  afterQueue: AfterQueue;
  playlists: StoredPlaylist[];
}

/** One queue entry. `order` is its place in the order the streamer arranged, kept so turning shuffle off restores it. */
export interface StoredEntry {
  key: string;
  order: number;
  track: TrackRef;
  /** The viewer who asked for it. */
  requestedBy?: string | null;
  /** The streamer picked it while live although it is labelled "Do not stream": it plays, in Listen only. */
  byHand?: boolean;
}

export interface MusicSession {
  queue: StoredEntry[];
  played: StoredEntry[];
  current: { entry: StoredEntry; origin: TrackOrigin; positionSec: number } | null;
  playlist: { id: string; name: string } | null;
  /** What the queue was filled from: the name of a playlist, album or folder. */
  from: string | null;
}

/** V1's defaults: half volume, shuffle on, carry on through the library, card on each change, ducking on. */
export const MUSIC_DEFAULTS: MusicSettings = {
  ...MUSIC_SETTINGS_DEFAULTS,
  sendToStream: true,
  streamVolume: 0.5,
  listenVolume: 0.5,
  shuffle: true,
  repeat: "off",
  afterQueue: "library",
  playlists: [],
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);

/** A music volume is a fraction from 0 (silent) to 1 (full), never a percentage. */
export function isVolumeFraction(v: unknown): v is number {
  return typeof v === "number" && v >= 0 && v <= 1;
}

/** A stored volume. Anything else becomes 0.5, as in V1: a 40 in the file must not play at full volume. */
const storedVolume = (v: unknown): number => (isVolumeFraction(v) ? v : 0.5);

const PROVIDER_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** Rebuilds a track field by field; null if it is not a usable track. */
export function parseTrack(v: unknown): TrackRef | null {
  if (!isObject(v) || !isObject(v.metadata)) return null;
  const provider = text(v.provider, 32);
  const id = text(v.id, 1000);
  if (!provider || !PROVIDER_ID.test(provider) || !id) return null;
  const source = v.source === null || v.source === undefined ? null : text(v.source, 200);
  if (source === null && v.source !== null && v.source !== undefined) return null;
  const m = v.metadata;
  const duration = typeof m.durationMs === "number" && Number.isFinite(m.durationMs) ? Math.max(0, Math.round(m.durationMs)) : 0;
  return {
    provider,
    id,
    source,
    metadata: {
      title: (text(m.title, 300) ?? "").trim() || "Untitled",
      artist: text(m.artist, 300) ?? "",
      album: text(m.album, 300),
      durationMs: duration,
      artwork: text(m.artwork, 2000),
    },
  };
}

const list = <T>(v: unknown, max: number, item: (x: unknown) => T | null): T[] =>
  Array.isArray(v)
    ? v
        .map(item)
        .filter((x): x is T => x !== null)
        .slice(0, max)
    : [];

function parsePlaylist(v: unknown): StoredPlaylist | null {
  if (!isObject(v)) return null;
  const id = text(v.id, 100);
  if (!id) return null;
  const name = (text(v.name, 1000) ?? "").trim().slice(0, MAX_PLAYLIST_NAME) || "Playlist";
  return { id, name, tracks: list(v.tracks, MAX_PLAYLIST_TRACKS, parseTrack) };
}

const pick = <T>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

/** Each setting on its own, so one that can't be read goes back to its default without taking the others with it. */
function parsePreferences(d: Record<string, unknown>): MusicPreferences {
  const own = (
    shape: Record<string, { safeParse(v: unknown): { success: boolean; data?: unknown } }>,
    from: Record<string, unknown>,
    defaults: object,
  ): object =>
    Object.fromEntries(
      Object.entries(defaults).map(([key, fallback]) => {
        const read = shape[key]?.safeParse(from[key]);
        return [key, read?.success ? read.data : (fallback as unknown)];
      }),
    );
  const { card, ...rest } = MUSIC_SETTINGS_DEFAULTS;
  return {
    ...(own(musicSettingsSchema.shape, d, rest) as Omit<MusicPreferences, "card">),
    card: own(musicSettingsSchema.shape.card.shape, isObject(d.card) ? d.card : {}, card) as MusicPreferences["card"],
  };
}

export const musicArea = defineArea<MusicSettings>({
  name: "music",
  version: 2,
  defaults: MUSIC_DEFAULTS,
  migrations: [{ from: 1, migrate: radioToLibrary }],
  parse(data) {
    if (!isObject(data)) throw new Error("music settings must be an object");
    const d = data;
    const streamVolume = d.streamVolume === undefined ? MUSIC_DEFAULTS.streamVolume : storedVolume(d.streamVolume);
    return {
      ...parsePreferences(d),
      sendToStream: typeof d.sendToStream === "boolean" ? d.sendToStream : MUSIC_DEFAULTS.sendToStream,
      streamVolume,
      // As V1: the Listen level starts at the stream level until it is set on its own.
      listenVolume: d.listenVolume === undefined ? streamVolume : storedVolume(d.listenVolume),
      shuffle: typeof d.shuffle === "boolean" ? d.shuffle : MUSIC_DEFAULTS.shuffle,
      repeat: pick(d.repeat, REPEAT_MODES, MUSIC_DEFAULTS.repeat),
      afterQueue: pick(d.afterQueue, AFTER_QUEUE, MUSIC_DEFAULTS.afterQueue),
      playlists: list(d.playlists, MAX_PLAYLISTS, parsePlaylist),
    };
  },
});

function parseEntry(v: unknown): StoredEntry | null {
  if (!isObject(v)) return null;
  const key = text(v.key, 100);
  const track = parseTrack(v.track);
  if (!key || !track || typeof v.order !== "number" || !Number.isFinite(v.order)) return null;
  const requestedBy = text(v.requestedBy, 100);
  return { key, order: v.order, track, ...(requestedBy ? { requestedBy } : {}), ...(v.byHand === true ? { byHand: true } : {}) };
}

export const SESSION_DEFAULTS: MusicSession = { queue: [], played: [], current: null, playlist: null, from: null };

export const musicSessionArea = defineArea<MusicSession>({
  name: "music-session",
  version: 2,
  defaults: SESSION_DEFAULTS,
  migrations: [{ from: 1, migrate: radioOriginToLibrary }],
  parse(data) {
    if (!isObject(data)) throw new Error("music session must be an object");
    let current: MusicSession["current"] = null;
    if (isObject(data.current)) {
      const entry = parseEntry(data.current.entry);
      const pos = data.current.positionSec;
      if (entry) {
        current = {
          entry,
          origin: pick(data.current.origin, ORIGINS, "direct"),
          positionSec: typeof pos === "number" && Number.isFinite(pos) ? Math.max(0, pos) : 0,
        };
      }
    }
    let playlist: MusicSession["playlist"] = null;
    if (isObject(data.playlist)) {
      const id = text(data.playlist.id, 100);
      const name = text(data.playlist.name, MAX_PLAYLIST_NAME);
      if (id && name) playlist = { id, name };
    }
    return {
      queue: list(data.queue, MAX_QUEUE, parseEntry),
      played: list(data.played, MAX_QUEUE, parseEntry),
      current,
      playlist,
      from: text(data.from, MAX_PLAYLIST_NAME),
    };
  },
});
