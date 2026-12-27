/**
 * A small zip writer and a strict reader, with Node's own zlib (deflate and CRC-32): no package.
 * Used for S-23's support bundle (.zip), S-25's set-up file when it carries animations or files, and
 * decision 67's scheduled backups.
 *
 * The writer makes the plainest zip every system opens (Windows Explorer, macOS Archive Utility):
 * no encryption, no comments; entries "stored" or "deflate"; names in UTF-8 with the UTF-8 flag set.
 * `zipToBuffer` and `writeZipFile` (support bundle, set-up file) keep the 4 GB rule: no zip64, no
 * extra fields, no data descriptors, and an error past 4 GB.
 * `createZipWriter` (backups) streams files from disk a piece at a time and switches to zip64 records
 * by itself when an entry or the archive needs them (an entry or offset of 4 GB or more, 65,535
 * entries or more). Written to a file it can write over, each streamed file's local header is filled
 * in afterwards; written to a stream (a locked backup's sealer) it gets a data descriptor instead.
 *
 * The reader takes only that shape back and trusts nothing: the end record must be the file's last
 * 22 bytes, on one disk, with the central directory right before it (or the zip64 end record and its
 * locator, only when the caller asks for zip64); entries must follow one another from byte 0 to the
 * directory; every local header must repeat its central entry; names may not climb out of the
 * archive, start at a root or a drive, or hold a backslash; sizes are capped before anything is
 * read, deflated data is inflated with its declared size as the ceiling (so a bomb stops there), and
 * every entry's CRC-32 is checked. zip64 records and data descriptors are refused unless asked for,
 * so a set-up file keeps its 4 GB rule.
 */
import { open, type FileHandle } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32, createDeflateRaw, createInflateRaw, deflateRawSync, inflateRawSync } from "node:zlib";

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const SIG_END64 = 0x06064b50;
const SIG_LOCATOR64 = 0x07064b50;
const SIG_DESCRIPTOR = 0x08074b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
const END64_SIZE = 56;
const LOCATOR64_SIZE = 20;
/** "Version needed to extract": 2.0 (deflate), 4.5 (zip64). */
const ZIP_VERSION = 20;
const ZIP64_VERSION = 45;
const FLAG_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;
const EXTRA_ZIP64 = 0x0001;
const STORED = 0;
const DEFLATE = 8;
/** zip without zip64 counts bytes in 32 bits and entries in 16. */
const MAX_32 = 0xffffffff;
const MAX_16 = 0xffff;
/** Files are read and written a piece at a time. */
const CHUNK = 1024 * 1024;
export const MAX_ZIP_ENTRIES = 5000;

export interface ZipInput {
  /** "support-bundle.json", "files/abc.ogg": forward slashes, no folder of its own. */
  name: string;
  data: Uint8Array | string;
  /** Deflate it (text); otherwise stored as it is (sound and picture files are compressed already). */
  deflate?: boolean;
}

/** "a/b.json" is fine; "../x", "/x", "C:x", "a\\b" and "" are not. */
export function zipNameProblem(name: string): string | null {
  if (name.length === 0 || name.length > 200) return "has no name, or one that is too long";
  if (name.includes("\\") || name.startsWith("/") || /^[a-z]:/i.test(name)) return "names a place outside the archive";
  if (name.split("/").some((part) => part === "" || part === "." || part === "..")) return "names a place outside the archive";
  if ([...name].some((c) => c.charCodeAt(0) < 0x20)) return "has a control character in its name";
  return null;
}

/** MS-DOS date and time (local), as zip stores them; 1980 is the earliest. */
function dosTime(at: Date): { time: number; date: number } {
  const year = Math.max(1980, at.getFullYear());
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | Math.floor(at.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

// ---- Writing ----

export interface ZipWriteOptions {
  /**
   * "never": the 4 GB rule (support bundle and set-up file; the default for `zipToBuffer` and `writeZipFile`).
   * "auto": zip64 records exactly where an entry or the archive needs them (the default for `createZipWriter`).
   * "always": zip64 records for every entry and the end (tests, and checking that other tools read them).
   */
  zip64?: "never" | "auto" | "always";
  /** The most entries; MAX_ZIP_ENTRIES when not given. */
  maxEntries?: number;
  /** Tests only: where zip64 begins (or, with "never", where the 4 GB rule stops), in place of 4 GB and 65,535 entries, so it is tested without writing 4 GB. */
  zip64Above?: { bytes: number; entries: number };
}

/** Where the bytes go. */
export interface ZipSink {
  write(chunk: Buffer): Promise<void>;
  /** Writes over bytes already written. Without it, a streamed file is followed by a data descriptor. */
  patch?(at: number, chunk: Buffer): Promise<void>;
}

/** A sink on an open file, written from its start; it can write over what it wrote. */
export function fileSink(handle: FileHandle): ZipSink {
  let position = 0;
  const writeAt = async (chunk: Buffer, at: number): Promise<void> => {
    let done = 0;
    while (done < chunk.length) {
      const { bytesWritten } = await handle.write(chunk, done, chunk.length - done, at + done);
      if (bytesWritten <= 0) throw new Error("the disk took no bytes");
      done += bytesWritten;
    }
  };
  return {
    async write(chunk) {
      await writeAt(chunk, position);
      position += chunk.length;
    },
    patch: (at, chunk) => writeAt(chunk, at),
  };
}

/** A file named for the zip was not there when its turn came (a media file deleted during a backup). Nothing of it was written. */
export class ZipSourceMissing extends Error {
  constructor(readonly file: string) {
    super(`${file} is no longer there`);
    this.name = "ZipSourceMissing";
  }
}

export interface ZipFileEntryOptions {
  /** Deflate it while it streams (a database); otherwise stored as it is. */
  deflate?: boolean;
  signal?: AbortSignal;
  /** Awaited between pieces: a backup slows itself while live. */
  pace?: () => Promise<void>;
  /** Bytes read from the file so far, for progress. */
  onBytes?: (n: number) => void;
}

export interface ZipWriter {
  addData(input: ZipInput): Promise<void>;
  /** Streams a file from disk. Throws ZipSourceMissing, before writing anything, when it isn't there. */
  addFile(name: string, file: string, o?: ZipFileEntryOptions): Promise<{ bytes: number }>;
  /** Writes the central directory and the end records. Returns the zip's size in bytes. */
  finish(): Promise<number>;
  /** Bytes written so far. */
  readonly bytes: number;
}

interface Written {
  name: Buffer;
  flags: number;
  method: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
  /** Sizes are in a zip64 extra field (local and central). */
  zip64Sizes: boolean;
  /** The offset is in the central entry's zip64 extra field. */
  zip64Offset: boolean;
}

const u64 = (value: number): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(value));
  return b;
};

function localHeader(w: Written, time: number, date: number, descriptor: boolean): Buffer {
  const b = Buffer.alloc(LOCAL_SIZE);
  const zip64 = w.zip64Sizes || w.zip64Offset;
  b.writeUInt32LE(SIG_LOCAL, 0);
  b.writeUInt16LE(zip64 ? ZIP64_VERSION : ZIP_VERSION, 4);
  b.writeUInt16LE(w.flags, 6);
  b.writeUInt16LE(w.method, 8);
  b.writeUInt16LE(time, 10);
  b.writeUInt16LE(date, 12);
  b.writeUInt32LE(descriptor ? 0 : w.crc >>> 0, 14);
  b.writeUInt32LE(w.zip64Sizes ? MAX_32 : descriptor ? 0 : w.compressed, 18);
  b.writeUInt32LE(w.zip64Sizes ? MAX_32 : descriptor ? 0 : w.size, 22);
  b.writeUInt16LE(w.name.length, 26);
  const extra = w.zip64Sizes ? zip64Extra(descriptor ? [0, 0] : [w.size, w.compressed]) : Buffer.alloc(0);
  b.writeUInt16LE(extra.length, 28);
  return Buffer.concat([b, w.name, extra]);
}

function zip64Extra(values: number[]): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt16LE(EXTRA_ZIP64, 0);
  head.writeUInt16LE(values.length * 8, 2);
  return Buffer.concat([head, ...values.map(u64)]);
}

function centralHeader(w: Written, time: number, date: number): Buffer {
  const b = Buffer.alloc(CENTRAL_SIZE);
  const zip64 = w.zip64Sizes || w.zip64Offset;
  const version = zip64 ? ZIP64_VERSION : ZIP_VERSION;
  b.writeUInt32LE(SIG_CENTRAL, 0);
  b.writeUInt16LE(version, 4); // made by: MS-DOS
  b.writeUInt16LE(version, 6);
  b.writeUInt16LE(w.flags, 8);
  b.writeUInt16LE(w.method, 10);
  b.writeUInt16LE(time, 12);
  b.writeUInt16LE(date, 14);
  b.writeUInt32LE(w.crc >>> 0, 16);
  b.writeUInt32LE(w.zip64Sizes ? MAX_32 : w.compressed, 20);
  b.writeUInt32LE(w.zip64Sizes ? MAX_32 : w.size, 24);
  b.writeUInt16LE(w.name.length, 28);
  const values = [...(w.zip64Sizes ? [w.size, w.compressed] : []), ...(w.zip64Offset ? [w.offset] : [])];
  const extra = values.length > 0 ? zip64Extra(values) : Buffer.alloc(0);
  b.writeUInt16LE(extra.length, 30);
  b.writeUInt32LE(w.zip64Offset ? MAX_32 : w.offset, 42); // comment, disk and attributes stay zero
  return Buffer.concat([b, w.name, extra]);
}

const tooLarge = (): Error => new Error("the zip would be larger than 4 GB");

/** A zip written entry by entry to `sink`. */
export function createZipWriter(sink: ZipSink, at: Date, o: ZipWriteOptions = {}): ZipWriter {
  const mode = o.zip64 ?? "auto";
  const maxEntries = o.maxEntries ?? MAX_ZIP_ENTRIES;
  const limitBytes = o.zip64Above?.bytes ?? MAX_32;
  const limitEntries = o.zip64Above?.entries ?? MAX_16;
  /** A value that does not fit the plain record. */
  const over = (value: number): boolean => mode === "always" || value >= limitBytes;
  const { time, date } = dosTime(at);
  const central: Buffer[] = [];
  const names = new Set<string>();
  let offset = 0;
  let finished = false;

  const write = async (chunk: Buffer): Promise<void> => {
    await sink.write(chunk);
    offset += chunk.length;
  };
  const claim = (name: string): Buffer => {
    if (finished) throw new Error("the zip is already finished");
    const problem = zipNameProblem(name);
    if (problem) throw new Error(`zip entry "${name}" ${problem}`);
    if (names.has(name)) throw new Error(`zip entry "${name}" twice`);
    if (names.size >= maxEntries) throw new Error("too many zip entries");
    names.add(name);
    return Buffer.from(name, "utf8");
  };

  return {
    get bytes() {
      return offset;
    },

    async addData(entry) {
      const name = claim(entry.name);
      const data =
        typeof entry.data === "string" ? Buffer.from(entry.data, "utf8") : Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
      const body = entry.deflate ? deflateRawSync(data, { level: 9 }) : data;
      const w: Written = {
        name,
        flags: FLAG_UTF8,
        method: entry.deflate ? DEFLATE : STORED,
        crc: crc32(data),
        compressed: body.length,
        size: data.length,
        offset,
        zip64Sizes: over(data.length) || over(body.length),
        zip64Offset: over(offset),
      };
      if (mode === "never" && offset + LOCAL_SIZE + name.length + body.length > limitBytes) throw tooLarge();
      if (mode === "never") w.zip64Sizes = w.zip64Offset = false;
      await write(localHeader(w, time, date, false));
      await write(body);
      central.push(centralHeader(w, time, date));
    },

    async addFile(entryName, file, fo = {}) {
      const name = claim(entryName);
      let handle: FileHandle;
      try {
        handle = await open(file, "r");
      } catch (err) {
        names.delete(entryName);
        if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new ZipSourceMissing(file);
        throw err;
      }
      try {
        const expected = (await handle.stat()).size;
        const deflate = fo.deflate === true;
        // Deflate can grow incompressible data a little: leave room for that when choosing the header.
        const worst = deflate ? expected + Math.ceil(expected / 100) + 4096 : expected;
        const descriptor = !sink.patch;
        const w: Written = {
          name,
          flags: FLAG_UTF8 | (descriptor ? FLAG_DESCRIPTOR : 0),
          method: deflate ? DEFLATE : STORED,
          crc: 0,
          compressed: 0,
          size: 0,
          offset,
          zip64Sizes: over(expected) || over(worst),
          zip64Offset: over(offset),
        };
        if (mode === "never" && (w.zip64Sizes || w.zip64Offset || offset + LOCAL_SIZE + name.length + worst > limitBytes)) throw tooLarge();
        if (mode === "never") w.zip64Sizes = w.zip64Offset = false;
        const headerAt = offset;
        await write(localHeader(w, time, date, true));

        let crc = 0;
        let size = 0;
        let compressed = 0;
        const signal = fo.signal;
        async function* pieces(): AsyncGenerator<Buffer> {
          let pos = 0;
          for (;;) {
            signal?.throwIfAborted();
            const buffer = Buffer.allocUnsafe(CHUNK);
            const { bytesRead } = await handle.read(buffer, 0, CHUNK, pos);
            if (bytesRead === 0) return;
            const piece = buffer.subarray(0, bytesRead);
            pos += bytesRead;
            crc = crc32(piece, crc);
            size += bytesRead;
            fo.onBytes?.(size);
            yield piece;
          }
        }
        const emit = async (chunk: Buffer): Promise<void> => {
          await write(chunk);
          compressed += chunk.length;
          if (fo.pace) await fo.pace();
        };
        if (deflate) {
          await pipeline(Readable.from(pieces()), createDeflateRaw({ level: 6 }), async (source: AsyncIterable<Buffer>) => {
            for await (const chunk of source) await emit(chunk);
          });
        } else {
          for await (const piece of pieces()) await emit(piece);
        }
        if (!w.zip64Sizes && (over(size) || over(compressed))) throw new Error(`zip entry "${entryName}" grew while it was being added`);
        if (mode === "never" && headerAt + LOCAL_SIZE + name.length + compressed > limitBytes) throw tooLarge();
        Object.assign(w, { crc, size, compressed });
        if (descriptor) {
          const d = Buffer.alloc(w.zip64Sizes ? 24 : 16);
          d.writeUInt32LE(SIG_DESCRIPTOR, 0);
          d.writeUInt32LE(crc >>> 0, 4);
          if (w.zip64Sizes) {
            d.writeBigUInt64LE(BigInt(compressed), 8);
            d.writeBigUInt64LE(BigInt(size), 16);
          } else {
            d.writeUInt32LE(compressed, 8);
            d.writeUInt32LE(size, 12);
          }
          await write(d);
        } else {
          w.flags = FLAG_UTF8;
          await sink.patch!(headerAt, localHeader(w, time, date, false));
        }
        central.push(centralHeader(w, time, date));
        return { bytes: size };
      } finally {
        await handle.close();
      }
    },

    async finish() {
      if (finished) throw new Error("the zip is already finished");
      finished = true;
      const directory = Buffer.concat(central);
      const dirAt = offset;
      const count = central.length;
      const zip64 = mode !== "never" && (mode === "always" || count >= limitEntries || over(dirAt) || over(directory.length) || over(dirAt + directory.length));
      if (mode === "never" && dirAt + directory.length + END_SIZE > limitBytes) throw tooLarge();
      await write(directory);
      if (zip64) {
        const end64At = offset;
        const e = Buffer.alloc(END64_SIZE);
        e.writeUInt32LE(SIG_END64, 0);
        e.writeBigUInt64LE(BigInt(END64_SIZE - 12), 4);
        e.writeUInt16LE(ZIP64_VERSION, 12);
        e.writeUInt16LE(ZIP64_VERSION, 14);
        // This disk and the directory's disk stay zero.
        e.writeBigUInt64LE(BigInt(count), 24);
        e.writeBigUInt64LE(BigInt(count), 32);
        e.writeBigUInt64LE(BigInt(directory.length), 40);
        e.writeBigUInt64LE(BigInt(dirAt), 48);
        const locator = Buffer.alloc(LOCATOR64_SIZE);
        locator.writeUInt32LE(SIG_LOCATOR64, 0);
        locator.writeBigUInt64LE(BigInt(end64At), 8);
        locator.writeUInt32LE(1, 16);
        await write(Buffer.concat([e, locator]));
      }
      const end = Buffer.alloc(END_SIZE);
      const entriesField = zip64 && (mode === "always" || count >= limitEntries) ? MAX_16 : count;
      end.writeUInt32LE(SIG_END, 0);
      end.writeUInt16LE(entriesField, 8);
      end.writeUInt16LE(entriesField, 10);
      end.writeUInt32LE(zip64 && over(directory.length) ? MAX_32 : directory.length, 12);
      end.writeUInt32LE(zip64 && over(dirAt) ? MAX_32 : dirAt, 16);
      await write(end);
      return offset;
    },
  };
}

async function writeEntries(sink: ZipSink, entries: AsyncIterable<ZipInput> | Iterable<ZipInput>, at: Date, o: ZipWriteOptions): Promise<number> {
  const zip = createZipWriter(sink, at, { zip64: "never", ...o });
  for await (const entry of entries) await zip.addData(entry);
  return zip.finish();
}

/** A whole zip in memory (small archives: the support bundle). No zip64 unless `o.zip64` says so. */
export async function zipToBuffer(entries: readonly ZipInput[], at: Date, o: ZipWriteOptions = {}): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await writeEntries({ write: (c) => Promise.resolve(void chunks.push(c)) }, entries, at, o);
  return Buffer.concat(chunks);
}

/**
 * Writes a zip to `file`, one entry at a time (each entry's data is asked for as it is written, so
 * large files are not all held at once). Writes over `file`; the caller picks a temporary name and
 * renames it. Returns the bytes written. No zip64 unless `o.zip64` says so.
 */
export async function writeZipFile(file: string, entries: AsyncIterable<ZipInput> | Iterable<ZipInput>, at: Date, o: ZipWriteOptions = {}): Promise<number> {
  const handle = await open(file, "w");
  try {
    return await writeEntries({ write: async (c) => void (await handle.write(c)) }, entries, at, o);
  } finally {
    await handle.close();
  }
}

// ---- Reading ----

export interface ZipEntry {
  name: string;
  /** Bytes it unpacks to. */
  size: number;
  compressed: number;
  method: number;
  crc: number;
  /** Where its local header starts in the file. */
  headerAt: number;
  /** Where its data starts in the file. */
  dataAt: number;
  /** Where the entry ends, after its data and any data descriptor. */
  endAt: number;
}

export interface ZipLimits {
  /** Largest file accepted. */
  maxFileBytes: number;
  /** Largest an entry may unpack to, by its name. */
  maxEntryBytes: (name: string) => number;
  /** The most everything in it may unpack to together, by the size of the file itself: a small file that unpacks to a huge one is refused before any of it is read. */
  maxTotalBytes?: (fileBytes: number) => number;
  /** Backups only: accept zip64 records. Off, a zip64 file is refused as damaged, so a set-up file keeps its 4 GB rule. */
  zip64?: boolean;
  /** Backups only: accept data descriptors (a locked backup's zip is written as a stream). */
  descriptors?: boolean;
  /** The most entries accepted; MAX_ZIP_ENTRIES when not given. */
  maxEntries?: number;
}

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipError";
  }
}

const damaged = (): ZipError => new ZipError("It is damaged or cut short.");

export interface ZipStreamOptions {
  signal?: AbortSignal;
  /** Awaited between pieces. */
  pace?: () => Promise<void>;
}

export interface ZipReader {
  readonly entries: ReadonlyMap<string, ZipEntry>;
  /** The file's size in bytes. */
  readonly bytes: number;
  /** The entry's bytes, unpacked and checked (CRC-32). Held in memory: for small entries. */
  read(name: string): Promise<Buffer>;
  /** The entry's bytes, unpacked a piece at a time; its size and CRC-32 are checked at the end (a ZipError then). */
  pipe(name: string, onChunk: (chunk: Buffer) => Promise<void> | void, o?: ZipStreamOptions): Promise<void>;
  /**
   * Reads the whole file once from start to end, checking every entry (size and CRC-32), and hands
   * every byte of the file, in order, to `onRaw` (a SHA-256 of the file as it is on disk).
   */
  verifyAll(o?: ZipStreamOptions & { onRaw?: (chunk: Buffer) => void; onProgress?: (doneBytes: number, totalBytes: number) => void }): Promise<void>;
  close(): Promise<void>;
}

async function readAt(handle: FileHandle, at: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, at);
  if (bytesRead !== length) throw damaged();
  return buffer;
}

function readU64(b: Buffer, at: number): number {
  const value = b.readBigUInt64LE(at);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw damaged();
  return Number(value);
}

const isZlibError = (err: unknown): boolean =>
  err instanceof Error && typeof (err as NodeJS.ErrnoException).code === "string" && (err as NodeJS.ErrnoException).code!.startsWith("Z_");

/** True when the file starts the way a zip does ("PK\x03\x04"). */
export const looksLikeZip = (head: Uint8Array): boolean => head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;

/** Opens a zip for reading, checking its whole layout first (see the top of this file). Throws ZipError with plain words. */
export async function openZipFile(file: string, limits: ZipLimits): Promise<ZipReader> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    if (size > limits.maxFileBytes) throw new ZipError("It is too large.");
    if (size < END_SIZE) throw damaged();
    const end = await readAt(handle, size - END_SIZE, END_SIZE);
    if (end.readUInt32LE(0) !== SIG_END || end.readUInt16LE(4) !== 0 || end.readUInt16LE(6) !== 0 || end.readUInt16LE(20) !== 0) throw damaged();
    let countOnDisk = end.readUInt16LE(8);
    let count = end.readUInt16LE(10);
    let dirSize = end.readUInt32LE(12);
    let dirAt = end.readUInt32LE(16);
    let dirEnd = size - END_SIZE;
    if (limits.zip64 && size >= END_SIZE + LOCATOR64_SIZE + END64_SIZE) {
      const locator = await readAt(handle, size - END_SIZE - LOCATOR64_SIZE, LOCATOR64_SIZE);
      if (locator.readUInt32LE(0) === SIG_LOCATOR64) {
        const end64At = readU64(locator, 8);
        if (locator.readUInt32LE(4) !== 0 || locator.readUInt32LE(16) !== 1 || end64At !== size - END_SIZE - LOCATOR64_SIZE - END64_SIZE) throw damaged();
        const e = await readAt(handle, end64At, END64_SIZE);
        if (e.readUInt32LE(0) !== SIG_END64 || readU64(e, 4) !== END64_SIZE - 12 || e.readUInt32LE(16) !== 0 || e.readUInt32LE(20) !== 0) throw damaged();
        const count64 = readU64(e, 32);
        const dirSize64 = readU64(e, 40);
        const dirAt64 = readU64(e, 48);
        // The plain end record says the same, or says "see the zip64 record".
        const agrees = (plain: number, marker: number, real: number): boolean => plain === marker || plain === real;
        if (
          readU64(e, 24) !== count64 ||
          !agrees(count, MAX_16, count64) ||
          !agrees(countOnDisk, MAX_16, count64) ||
          !agrees(dirSize, MAX_32, dirSize64) ||
          !agrees(dirAt, MAX_32, dirAt64)
        )
          throw damaged();
        count = countOnDisk = count64;
        dirSize = dirSize64;
        dirAt = dirAt64;
        dirEnd = end64At;
      }
    }
    if (countOnDisk !== count || count === 0 || count > (limits.maxEntries ?? MAX_ZIP_ENTRIES) || dirAt + dirSize !== dirEnd) throw damaged();
    const dir = await readAt(handle, dirAt, dirSize);
    const entries = new Map<string, ZipEntry>();
    const allowedFlags = FLAG_UTF8 | (limits.descriptors ? FLAG_DESCRIPTOR : 0);
    let pos = 0;
    let expectAt = 0;
    for (let i = 0; i < count; i++) {
      if (pos + CENTRAL_SIZE > dir.length || dir.readUInt32LE(pos) !== SIG_CENTRAL) throw damaged();
      const flags = dir.readUInt16LE(pos + 8);
      const method = dir.readUInt16LE(pos + 10);
      const crc = dir.readUInt32LE(pos + 16);
      const compressed32 = dir.readUInt32LE(pos + 20);
      const unpacked32 = dir.readUInt32LE(pos + 24);
      const nameLength = dir.readUInt16LE(pos + 28);
      const extraLength = dir.readUInt16LE(pos + 30);
      const comment = dir.readUInt16LE(pos + 32);
      const localAt32 = dir.readUInt32LE(pos + 42);
      if ((flags & ~allowedFlags) !== 0 || (method !== STORED && method !== DEFLATE) || comment !== 0) throw damaged();
      if (extraLength !== 0 && !limits.zip64) throw damaged();
      const nameBytes = dir.subarray(pos + CENTRAL_SIZE, pos + CENTRAL_SIZE + nameLength);
      if (nameBytes.length !== nameLength) throw damaged();
      let unpacked = unpacked32;
      let compressed = compressed32;
      let localAt = localAt32;
      if (extraLength !== 0) {
        // Only a zip64 field, holding exactly the values the header marks, in order.
        const extra = dir.subarray(pos + CENTRAL_SIZE + nameLength, pos + CENTRAL_SIZE + nameLength + extraLength);
        const marked = [unpacked32, compressed32, localAt32].filter((v) => v === MAX_32).length;
        if (
          extra.length !== extraLength ||
          marked === 0 ||
          extraLength !== 4 + marked * 8 ||
          extra.readUInt16LE(0) !== EXTRA_ZIP64 ||
          extra.readUInt16LE(2) !== marked * 8
        )
          throw damaged();
        let at = 4;
        const next = (): number => {
          const v = readU64(extra, at);
          at += 8;
          return v;
        };
        if (unpacked32 === MAX_32) unpacked = next();
        if (compressed32 === MAX_32) compressed = next();
        if (localAt32 === MAX_32) localAt = next();
      }
      if (method === STORED && compressed !== unpacked) throw damaged();
      const name = nameBytes.toString("utf8");
      if (zipNameProblem(name) || entries.has(name)) throw new ZipError("It holds a file with a name that is not allowed.");
      if (unpacked > limits.maxEntryBytes(name)) throw new ZipError("It holds a file that is too large.");
      if (localAt !== expectAt) throw damaged();
      const local = await readAt(handle, localAt, LOCAL_SIZE + nameLength);
      const localExtraLength = local.readUInt16LE(28);
      const descriptor = (flags & FLAG_DESCRIPTOR) !== 0;
      let localZip64 = false;
      if (localExtraLength !== 0) {
        // A zip64 field with both sizes (zero when a data descriptor follows).
        if (!limits.zip64 || localExtraLength !== 20) throw damaged();
        const extra = await readAt(handle, localAt + LOCAL_SIZE + nameLength, localExtraLength);
        const [s, c] = descriptor ? [0, 0] : [unpacked, compressed];
        if (extra.readUInt16LE(0) !== EXTRA_ZIP64 || extra.readUInt16LE(2) !== 16 || readU64(extra, 4) !== s || readU64(extra, 12) !== c) throw damaged();
        localZip64 = true;
      }
      const sizesHere = (v: number): number => (localZip64 ? MAX_32 : descriptor ? 0 : v);
      if (
        local.readUInt32LE(0) !== SIG_LOCAL ||
        local.readUInt16LE(6) !== flags ||
        local.readUInt16LE(8) !== method ||
        local.readUInt32LE(14) !== (descriptor ? 0 : crc) ||
        local.readUInt32LE(18) !== sizesHere(compressed) ||
        local.readUInt32LE(22) !== sizesHere(unpacked) ||
        local.readUInt16LE(26) !== nameLength ||
        !local.subarray(LOCAL_SIZE).equals(nameBytes)
      )
        throw damaged();
      const dataAt = localAt + LOCAL_SIZE + nameLength + localExtraLength;
      expectAt = dataAt + compressed;
      if (descriptor) {
        const d = await readAt(handle, expectAt, localZip64 ? 24 : 16);
        const same = localZip64
          ? readU64(d, 8) === compressed && readU64(d, 16) === unpacked
          : d.readUInt32LE(8) === compressed && d.readUInt32LE(12) === unpacked;
        if (d.readUInt32LE(0) !== SIG_DESCRIPTOR || d.readUInt32LE(4) !== crc || !same) throw damaged();
        expectAt += d.length;
      }
      if (expectAt > dirAt) throw damaged();
      entries.set(name, { name, size: unpacked, compressed, method, crc, headerAt: localAt, dataAt, endAt: expectAt });
      pos += CENTRAL_SIZE + nameLength + extraLength;
    }
    if (pos !== dir.length || expectAt !== dirAt) throw damaged();
    const unpackedTotal = [...entries.values()].reduce((sum, e) => sum + e.size, 0);
    if (limits.maxTotalBytes && unpackedTotal > limits.maxTotalBytes(size)) throw new ZipError("It unpacks to far more than a file of its size should.");

    /** The entry's stored bytes, a piece at a time. */
    async function* raw(entry: ZipEntry, o: ZipStreamOptions, onRaw?: (chunk: Buffer) => void): AsyncGenerator<Buffer> {
      let done = 0;
      while (done < entry.compressed) {
        o.signal?.throwIfAborted();
        const piece = await readAt(handle, entry.dataAt + done, Math.min(CHUNK, entry.compressed - done));
        done += piece.length;
        onRaw?.(piece);
        yield piece;
        if (o.pace) await o.pace();
      }
    }

    async function stream(
      entry: ZipEntry,
      onChunk: (chunk: Buffer) => Promise<void> | void,
      o: ZipStreamOptions,
      onRaw?: (chunk: Buffer) => void,
    ): Promise<void> {
      let crc = 0;
      let out = 0;
      const take = async (chunk: Buffer): Promise<void> => {
        out += chunk.length;
        if (out > entry.size) throw damaged();
        crc = crc32(chunk, crc);
        await onChunk(chunk);
      };
      if (entry.method === DEFLATE) {
        try {
          await pipeline(Readable.from(raw(entry, o, onRaw)), createInflateRaw(), async (source: AsyncIterable<Buffer>) => {
            for await (const chunk of source) await take(chunk);
          });
        } catch (err) {
          if (isZlibError(err)) throw damaged();
          throw err;
        }
      } else {
        for await (const piece of raw(entry, o, onRaw)) await take(piece);
      }
      if (out !== entry.size || crc >>> 0 !== entry.crc >>> 0) throw damaged();
    }

    const entryNamed = (name: string): ZipEntry => {
      const entry = entries.get(name);
      if (!entry) throw new ZipError(`It has no ${name}.`);
      return entry;
    };

    return {
      entries,
      bytes: size,
      async read(name) {
        const entry = entryNamed(name);
        const raw = await readAt(handle, entry.dataAt, entry.compressed);
        let data: Buffer;
        try {
          data = entry.method === DEFLATE ? inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.size) }) : raw;
        } catch {
          throw damaged();
        }
        if (data.length !== entry.size || crc32(data) >>> 0 !== entry.crc >>> 0) throw damaged();
        return data;
      },
      pipe: (name, onChunk, o = {}) => stream(entryNamed(name), onChunk, o),
      async verifyAll(o = {}) {
        let at = 0;
        const between = async (to: number): Promise<void> => {
          while (at < to) {
            o.signal?.throwIfAborted();
            const piece = await readAt(handle, at, Math.min(CHUNK, to - at));
            o.onRaw?.(piece);
            at += piece.length;
            o.onProgress?.(at, size);
          }
        };
        for (const entry of [...entries.values()].sort((a, b) => a.headerAt - b.headerAt)) {
          if (entry.headerAt !== at) throw damaged();
          await between(entry.dataAt);
          await stream(
            entry,
            () => undefined,
            o,
            (piece) => {
              o.onRaw?.(piece);
              at += piece.length;
              o.onProgress?.(at, size);
            },
          );
          await between(entry.endAt);
        }
        await between(size);
      },
      close: () => handle.close(),
    };
  } catch (err) {
    await handle.close();
    throw err;
  }
}
