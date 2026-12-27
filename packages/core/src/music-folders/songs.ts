/** Test music: small real files (made with the app's own FFmpeg), and MP3s with any tags. Only tests import this. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type SampleName = "tagged.mp3" | "tagged.flac" | "plain.wav" | "tagged.ogg" | "tagged.opus" | "aac.m4a" | "alac.m4a" | "raw.aac";
/** Half a second of one note. */
export const sample = (name: SampleName): Buffer => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

export interface SongTags {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  track?: number;
  year?: number;
  picture?: Buffer;
  /** ReplayGain's track gain, as a tagger writes it ("-7.25 dB"). */
  replayGain?: string;
  /** ReplayGain's album gain, the same way. */
  albumGain?: string;
}

const syncsafe = (n: number): Buffer => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const frame = (id: string, body: Buffer): Buffer => Buffer.concat([Buffer.from(id, "latin1"), syncsafe(body.length), Buffer.alloc(2), body]);
const gain = (id: string, value: string | undefined): Buffer =>
  value === undefined ? Buffer.alloc(0) : frame("TXXX", Buffer.concat([Buffer.from([3]), Buffer.from(`${id}\0${value}`, "utf8")]));
const text = (id: string, value: string | number | undefined): Buffer =>
  value === undefined ? Buffer.alloc(0) : frame(id, Buffer.concat([Buffer.from([3]), Buffer.from(String(value), "utf8")]));

let audio: Buffer | undefined;
/** An MP3 with these tags (ID3v2.4). */
export function mp3(tags: SongTags = {}): Buffer {
  if (!audio) {
    const whole = sample("tagged.mp3");
    const size = whole.readUInt8(6) * 2 ** 21 + whole.readUInt8(7) * 2 ** 14 + whole.readUInt8(8) * 128 + whole.readUInt8(9);
    audio = whole.subarray(10 + size);
  }
  const picture = tags.picture
    ? frame("APIC", Buffer.concat([Buffer.from([0]), Buffer.from("image/png\0", "latin1"), Buffer.from([3, 0]), tags.picture]))
    : Buffer.alloc(0);
  const frames = Buffer.concat([
    text("TIT2", tags.title),
    text("TPE1", tags.artist),
    text("TALB", tags.album),
    text("TPE2", tags.albumArtist),
    text("TRCK", tags.track),
    text("TDRC", tags.year),
    picture,
    gain("REPLAYGAIN_TRACK_GAIN", tags.replayGain),
    gain("REPLAYGAIN_ALBUM_GAIN", tags.albumGain),
  ]);
  return frames.length === 0 ? audio : Buffer.concat([Buffer.from("ID3\u0004\0\0", "latin1"), syncsafe(frames.length), frames, audio]);
}

/** A picture one dot across. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
