/**
 * The `.showsteward-anim` container (roadmap 7.5): writing it, and reading it strictly. The layout
 * and the manifest are described in the protocol's animation-packages.ts; this module is the only
 * code that touches the bytes.
 *
 * A zip archive in one fixed shape, written and read with Node's own zlib and crypto (no new
 * dependency). The reader trusts nothing in the file:
 *
 * - The end record must be the last 22 bytes (no comment), on one disk, with the central directory
 *   right before it; the entries must follow one another from byte 0 up to the central directory,
 *   so nothing can hide between, before or after them, and no two entries can share bytes.
 * - Each entry's name must be one of the fixed names (`manifest.json`, `animations/<n>.json`,
 *   `media/<sha256>`, `fonts/<sha256>`): never a folder of the sender's, a path that climbs out, or
 *   a name with a drive or a backslash. A name that is a script, a program or a web page is refused
 *   in those words.
 * - Each local header must repeat its central entry exactly. No encryption, no zip64, no data
 *   descriptors, no extra fields, no comments; only "stored" and "deflate".
 * - Declared sizes are capped before anything is read (the whole file, each entry, their sum), and
 *   deflated JSON is inflated with its declared size as the hard ceiling, so a decompression bomb
 *   stops at that size. Media and fonts must be stored, not deflated. Every entry's CRC-32 is
 *   checked, and each media and font file's SHA-256 against its name.
 * - The manifest is checked with its schema; the set of entries must be exactly the set it lists;
 *   every document is checked with the animation schema; every file a document uses must be in the
 *   file, of the kind its layer needs (a text layer's font file of the sender's too); nothing in
 *   the file may go unused, fonts included.
 * - Every media and font file is recognised by its content with the media library's own checks
 *   (sniffMedia, limitProblem), so it is refused for the same reasons; it must be the kind and
 *   format the manifest says. A font's licence and designer are not taken from the manifest: they
 *   are read from the font file itself (font-info.ts), or, for a built-in font, from this
 *   ShowSteward's own record of it.
 *
 * Pure: reads through a ByteSource and writes through a PackageSink, so the tests feed it buffers.
 * Never throws for a bad file: the result says why it was refused, as a sentence starting "It".
 */
import { createHash } from "node:crypto";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import {
  allLayers,
  ASSET_LIMITS,
  builtInFont,
  GAME_FILE_LIST,
  PACKAGE_FORMAT,
  PACKAGE_LIMITS,
  PACKAGE_MAX_ENTRIES,
  PACKAGE_VERSION,
  packageManifestSchema,
  parseAnimationDocument,
  type AnimationDocument,
  type AnimationLayer,
  type AssetKind,
  type FontFaceRef,
  type PackageFont,
  type PackageManifest,
  type PackageMedia,
} from "@showsteward/protocol";
import { limitProblem, sniffMedia, type ByteSource, type MediaFacts } from "../assets/index.js";
import { fontInfo, type FontInfo } from "./font-info.js";

// ---- Layout ----

export const MANIFEST_ENTRY = "manifest.json";
/** Animations are numbered from 1, in the manifest's order. */
export const animationEntry = (n: number): string => `animations/${n}.json`;
export const mediaEntry = (sha256: string): string => `media/${sha256}`;
export const fontEntry = (sha256: string): string => `fonts/${sha256}`;
const ENTRY_NAME = /^(?:manifest\.json|animations\/[1-9][0-9]?\.json|(?:media|fonts)\/[0-9a-f]{64})$/;
const MAX_ENTRY_NAME = 70;

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
/** "Version needed to extract": 2.0, deflate. */
const ZIP_VERSION = 20;
/** Names are plain ASCII, so the UTF-8 flag is allowed but never needed. */
const FLAG_UTF8 = 0x0800;
const STORED = 0;
const DEFLATE = 8;
/** 1980-01-01 00:00, the earliest DOS date: no clue to when the file was made. */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const MB = 1024 * 1024;
const LARGEST_MEDIA = Math.max(...Object.values(ASSET_LIMITS.maxBytes));

/** What the importer says, as sentences that start "It"; the window adds what to do next. */
export const PACKAGE_REFUSALS = {
  notPackage: "It is not a ShowSteward animation file, or it is damaged.",
  damaged: "It is damaged or cut short.",
  notExport: "It was not made by ShowSteward's Export, or it was changed after it was made.",
  locked: "It is locked with a password, which ShowSteward animation files never are.",
  tooLarge: `It is larger than ${PACKAGE_LIMITS.maxFileBytes / MB} MB, the most an animation file can be.`,
  tooLargeUnpacked: `Unpacked, it would be larger than ${PACKAGE_LIMITS.maxUnpackedBytes / MB} MB, the most an animation file can hold.`,
  tooMany: `It holds more files than an animation file can (at most ${PACKAGE_MAX_ENTRIES}).`,
  entryTooLarge: "One of the files inside is larger than an animation file allows.",
  duplicate: "It contains the same file twice, which ShowSteward's Export never does.",
  outside: "It contains a file stored in a folder of its own, outside the animation, which is not allowed.",
  notListed: "It contains a file that is not on its list of what is inside.",
  missing: "It is damaged: a file on its list of what is inside is missing.",
  badManifest: "It is damaged: its list of what is inside cannot be read.",
  newer: "It was made by a newer version of ShowSteward. Update ShowSteward, then try again.",
  missingFile: "One of its animations uses a file that is not inside it.",
  wrongKind: "One of its animations uses a file of the wrong kind for its layer.",
  unused: "It holds files that its animations do not use.",
  changed: "It is damaged: one of the files inside was changed after it was exported.",
  notWhatItSays: "One of the files inside is not what it says it is.",
  notFont: "One of the fonts inside is not a font.",
  game: "It is a game. Import it from Game layouts instead.",
} as const;

/** What a container's reader says, with the same keys as PACKAGE_REFUSALS. */
export type ContainerRefusals = Readonly<Record<keyof typeof PACKAGE_REFUSALS, string>>;

/**
 * One kind of file in this container's fixed shape: the animation file's (ANIMATION_SHAPE, the default
 * everywhere), or a command pack's (packages/core/src/command-pack-files), which has `pack.json` for its list
 * and its own words and limits. Everything else about the container is the same for both.
 */
export interface ContainerShape {
  /** The list of what is inside: "manifest.json" or "pack.json". */
  readonly listEntry: string;
  /** Every entry's name must match this. */
  readonly entryName: RegExp;
  readonly maxFileBytes: number;
  readonly maxUnpackedBytes: number;
  readonly maxEntries: number;
  /** The list entry, unpacked. */
  readonly maxListBytes: number;
  readonly refusals: ContainerRefusals;
  /** "animations", in "a file type that animations are not allowed to carry". */
  readonly carriers: string;
}

export const ANIMATION_SHAPE: ContainerShape = {
  listEntry: MANIFEST_ENTRY,
  entryName: ENTRY_NAME,
  maxFileBytes: PACKAGE_LIMITS.maxFileBytes,
  maxUnpackedBytes: PACKAGE_LIMITS.maxUnpackedBytes,
  maxEntries: PACKAGE_MAX_ENTRIES,
  maxListBytes: PACKAGE_LIMITS.maxManifestBytes,
  refusals: PACKAGE_REFUSALS,
  carriers: "animations",
};

const notAllowed = (what: string, shape: ContainerShape = ANIMATION_SHAPE): string =>
  `It contains a file type that ${shape.carriers} are not allowed to carry (${what}).`;

export type Read<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };
const ok = <T>(value: T): Read<T> => ({ ok: true, value });
const fail = <T>(reason: string): Read<T> => ({ ok: false, reason });

// ---- What a name or a file's first bytes say it is ----

const EXTENSION_KINDS: readonly [RegExp, string][] = [
  [/\.(?:js|mjs|cjs|jsx|ts|tsx|vbs|vbe|wsf|wsh|ps1|psm1|bat|cmd|sh|bash|zsh|py|pyw|rb|pl|php|lua|jar|applescript|scpt|reg)$/i, "a script"],
  [/\.(?:exe|dll|msi|msix|com|scr|cpl|app|dmg|pkg|deb|rpm|so|dylib|elf|apk|lnk|sys)$/i, "a program"],
  [/\.(?:html?|xhtml|mht|mhtml|hta|xml)$/i, "a web page"],
  [/\.css$/i, "a style sheet"],
];

/** Null for one of the fixed names; otherwise why the entry is refused. */
export function entryNameProblem(name: string, shape: ContainerShape = ANIMATION_SHAPE): string | null {
  if (shape.entryName.test(name)) return null;
  if (name === GAME_FILE_LIST) return shape.refusals.game;
  for (const [pattern, what] of EXTENSION_KINDS) if (pattern.test(name)) return notAllowed(what, shape);
  // A path that climbs out, starts at a root or a drive, or uses another kind of separator.
  if (/(?:^|[/\\])\.\.(?:[/\\]|$)|^[/\\]|^[A-Za-z]:|\\/.test(name)) return shape.refusals.outside;
  return notAllowed("a file ShowSteward does not use", shape);
}

/** Code in what claims to be a picture, video or sound: "a program", "a script", "a web page"; null when it is not plainly code. */
export function codeKind(head: Buffer): string | null {
  if (head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a) return "a program";
  if (head.length >= 4) {
    const magic = head.readUInt32BE(0);
    if (magic === 0x7f454c46 || magic === 0xfeedface || magic === 0xfeedfacf || magic === 0xcefaedfe || magic === 0xcffaedfe || magic === 0xcafebabe)
      return "a program";
  }
  const text = head
    .toString("latin1")
    .replace(/^\uFEFF|^\xEF\xBB\xBF/, "")
    .trimStart()
    .toLowerCase();
  if (text.startsWith("#!")) return "a script";
  if (/^<!doctype html|^<html|^<head|^<body|^<iframe/.test(text)) return "a web page";
  if (
    /^<script|^(?:\/\/|\/\*|(?:import|export|const|let|var|function|class|async|await|window|document|console|require|alert|eval|fetch)\b|\(\s*function|!function)/.test(
      text,
    )
  )
    return "a script";
  return null;
}

/** Font files by their first four bytes: WOFF2, WOFF, OpenType (CFF), TrueType. */
function looksLikeFont(head: Buffer): boolean {
  const tag = head.toString("latin1", 0, 4);
  return tag === "wOF2" || tag === "wOFF" || tag === "OTTO" || tag === "true" || (head.length >= 4 && head.readUInt32BE(0) === 0x00010000);
}

/** The kind of file each layer type needs. */
export const LAYER_ASSET_KIND: Readonly<Record<string, AssetKind>> = { image: "image", "animated-image": "animated-image", video: "video", sound: "sound" };

/** Every asset id a document uses, with the kind its layer needs. */
export function assetsUsed(doc: AnimationDocument): Map<string, AssetKind> {
  const used = new Map<string, AssetKind>();
  for (const layer of allLayers(doc)) {
    if ("asset" in layer) used.set(layer.asset, LAYER_ASSET_KIND[layer.type]!);
  }
  return used;
}

/** The family name a face is shown by. */
export function faceFamily(face: FontFaceRef): string {
  return face.kind === "built-in" ? (builtInFont(face.id)?.family ?? face.id) : face.family;
}

/** One key per face: the same built-in font, the same font file, or a font from the computer by family (any case). */
export const faceKey = (face: FontFaceRef): string =>
  face.kind === "built-in" ? `built-in:${face.id}` : face.kind === "asset" ? `asset:${face.asset}` : `system:${face.family.toLowerCase()}`;

/** Every face a document's text uses, once each, in the order of first use. */
export function facesUsed(doc: AnimationDocument): FontFaceRef[] {
  const faces = new Map<string, FontFaceRef>();
  for (const layer of allLayers(doc)) if (layer.type === "text" && !faces.has(faceKey(layer.font.face))) faces.set(faceKey(layer.font.face), layer.font.face);
  return [...faces.values()];
}

/** The document with each text layer's face changed through `change` (inside groups too). */
export function withFaces(doc: AnimationDocument, change: (face: FontFaceRef) => FontFaceRef): AnimationDocument {
  const swap = <L extends AnimationLayer>(layer: L): L =>
    layer.type === "text" ? { ...layer, font: { ...layer.font, face: change(layer.font.face) } } : layer;
  return { ...doc, layers: doc.layers.map((layer) => (layer.type === "group" ? { ...layer, children: layer.children.map(swap) } : swap(layer))) };
}

// ---- Writing ----

export type WriteEntry =
  /** JSON text, deflated. */
  | { readonly name: string; readonly text: string }
  /** A file stored as it is. Its size, CRC-32 and SHA-256 come first (see measure) and are checked again as it is written. */
  | { readonly name: string; readonly size: number; readonly crc: number; readonly sha256: string; readonly chunks: () => AsyncIterable<Uint8Array> };

export interface PackageSink {
  write(chunk: Buffer): Promise<void>;
}

/** A file's size, CRC-32 and SHA-256, read once through. */
export async function measure(chunks: AsyncIterable<Uint8Array>): Promise<{ size: number; crc: number; sha256: string }> {
  const hash = createHash("sha256");
  let crc = 0;
  let size = 0;
  for await (const chunk of chunks) {
    hash.update(chunk);
    crc = crc32(chunk, crc);
    size += chunk.length;
  }
  return { size, crc, sha256: hash.digest("hex") };
}

function header(fields: { central: boolean; method: number; crc: number; compressed: number; size: number; name: Buffer; offset: number }): Buffer {
  const b = Buffer.alloc(fields.central ? CENTRAL_SIZE : LOCAL_SIZE);
  let at = 0;
  b.writeUInt32LE(fields.central ? SIG_CENTRAL : SIG_LOCAL, 0);
  if (fields.central) {
    b.writeUInt16LE(ZIP_VERSION, 4); // made by: MS-DOS, 2.0
    at = 2;
  }
  b.writeUInt16LE(ZIP_VERSION, 4 + at);
  b.writeUInt16LE(0, 6 + at); // flags
  b.writeUInt16LE(fields.method, 8 + at);
  b.writeUInt16LE(DOS_TIME, 10 + at);
  b.writeUInt16LE(DOS_DATE, 12 + at);
  b.writeUInt32LE(fields.crc >>> 0, 14 + at);
  b.writeUInt32LE(fields.compressed, 18 + at);
  b.writeUInt32LE(fields.size, 22 + at);
  b.writeUInt16LE(fields.name.length, 26 + at);
  b.writeUInt16LE(0, 28 + at); // extra field
  if (fields.central) {
    // comment length, disk, internal and external attributes are all zero
    b.writeUInt32LE(fields.offset, 42);
  }
  return Buffer.concat([b, fields.name]);
}

/** Writes the entries, in the order given, then the central directory and its end. Returns the bytes written. */
export async function writePackage(sink: PackageSink, entries: readonly WriteEntry[], shape: ContainerShape = ANIMATION_SHAPE): Promise<number> {
  if (entries.length === 0 || entries.length > shape.maxEntries) throw new Error("a package holds 1 to maxEntries entries");
  const central: Buffer[] = [];
  const names = new Set<string>();
  let offset = 0;
  for (const entry of entries) {
    if (!shape.entryName.test(entry.name) || names.has(entry.name)) throw new Error(`"${entry.name}" cannot be an entry`);
    names.add(entry.name);
    const name = Buffer.from(entry.name, "latin1");
    if ("text" in entry) {
      const data = Buffer.from(entry.text, "utf8");
      const deflated = deflateRawSync(data, { level: 9 });
      const fields = { method: DEFLATE, crc: crc32(data), compressed: deflated.length, size: data.length, name, offset };
      const local = header({ central: false, ...fields });
      await sink.write(local);
      await sink.write(deflated);
      central.push(header({ central: true, ...fields }));
      offset += local.length + deflated.length;
    } else {
      const fields = { method: STORED, crc: entry.crc, compressed: entry.size, size: entry.size, name, offset };
      const local = header({ central: false, ...fields });
      await sink.write(local);
      const hash = createHash("sha256");
      let crc = 0;
      let size = 0;
      for await (const chunk of entry.chunks()) {
        const buffer = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        hash.update(buffer);
        crc = crc32(buffer, crc);
        size += buffer.length;
        if (size > entry.size) break;
        await sink.write(buffer);
      }
      if (size !== entry.size || crc !== entry.crc || hash.digest("hex") !== entry.sha256)
        throw new Error(`"${entry.name}" changed while it was being written`);
      central.push(header({ central: true, ...fields }));
      offset += local.length + entry.size;
    }
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(END_SIZE);
  end.writeUInt32LE(SIG_END, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  await sink.write(directory);
  await sink.write(end);
  return offset + directory.length + END_SIZE;
}

/** The manifest as written: keys in a fixed order, so the same export gives the same bytes. */
export function manifestText(manifest: PackageManifest): string {
  return `${JSON.stringify(packageManifestSchema.parse(manifest), null, 2)}\n`;
}

// ---- Reading ----

export interface PackageEntry {
  readonly name: string;
  readonly method: number;
  readonly crc: number;
  readonly compressedSize: number;
  readonly size: number;
  /** Where its local header starts. */
  readonly offset: number;
  /** Where its bytes start. */
  readonly dataStart: number;
}

function entryLimit(name: string, shape: ContainerShape): number {
  if (name === shape.listEntry) return shape.maxListBytes;
  if (name.endsWith(".json")) return PACKAGE_LIMITS.maxAnimationBytes;
  if (name.startsWith("fonts/")) return PACKAGE_LIMITS.maxFontBytes;
  return LARGEST_MEDIA;
}

/** Reads and checks the container: the end record, the central directory and every local header. */
export async function readDirectory(src: ByteSource, shape: ContainerShape = ANIMATION_SHAPE): Promise<Read<Map<string, PackageEntry>>> {
  const R = shape.refusals;
  if (src.size > shape.maxFileBytes) return fail(R.tooLarge);
  if (src.size < LOCAL_SIZE + CENTRAL_SIZE + END_SIZE) return fail(R.notPackage);
  const first = await src.read(0, 4);
  if (first.length < 4 || first.readUInt32LE(0) !== SIG_LOCAL) return fail(R.notPackage);
  const end = await src.read(src.size - END_SIZE, END_SIZE);
  if (end.length !== END_SIZE || end.readUInt32LE(0) !== SIG_END) return fail(R.notPackage);
  const count = end.readUInt16LE(10);
  const cdSize = end.readUInt32LE(12);
  const cdOffset = end.readUInt32LE(16);
  if (end.readUInt16LE(4) !== 0 || end.readUInt16LE(6) !== 0 || end.readUInt16LE(8) !== count || end.readUInt16LE(20) !== 0) return fail(R.notExport);
  if (count === 0) return fail(R.notPackage);
  if (count > shape.maxEntries) return fail(R.tooMany);
  if (cdOffset + cdSize !== src.size - END_SIZE || cdSize > count * (CENTRAL_SIZE + 0xff)) return fail(R.damaged);
  const cd = await src.read(cdOffset, cdSize);
  if (cd.length !== cdSize) return fail(R.damaged);

  interface Central extends Omit<PackageEntry, "dataStart"> {
    readonly flags: number;
    readonly rawName: Buffer;
  }
  const centrals: Central[] = [];
  const seen = new Set<string>();
  let pos = 0;
  let unpacked = 0;
  for (let i = 0; i < count; i++) {
    if (pos + CENTRAL_SIZE > cd.length || cd.readUInt32LE(pos) !== SIG_CENTRAL) return fail(R.damaged);
    const needed = cd.readUInt16LE(pos + 6);
    const flags = cd.readUInt16LE(pos + 8);
    const method = cd.readUInt16LE(pos + 10);
    const crc = cd.readUInt32LE(pos + 16);
    const compressedSize = cd.readUInt32LE(pos + 20);
    const size = cd.readUInt32LE(pos + 24);
    const nameLength = cd.readUInt16LE(pos + 28);
    const extraLength = cd.readUInt16LE(pos + 30);
    const commentLength = cd.readUInt16LE(pos + 32);
    const disk = cd.readUInt16LE(pos + 34);
    const offset = cd.readUInt32LE(pos + 42);
    if (flags & 0x0041) return fail(R.locked); // encrypted, or "strong" encryption
    if (pos + CENTRAL_SIZE + nameLength + extraLength + commentLength > cd.length) return fail(R.damaged);
    const rawName = cd.subarray(pos + CENTRAL_SIZE, pos + CENTRAL_SIZE + nameLength);
    const name = rawName.toString("latin1");
    // The name first, so a script or a path out of the folder is refused in those words.
    const problem = nameLength === 0 ? R.notExport : entryNameProblem(name, shape);
    if (problem) return fail(problem);
    if (nameLength > MAX_ENTRY_NAME || needed > ZIP_VERSION || (flags & ~FLAG_UTF8) !== 0 || extraLength !== 0 || commentLength !== 0 || disk !== 0)
      return fail(R.notExport);
    if (method !== STORED && method !== DEFLATE) return fail(R.notExport);
    if (seen.has(name)) return fail(R.duplicate);
    seen.add(name);
    if (size > entryLimit(name, shape)) return fail(R.entryTooLarge);
    if (size === 0) return fail(R.damaged);
    if (!name.endsWith(".json") && method !== STORED) return fail(R.notExport);
    if (method === STORED && compressedSize !== size) return fail(R.damaged);
    // Deflate never grows data by more than a few bytes per 16 KB block.
    if (method === DEFLATE && compressedSize > size + 1024) return fail(R.damaged);
    unpacked += size;
    if (unpacked > shape.maxUnpackedBytes) return fail(R.tooLargeUnpacked);
    centrals.push({ name, rawName, method, crc, compressedSize, size, offset, flags });
    pos += CENTRAL_SIZE + nameLength;
  }
  if (pos !== cd.length) return fail(R.damaged);

  // The entries, back to back from byte 0 up to the central directory.
  const entries = new Map<string, PackageEntry>();
  let expected = 0;
  for (const c of [...centrals].sort((a, b) => a.offset - b.offset)) {
    if (c.offset !== expected) return fail(R.damaged);
    const local = await src.read(c.offset, LOCAL_SIZE + c.rawName.length);
    if (local.length !== LOCAL_SIZE + c.rawName.length || local.readUInt32LE(0) !== SIG_LOCAL) return fail(R.damaged);
    const same =
      local.readUInt16LE(4) <= ZIP_VERSION &&
      local.readUInt16LE(6) === c.flags &&
      local.readUInt16LE(8) === c.method &&
      local.readUInt32LE(14) === c.crc &&
      local.readUInt32LE(18) === c.compressedSize &&
      local.readUInt32LE(22) === c.size &&
      local.readUInt16LE(26) === c.rawName.length &&
      local.readUInt16LE(28) === 0 &&
      local.subarray(LOCAL_SIZE).equals(c.rawName);
    if (!same) return fail(R.damaged);
    const dataStart = c.offset + LOCAL_SIZE + c.rawName.length;
    expected = dataStart + c.compressedSize;
    if (expected > cdOffset) return fail(R.damaged);
    entries.set(c.name, { name: c.name, method: c.method, crc: c.crc, compressedSize: c.compressedSize, size: c.size, offset: c.offset, dataStart });
  }
  if (expected !== cdOffset) return fail(R.damaged);
  return ok(entries);
}

/** An entry's bytes as a ByteSource of their own (stored entries only). */
export function entrySource(src: ByteSource, entry: PackageEntry): ByteSource {
  return {
    size: entry.size,
    read: (offset, length) => {
      const from = Math.max(0, Math.min(offset, entry.size));
      const to = Math.max(from, Math.min(entry.size, offset + length));
      return to > from ? src.read(entry.dataStart + from, to - from) : Promise.resolve(Buffer.alloc(0));
    },
  };
}

/** A JSON entry's text: inflated no further than its declared size, its CRC checked, strict UTF-8. */
export async function readText(src: ByteSource, entry: PackageEntry): Promise<Read<string>> {
  const raw = await src.read(entry.dataStart, entry.compressedSize);
  if (raw.length !== entry.compressedSize) return fail(PACKAGE_REFUSALS.damaged);
  let data: Buffer;
  try {
    data = entry.method === DEFLATE ? inflateRawSync(raw, { maxOutputLength: entry.size }) : raw;
  } catch {
    return fail(PACKAGE_REFUSALS.damaged);
  }
  if (data.length !== entry.size || crc32(data) !== entry.crc) return fail(PACKAGE_REFUSALS.damaged);
  try {
    return ok(new TextDecoder("utf-8", { fatal: true }).decode(data));
  } catch {
    return fail(PACKAGE_REFUSALS.damaged);
  }
}

/** Reads a stored entry once through; true when its CRC-32 (and SHA-256, when given) match. */
export async function checkStored(src: ByteSource, entry: PackageEntry, sha256: string | null): Promise<boolean> {
  const hash = createHash("sha256");
  let crc = 0;
  for (let at = 0; at < entry.size;) {
    const chunk = await src.read(entry.dataStart + at, Math.min(MB, entry.size - at));
    if (chunk.length === 0) return false;
    hash.update(chunk);
    crc = crc32(chunk, crc);
    at += chunk.length;
  }
  return crc === entry.crc && (sha256 === null || hash.digest("hex") === sha256);
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export interface OpenedMedia {
  readonly item: PackageMedia;
  readonly entry: PackageEntry;
  readonly facts: MediaFacts;
}

export interface OpenedFont {
  readonly item: PackageFont;
  readonly entry: PackageEntry;
  readonly facts: MediaFacts;
  /** Its licence and designer as this computer reads them: a built-in font's own record, or what the file says. */
  readonly info: FontInfo;
}

/** What a container holds besides its list: animations, media and fonts, opened and checked. */
export interface OpenedContents {
  /** In the list's order. */
  readonly documents: readonly AnimationDocument[];
  readonly media: readonly OpenedMedia[];
  readonly fonts: readonly OpenedFont[];
  readonly unpackedBytes: number;
}

export interface OpenedPackage extends OpenedContents {
  readonly manifest: PackageManifest;
}

/** What a list says is inside, besides itself. Each animation's entry is `animations/<n>.json`, n counting from 1. */
export interface ContentsList {
  readonly animations: readonly { readonly name: string; readonly bytes: number }[];
  readonly media: readonly PackageMedia[];
  readonly fonts: readonly PackageFont[];
}

const DOCUMENT_MESSAGE = /^This animation cannot be used\. /;

/** Reads and checks a whole package. Every byte of every entry is read once. */
export async function openPackage(src: ByteSource): Promise<Read<OpenedPackage>> {
  const directory = await readDirectory(src);
  if (!directory.ok) return directory;
  const entries = directory.value;
  const manifestEntry = entries.get(MANIFEST_ENTRY);
  if (!manifestEntry) return fail(PACKAGE_REFUSALS.notPackage);
  const manifestText = await readText(src, manifestEntry);
  if (!manifestText.ok) return manifestText;
  const raw = parseJson(manifestText.value);
  if (typeof raw === "object" && raw !== null && (raw as { format?: unknown }).format === PACKAGE_FORMAT) {
    const version = (raw as { version?: unknown }).version;
    if (typeof version === "number" && version > PACKAGE_VERSION) return fail(PACKAGE_REFUSALS.newer);
  }
  const parsed = packageManifestSchema.safeParse(raw);
  if (!parsed.success) return fail(PACKAGE_REFUSALS.badManifest);
  const manifest = parsed.data;
  const contents = await openContents(src, entries, manifest);
  if (!contents.ok) return contents;
  return ok({ manifest, ...contents.value });
}

/**
 * Checks everything a container holds besides its list (already read and checked by the caller): the entries
 * are exactly those on the list, each animation passes the animation schema, every file used is inside and of
 * the kind its layer needs, nothing inside goes unused, and every media and font file is recognised by its
 * content within the media library's limits. `usedElsewhere` names media refs something besides the animations
 * uses (a command pack's steps): each must be a picture, video or sound inside, and counts as used.
 */
export async function openContents(
  src: ByteSource,
  entries: ReadonlyMap<string, PackageEntry>,
  list: ContentsList,
  shape: ContainerShape = ANIMATION_SHAPE,
  usedElsewhere: ReadonlySet<string> = new Set(),
): Promise<Read<OpenedContents>> {
  const R = shape.refusals;
  const listEntry = entries.get(shape.listEntry);
  if (!listEntry) return fail(R.notPackage);

  // The entries must be exactly those on the list, each the size the list says.
  const listed = new Map<string, number>([[shape.listEntry, listEntry.size]]);
  const enter = (name: string, bytes: number): boolean => {
    if (listed.has(name)) return false;
    listed.set(name, bytes);
    return true;
  };
  const refs = new Set<string>();
  const fontRefs = new Set<string>();
  for (const [i, a] of list.animations.entries()) enter(animationEntry(i + 1), a.bytes);
  for (const m of list.media) {
    if (!enter(mediaEntry(m.sha256), m.bytes) || refs.has(m.ref)) return fail(R.duplicate);
    refs.add(m.ref);
  }
  // Each font once: no two with the same bytes or the same ref, and no font sharing a media file's ref.
  for (const f of list.fonts) {
    if (!enter(fontEntry(f.sha256), f.bytes) || fontRefs.has(f.ref) || refs.has(f.ref)) return fail(R.duplicate);
    fontRefs.add(f.ref);
  }
  for (const name of entries.keys()) if (!listed.has(name)) return fail(R.notListed);
  for (const [name, bytes] of listed) {
    const entry = entries.get(name);
    if (!entry) return fail(R.missing);
    if (entry.size !== bytes) return fail(R.damaged);
  }

  // The animations, each checked with the animation schema.
  const documents: AnimationDocument[] = [];
  for (const [i, a] of list.animations.entries()) {
    const text = await readText(src, entries.get(animationEntry(i + 1))!);
    if (!text.ok) return text;
    const doc = parseAnimationDocument(parseJson(text.value));
    if (!doc.ok) return fail(`One of its animations cannot be used. ${doc.error.replace(DOCUMENT_MESSAGE, "")}`);
    if (doc.value.name !== a.name) return fail(R.notExport);
    documents.push(doc.value);
  }

  // Every file used is inside, of the kind its layer needs; nothing inside goes unused. A font file
  // of the sender's must be inside; a built-in font may be (the other computer has its own).
  const byRef = new Map(list.media.map((m) => [m.ref, m]));
  const fontByRef = new Map(list.fonts.map((f) => [f.ref, f]));
  const usedRefs = new Set<string>();
  const usedFonts = new Set<string>();
  for (const ref of usedElsewhere) {
    if (!byRef.has(ref)) return fail(fontByRef.has(ref) ? R.wrongKind : R.missingFile);
    usedRefs.add(ref);
  }
  for (const doc of documents) {
    for (const [ref, kind] of assetsUsed(doc)) {
      const media = byRef.get(ref);
      if (!media) return fail(fontByRef.has(ref) ? R.wrongKind : R.missingFile);
      if (media.kind !== kind) return fail(R.wrongKind);
      usedRefs.add(ref);
    }
    for (const face of facesUsed(doc)) {
      if (face.kind === "system") continue;
      const ref = face.kind === "built-in" ? face.id : face.asset;
      const font = fontByRef.get(ref);
      if (!font) {
        if (face.kind === "asset") return fail(refs.has(ref) ? R.wrongKind : R.missingFile);
        continue;
      }
      if (font.builtIn !== (face.kind === "built-in")) return fail(R.wrongKind);
      usedFonts.add(ref);
    }
  }
  if (usedRefs.size !== refs.size || usedFonts.size !== fontRefs.size) return fail(R.unused);

  // Each media file: unchanged since export, recognised by its content, within the library's limits.
  const media: OpenedMedia[] = [];
  for (const item of list.media) {
    const entry = entries.get(mediaEntry(item.sha256))!;
    if (!(await checkStored(src, entry, item.sha256))) return fail(R.changed);
    const source = entrySource(src, entry);
    const sniffed = await sniffMedia(source);
    if (!sniffed.ok) {
      const code = codeKind(await source.read(0, 512));
      return fail(code ? notAllowed(code, shape) : `One of the files inside cannot be used. ${sniffed.reason}`);
    }
    const problem = limitProblem(sniffed.facts, entry.size);
    if (problem) return fail(`One of the files inside cannot be used. ${problem}`);
    if (sniffed.facts.kind !== item.kind || sniffed.facts.format !== item.format) return fail(R.notWhatItSays);
    media.push({ item, entry, facts: sniffed.facts });
  }
  // Each font file the same way: unchanged, a font by its content, within the library's limits.
  const fonts: OpenedFont[] = [];
  for (const item of list.fonts) {
    const entry = entries.get(fontEntry(item.sha256))!;
    if (!(await checkStored(src, entry, item.sha256))) return fail(R.changed);
    const source = entrySource(src, entry);
    const sniffed = await sniffMedia(source);
    if (!sniffed.ok || sniffed.facts.kind !== "font") {
      const head = await source.read(0, 512);
      const code = codeKind(head);
      if (code) return fail(notAllowed(code, shape));
      return fail(!sniffed.ok && looksLikeFont(head) ? `One of the fonts inside cannot be used. ${sniffed.reason}` : R.notFont);
    }
    const problem = limitProblem(sniffed.facts, entry.size);
    if (problem) return fail(`One of the fonts inside cannot be used. ${problem}`);
    if (sniffed.facts.format !== item.format) return fail(R.notWhatItSays);
    const known = item.builtIn ? builtInFont(item.ref) : undefined;
    const info = known ? { licence: known.licence, designer: known.designer } : await fontInfo(source, item.format);
    fonts.push({ item, entry, facts: sniffed.facts, info });
  }
  const unpackedBytes = [...entries.values()].reduce((sum, e) => sum + e.size, 0);
  return ok({ documents, media, fonts, unpackedBytes });
}
