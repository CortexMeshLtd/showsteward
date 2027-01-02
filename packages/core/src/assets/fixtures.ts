/**
 * Tiny media files made in code, for the tests: just enough structure for each format's header to
 * be read (no real pixels or sound). Not exported from the module.
 */
const u16le = (n: number) => Buffer.from([n & 0xff, (n >> 8) & 0xff]);
const u32le = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const u32be = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const u24le = (n: number) => Buffer.from([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff]);
const text = (s: string) => Buffer.from(s, "latin1");

function pngChunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  return Buffer.concat([u32be(data.length), text(type), data, Buffer.alloc(4)]);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function png(width: number, height: number, options: { alpha?: boolean; seed?: number } = {}): Buffer {
  const ihdr = Buffer.concat([u32be(width), u32be(height), Buffer.from([8, options.alpha === false ? 2 : 6, 0, 0, 0])]);
  return Buffer.concat([PNG_SIGNATURE, pngChunk("IHDR", ihdr), pngChunk("IDAT", Buffer.from([options.seed ?? 0])), pngChunk("IEND")]);
}

export function apng(width: number, height: number, frameDelaysMs: readonly number[]): Buffer {
  const ihdr = Buffer.concat([u32be(width), u32be(height), Buffer.from([8, 6, 0, 0, 0])]);
  const fctl = (seq: number, ms: number) => {
    const b = Buffer.alloc(26);
    b.writeUInt32BE(seq, 0);
    b.writeUInt32BE(width, 4);
    b.writeUInt32BE(height, 8);
    b.writeUInt16BE(ms, 20);
    b.writeUInt16BE(1000, 22);
    return pngChunk("fcTL", b);
  };
  const frames = frameDelaysMs.flatMap((ms, i) => [
    fctl(i * 2, ms),
    i === 0 ? pngChunk("IDAT", Buffer.from([1])) : pngChunk("fdAT", Buffer.from([0, 0, 0, i * 2 + 1, 1])),
  ]);
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("acTL", Buffer.concat([u32be(frameDelaysMs.length), u32be(0)])),
    ...frames,
    pngChunk("IEND"),
  ]);
}

/** `orientation`: the EXIF tag a phone writes (6 is a quarter turn). */
export function jpeg(width: number, height: number, options: { orientation?: number } = {}): Buffer {
  const tiff = Buffer.concat([
    text("II"),
    u16le(42),
    u32le(8),
    u16le(1),
    u16le(0x0112),
    u16le(3),
    u32le(1),
    u16le(options.orientation ?? 1),
    u16le(0),
    u32le(0),
  ]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 2 + 6 + tiff.length]), text("Exif\0\0"), tiff]);
  const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), text("JFIF\0"), Buffer.alloc(9)]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, ...(options.orientation ? [app1] : []), sof, Buffer.from([0xff, 0xd9])]);
}

export function gif(width: number, height: number, frames: number, delayCs: number): Buffer {
  const parts = [text("GIF89a"), u16le(width), u16le(height), Buffer.from([0, 0, 0])];
  for (let i = 0; i < frames; i++) {
    parts.push(Buffer.from([0x21, 0xf9, 0x04, 0x01, delayCs & 0xff, delayCs >> 8, 0x00, 0x00])); // transparent colour on
    parts.push(Buffer.concat([Buffer.from([0x2c]), u16le(0), u16le(0), u16le(width), u16le(height), Buffer.from([0x00, 0x02, 0x02, 0x4c, 0x01, 0x00])]));
  }
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}

function riff(form: string, chunks: Buffer[]): Buffer {
  const body = Buffer.concat([text(form), ...chunks]);
  return Buffer.concat([text("RIFF"), u32le(body.length), body]);
}
const riffChunk = (id: string, data: Buffer) => Buffer.concat([text(id), u32le(data.length), data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);

export function webpLossless(width: number, height: number, alpha: boolean): Buffer {
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14) | ((alpha ? 1 : 0) << 28);
  return riff("WEBP", [riffChunk("VP8L", Buffer.concat([Buffer.from([0x2f]), u32le(bits >>> 0), Buffer.alloc(3)]))]);
}

export function webpAnimated(width: number, height: number, frameMs: readonly number[]): Buffer {
  const vp8x = Buffer.concat([Buffer.from([0x12, 0, 0, 0]), u24le(width - 1), u24le(height - 1)]);
  const frames = frameMs.map((ms) => riffChunk("ANMF", Buffer.concat([u24le(0), u24le(0), u24le(width - 1), u24le(height - 1), u24le(ms), Buffer.from([0])])));
  return riff("WEBP", [riffChunk("VP8X", vp8x), riffChunk("ANIM", Buffer.alloc(6)), ...frames]);
}

/** PCM WAV, 16-bit mono at 8000 Hz, silent. `format` other than 1 makes a compressed one. */
export function wav(ms: number, format = 1): Buffer {
  const rate = 8000;
  const fmt = Buffer.concat([u16le(format), u16le(1), u32le(rate), u32le(rate * 2), u16le(2), u16le(16)]);
  return riff("WAVE", [riffChunk("fmt ", fmt), riffChunk("data", Buffer.alloc((rate * 2 * ms) / 1000))]);
}

/** MPEG-1 Layer III frames at 128 kbit/s, 44.1 kHz, after an empty ID3 tag. */
export function mp3(frames: number): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x44]);
  return Buffer.concat([text("ID3"), Buffer.from([4, 0, 0, 0, 0, 0, 0]), ...Array.from({ length: frames }, () => frame)]);
}

function oggPage(granule: bigint, packet: Buffer, flags: number): Buffer {
  const header = Buffer.alloc(27);
  text("OggS").copy(header, 0);
  header[5] = flags;
  header.writeBigInt64LE(granule, 6);
  header.writeUInt32LE(7, 14); // serial
  header[26] = 1;
  return Buffer.concat([header, Buffer.from([packet.length]), packet]);
}

export function oggVorbis(ms: number): Buffer {
  const id = Buffer.concat([text("\u0001vorbis"), u32le(0), Buffer.from([1]), u32le(44100), Buffer.alloc(14)]);
  return Buffer.concat([oggPage(0n, id, 2), oggPage(BigInt(Math.round((44100 * ms) / 1000)), Buffer.alloc(10), 4)]);
}

export function oggTheora(): Buffer {
  return oggPage(0n, Buffer.concat([text("\u0080theora"), Buffer.alloc(20)]), 2);
}

// EBML (WebM): ids as given, sizes written as four-byte numbers.
function el(id: number, ...payload: Buffer[]): Buffer {
  const idBytes: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) idBytes.unshift(v & 0xff);
  const data = Buffer.concat(payload);
  const size = Buffer.from([0x10 | (data.length >>> 24), (data.length >>> 16) & 0xff, (data.length >>> 8) & 0xff, data.length & 0xff]);
  return Buffer.concat([Buffer.from(idBytes), size, data]);
}
const uintEl = (id: number, n: number) => el(id, Buffer.from([n >> 8, n & 0xff]));

export function webm(options: { width: number; height: number; ms: number; alpha?: boolean; codec?: string; docType?: string; audioOnly?: boolean }): Buffer {
  const header = el(0x1a45dfa3, el(0x4282, text(options.docType ?? "webm")));
  const duration = Buffer.alloc(4);
  duration.writeFloatBE(options.ms);
  const info = el(0x1549a966, el(0x2ad7b1, Buffer.from([0x0f, 0x42, 0x40])), el(0x4489, duration));
  const video = el(0xe0, uintEl(0xb0, options.width), uintEl(0xba, options.height), ...(options.alpha ? [el(0x53c0, Buffer.from([1]))] : []));
  const track = options.audioOnly
    ? el(0xae, el(0x83, Buffer.from([2])), el(0x86, text("A_OPUS")))
    : el(0xae, el(0x83, Buffer.from([1])), el(0x86, text(options.codec ?? "V_VP9")), video);
  const segment = el(0x18538067, info, el(0x1654ae6b, track), el(0x1f43b675, Buffer.alloc(16)));
  return Buffer.concat([header, segment]);
}

function box(type: string, ...payload: Buffer[]): Buffer {
  const data = Buffer.concat(payload);
  return Buffer.concat([u32be(data.length + 8), text(type), data]);
}

/** `turned`: a quarter turn in the track's matrix, as an upright phone video has. */
export function mp4(options: { width: number; height: number; ms: number; codec?: string; brand?: string; turned?: boolean }): Buffer {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(options.ms, 16);
  const tkhd = Buffer.alloc(84);
  tkhd.writeUInt32BE(options.width * 65536, 76);
  tkhd.writeUInt32BE(options.height * 65536, 80);
  const [a, b, c, d] = options.turned ? [0, 65536, -65536, 0] : [65536, 0, 0, 65536];
  tkhd.writeInt32BE(a, 40);
  tkhd.writeInt32BE(b, 44);
  tkhd.writeInt32BE(c, 52);
  tkhd.writeInt32BE(d, 56);
  const hdlr = Buffer.concat([Buffer.alloc(8), text("vide"), Buffer.alloc(13)]);
  const entry = Buffer.concat([u32be(86), text(options.codec ?? "avc1"), Buffer.alloc(78)]);
  const stsd = Buffer.concat([Buffer.alloc(4), u32be(1), entry]);
  const trak = box("trak", box("tkhd", tkhd), box("mdia", box("hdlr", hdlr), box("minf", box("stbl", box("stsd", stsd)))));
  return Buffer.concat([
    box("ftyp", text(options.brand ?? "isom"), u32be(512), text("isomavc1")),
    box("moov", box("mvhd", mvhd), trak),
    box("mdat", Buffer.alloc(32)),
  ]);
}

export const svg = (body: string, attrs = 'width="64" height="32"') =>
  Buffer.from(`<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`);

/** A TrueType ("ttf") or OpenType CFF ("otf") font: a table directory with the required tables and head's magic number. */
export function font(kind: "ttf" | "otf", options: { leaveOut?: string } = {}): Buffer {
  const names = [...(kind === "otf" ? ["CFF "] : ["glyf", "loca"]), "cmap", "head", "hhea", "hmtx", "maxp", "name", "post"].filter(
    (t) => t !== options.leaveOut,
  );
  const tableLength = 54;
  const start = 12 + names.length * 16;
  const header = Buffer.concat([kind === "otf" ? text("OTTO") : Buffer.from([0, 1, 0, 0]), Buffer.from([0, names.length]), Buffer.alloc(6)]);
  const records = names.map((t, i) => Buffer.concat([text(t), Buffer.alloc(4), u32be(start + i * tableLength), u32be(tableLength)]));
  const tables = names.map((t) => {
    const data = Buffer.alloc(tableLength);
    if (t === "head") data.writeUInt32BE(0x5f0f3cf5, 12);
    return data;
  });
  return Buffer.concat([header, ...records, ...tables]);
}

/** A WOFF2 font: its 48-byte header and some bytes standing in for the compressed tables. */
export function woff2(options: { statedLength?: number } = {}): Buffer {
  const header = Buffer.alloc(48);
  text("wOF2").copy(header, 0);
  text("true").copy(header, 4);
  header.writeUInt32BE(options.statedLength ?? 48 + 64, 8);
  header.writeUInt16BE(9, 12);
  header.writeUInt32BE(400, 16);
  header.writeUInt32BE(64, 20);
  return Buffer.concat([header, Buffer.alloc(64)]);
}
