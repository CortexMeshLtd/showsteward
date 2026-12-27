/**
 * Which container a file is, from its first bytes, for the converter. FFmpeg is always told the
 * format (`-f`) instead of guessing it, so a file can only ever be opened by the one demuxer that
 * matches its signature: never a playlist (HLS, DASH), a concat list, an image sequence pattern or
 * any other demuxer that reads other files or the network.
 *
 * Pure: the tests feed it buffers.
 */

/** A container FFmpeg may open, with the demuxer forced for it and how the streamer knows it. */
export interface Container {
  /** FFmpeg's demuxer name, passed as `-f`. */
  readonly demuxer: string;
  /** What the streamer calls it: "MOV", "MP4", "MKV". Refined later from the streams (MP4 with H.265). */
  readonly label: string;
  /** The extension the kept original is given. */
  readonly extension: string;
}

const C = (demuxer: string, label: string, extension: string): Container => ({ demuxer, label, extension });

const ascii = (b: Buffer, from: number, to: number) => b.toString("latin1", from, Math.min(to, b.length));

/** Brands of the ISO base media family. QuickTime first: "qt  " is a MOV. */
const AUDIO_BRANDS = new Set(["M4A ", "M4B ", "M4P "]);
const STILL_BRANDS = new Set(["avif", "avis", "heic", "heix", "heim", "heis", "mif1", "msf1"]);

/** The container of a file from its first 64 bytes (or more), or null when it is none FFmpeg is allowed to open. */
export function detectContainer(head: Buffer): Container | null {
  const a = (from: number, to: number) => ascii(head, from, to);
  if (head.length < 12) return null;
  if (a(4, 8) === "ftyp") {
    const brand = a(8, 12);
    if (brand === "qt  ") return C("mov", "MOV", "mov");
    if (AUDIO_BRANDS.has(brand)) return C("mov", "M4A", "m4a");
    if (brand === "avif" || brand === "avis") return C("mov", "AVIF", "avif");
    if (STILL_BRANDS.has(brand)) return C("mov", "HEIC", "heic");
    return C("mov", "MP4", "mp4");
  }
  // A QuickTime file without "ftyp" (older MOVs start with moov, mdat, wide or free).
  if (["moov", "mdat", "wide", "free", "skip", "pnot"].includes(a(4, 8))) return C("mov", "MOV", "mov");
  if (head.readUInt32BE(0) === 0x1a45dfa3) {
    // EBML: WebM or Matroska. The DocType says which; FFmpeg's demuxer reads both.
    const doc = head.includes(Buffer.from("webm", "latin1")) ? "WebM" : "MKV";
    return C("matroska", doc, doc === "WebM" ? "webm" : "mkv");
  }
  if (a(0, 4) === "RIFF" && a(8, 12) === "AVI ") return C("avi", "AVI", "avi");
  if (a(0, 4) === "RIFF" && a(8, 12) === "WAVE") return C("wav", "WAV", "wav");
  if (a(0, 4) === "RIFF" && a(8, 12) === "WEBP") {
    // VP8X with the animation flag: only the webp_anim demuxer reads its frames.
    const animated = a(12, 16) === "VP8X" && ((head[20] ?? 0) & 0x02) !== 0;
    return animated ? C("webp_anim", "WebP", "webp") : C("webp_pipe", "WebP", "webp");
  }
  if (a(0, 4) === "FORM" && (a(8, 12) === "AIFF" || a(8, 12) === "AIFC")) return C("aiff", "AIFF", "aiff");
  if (a(0, 4) === "fLaC") return C("flac", "FLAC", "flac");
  if (a(0, 4) === "OggS") return C("ogg", "OGG", "ogg");
  if (a(0, 6) === "GIF87a" || a(0, 6) === "GIF89a") return C("gif", "GIF", "gif");
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    // An animated PNG has an acTL chunk before its first image data.
    return head.includes(Buffer.from("acTL", "latin1")) ? C("apng", "APNG", "png") : C("png_pipe", "PNG", "png");
  }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return C("jpeg_pipe", "JPEG", "jpg");
  if (a(0, 2) === "BM") return C("bmp_pipe", "BMP", "bmp");
  if (a(0, 4) === "II*\u0000" || a(0, 4) === "MM\u0000*") return C("tiff_pipe", "TIFF", "tiff");
  // ADTS AAC: 12 bits of sync, then layer 0 (MPEG audio's Layer III has layer bits 01).
  if (head[0] === 0xff && ((head[1] ?? 0) & 0xf6) === 0xf0) return C("aac", "AAC", "aac");
  if (a(0, 3) === "ID3" || (head[0] === 0xff && ((head[1] ?? 0) & 0xe6) === 0xe2)) return C("mp3", "MP3", "mp3");
  return null;
}
