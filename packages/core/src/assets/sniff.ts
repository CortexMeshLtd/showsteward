/**
 * Recognising a media file by its content (roadmap 7.2 "check"), never by its name, and reading
 * what is cheap to read without a decoder: pixels, length, frames and transparency.
 *
 * Each format is checked from its own header and structure, so a file renamed to look like
 * another kind is not accepted. Anything the overlay (OBS's Chromium) cannot play, or that would
 * need converting first, is refused with a sentence that says what to do instead. No new
 * dependencies: the readers below walk the files' own structures (PNG chunks, JPEG markers, GIF
 * blocks, RIFF chunks, EBML elements, MP4 boxes, MPEG frame headers, Ogg pages, font table
 * directories).
 *
 * Pure apart from the ByteSource it reads, so the tests feed it buffers made in code.
 */
import { setImmediate as breath } from "node:timers/promises";
import { ASSET_LIMITS, type AssetFormat, type AssetKind } from "@showsteward/protocol";
import { checkSvg, svgSize } from "./svg.js";

/** Random access to the file's bytes. Reads past the end return fewer bytes. */
export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Promise<Buffer>;
}

export function bufferSource(buffer: Buffer): ByteSource {
  return {
    size: buffer.length,
    read: (offset, length) => Promise.resolve(buffer.subarray(Math.max(0, offset), Math.max(0, Math.min(buffer.length, offset + length)))),
  };
}

export interface MediaFacts {
  readonly kind: AssetKind;
  readonly format: AssetFormat;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
  /** Moving pictures: how many frames. */
  readonly frames: number | null;
  readonly alpha: boolean | null;
}

export type Sniffed = { readonly ok: true; readonly facts: MediaFacts } | { readonly ok: false; readonly reason: string };

const refuse = (reason: string): Sniffed => ({ ok: false, reason });
const found = (facts: MediaFacts): Sniffed => ({ ok: true, facts });

export const UNKNOWN_FILE =
  "ShowSteward could not tell what kind of file this is. Pictures (PNG, JPEG, WebP, GIF, SVG), videos (WebM, MP4), sounds (MP3, OGG, WAV) and fonts (TTF, OTF, WOFF2) can be added.";

const LOOKS_BEFORE_OTHERS = 20_000;

/** A reader that keeps one window of the file, so walking small structures does not read byte by byte. */
class Cursor {
  private start = 0;
  private buf: Buffer = Buffer.alloc(0);
  private looks = 0;
  constructor(private readonly src: ByteSource) {}
  get size(): number {
    return this.src.size;
  }
  async bytes(offset: number, length: number): Promise<Buffer> {
    // Awaiting what is there already lets nothing else run, and a bad file can be all small pieces: millions of them.
    if (++this.looks % LOOKS_BEFORE_OTHERS === 0) await breath();
    if (offset < 0 || length <= 0 || offset >= this.size) return Buffer.alloc(0);
    if (offset >= this.start && offset + length <= this.start + this.buf.length) return this.buf.subarray(offset - this.start, offset - this.start + length);
    this.buf = await this.src.read(offset, Math.max(length, 64 * 1024));
    this.start = offset;
    return this.buf.subarray(0, length);
  }
  async u8(offset: number): Promise<number | null> {
    const b = await this.bytes(offset, 1);
    return b.length === 1 ? (b[0] ?? null) : null;
  }
}

const ascii = (b: Buffer, from: number, to: number): string => b.toString("latin1", from, to);

/** Formats that are recognised but cannot be added, with what to do instead. */
function knownButRefused(head: Buffer): string | null {
  const a = (from: number, to: number) => ascii(head, from, to);
  if (a(0, 4) === "8BPS") return "Photoshop files cannot be used here. Export it as a PNG with a see-through background, then drop that in.";
  if (a(0, 4) === "fLaC") return "FLAC sounds cannot be added yet. Save it as OGG, MP3 or WAV, then add that.";
  if (a(0, 2) === "BM") return "BMP pictures cannot be added. Save it as PNG, then add that.";
  if (a(0, 4) === "II*\u0000" || a(0, 4) === "MM\u0000*") return "TIFF pictures cannot be added. Save it as PNG or JPEG, then add that.";
  if (a(0, 4) === "RIFF" && a(8, 12) === "AVI ") return "AVI videos cannot be added. Export it as WebM or MP4 (H.264), then add that.";
  if (a(0, 4) === "wOFF") return "WOFF fonts cannot be added. Use the font's TTF, OTF or WOFF2 file instead.";
  if (a(0, 4) === "ttcf") return "Font collections (.ttc) cannot be added. Use a single TTF or OTF file from the family instead.";
  if (a(0, 4) === "PK\u0003\u0004") return "Zip files and other archives cannot be added. Unpack it and add the pictures, videos or sounds inside.";
  if (a(0, 5) === "%PDF-") return "PDF files cannot be used here. Export the page as a PNG, then add that.";
  if (head.subarray(0, 2).equals(Buffer.from([0x4d, 0x5a]))) return "Programs cannot be added.";
  return null;
}

/** Recognises the file and reads its facts. Never throws for a bad file: it says why it was refused. */
export async function sniffMedia(src: ByteSource): Promise<Sniffed> {
  if (src.size === 0) return refuse("The file is empty.");
  const c = new Cursor(src);
  const head = await c.bytes(0, 64);
  const a = (from: number, to: number) => ascii(head, from, to);
  try {
    if (head.subarray(0, 8).equals(PNG_SIGNATURE)) return await sniffPng(c);
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return await sniffJpeg(c);
    if (a(0, 6) === "GIF87a" || a(0, 6) === "GIF89a") return await sniffGif(c);
    if (a(0, 4) === "RIFF" && a(8, 12) === "WEBP") return await sniffWebp(c);
    if (a(0, 4) === "RIFF" && a(8, 12) === "WAVE") return await sniffWav(c);
    if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return await sniffWebm(c);
    if (a(4, 8) === "ftyp") return await sniffMp4(c);
    if (a(0, 4) === "OggS") return await sniffOgg(c);
    if (a(0, 4) === "OTTO" || a(0, 4) === "true" || head.subarray(0, 4).equals(SFNT_TRUETYPE)) return await sniffSfnt(c);
    if (a(0, 4) === "wOF2") return sniffWoff2(head, c.size);
    if (a(0, 3) === "ID3" || isMpegAudioHeader(head, 0)) {
      const mp3 = await sniffMp3(c);
      if (mp3) return mp3;
    }
    const refused = knownButRefused(head);
    if (refused) return refuse(refused);
    if (await looksLikeSvg(c)) return await sniffSvg(c);
  } catch {
    // A structure that ends early or points outside the file: not a file ShowSteward can use.
    return refuse("The file looks damaged or cut short, so it cannot be used.");
  }
  return refuse(UNKNOWN_FILE);
}

// ---- PNG and APNG ----

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_CHUNKS = 200_000;

async function sniffPng(c: Cursor): Promise<Sniffed> {
  const ihdr = await c.bytes(8, 8 + 13);
  if (ihdr.length < 21 || ascii(ihdr, 4, 8) !== "IHDR") return refuse("The file starts like a PNG picture but is damaged.");
  const width = ihdr.readUInt32BE(8);
  const height = ihdr.readUInt32BE(12);
  const colourType = ihdr[17] ?? 0;
  let alpha = colourType === 4 || colourType === 6;
  let frames: number | null = null;
  let durationMs = 0;
  let pos = 8;
  let ended = false;
  for (let n = 0; n < MAX_CHUNKS && pos + 8 <= c.size; n++) {
    const h = await c.bytes(pos, 8);
    if (h.length < 8) break;
    const length = h.readUInt32BE(0);
    const type = ascii(h, 4, 8);
    if (type === "tRNS") alpha = true;
    if (type === "acTL") frames = (await c.bytes(pos + 8, 4)).readUInt32BE(0);
    if (type === "fcTL") {
      const f = await c.bytes(pos + 8, 26);
      if (f.length === 26) {
        const num = f.readUInt16BE(20);
        const den = f.readUInt16BE(22) || 100;
        durationMs += (num / den) * 1000;
      }
    }
    if (type === "IEND") {
      ended = true;
      break;
    }
    // A still PNG has nothing more to learn after its first image data.
    if (type === "IDAT" && frames === null) {
      ended = true;
      break;
    }
    pos += 12 + length;
  }
  if (!ended) return refuse("The PNG picture is damaged or cut short.");
  if (width === 0 || height === 0) return refuse("The PNG picture has no pixels.");
  if (frames !== null && frames > 1) {
    return found({ kind: "animated-image", format: "apng", width, height, durationMs: Math.round(durationMs), frames, alpha });
  }
  return found({ kind: "image", format: "png", width, height, durationMs: null, frames: null, alpha });
}

// ---- JPEG ----

/** The "orientation" in a photo's EXIF data (an APP1 segment): 5 to 8 are a quarter turn. 1 when there is none. */
function exifOrientation(b: Buffer): number {
  if (ascii(b, 0, 6) !== "Exif\0\0" || b.length < 14) return 1;
  const tiff = b.subarray(6);
  const order = ascii(tiff, 0, 2);
  if (order !== "II" && order !== "MM") return 1;
  const u16 = (at: number): number => (at + 2 > tiff.length ? 0 : order === "II" ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number): number => (at + 4 > tiff.length ? 0 : order === "II" ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  const ifd = u32(4);
  const count = Math.min(u16(ifd), 200);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) === 0x0112) return u16(entry + 8) || 1;
  }
  return 1;
}

async function sniffJpeg(c: Cursor): Promise<Sniffed> {
  let turned = false;
  let pos = 2;
  for (let n = 0; n < 10_000 && pos + 4 <= c.size; n++) {
    if ((await c.u8(pos)) !== 0xff) return refuse("The JPEG picture is damaged.");
    let marker = await c.u8(pos + 1);
    while (marker === 0xff) {
      pos++;
      marker = await c.u8(pos + 1);
    }
    if (marker === null) break;
    if (marker === 0xd9 || marker === 0xda) break; // end, or image data before any size
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      pos += 2;
      continue;
    }
    const seg = await c.bytes(pos + 2, 7);
    if (seg.length < 2) break;
    const length = seg.readUInt16BE(0);
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof && seg.length >= 7) {
      const height = seg.readUInt16BE(3);
      const width = seg.readUInt16BE(5);
      if (width === 0 || height === 0) return refuse("The JPEG picture has no pixels.");
      return found({
        kind: "image",
        format: "jpeg",
        // As it shows: the browser turns a photo the way its EXIF data says.
        width: turned ? height : width,
        height: turned ? width : height,
        durationMs: null,
        frames: null,
        alpha: false,
      });
    }
    if (marker === 0xe1 && length > 2) {
      const orientation = exifOrientation(await c.bytes(pos + 4, Math.min(length - 2, 4096)));
      turned ||= orientation >= 5 && orientation <= 8;
    }
    pos += 2 + length;
  }
  return refuse("The JPEG picture is damaged or cut short.");
}

// ---- GIF ----

async function skipSubBlocks(c: Cursor, pos: number): Promise<number> {
  for (let n = 0; n < 10_000_000; n++) {
    const len = await c.u8(pos);
    if (len === null) throw new Error("cut short");
    pos += 1 + len;
    if (len === 0) return pos;
  }
  throw new Error("too many blocks");
}

async function sniffGif(c: Cursor): Promise<Sniffed> {
  const h = await c.bytes(0, 13);
  if (h.length < 13) return refuse("The GIF picture is damaged.");
  const width = h.readUInt16LE(6);
  const height = h.readUInt16LE(8);
  const packed = h[10] ?? 0;
  let pos = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0);
  let frames = 0;
  let durationMs = 0;
  let alpha = false;
  let delay = 0;
  for (let n = 0; n < 1_000_000; n++) {
    const block = await c.u8(pos);
    if (block === null) break; // no trailer: browsers show what is there
    if (block === 0x3b) break;
    if (block === 0x21) {
      const label = await c.u8(pos + 1);
      if (label === 0xf9) {
        const gce = await c.bytes(pos + 2, 6);
        if (gce.length === 6) {
          if ((gce[1] ?? 0) & 1) alpha = true;
          delay = gce.readUInt16LE(2);
        }
      }
      pos = await skipSubBlocks(c, pos + 2);
      continue;
    }
    if (block === 0x2c) {
      const d = await c.bytes(pos + 1, 9);
      if (d.length < 9) break;
      const local = d[8] ?? 0;
      pos += 10 + (local & 0x80 ? 3 * 2 ** ((local & 7) + 1) : 0);
      pos = await skipSubBlocks(c, pos + 1); // LZW minimum code size, then the image data
      frames++;
      // Browsers show a delay under 2 hundredths as a tenth of a second.
      durationMs += (delay < 2 ? 10 : delay) * 10;
      delay = 0;
      continue;
    }
    return refuse("The GIF picture is damaged.");
  }
  if (width === 0 || height === 0 || frames === 0) return refuse("The GIF picture has no pictures in it.");
  if (frames > 1) return found({ kind: "animated-image", format: "gif", width, height, durationMs, frames, alpha });
  return found({ kind: "image", format: "gif", width, height, durationMs: null, frames: null, alpha });
}

// ---- WebP ----

async function sniffWebp(c: Cursor): Promise<Sniffed> {
  const h = await c.bytes(12, 18);
  const chunk = ascii(h, 0, 4);
  if (chunk === "VP8 ") {
    const f = await c.bytes(20, 10);
    if (f.length < 10 || f[3] !== 0x9d || f[4] !== 0x01 || f[5] !== 0x2a) return refuse("The WebP picture is damaged.");
    return webpStill(f.readUInt16LE(6) & 0x3fff, f.readUInt16LE(8) & 0x3fff, false);
  }
  if (chunk === "VP8L") {
    const f = await c.bytes(20, 5);
    if (f.length < 5 || f[0] !== 0x2f) return refuse("The WebP picture is damaged.");
    const bits = f.readUInt32LE(1);
    return webpStill((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, ((bits >>> 28) & 1) === 1);
  }
  if (chunk !== "VP8X") return refuse("The WebP picture is damaged.");
  const x = await c.bytes(20, 10);
  if (x.length < 10) return refuse("The WebP picture is damaged.");
  const flags = x[0] ?? 0;
  const width = x.readUIntLE(4, 3) + 1;
  const height = x.readUIntLE(7, 3) + 1;
  const alpha = (flags & 0x10) !== 0;
  if ((flags & 0x02) === 0) return webpStill(width, height, alpha);
  let frames = 0;
  let durationMs = 0;
  let pos = 30;
  for (let n = 0; n < 1_000_000 && pos + 8 <= c.size; n++) {
    const ch = await c.bytes(pos, 8);
    if (ch.length < 8) break;
    const size = ch.readUInt32LE(4);
    if (ascii(ch, 0, 4) === "ANMF") {
      const f = await c.bytes(pos + 8, 16);
      if (f.length === 16) durationMs += f.readUIntLE(12, 3);
      frames++;
    }
    pos += 8 + size + (size % 2);
  }
  if (frames > 1) return found({ kind: "animated-image", format: "webp", width, height, durationMs, frames, alpha });
  return webpStill(width, height, alpha);
}

function webpStill(width: number, height: number, alpha: boolean): Sniffed {
  if (width === 0 || height === 0) return refuse("The WebP picture has no pixels.");
  return found({ kind: "image", format: "webp", width, height, durationMs: null, frames: null, alpha });
}

// ---- WAV ----

async function sniffWav(c: Cursor): Promise<Sniffed> {
  let pos = 12;
  let byteRate: number | null = null;
  let dataBytes: number | null = null;
  for (let n = 0; n < 1000 && pos + 8 <= c.size; n++) {
    const h = await c.bytes(pos, 8);
    if (h.length < 8) break;
    const id = ascii(h, 0, 4);
    const size = h.readUInt32LE(4);
    if (id === "fmt ") {
      const f = await c.bytes(pos + 8, Math.min(size, 40));
      if (f.length < 16) return refuse("The WAV sound is damaged.");
      let format = f.readUInt16LE(0);
      const bits = f.readUInt16LE(14);
      if (format === 0xfffe && f.length >= 26) format = f.readUInt16LE(24); // the sub-format's first two bytes
      const pcm = format === 1 && [8, 16, 24, 32].includes(bits);
      const float = format === 3 && (bits === 32 || bits === 64);
      if (!pcm && !float) return refuse("This WAV sound is compressed in a way OBS cannot play. Save it as plain (PCM) WAV, MP3 or OGG, then add that.");
      byteRate = f.readUInt32LE(8);
    } else if (id === "data") {
      dataBytes = Math.min(size, c.size - pos - 8);
      break;
    }
    pos += 8 + size + (size % 2);
  }
  if (byteRate === null || dataBytes === null) return refuse("The WAV sound is damaged or has no sound in it.");
  return found({
    kind: "sound",
    format: "wav",
    width: null,
    height: null,
    durationMs: byteRate > 0 ? Math.round((dataBytes / byteRate) * 1000) : null,
    frames: null,
    alpha: null,
  });
}

// ---- WebM (EBML) ----

interface Ebml {
  id: number;
  /** Data start. */
  data: number;
  /** Data size; null when unknown (live-written files). */
  size: number | null;
}

async function readVint(c: Cursor, pos: number, keepMarker: boolean): Promise<{ value: number; length: number; unknown: boolean } | null> {
  const first = await c.u8(pos);
  if (first === null || first === 0) return null;
  let length = 1;
  while (length <= 8 && (first & (0x80 >> (length - 1))) === 0) length++;
  if (length > 8) return null;
  const b = await c.bytes(pos, length);
  if (b.length < length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const byte = b[i] ?? 0;
    value = value * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

async function readElement(c: Cursor, pos: number): Promise<Ebml | null> {
  const id = await readVint(c, pos, true);
  if (!id) return null;
  const size = await readVint(c, pos + id.length, false);
  if (!size) return null;
  return { id: id.value, data: pos + id.length + size.length, size: size.unknown ? null : size.value };
}

async function readUint(c: Cursor, e: Ebml): Promise<number> {
  const b = await c.bytes(e.data, Math.min(e.size ?? 0, 8));
  let v = 0;
  for (const byte of b) v = v * 256 + byte;
  return v;
}

const EBML = {
  docType: 0x4282,
  segment: 0x18538067,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackType: 0x83,
  codecId: 0x86,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  alphaMode: 0x53c0,
  cluster: 0x1f43b675,
} as const;

async function children(c: Cursor, parent: Ebml, visit: (e: Ebml) => Promise<boolean | void>): Promise<void> {
  const end = parent.size === null ? c.size : Math.min(c.size, parent.data + parent.size);
  let pos = parent.data;
  for (let n = 0; n < 100_000 && pos < end; n++) {
    const e = await readElement(c, pos);
    if (!e) return;
    if ((await visit(e)) === true) return;
    if (e.size === null) return;
    pos = e.data + e.size;
  }
}

async function sniffWebm(c: Cursor): Promise<Sniffed> {
  const header = await readElement(c, 0);
  if (!header || header.size === null) return refuse("The video is damaged.");
  const head = { docType: "" };
  await children(c, header, async (e) => {
    if (e.id === EBML.docType) head.docType = ascii(await c.bytes(e.data, Math.min(e.size ?? 0, 16)), 0, 16).replace(/\0+$/, "");
  });
  if (head.docType === "matroska") return refuse("MKV videos cannot be added. Export it as WebM or MP4 (H.264), then add that.");
  if (head.docType !== "webm") return refuse(UNKNOWN_FILE);
  const segment = await readElement(c, header.data + (header.size ?? 0));
  if (!segment || segment.id !== EBML.segment) return refuse("The WebM video is damaged.");
  const s = {
    scale: 1_000_000,
    duration: null as number | null,
    width: 0,
    height: 0,
    alpha: false,
    hasVideo: false,
    hasAudio: false,
    badCodec: null as string | null,
  };
  await children(c, segment, async (e) => {
    if (e.id === EBML.cluster) return true;
    if (e.id === EBML.info) {
      await children(c, e, async (i) => {
        if (i.id === EBML.timecodeScale) s.scale = await readUint(c, i);
        if (i.id === EBML.duration) {
          const b = await c.bytes(i.data, i.size ?? 0);
          s.duration = b.length === 4 ? b.readFloatBE(0) : b.length === 8 ? b.readDoubleBE(0) : null;
        }
      });
    }
    if (e.id === EBML.tracks) {
      await children(c, e, async (t) => {
        if (t.id !== EBML.trackEntry) return;
        const track = { type: 0, codec: "" };
        await children(c, t, async (f) => {
          if (f.id === EBML.trackType) track.type = await readUint(c, f);
          if (f.id === EBML.codecId) track.codec = ascii(await c.bytes(f.data, Math.min(f.size ?? 0, 32)), 0, 32).replace(/\0+$/, "");
          if (f.id === EBML.video) {
            await children(c, f, async (v) => {
              if (v.id === EBML.pixelWidth) s.width = await readUint(c, v);
              if (v.id === EBML.pixelHeight) s.height = await readUint(c, v);
              if (v.id === EBML.alphaMode) s.alpha = (await readUint(c, v)) === 1;
            });
          }
        });
        if (track.type === 1) {
          s.hasVideo = true;
          if (!["V_VP8", "V_VP9", "V_AV1"].includes(track.codec)) s.badCodec = track.codec;
        }
        if (track.type === 2) s.hasAudio = true;
      });
    }
    return undefined;
  });
  if (!s.hasVideo) {
    return refuse(s.hasAudio ? "This WebM file has only sound in it. Save the sound as OGG, MP3 or WAV, then add that." : "The WebM file has no video in it.");
  }
  if (s.badCodec !== null)
    return refuse(
      `This WebM video uses a format OBS cannot play (${s.badCodec.replace(/[^\x20-\x7e]/g, "?").slice(0, 20)}). Export it as VP9 WebM, then add that.`,
    );
  const ms = s.duration === null ? null : Math.round((s.duration * s.scale) / 1_000_000);
  return found({ kind: "video", format: "webm", width: s.width || null, height: s.height || null, durationMs: ms, frames: null, alpha: s.alpha });
}

// ---- MP4 ----

const MAX_MOOV_BYTES = 32 * 1024 * 1024;

interface Box {
  type: string;
  start: number;
  data: number;
  end: number;
}

function boxesIn(buf: Buffer, from: number, to: number): Box[] {
  const out: Box[] = [];
  let pos = from;
  while (pos + 8 <= to && out.length < 10_000) {
    let size = buf.readUInt32BE(pos);
    const type = ascii(buf, pos + 4, pos + 8);
    let data = pos + 8;
    if (size === 1) {
      if (pos + 16 > to) break;
      size = Number(buf.readBigUInt64BE(pos + 8));
      data = pos + 16;
    } else if (size === 0) size = to - pos;
    if (size < data - pos || pos + size > to) break;
    out.push({ type, start: pos, data, end: pos + size });
    pos += size;
  }
  return out;
}

const child = (buf: Buffer, parent: Box, type: string): Box | undefined => boxesIn(buf, parent.data, parent.end).find((b) => b.type === type);

async function sniffMp4(c: Cursor): Promise<Sniffed> {
  const ftyp = await c.bytes(0, 12);
  const brand = ascii(ftyp, 8, 12);
  if (brand === "qt  ") return refuse("MOV videos cannot be added yet. Export it as MP4 (H.264) or WebM, then add that.");
  if (["avif", "avis", "heic", "heix", "mif1", "msf1"].includes(brand))
    return refuse("AVIF and HEIC pictures cannot be added. Save it as PNG, JPEG or WebP, then add that.");
  if (brand === "M4A " || brand === "M4B ") return refuse("M4A sounds cannot be added yet. Save it as MP3, OGG or WAV, then add that.");
  // The top-level boxes, read header by header.
  let pos = 0;
  let moov: { start: number; size: number } | null = null;
  for (let n = 0; n < 10_000 && pos + 8 <= c.size; n++) {
    const h = await c.bytes(pos, 16);
    if (h.length < 8) break;
    let size = h.readUInt32BE(0);
    const type = ascii(h, 4, 8);
    if (size === 1 && h.length >= 16) size = Number(h.readBigUInt64BE(8));
    else if (size === 0) size = c.size - pos;
    if (size < 8) return refuse("The MP4 video is damaged.");
    if (type === "moov") {
      moov = { start: pos, size };
      break;
    }
    pos += size;
  }
  if (!moov) return refuse("The MP4 video is damaged or cut short.");
  if (moov.size > MAX_MOOV_BYTES) return refuse("The MP4 video's index is too large to read.");
  const buf = await c.bytes(moov.start, moov.size);
  if (buf.length < moov.size) return refuse("The MP4 video is damaged or cut short.");
  const root = boxesIn(buf, 0, buf.length)[0];
  if (!root) return refuse("The MP4 video is damaged.");
  let durationMs: number | null = null;
  const mvhd = child(buf, root, "mvhd");
  if (mvhd) {
    const v1 = buf[mvhd.data] === 1;
    const timescale = buf.readUInt32BE(mvhd.data + (v1 ? 20 : 12));
    const duration = v1 ? Number(buf.readBigUInt64BE(mvhd.data + 24)) : buf.readUInt32BE(mvhd.data + 16);
    if (timescale > 0) durationMs = Math.round((duration / timescale) * 1000);
  }
  let width: number | null = null;
  let height: number | null = null;
  let codec: string | null = null;
  for (const trak of boxesIn(buf, root.data, root.end).filter((b) => b.type === "trak")) {
    const mdia = child(buf, trak, "mdia");
    const hdlr = mdia && child(buf, mdia, "hdlr");
    if (!mdia || !hdlr || ascii(buf, hdlr.data + 8, hdlr.data + 12) !== "vide") continue;
    const stsd = child(buf, child(buf, child(buf, mdia, "minf") ?? mdia, "stbl") ?? mdia, "stsd");
    if (stsd && stsd.data + 16 <= stsd.end) codec = ascii(buf, stsd.data + 12, stsd.data + 16);
    const tkhd = child(buf, trak, "tkhd");
    if (tkhd) {
      const at = tkhd.data + (buf[tkhd.data] === 1 ? 88 : 76);
      if (at + 8 <= tkhd.end) {
        width = Math.round(buf.readUInt32BE(at) / 65536) || null;
        height = Math.round(buf.readUInt32BE(at + 4) / 65536) || null;
        // The nine numbers before the size say how to turn the picture ([a b u] [c d v] [x y w]). A
        // quarter turn (an upright phone video) has nothing in a and d: it shows the other way round.
        const turn = (i: number): number => buf.readInt32BE(at - 36 + i * 4);
        if (turn(0) === 0 && turn(4) === 0 && turn(1) !== 0 && turn(3) !== 0) [width, height] = [height, width];
      }
    }
    break;
  }
  if (codec === null) return refuse("This MP4 file has no video in it. Sounds can be added as MP3, OGG or WAV.");
  if (codec === "hvc1" || codec === "hev1")
    return refuse("This MP4 video uses H.265 (HEVC), which OBS may not play. Export it as MP4 (H.264) or WebM, then add that.");
  if (!["avc1", "avc3", "vp09", "av01"].includes(codec))
    return refuse(`This MP4 video uses a format OBS cannot play (${codec.replace(/[^\x20-\x7e]/g, "?")}). Export it as MP4 (H.264) or WebM, then add that.`);
  return found({ kind: "video", format: "mp4", width, height, durationMs, frames: null, alpha: false });
}

// ---- MP3 ----

const MP3_BITRATES = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
} as const;
const MP3_RATES: Readonly<Record<number, readonly number[]>> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

interface MpegFrame {
  version: number;
  bitrate: number;
  sampleRate: number;
  length: number;
  mono: boolean;
}

/** A Layer III frame header at `at`, or null. */
function mpegFrame(b: Buffer, at: number): MpegFrame | null {
  if (at + 4 > b.length) return null;
  const b1 = b[at + 1] ?? 0;
  const b2 = b[at + 2] ?? 0;
  if (b[at] !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 3;
  const layer = (b1 >> 1) & 3;
  if (version === 1 || layer !== 1) return null; // reserved version; Layer III only
  const bitrate = (version === 3 ? MP3_BITRATES.v1 : MP3_BITRATES.v2)[b2 >> 4] ?? 0;
  const sampleRate = MP3_RATES[version]?.[(b2 >> 2) & 3] ?? 0;
  if (bitrate === 0 || sampleRate === 0) return null;
  const padding = (b2 >> 1) & 1;
  const length = Math.floor(((version === 3 ? 144 : 72) * bitrate * 1000) / sampleRate) + padding;
  return { version, bitrate, sampleRate, length, mono: (b[at + 3] ?? 0) >> 6 === 3 };
}

function isMpegAudioHeader(b: Buffer, at: number): boolean {
  return mpegFrame(b, at) !== null;
}

async function sniffMp3(c: Cursor): Promise<Sniffed | null> {
  let start = 0;
  const id3 = await c.bytes(0, 10);
  if (ascii(id3, 0, 3) === "ID3" && id3.length === 10) {
    const size = (((id3[6] ?? 0) & 0x7f) << 21) | (((id3[7] ?? 0) & 0x7f) << 14) | (((id3[8] ?? 0) & 0x7f) << 7) | ((id3[9] ?? 0) & 0x7f);
    start = 10 + size + ((id3[5] ?? 0) & 0x10 ? 10 : 0);
  }
  // Some files pad the tag with zeros: look a little way on for the first frame.
  const window = await c.bytes(start, 4096 + 4);
  let at = -1;
  for (let i = 0; i + 4 <= window.length; i++) {
    if (window[i] === 0xff && mpegFrame(window, i)) {
      at = i;
      break;
    }
    if (window[i] !== 0) break;
  }
  if (at < 0) return start > 0 ? refuse("This file has a music tag but no MP3 sound after it.") : null;
  const first = mpegFrame(window, at);
  if (!first) return null;
  const frameStart = start + at;
  // A second frame straight after the first makes it certain.
  if (frameStart + first.length + 4 <= c.size) {
    const next = await c.bytes(frameStart + first.length, 4);
    if (!mpegFrame(next, 0)) return start > 0 ? refuse("The MP3 sound is damaged.") : null;
  }
  const samples = first.version === 3 ? 1152 : 576;
  const side = first.version === 3 ? (first.mono ? 17 : 32) : first.mono ? 9 : 17;
  const xing = await c.bytes(frameStart + 4 + side, 12);
  let durationMs: number;
  const tag = ascii(xing, 0, 4);
  if ((tag === "Xing" || tag === "Info") && xing.length === 12 && (xing.readUInt32BE(4) & 1) === 1) {
    durationMs = Math.round(((xing.readUInt32BE(8) * samples) / first.sampleRate) * 1000);
  } else {
    durationMs = Math.round(((c.size - frameStart) * 8) / first.bitrate); // constant bit rate: bytes x 8 / kbit/s = ms
  }
  return found({ kind: "sound", format: "mp3", width: null, height: null, durationMs, frames: null, alpha: null });
}

// ---- Ogg ----

async function sniffOgg(c: Cursor): Promise<Sniffed> {
  const page = await c.bytes(0, 27 + 255 + 32);
  if (page.length < 28 || page[4] !== 0) return refuse("The OGG file is damaged.");
  const segments = page[26] ?? 0;
  const serial = page.readUInt32LE(14);
  const packet = page.subarray(27 + segments);
  let rate: number;
  let preSkip = 0;
  if (ascii(packet, 0, 7) === "\u0001vorbis") {
    rate = packet.readUInt32LE(12);
  } else if (ascii(packet, 0, 8) === "OpusHead") {
    rate = 48000;
    preSkip = packet.readUInt16LE(10);
  } else if (ascii(packet, 1, 7) === "theora") {
    return refuse("This OGG file holds video. Export the video as WebM, then add that.");
  } else {
    return refuse("This OGG file is not in a form OBS can play. Save it as OGG Vorbis or Opus, MP3 or WAV, then add that.");
  }
  // The last page of this stream says how many samples there are.
  const tailLength = Math.min(c.size, 64 * 1024);
  const tail = await c.bytes(c.size - tailLength, tailLength);
  let durationMs: number | null = null;
  for (let i = tail.length - 27; i >= 0; i--) {
    if (tail[i] !== 0x4f || ascii(tail, i, i + 4) !== "OggS" || tail.readUInt32LE(i + 14) !== serial) continue;
    const granule = tail.readBigInt64LE(i + 6);
    if (granule >= 0n && rate > 0) durationMs = Math.max(0, Math.round(((Number(granule) - preSkip) / rate) * 1000));
    break;
  }
  return found({ kind: "sound", format: "ogg", width: null, height: null, durationMs, frames: null, alpha: null });
}

// ---- SVG ----

async function looksLikeSvg(c: Cursor): Promise<boolean> {
  const head = (await c.bytes(0, 4096)).toString("utf8").replace(/^\uFEFF/, "");
  // Text that starts with markup and has an <svg> element near the top; checkSvg then decides whether it is safe.
  return /^\s*</.test(head) && /<svg[\s>]/i.test(head) && !head.includes("\u0000");
}

async function sniffSvg(c: Cursor): Promise<Sniffed> {
  if (c.size > ASSET_LIMITS.maxSvgBytes) return refuse(`SVG pictures can be at most ${ASSET_LIMITS.maxSvgBytes / (1024 * 1024)} MB.`);
  const text = (await c.bytes(0, c.size)).toString("utf8");
  const problem = checkSvg(text);
  if (problem) return refuse(problem);
  const { width, height } = svgSize(text);
  return found({ kind: "image", format: "svg", width, height, durationMs: null, frames: null, alpha: true });
}

// ---- Fonts (TTF, OTF, WOFF2) ----

const SFNT_TRUETYPE = Buffer.from([0, 1, 0, 0]);
/** Tables every font the browser can use has (OpenType "required tables"; OS/2 is left out, as old Mac fonts lack it). */
const REQUIRED_FONT_TABLES = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "post"];
const MAX_FONT_TABLES = 512;
const fontFacts = (format: AssetFormat): MediaFacts => ({ kind: "font", format, width: null, height: null, durationMs: null, frames: null, alpha: null });

/** TrueType or OpenType (CFF): the table directory must list the required tables, inside the file, and the head table its magic number. */
async function sniffSfnt(c: Cursor): Promise<Sniffed> {
  const header = await c.bytes(0, 12);
  const cff = ascii(header, 0, 4) === "OTTO";
  const count = header.length === 12 ? header.readUInt16BE(4) : 0;
  if (count === 0 || count > MAX_FONT_TABLES) return refuse("The font file is damaged.");
  const directory = await c.bytes(12, count * 16);
  if (directory.length < count * 16) return refuse("The font file is cut short.");
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < count; i++) {
    const at = i * 16;
    const offset = directory.readUInt32BE(at + 8);
    const length = directory.readUInt32BE(at + 12);
    if (offset + length > c.size) return refuse("The font file is cut short.");
    tables.set(ascii(directory, at, at + 4), { offset, length });
  }
  const outlines = cff ? ["CFF ", "CFF2"].some((t) => tables.has(t)) : tables.has("glyf") && tables.has("loca");
  if (!outlines || REQUIRED_FONT_TABLES.some((t) => !tables.has(t))) return refuse("The font file is missing parts a font needs, so it cannot be used.");
  const head = tables.get("head");
  const magic = head && head.length >= 16 ? await c.bytes(head.offset + 12, 4) : Buffer.alloc(0);
  if (magic.length < 4 || magic.readUInt32BE(0) !== 0x5f0f3cf5) return refuse("The font file is damaged.");
  return found(fontFacts(cff ? "otf" : "ttf"));
}

/** WOFF2: its header must give the file's own length and some tables (the tables are compressed; the browser checks them when it loads the font). */
function sniffWoff2(head: Buffer, size: number): Sniffed {
  if (head.length < 48) return refuse("The font file is cut short.");
  const length = head.readUInt32BE(8);
  const count = head.readUInt16BE(12);
  const compressed = head.readUInt32BE(20);
  if (length !== size) return refuse(length > size ? "The font file is cut short." : "The font file is damaged.");
  if (count === 0 || count > MAX_FONT_TABLES || head.readUInt16BE(14) !== 0 || compressed === 0 || compressed > size)
    return refuse("The font file is damaged.");
  return found(fontFacts("woff2"));
}
