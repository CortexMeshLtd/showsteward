/**
 * What a font file says about itself (S-A14 "Fonts included: 1 (Bangers, open licence)"): its
 * licence and designer, from its OpenType "name" table (name 13 the licence, 14 the licence's web
 * address, 9 the designer). TrueType and OpenType files are read where they lie; a WOFF2 file's
 * tables are unpacked (Brotli, with Node's own zlib) no further than the sizes its directory
 * gives, and never past a fixed ceiling.
 *
 * Only a licence ShowSteward knows is named: the SIL Open Font Licence, Apache 2.0 and the Ubuntu
 * Font Licence, the licences fonts that can be shared freely come under. Anything else is null,
 * as is everything about a file this cannot read. Never throws.
 */
import { brotliDecompressSync } from "node:zlib";
import { oneLine } from "@showsteward/protocol";
import type { ByteSource } from "../assets/index.js";

export interface FontInfo {
  /** SPDX id: "OFL-1.1", "Apache-2.0", "UFL-1.0"; null when the file names no licence ShowSteward knows. */
  readonly licence: string | null;
  readonly designer: string | null;
}

const NOTHING: FontInfo = { licence: null, designer: null };
const MB = 1024 * 1024;
/** The most table data a WOFF2 file may unpack to while it is read. */
const MAX_UNPACKED = 64 * MB;
const MAX_NAME_TABLE = MB;
const MAX_TABLES = 512;
const MAX_DESIGNER = 100;

const NAME_DESIGNER = 9;
const NAME_LICENCE = 13;
const NAME_LICENCE_URL = 14;

const LICENCES: readonly [RegExp, string][] = [
  [/open font licen[cs]e\W+version 1\.0\b/i, "OFL-1.0"],
  [/open font licen[cs]e|scripts\.sil\.org\/ofl|openfontlicense\.org/i, "OFL-1.1"],
  [/apache licen[cs]e|apache\.org\/licenses/i, "Apache-2.0"],
  [/ubuntu font licen[cs]e|font\.ubuntu\.com\/(?:ufl|licence)/i, "UFL-1.0"],
];

/** The licence's SPDX id, from what name 13 and 14 say. */
export function licenceFromText(text: string): string | null {
  for (const [pattern, id] of LICENCES) if (pattern.test(text)) return id;
  return null;
}

function plain(text: string, max: number): string | null {
  const clean = oneLine(text)
    .replace(/[\s�]+/g, " ")
    .trim();
  const cut = [...clean].slice(0, max).join("").trim();
  return cut || null;
}

/** Names 9, 13 and 14 from a "name" table, preferring Windows English, then any Unicode, then Mac Roman. */
export function nameStrings(table: Buffer): Map<number, string> {
  const best = new Map<number, { score: number; text: string }>();
  if (table.length < 6) return new Map();
  const count = table.readUInt16BE(2);
  const storage = table.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12;
    if (at + 12 > table.length) break;
    const platform = table.readUInt16BE(at);
    const encoding = table.readUInt16BE(at + 2);
    const language = table.readUInt16BE(at + 4);
    const id = table.readUInt16BE(at + 6);
    const length = table.readUInt16BE(at + 8);
    const start = storage + table.readUInt16BE(at + 10);
    if ((id !== NAME_DESIGNER && id !== NAME_LICENCE && id !== NAME_LICENCE_URL) || start + length > table.length) continue;
    const raw = table.subarray(start, start + length);
    let text: string;
    let score: number;
    if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) {
      if (raw.length % 2 !== 0) continue;
      text = Buffer.from(raw).swap16().toString("utf16le");
      score = platform === 3 && language === 0x409 ? 3 : 2;
    } else if (platform === 1 && encoding === 0) {
      text = raw.toString("latin1");
      score = 1;
    } else continue;
    if ((best.get(id)?.score ?? -1) < score) best.set(id, { score, text });
  }
  return new Map([...best].map(([id, { text }]) => [id, text]));
}

/** The licence and designer a "name" table gives. */
export function infoFromNameTable(table: Buffer): FontInfo {
  const names = nameStrings(table);
  const licence = licenceFromText(`${names.get(NAME_LICENCE) ?? ""}\n${names.get(NAME_LICENCE_URL) ?? ""}`);
  return { licence, designer: plain(names.get(NAME_DESIGNER) ?? "", MAX_DESIGNER) };
}

/** TrueType or OpenType: the "name" table from the table directory. */
async function sfntNameTable(src: ByteSource): Promise<Buffer | null> {
  const header = await src.read(0, 12);
  if (header.length < 12) return null;
  const count = header.readUInt16BE(4);
  if (count === 0 || count > MAX_TABLES) return null;
  const directory = await src.read(12, count * 16);
  for (let i = 0; i + 16 <= directory.length; i += 16) {
    if (directory.toString("latin1", i, i + 4) !== "name") continue;
    const offset = directory.readUInt32BE(i + 8);
    const length = directory.readUInt32BE(i + 12);
    if (length > MAX_NAME_TABLE || offset + length > src.size) return null;
    const table = await src.read(offset, length);
    return table.length === length ? table : null;
  }
  return null;
}

/** WOFF2's UIntBase128: at most 5 bytes, no leading zeros, under 2^32. */
function base128(data: Buffer, at: { pos: number }): number | null {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (at.pos >= data.length) return null;
    const byte = data[at.pos++]!;
    if (i === 0 && byte === 0x80) return null;
    if (value & 0xfe000000) return null;
    value = ((value << 7) | (byte & 0x7f)) >>> 0;
    if ((byte & 0x80) === 0) return value;
  }
  return null;
}

/** The WOFF2 known-table indexes this needs: name, glyf, loca. */
const WOFF2_NAME = 5;
const WOFF2_GLYF = 10;
const WOFF2_LOCA = 11;

/** WOFF2: unpacks the table data and takes the "name" table from it (single fonts, not collections). */
async function woff2NameTable(src: ByteSource): Promise<Buffer | null> {
  const header = await src.read(0, 48);
  if (header.length < 48 || header.toString("latin1", 4, 8) === "ttcf") return null;
  const count = header.readUInt16BE(12);
  const compressed = header.readUInt32BE(20);
  if (count === 0 || count > MAX_TABLES || compressed === 0) return null;
  // Each directory entry is a flag byte, an optional 4-byte tag and up to two 5-byte numbers.
  const directory = await src.read(48, Math.min(count * 15, src.size - 48));
  const at = { pos: 0 };
  let name: { offset: number; length: number } | null = null;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at.pos >= directory.length) return null;
    const flags = directory[at.pos++]!;
    const index = flags & 0x3f;
    const version = flags >> 6;
    let tag: string | null = null;
    if (index === 63) {
      if (at.pos + 4 > directory.length) return null;
      tag = directory.toString("latin1", at.pos, at.pos + 4);
      at.pos += 4;
    }
    const original = base128(directory, at);
    if (original === null) return null;
    const glyfOrLoca = index === WOFF2_GLYF || index === WOFF2_LOCA || tag === "glyf" || tag === "loca";
    const transformed = glyfOrLoca ? version === 0 : version !== 0;
    const length = transformed ? base128(directory, at) : original;
    if (length === null) return null;
    if (index === WOFF2_NAME || tag === "name") {
      if (transformed || length > MAX_NAME_TABLE) return null;
      name = { offset: total, length };
    }
    total += length;
    if (total > MAX_UNPACKED) return null;
  }
  if (!name) return null;
  const start = 48 + at.pos;
  if (start + compressed > src.size) return null;
  const stream = await src.read(start, compressed);
  if (stream.length !== compressed) return null;
  const tables = brotliDecompressSync(stream, { maxOutputLength: Math.max(1, total) });
  if (tables.length < name.offset + name.length) return null;
  return tables.subarray(name.offset, name.offset + name.length);
}

/** The licence and designer a TTF, OTF or WOFF2 file gives for itself. */
export async function fontInfo(src: ByteSource, format: "ttf" | "otf" | "woff2"): Promise<FontInfo> {
  try {
    const table = format === "woff2" ? await woff2NameTable(src) : await sfntNameTable(src);
    return table ? infoFromNameTable(table) : NOTHING;
  } catch {
    return NOTHING;
  }
}
