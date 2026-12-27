/**
 * Tiny media files made in code for the media-convert tests: only the headers the asset store reads
 * (no real pixels or sound), as a fake FFmpeg's "output". The same shapes as the assets module's own
 * test fixtures, which other modules may not import. Not exported from the module.
 */
const text = (s: string) => Buffer.from(s, "latin1");
const u32be = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

function pngChunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  return Buffer.concat([u32be(data.length), text(type), data, Buffer.alloc(4)]);
}

/** A PNG header (8-bit RGBA). */
export function png(width: number, height: number): Buffer {
  const ihdr = Buffer.concat([u32be(width), u32be(height), Buffer.from([8, 6, 0, 0, 0])]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", Buffer.from([0])),
    pngChunk("IEND"),
  ]);
}

function el(id: number, ...payload: Buffer[]): Buffer {
  const idBytes: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) idBytes.unshift(v & 0xff);
  const data = Buffer.concat(payload);
  const size = Buffer.from([0x10 | (data.length >>> 24), (data.length >>> 16) & 0xff, (data.length >>> 8) & 0xff, data.length & 0xff]);
  return Buffer.concat([Buffer.from(idBytes), size, data]);
}
const uintEl = (id: number, n: number) => el(id, Buffer.from([n >> 8, n & 0xff]));

/** A VP9 WebM header, with the alpha flag when asked. */
export function webm(options: { width: number; height: number; ms: number; alpha?: boolean }): Buffer {
  const duration = Buffer.alloc(4);
  duration.writeFloatBE(options.ms);
  const info = el(0x1549a966, el(0x2ad7b1, Buffer.from([0x0f, 0x42, 0x40])), el(0x4489, duration));
  const video = el(0xe0, uintEl(0xb0, options.width), uintEl(0xba, options.height), ...(options.alpha ? [el(0x53c0, Buffer.from([1]))] : []));
  const track = el(0xae, el(0x83, Buffer.from([1])), el(0x86, text("V_VP9")), video);
  return Buffer.concat([el(0x1a45dfa3, el(0x4282, text("webm"))), el(0x18538067, info, el(0x1654ae6b, track), el(0x1f43b675, Buffer.alloc(16)))]);
}

function box(type: string, ...payload: Buffer[]): Buffer {
  const data = Buffer.concat(payload);
  return Buffer.concat([u32be(data.length + 8), text(type), data]);
}

/** An MP4 or (brand "qt  ") MOV header with one H.264 video track. */
export function mp4(options: { width: number; height: number; ms: number; brand?: string }): Buffer {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(options.ms, 16);
  const tkhd = Buffer.alloc(84);
  tkhd.writeUInt32BE(options.width * 65536, 76);
  tkhd.writeUInt32BE(options.height * 65536, 80);
  const hdlr = Buffer.concat([Buffer.alloc(8), text("vide"), Buffer.alloc(13)]);
  const entry = Buffer.concat([u32be(86), text("avc1"), Buffer.alloc(78)]);
  const stsd = Buffer.concat([Buffer.alloc(4), u32be(1), entry]);
  const trak = box("trak", box("tkhd", tkhd), box("mdia", box("hdlr", hdlr), box("minf", box("stbl", box("stsd", stsd)))));
  return Buffer.concat([
    box("ftyp", text(options.brand ?? "isom"), u32be(512), text("isomavc1")),
    box("moov", box("mvhd", mvhd), trak),
    box("mdat", Buffer.alloc(32)),
  ]);
}
