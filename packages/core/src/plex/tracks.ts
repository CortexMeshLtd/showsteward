/**
 * Plex's tracks as the music library keeps them, and which files are played as they are. Pure.
 *
 * Ids: a track is "<server>/<rating key>" and a library "plex/<server>/<library key>", where <server>
 * is a short hash of Plex's id for it. They are the same after signing out and in again, so playlists
 * find their tracks. (Plex gives a track a new rating key when a library is made again from nothing.)
 */
import { createHmac } from "node:crypto";
import type { LibraryTrack } from "../music-library/index.js";
import { isRow, numberOf, textOf, type Row } from "./api.js";

const RATING_KEY = /^\d{1,18}$/;
const SERVER_ID = /^[0-9a-f]{12}$/;

export const sourceId = (server: string, library: string): string => `plex/${server}/${library}`;
export const trackId = (server: string, ratingKey: string): string => `${server}/${ratingKey}`;

/** A track's parts, or null when it is not one of ours. */
export function parseTrackId(id: string): { server: string; ratingKey: string } | null {
  const [server = "", ratingKey = "", ...rest] = id.split("/");
  return rest.length === 0 && SERVER_ID.test(server) && RATING_KEY.test(ratingKey) ? { server, ratingKey } : null;
}

export function ratingKeyOf(row: Row): string | null {
  const key = typeof row.ratingKey === "number" ? String(row.ratingKey) : row.ratingKey;
  return typeof key === "string" && RATING_KEY.test(key) ? key : null;
}

// ---------------------------------------------------------------- files

export interface PlexFile {
  /** "/library/parts/…": where the server has the file. */
  path: string;
  /** "FLAC"; null when Plex did not say. */
  format: string | null;
  /** The type it is served as when it is played as it is; null: the server has to convert it. */
  contentType: string | null;
}

/**
 * Played as they are: container, then codec, to the type the page is told. The trial played FLAC, MP3
 * and AAC in MP4. Ogg, Opus and WAV use the same request, and Chromium plays them, but no such file
 * was in the trial's library. Everything else (ALAC, WMA, AIFF, APE, DSD...) is converted.
 */
const DIRECT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  mp3: { mp3: "audio/mpeg" },
  flac: { flac: "audio/flac" },
  mp4: { aac: "audio/mp4", mp3: "audio/mp4" },
  m4a: { aac: "audio/mp4" },
  aac: { aac: "audio/aac" },
  adts: { aac: "audio/aac" },
  ogg: { vorbis: "audio/ogg", opus: "audio/ogg", flac: "audio/ogg" },
  opus: { opus: "audio/ogg" },
  wav: { pcm: "audio/wav" },
};

const CODEC_NAMES: Readonly<Record<string, string>> = { vorbis: "OGG", pcm: "WAV", wmav2: "WMA", wmapro: "WMA", wmalossless: "WMA" };

/** The first file of a track; null when Plex lists none (the file has gone, or is not analysed yet). */
export function fileOf(row: Row): PlexFile | null {
  const media: unknown = Array.isArray(row.Media) ? row.Media[0] : undefined;
  const part: unknown = isRow(media) && Array.isArray(media.Part) ? media.Part[0] : undefined;
  if (!isRow(media) || !isRow(part)) return null;
  const path = textOf(part.key, 1000);
  if (!path.startsWith("/library/parts/")) return null;
  const box = textOf(media.container, 30).toLowerCase() || textOf(part.container, 30).toLowerCase();
  // "pcm_s16le" and the like are all plain sound.
  const codec = textOf(media.audioCodec, 30)
    .toLowerCase()
    .replace(/^pcm_.*$/, "pcm");
  const known = Object.hasOwn(DIRECT, box) ? DIRECT[box] : undefined;
  return {
    path,
    format: codec === "pcm" && box === "aiff" ? "AIFF" : (CODEC_NAMES[codec] ?? (codec.toUpperCase().slice(0, 20) || null)),
    contentType: known && Object.hasOwn(known, codec) ? (known[codec] ?? null) : null,
  };
}

// ---------------------------------------------------------------- loudness

/** What Plex's gains are counted from, and ReplayGain 2's own reference. */
const REFERENCE_LUFS = -18;
/** Music is never outside these. Plex gives a file it could not measure a gain of -51 and a loudness of +54. */
const QUIETEST_LUFS = -60;
const LOUDEST_LUFS = 5;

/**
 * How far a track is from -18 LUFS, in decibels (`Playable.gainDb`), from Plex's own loudness analysis; null: not
 * analysed, or a broken value. On the sound's `Stream` (streamType 2) of the answer about one track:
 * - `loudness`: the track's own, in LUFS. "-27.30" is a gain of +9.3.
 * - `gain`, `albumGain`: decibels to -18 LUFS. Servers since 2019 give the album's in both, so they are only
 *   used when there is no `loudness`: a show plays single tracks (as gainOf does with a file's tags).
 * Plex documents none of these; docs/v2/archive/research/04-music.md says where each fact is from.
 */
export function loudnessGainOf(row: Row): number | null {
  const media: unknown = Array.isArray(row.Media) ? row.Media[0] : undefined;
  const part: unknown = isRow(media) && Array.isArray(media.Part) ? media.Part[0] : undefined;
  const streams: unknown[] = isRow(part) && Array.isArray(part.Stream) ? part.Stream : [];
  const sound = streams.filter(isRow).find((s) => Number(s.streamType) === 2);
  if (!sound) return null;
  const read = (value: unknown): number | null => {
    const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    return typeof n === "number" && Number.isFinite(n) ? n : null;
  };
  const loudness = read(sound.loudness);
  const gain = loudness === null ? (read(sound.gain) ?? read(sound.albumGain)) : REFERENCE_LUFS - loudness;
  if (gain === null) return null;
  const lufs = REFERENCE_LUFS - gain;
  return lufs >= QUIETEST_LUFS && lufs <= LOUDEST_LUFS ? Math.round(gain * 100) / 100 : null;
}

// ---------------------------------------------------------------- artwork

/** The prefix of every picture's key (`LibraryArtwork.later`). */
export const ARTWORK_PREFIX = "plex";
const THUMB = /^\/library\/metadata\/(\d{1,18})\/thumb\/(\d{1,18})$/;
const ART_KEY = /^(?:plex-)?(\d{1,18})-(\d{1,18})-([0-9a-f]{16})$/;

/**
 * A picture's key, with a signature: the overlay server has no lock, so without one any program or web
 * page on this PC could count through every picture on the server, films and photos too.
 */
const signed = (secret: string, server: string, item: string, stamp: string): string =>
  createHmac("sha256", secret).update(`art/${server}/${item}/${stamp}`).digest("hex").slice(0, 16);

export function artworkKey(thumb: string, server: string, secret: string): string | null {
  const [, item, stamp] = THUMB.exec(thumb) ?? [];
  return item && stamp ? `${ARTWORK_PREFIX}-${item}-${stamp}-${signed(secret, server, item, stamp)}` : null;
}

/** Where the picture is on the server; null for a key that was not made here for this server. */
export function artworkPath(key: string, server: string, secret: string): string | null {
  const [, item, stamp, signature] = ART_KEY.exec(key) ?? [];
  if (!item || !stamp || signature !== signed(secret, server, item, stamp)) return null;
  return `/library/metadata/${item}/thumb/${stamp}`;
}

// ---------------------------------------------------------------- rows

export interface ReadTrack {
  ratingKey: string;
  track: LibraryTrack;
  /** When Plex last changed it, in its own seconds; 0 when it did not say. */
  changed: number;
}

/** One row of a library's track list, or of a playlist. null: not a track that can be named. */
export function readTrack(row: Row, server: string, secret: string): ReadTrack | null {
  const ratingKey = ratingKeyOf(row);
  if (ratingKey === null || (row.type !== undefined && row.type !== "track")) return null;
  const title = textOf(row.title) || "Untitled";
  const albumArtist = textOf(row.grandparentTitle);
  const artist = textOf(row.originalTitle) || albumArtist;
  const added = numberOf(row.addedAt) ?? 0;
  const thumb = [row.thumb, row.parentThumb, row.grandparentThumb].map((t) => textOf(t, 200)).find((t) => t !== "") ?? "";
  return {
    ratingKey,
    changed: numberOf(row.updatedAt) ?? added,
    track: {
      id: trackId(server, ratingKey),
      folder: "",
      file: title,
      title,
      artist,
      albumArtist: albumArtist !== "" && albumArtist !== artist ? albumArtist : null,
      album: textOf(row.parentTitle) || null,
      year: numberOf(row.parentYear) ?? numberOf(row.year),
      disc: numberOf(row.parentIndex),
      number: numberOf(row.index),
      durationMs: numberOf(row.duration) ?? 0,
      format: fileOf(row)?.format ?? null,
      artwork: artworkKey(thumb, server, secret),
      addedAt: added * 1000,
    },
  };
}
