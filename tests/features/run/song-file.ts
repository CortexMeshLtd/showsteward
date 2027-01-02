/** Song files a scenario can have: silent, of any length, with the tags it says. Small, however long they say they are. */
import { mp3, sample, type SampleName, type SongTags } from "../../../packages/core/src/music-folders/songs.js";
import { LONG } from "./music-world.js";

/** One frame of an MP3 (48 kHz, 128 kbps, stereo), and what is in it: 1,152 samples, or 24 thousandths of a second. */
const FRAME_SECONDS = 1_152 / 48_000;
const frame = (inside: Buffer = Buffer.alloc(0)): Buffer => {
  const whole = Buffer.alloc(384);
  whole.writeUInt32BE(0xff_fb_94_00);
  // After the header and what every frame begins with.
  inside.copy(whole, 36);
  return whole;
};

/** An MP3 that says how long it is in its first frame, as every encoder writes it. Nobody here listens to the rest. */
export function songFile(seconds: number, tags: SongTags = {}): Buffer {
  const silence = Buffer.concat([frame(), frame(), frame()]);
  const says = Buffer.alloc(16);
  says.write("Xing", 0, "latin1");
  // It has the number of frames and of bytes.
  says.writeUInt32BE(3, 4);
  says.writeUInt32BE(Math.ceil(seconds / FRAME_SECONDS), 8);
  says.writeUInt32BE(384 + silence.length, 12);
  const audio = Buffer.concat([frame(says), silence]);
  if (!Object.values(tags).some((tag) => tag !== undefined)) return audio;
  const whole = mp3(tags);
  const size = whole.readUInt8(6) * 2 ** 21 + whole.readUInt8(7) * 2 ** 14 + whole.readUInt8(8) * 128 + whole.readUInt8(9);
  return Buffer.concat([whole.subarray(0, 10 + size), audio]);
}

/** Where each of the app's own small samples says how long it is, in what it counts in, and what its title goes by. */
const LENGTHS: Partial<Record<SampleName, (file: Buffer, seconds: number) => void>> = {
  "tagged.flac": (file, seconds) => {
    // The last 36 bits of these 8 bytes are how many samples there are.
    const kept = file.readBigUInt64BE(18);
    file.writeBigUInt64BE(((kept >> 36n) << 36n) | BigInt(seconds * 8_000), 18);
  },

  "tagged.ogg": (file, seconds) => void file.writeBigInt64LE(BigInt(seconds * 8_000), file.lastIndexOf("OggS") + 6),
  "tagged.opus": (file, seconds) => {
    const whole = file.readBigInt64LE(file.lastIndexOf("OggS") + 6);
    file.writeBigInt64LE(whole + BigInt((seconds - 0.5) * 48_000), file.lastIndexOf("OggS") + 6);
  },
  "aac.m4a": m4a,
  "alac.m4a": m4a,
};
function m4a(file: Buffer, seconds: number): void {
  for (const box of ["mvhd", "mdhd"]) {
    const at = file.indexOf(box);
    file.writeUInt32BE(seconds * file.readUInt32BE(at + 16), at + 20);
  }
}
/** A real file of another kind, which says that it is this long and has no title in it: it is named from its file. */
export function songOfKind(kind: SampleName, seconds?: number): Buffer {
  let file = Buffer.from(sample(kind));
  if (kind === "plain.wav" && seconds !== undefined) {
    // Nothing is packed in a WAV: it is as long as what is in it.
    file = Buffer.concat([file.subarray(0, 44), Buffer.alloc(seconds * 16_000)]);
    file.writeUInt32LE(file.length - 44, 40);
    file.writeUInt32LE(file.length - 8, 4);
  }
  for (const title of ["title=", "\u00a9nam"]) {
    const at = file.indexOf(title, 0, "latin1");
    if (at >= 0) file.write("xitle=".slice(0, title.length), at, "latin1");
  }
  if (seconds !== undefined) LENGTHS[kind]?.(file, seconds);
  return file;
}

/** "4:05" in seconds. */
export function secondsOf(place: string): number {
  return place.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}
/** 245 as "4:05". */
export const placeOf = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const OF_KIND: Record<string, SampleName> = {
  FLAC: "tagged.flac",
  WAV: "plain.wav",
  Ogg: "tagged.ogg",
  Opus: "tagged.opus",
  M4A: "aac.m4a",
  ALAC: "alac.m4a",
};
/** What is in a file of this kind. Of a WMA or an AIFF nothing is ever read: its name alone says that it can't be played. */
export function fileOfKind(is: string, length?: string): Buffer {
  if (is === "empty") return Buffer.alloc(0);
  const seconds = length ? secondsOf(length) : undefined;
  if (is === "MP3") return songFile(seconds ?? LONG);
  return OF_KIND[is] ? songOfKind(OF_KIND[is], seconds) : Buffer.from(`${is}, and not a song this can read`);
}
