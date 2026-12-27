/**
 * Reads one music file: its tags, length and cover, and whether an OBS browser source can play it.
 *
 * This file is also its own worker thread (reader.ts starts it), so a file that takes long to read,
 * or is made to, never holds up alerts. For that it imports only packages and Node, never another
 * file of ours, and uses only TypeScript that Node can strip.
 */
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { parseFile, selectCover } from "music-metadata";

export interface ReadRequest {
  /** The file, whole path. */
  file: string;
  /** The name of the folder it is in: the album, for a file with no tags at all. */
  folderName: string;
  /** What the names beside it say about its name (hintsFrom); none: it is read alone. */
  hint?: NameHint;
  /** Only its loudness tag, just before it plays (`{ result: "gain" }`): no length, no picture. */
  gainOnly?: boolean;
}

export interface TagsRead {
  result: "track";
  title: string;
  artist: string;
  albumArtist: string | null;
  album: string | null;
  year: number | null;
  disc: number | null;
  number: number | null;
  /** 0 when not known. */
  durationMs: number;
  format: string;
  picture: Uint8Array | null;
}

export type ReadResult =
  | TagsRead
  /** Music, or meant to be, that can't be played; `format` is what it is. */
  | { result: "unplayable"; format: string }
  /** It could not be opened now (locked, no permission, gone). That says nothing about what is in it. */
  | { result: "busy"; code: string }
  /** For `gainOnly`: its gain as ReplayGain counts it (gainOf), in decibels; null when it has none, or it could not be read. */
  | { result: "gain"; gainDb: number | null };

/** For a file with a music file's name and something else inside, or a damaged one. */
export const UNREADABLE = "Can't be read";

/** Files ShowSteward plays, by extension. */
export const PLAYABLE = new Set([".mp3", ".flac", ".wav", ".ogg", ".oga", ".opus", ".m4a", ".aac"]);
/** Known not to play in OBS's browser or the app: listed, never read. */
export const NOT_PLAYABLE: Readonly<Record<string, string>> = { ".wma": "WMA", ".aif": "AIFF", ".aiff": "AIFF", ".aifc": "AIFF" };

const IO_ERROR = /^E[A-Z]{3,}$/;

/** What the names beside a file say about its own: how it is written. */
export interface NameHint {
  /** "Title - Artist": in its folder the right-hand side is the one that repeats, so it is the artist. */
  titleFirst: boolean;
  /** Every name in its folder starts with a number of its own: that is the track number, even with nothing after it ("31 Title"). */
  numbered: boolean;
}

/** One name alone: "Artist - Title", and a number in front only when "-", "." or ")" follows it, or it starts with 0. */
const ALONE: NameHint = { titleFirst: false, numbered: false };
/** Every way a name can be read, for finding a song that was named from its file in another way. */
export const NAME_HINTS: readonly NameHint[] = [
  ALONE,
  { titleFirst: true, numbered: false },
  { titleFirst: false, numbered: true },
  { titleFirst: true, numbered: true },
];

/** "01 ", "3. ", "12 - ": a track number. "7 Rings" keeps its 7. */
const NUMBER = /^(?:(0\d{1,2}|\d{1,3}(?=\s*[-.)]\s))\s*[-.)]?)\s+(?=\S)/;
/** Any number in front, for a folder whose names all start with one. */
const ANY_NUMBER = /^(\d{1,3})\s*[-.)]?\s+(?=\S)/;

/** A file's name with no extension, "_" as spaces, and Epidemic Sound's "ES_" taken off. */
function baseOf(file: string): { text: string; epidemic: boolean } {
  const base = path.basename(file, path.extname(file)).replace(/_/g, " ").replace(/\s+/g, " ").trim();
  const epidemic = /^ES /i.test(base);
  return { text: epidemic ? base.slice(3).trim() : base, epidemic };
}

function numberOff(text: string, numbered: boolean): { text: string; number: number | null } {
  const found = (numbered ? ANY_NUMBER : NUMBER).exec(text);
  return found?.[1] ? { text: text.slice(found[0].length).trim(), number: Number(found[1]) } : { text, number: null };
}

/**
 * What a file's name says. "Artist - Title", or "Title - Artist" where `hint` says its folder is written
 * that way (hintsFrom); Epidemic Sound's downloads are always "ES_Title - Artist". A track number in
 * front ("01 ", "3. ", "12 - ") is taken off, but "7 Rings" keeps its 7 unless every name beside it is numbered.
 */
export function namesFrom(file: string, hint: NameHint = ALONE): { title: string; artist: string; number: number | null } {
  const { text, epidemic } = baseOf(file);
  const { text: base, number } = epidemic ? { text, number: null } : numberOff(text, hint.numbered);
  const parts = base.split(" - ");
  if (parts.length < 2) return { title: base, artist: "", number };
  return epidemic || hint.titleFirst
    ? { title: parts.slice(0, -1).join(" - "), artist: parts.at(-1) ?? "", number }
    : { artist: parts[0] ?? "", title: parts.slice(1).join(" - "), number };
}

const key = (text: string | undefined): string => (text ?? "").trim().toLowerCase();

/**
 * One name can't say which half is the artist, but the names beside it can: the artist is the half that
 * repeats. `names`: every music file's name in one folder. Returns the hint for any one of them.
 *
 * The side with more names whose value is shared with another (case ignored) is the artist for the
 * folder; a tie, or nothing shared, keeps "Artist - Title". In a folder of both kinds, a name whose
 * right-hand side is a shared one and whose left is not is "Title - Artist", and the other way round.
 */
export function hintsFrom(names: readonly string[]): (name: string) => NameHint {
  const plain = names
    .map(baseOf)
    .filter((one) => !one.epidemic)
    .map((one) => one.text);
  const numbers = plain.map((text) => ANY_NUMBER.exec(text)?.[1]);
  const numbered = plain.length >= 2 && numbers.every((n) => n !== undefined) && new Set(numbers.map(Number)).size === plain.length;
  const sides = (text: string): { left: string; right: string } | null => {
    const parts = numberOff(text, numbered).text.split(" - ");
    return parts.length < 2 ? null : { left: key(parts[0]), right: key(parts.at(-1)) };
  };
  const left = new Map<string, number>();
  const right = new Map<string, number>();
  for (const text of plain) {
    const found = sides(text);
    if (!found) continue;
    left.set(found.left, (left.get(found.left) ?? 0) + 1);
    right.set(found.right, (right.get(found.right) ?? 0) + 1);
  }
  const shared = (counts: ReadonlyMap<string, number>): number => [...counts.values()].reduce((sum, n) => sum + (n >= 2 ? n : 0), 0);
  const titleFirst = shared(right) > shared(left);
  return (name) => {
    const { text, epidemic } = baseOf(name);
    const found = epidemic ? null : sides(text);
    if (!found) return { titleFirst, numbered };
    const byRight = (right.get(found.right) ?? 0) >= 2;
    const byLeft = (left.get(found.left) ?? 0) >= 2;
    return { titleFirst: byRight === byLeft ? titleFirst : byRight, numbered };
  };
}

/** WAV files hold their tags with no word on how: UTF-8 read as Latin-1 ("CafÃ©") is put right. */
export function unmangle(text: string): string {
  // eslint-disable-next-line no-control-regex
  if (!/[\u00c2-\u00f4][\u0080-\u00bf]/.test(text) || /[^\u0000-\u00ff]/.test(text)) return text;
  const decoded = Buffer.from(text, "latin1").toString("utf8");
  return decoded.includes("\ufffd") ? text : decoded;
}

/** The words for what is inside, and whether it plays. */
export function kindOf(container: string, codec: string, file: string): { playable: boolean; format: string } {
  const c = `${container} ${codec}`.toLowerCase();
  if (/\balac\b/.test(c)) return { playable: false, format: "ALAC" };
  if (/^asf|windows media/.test(c)) return { playable: false, format: "WMA" };
  if (/aiff|aifc/.test(c)) return { playable: false, format: "AIFF" };
  if (/opus/.test(c)) return { playable: true, format: "Opus" };
  if (/flac/.test(c)) return { playable: true, format: "FLAC" };
  if (/vorbis/.test(c)) return { playable: true, format: "Ogg" };
  if (/speex/.test(c)) return { playable: false, format: "Speex" };
  if (/layer 3/.test(c)) return { playable: true, format: "MP3" };
  if (/layer [12]/.test(c)) return { playable: false, format: "MP2" };
  if (/wave/.test(c)) return /adpcm|gsm/.test(c) ? { playable: false, format: "ADPCM" } : { playable: true, format: "WAV" };
  if (/aac|mp4a|adts/.test(c)) return { playable: true, format: "AAC" };
  if (/m4a|mp4|isom|m4b/.test(c)) return codec === "" ? { playable: true, format: "AAC" } : { playable: false, format: codec.slice(0, 20) };
  if (container === "" && codec === "") return { playable: false, format: UNREADABLE };
  return { playable: false, format: path.extname(file).slice(1).toUpperCase() || UNREADABLE };
}

const line = (text: string | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();

/** A tag further out than this is broken, not loud or quiet. */
const GAIN_LIMIT_DB = 60;
/** EBU R128's reference (Opus's R128 tags are against it) is this far under ReplayGain 2's -18 LUFS. */
const R128_TO_REPLAY_GAIN_DB = 5;

interface GainTags {
  common: { replayGainTrackGain?: { dB: number }; replayGainAlbumGain?: { dB: number } };
  native: Record<string, { id: string; value: unknown }[]>;
}

/**
 * A track's loudness tag as ReplayGain 2's gain (how far it is from -18 LUFS), in decibels; null: none.
 * REPLAYGAIN_*_GAIN in any tag kind; in Opus, R128_*_GAIN (RFC 7845: a whole number of 1/256 dB, against
 * -23 LUFS) wins, as Opus's own rules say players use only that one there.
 *
 * The album's gain only where the track has none that can be used: a show plays single tracks, so a track's own
 * loudness is the right one, and its album's is nearer than a guess.
 */
export function gainOf({ common, native }: GainTags): number | null {
  const ok = (db: number | undefined): number | null =>
    db !== undefined && Number.isFinite(db) && Math.abs(db) <= GAIN_LIMIT_DB ? Math.round(db * 100) / 100 : null;
  const r128 = (id: string): number | null => {
    for (const tags of Object.values(native)) {
      const value = tags.find((tag) => tag.id.toUpperCase() === id)?.value;
      const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
      if (/^[-+]?\d{1,6}$/.test(text)) return ok(Number(text) / 256 + R128_TO_REPLAY_GAIN_DB);
    }
    return null;
  };
  return r128("R128_TRACK_GAIN") ?? ok(common.replayGainTrackGain?.dB) ?? r128("R128_ALBUM_GAIN") ?? ok(common.replayGainAlbumGain?.dB);
}

async function readGain(file: string): Promise<ReadResult> {
  try {
    return { result: "gain", gainDb: gainOf(await parseFile(file, { duration: false, skipCovers: true })) };
  } catch {
    return { result: "gain", gainDb: null };
  }
}

export async function readTags({ file, folderName, hint, gainOnly }: ReadRequest): Promise<ReadResult> {
  if (gainOnly) return readGain(file);
  let found;
  try {
    // A length from the file's size where that is exact enough, so a long file is not read to its end.
    // The separator off: "AC/DC" is one artist.
    found = await parseFile(file, { duration: true, estimateCbrDuration: true, id3v23Separator: "" });
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    if (typeof code === "string" && IO_ERROR.test(code)) return { result: "busy", code };
    return { result: "unplayable", format: UNREADABLE };
  }
  const { format, common } = found;
  const kind = kindOf(format.container ?? "", format.codec ?? "", file);
  if (!kind.playable) return { result: "unplayable", format: kind.format };

  const fix = format.container === "WAVE" ? unmangle : (text: string): string => text;
  const title = fix(line(common.title));
  const artist = fix(line(common.artist));
  const album = fix(line(common.album));
  const named = namesFrom(file, hint);
  const untagged = !title && !artist && !album;
  const cover = selectCover(common.picture);
  return {
    result: "track",
    title: title || named.title,
    artist: artist || (title ? "" : named.artist),
    albumArtist: fix(line(common.albumArtist)) || (common.compilation ? "Various artists" : null),
    album: album || (untagged ? folderName : null),
    year: common.year ?? null,
    disc: common.discNumber ?? null,
    number: common.trackNumber ?? (title ? null : named.number),
    durationMs: Math.round((format.duration ?? 0) * 1000),
    format: kind.format,
    // A copy of its own, so that only the picture is handed over and not the buffer it was read in.
    picture: cover ? new Uint8Array(cover.data) : null,
  };
}

/** The worker's end: one answer for each request. */
export const WORKER_DATA = "showsteward-music-tags";
if (parentPort && workerData === WORKER_DATA) {
  const port = parentPort;
  port.on("message", ({ id, request }: { id: number; request: ReadRequest }) => {
    void readTags(request).then((result) => {
      const buffer = result.result === "track" && result.picture ? result.picture.buffer : null;
      port.postMessage({ id, result }, buffer instanceof ArrayBuffer ? [buffer] : []);
    });
  });
}
