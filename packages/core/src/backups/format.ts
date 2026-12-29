/**
 * The scheduled backup file (decision 67).
 *
 * Unlocked, it is an ordinary zip any zip tool opens: `manifest.json` first, then the settings and
 * other texts (deflated), then the files from disk (stored as they are, since pictures, sounds,
 * videos and fonts are compressed already; deflated only when asked, such as the music database).
 * zip64 is used where it is needed, so there is no 4 GB limit. Locked, the same zip is sealed whole
 * (seal.ts) as it is written, so no plain copy is ever on disk.
 *
 * A run writes `<name>.partial` (made new, never over anything), flushes it to the disk, reads the
 * whole file back (unlocked: every entry's size and CRC-32; locked: every sealed piece checked and the
 * unsealed bytes compared, by SHA-256, with the zip that was sealed), and only then renames it. Any
 * failure, and a stop, removes its own `.partial` and nothing else; a name already taken gets " (2)".
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, rm, rename, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { BACKUP_EXTENSION, BACKUP_FORMAT, BACKUP_FORMAT_VERSION, BACKUP_PARTIAL_EXTENSION, BACKUP_SPARE_ROOM } from "@showsteward/protocol";
import {
  createZipWriter,
  fileSink,
  looksLikeZip,
  openZipFile,
  ZipError,
  ZipSourceMissing,
  type ZipReader,
  type ZipSink,
  type ZipWriteOptions,
} from "../zip/index.js";
import { freeBytes as folderFreeBytes } from "./folder.js";
import { createSealer, isLockedHead, readSealHeader, SEAL_HEADER_BYTES, SealError, sealedBytes, unsealFile, type SealOptions } from "./seal.js";

export interface BackupManifest {
  format: "showsteward-backup";
  formatVersion: 1;
  /** Random, per file (randomUUID). */
  id: string;
  /** Random, per copy of ShowSteward (never the PC's name). */
  installId: string;
  appVersion: string;
  /** ISO 8601. */
  madeAt: string;
  /** Twitch login, or "". */
  channel: string;
  /** Free-form counts for the preview ("settings", "files", "animations", ...). */
  counts: Record<string, number>;
}

/** A file copied from disk. */
export interface BackupSourceFile {
  entry: string;
  path: string;
  bytes: number;
  compress: boolean;
}
/** Settings and other texts. */
export interface BackupSourceText {
  entry: string;
  text: string;
}
export interface BackupSource {
  manifest: Omit<BackupManifest, "format" | "formatVersion" | "id">;
  /** "settings/<area>.json", "animations/<file>.json", "animation-history/<file>.json", "animation-sets.json", "files.json". */
  texts: BackupSourceText[];
  /** "files/<asset id>", "music/library.db". */
  files: BackupSourceFile[];
}

export type BackupProgress = { phase: "writing" | "checking" | "finishing"; doneBytes: number; totalBytes: number };

export interface WriteBackupOptions {
  folder: string;
  /** Ends with BACKUP_EXTENSION. */
  name: string;
  source: BackupSource;
  /** null: an ordinary zip any zip tool opens. */
  password: string | null;
  /** Stop: removes its own .partial. */
  signal: AbortSignal;
  onProgress?(p: BackupProgress): void;
  /** Called between pieces: a run slows itself while live. */
  pace?(): Promise<void>;
  /** A media file deleted during the run is noted and skipped (default true). */
  skipMissing?: boolean;
  /** Free room in the folder, in bytes, or null when it can't be read (folder.ts's freeBytes when not given). */
  freeBytes?(folder: string): Promise<number | null>;
}

export interface WrittenBackup {
  path: string;
  name: string;
  bytes: number;
  id: string;
  sha256: string;
  locked: boolean;
  /** Entries left out because their file was gone. */
  skipped: string[];
}

export type BackupErrorCode = "write-failed" | "check-failed" | "stopped" | "folder-missing" | "no-room";

/** A backup that was not made. The message is in plain words. */
export class BackupError extends Error {
  constructor(
    readonly code: BackupErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BackupError";
  }
}

/** Tests only. */
export interface BackupTestHooks {
  zip?: ZipWriteOptions;
  seal?: SealOptions;
  /** After the .partial is flushed and closed, before it is read back. */
  afterFlush?(partial: string): Promise<void>;
}

/** The most entries a backup may hold (each own file is one). */
export const BACKUP_MAX_ENTRIES = 200_000;
const MANIFEST = "manifest.json";
const MANIFEST_MAX_BYTES = 1024 * 1024;

/**
 * A backup holds everything, however big (decision 67), so there is no limit on what is in one; only on how much more it
 * unpacks to than the file is. Pictures, videos and sounds go in as they are, and settings and the music library's index
 * pack to a fifth or so, so this is far more than a real one needs, and a small file made to fill the disk is refused.
 */
const maxUnpacked = (fileBytes: number): number => 256 * 1024 * 1024 + 50 * fileBytes;

const zipLimits = (maxFileBytes = Number.MAX_SAFE_INTEGER) => ({
  maxFileBytes,
  maxTotalBytes: maxUnpacked,
  maxEntryBytes: () => Number.MAX_SAFE_INTEGER,
  zip64: true,
  descriptors: true,
  maxEntries: BACKUP_MAX_ENTRIES,
});

// ---- Sizes and names ----

/** "640 MB", "1.2 GB", "310 KB". */
export function formatBytes(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return unit === 0 ? `${bytes} bytes` : `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** About how big the file will be: settings compress about 5:1, files are counted whole. Errs on the large side. */
export function estimateBytes(source: BackupSource): number {
  const perEntry = (name: string): number => 30 + 46 + 2 * Buffer.byteLength(name) + 20 + 28 + 24;
  let plain = 2048 + 100;
  for (const t of source.texts) plain += Math.ceil(Buffer.byteLength(t.text) / 5) + perEntry(t.entry);
  for (const f of source.files) plain += f.bytes + perEntry(f.entry);
  // The seal's header and tags, whether or not it is locked: a few bytes a megabyte.
  return sealedBytes(plain);
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** A Twitch login keeps its letters, digits and underscores; anything else is dropped. */
const cleanChannel = (channel: string): string => channel.replace(/[^A-Za-z0-9_]/g, "").slice(0, 25);

/** "ShowSteward backup <channel> <yyyy-mm-dd> <hh-mm>.showsteward-backup", in local time; no channel word when there is none. */
export function backupFileName(channel: string, at: Date): string {
  const clean = cleanChannel(channel);
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const time = `${pad(at.getHours())}-${pad(at.getMinutes())}`;
  return `ShowSteward backup ${clean ? `${clean} ` : ""}${day} ${time}${BACKUP_EXTENSION}`;
}

const NAME = /^ShowSteward backup (?:([A-Za-z0-9_]{1,25}) )?(\d{4})-(\d{2})-(\d{2}) (\d{2})-(\d{2})(?: \((\d{1,4})\))?\.showsteward-backup$/i;

/** The channel and time in a backup's file name, or null when the name isn't one of ours. */
export function parseBackupFileName(name: string): { channel: string; at: Date } | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[2], m[3], m[4], m[5], m[6]].map(Number) as [number, number, number, number, number];
  const at = new Date(y, mo - 1, d, h, mi);
  if (at.getFullYear() !== y || at.getMonth() !== mo - 1 || at.getDate() !== d || at.getHours() !== h || at.getMinutes() !== mi) return null;
  return { channel: m[1] ?? "", at };
}

/** "<stem> (2).showsteward-backup" for the second try, and so on. */
function numbered(name: string, n: number): string {
  if (n === 1) return name;
  const stem = name.slice(0, name.length - BACKUP_EXTENSION.length);
  return `${stem} (${n})${BACKUP_EXTENSION}`;
}

const exists = async (p: string): Promise<boolean> =>
  stat(p).then(
    () => true,
    (err: NodeJS.ErrnoException) => err.code !== "ENOENT",
  );

const errCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;

async function folderThere(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).isDirectory();
  } catch {
    return false;
  }
}

// ---- Writing ----

/**
 * Writes a backup into `o.folder` safely (see the top of this file). Throws BackupError: "folder-missing"
 * (nothing is written anywhere else), "no-room" (before anything is written, or when the disk fills),
 * "stopped", "write-failed" or "check-failed". Never overwrites a file.
 */
export async function writeBackupFile(o: WriteBackupOptions, hooks: BackupTestHooks = {}): Promise<WrittenBackup> {
  const folder = o.folder;
  if (path.basename(o.name) !== o.name || !o.name.endsWith(BACKUP_EXTENSION)) throw new BackupError("write-failed", "That isn't a backup file name.");
  if (!(await folderThere(folder))) throw new BackupError("folder-missing", `${folder} can't be found.`);
  if (o.signal.aborted) throw new BackupError("stopped", "The backup was stopped.");

  const need = Math.ceil(estimateBytes(o.source) * (1 + BACKUP_SPARE_ROOM));
  const free = await (o.freeBytes ?? folderFreeBytes)(folder);
  if (free !== null && free < need)
    throw new BackupError("no-room", `There isn't room in ${folder}: this backup needs about ${formatBytes(need)} and ${formatBytes(free)} is free.`);

  // A name nobody has: not the backup's, not a .partial of it.
  let n = 1;
  let handle: FileHandle | null = null;
  let partial = "";
  for (; n < 1000; n++) {
    const candidate = path.join(folder, numbered(o.name, n));
    if (await exists(candidate)) continue;
    try {
      handle = await open(`${candidate}${BACKUP_PARTIAL_EXTENSION}`, "wx");
      partial = `${candidate}${BACKUP_PARTIAL_EXTENSION}`;
      break;
    } catch (err) {
      if (errCode(err) === "EEXIST") continue;
      throw await failure(err, "write");
    }
  }
  if (!handle) throw new BackupError("write-failed", `There are too many backups called ${o.name} in ${folder}.`);

  const locked = o.password !== null;
  const id = randomUUID();
  const skipped: string[] = [];
  const totalBytes = o.source.texts.reduce((sum, t) => sum + Buffer.byteLength(t.text), 0) + o.source.files.reduce((sum, f) => sum + f.bytes, 0);
  let doneBytes = 0;
  const progress = (phase: BackupProgress["phase"], done: number, total: number): void => o.onProgress?.({ phase, doneBytes: done, totalBytes: total });

  async function failure(err: unknown, phase: "write" | "check"): Promise<BackupError> {
    if (err instanceof BackupError) return err;
    if (o.signal.aborted) return new BackupError("stopped", "The backup was stopped.");
    const code = errCode(err);
    if (code === "ENOSPC" || code === "EDQUOT") return new BackupError("no-room", `There isn't room in ${folder} for this backup.`);
    if (!(await folderThere(folder))) return new BackupError("folder-missing", `${folder} can't be found.`);
    if (phase === "check") return new BackupError("check-failed", "The backup didn't read back correctly, so it wasn't kept.");
    return new BackupError("write-failed", `The backup couldn't be written to ${folder}${code ? ` (${code})` : ""}.`);
  }

  const pace = o.pace?.bind(o);
  let phase: "write" | "check" = "write";
  try {
    // ---- Write ----
    const plainHash = createHash("sha256");
    let sink: ZipSink;
    let end = (): Promise<void> => Promise.resolve();
    const out = fileSink(handle);
    if (o.password === null) {
      sink = out;
    } else {
      const sealer = await createSealer((c) => out.write(c), o.password, hooks.seal);
      sink = {
        write: (c) => {
          plainHash.update(c);
          return sealer.write(c);
        },
      };
      end = () => sealer.end();
    }
    const manifest: BackupManifest = { ...o.source.manifest, format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, id };
    const madeAt = new Date(manifest.madeAt);
    const zip = createZipWriter(sink, Number.isNaN(madeAt.getTime()) ? new Date() : madeAt, { zip64: "auto", maxEntries: BACKUP_MAX_ENTRIES, ...hooks.zip });
    const written: string[] = [MANIFEST];
    await zip.addData({ name: MANIFEST, data: `${JSON.stringify(manifest, null, 2)}\n`, deflate: true });
    progress("writing", 0, totalBytes);
    for (const t of o.source.texts) {
      o.signal.throwIfAborted();
      await zip.addData({ name: t.entry, data: t.text, deflate: true });
      written.push(t.entry);
      doneBytes += Buffer.byteLength(t.text);
      progress("writing", doneBytes, totalBytes);
      if (pace) await pace();
    }
    for (const f of o.source.files) {
      o.signal.throwIfAborted();
      const before = doneBytes;
      try {
        await zip.addFile(f.entry, f.path, {
          deflate: f.compress,
          signal: o.signal,
          pace,
          onBytes: (n) => progress("writing", before + n, totalBytes),
        });
        written.push(f.entry);
      } catch (err) {
        if (!(err instanceof ZipSourceMissing) || o.skipMissing === false) throw err;
        skipped.push(f.entry);
      }
      doneBytes = before + f.bytes;
    }
    await zip.finish();
    await end();
    await handle.sync();
    await handle.close();
    handle = null;
    await hooks.afterFlush?.(partial);

    // ---- Read it all back ----
    phase = "check";
    o.signal.throwIfAborted();
    const fileHash = createHash("sha256");
    const onProgress = (done: number, total: number): void => progress("checking", done, total);
    if (o.password === null) {
      const reader = await openZipFile(partial, zipLimits());
      try {
        const names = [...reader.entries.keys()];
        if (names.length !== written.length || names.some((name, i) => name !== written[i])) throw new ZipError("It doesn't hold what was written.");
        const back = JSON.parse((await reader.read(MANIFEST)).toString("utf8")) as { id?: unknown };
        if (back.id !== id) throw new ZipError("Its manifest isn't the one written.");
        await reader.verifyAll({ signal: o.signal, pace, onRaw: (c) => fileHash.update(c), onProgress });
      } finally {
        await reader.close();
      }
    } else {
      const backHash = createHash("sha256");
      await unsealFile(partial, o.password, (c) => void backHash.update(c), { signal: o.signal, pace, onRaw: (c) => fileHash.update(c), onProgress });
      if (!backHash.digest().equals(plainHash.digest())) throw new ZipError("It doesn't unseal to what was written.");
    }

    // ---- Keep it ----
    progress("finishing", 0, 0);
    o.signal.throwIfAborted();
    let finalName = numbered(o.name, n);
    while (await exists(path.join(folder, finalName))) finalName = numbered(o.name, ++n);
    const finalPath = path.join(folder, finalName);
    await rename(partial, finalPath);
    const bytes = (await stat(finalPath)).size;
    return { path: finalPath, name: finalName, bytes, id, sha256: fileHash.digest("hex"), locked, skipped };
  } catch (err) {
    if (handle) await handle.close().catch(() => undefined);
    await rm(partial, { force: true }).catch(() => undefined);
    throw await failure(err, phase);
  }
}

// ---- Reading ----

export interface OpenedBackup {
  manifest: BackupManifest;
  locked: boolean;
  entries: { name: string; bytes: number }[];
  /** An entry as text (at most `maxBytes`, 64 MB when not given). */
  readText(entry: string, maxBytes?: number): Promise<string>;
  /** Streams an entry to `dest`, checking its CRC-32; a failed copy is removed. */
  extractTo(entry: string, dest: string): Promise<void>;
  /** Closes it, and removes any unsealed copy. */
  close(): Promise<void>;
}

export type OpenProblem = "needs-password" | "wrong-password" | "damaged" | "not-backup" | "too-new" | "no-room";

const problems = {
  "needs-password": "This backup is locked. Type its password to open it.",
  "wrong-password": "That password doesn't open this backup.",
  damaged: "This backup is damaged or cut short.",
  "not-backup": "This file isn't a ShowSteward backup.",
  "too-new": "Update ShowSteward first: this backup was made by a newer version.",
  "no-room": "There isn't room on the disk to open this backup.",
} as const;

/** Why there isn't room for `bytes` more in a folder, in words, or null when there is, or when the disk doesn't say. */
export async function noRoomFor(
  bytes: number,
  folder: string,
  what: string,
  free: (folder: string) => Promise<number | null> = folderFreeBytes,
): Promise<string | null> {
  const need = Math.ceil(bytes * (1 + BACKUP_SPARE_ROOM));
  const there = await free(folder);
  if (there === null || there >= need) return null;
  return `There isn't room to ${what}: it needs about ${formatBytes(need)} and ${formatBytes(there)} is free on ShowSteward's own disk. Make some room, then try again.`;
}

class OpenFailed extends Error {
  constructor(
    readonly problem: OpenProblem,
    message: string = problems[problem],
  ) {
    super(message);
  }
}

/** Reads the manifest's text, refusing what isn't a backup and a newer format. */
export function parseManifest(text: string): BackupManifest {
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    throw new OpenFailed("damaged");
  }
  if (typeof m !== "object" || m === null) throw new OpenFailed("not-backup");
  const r = m as Record<string, unknown>;
  if (r.format !== BACKUP_FORMAT) throw new OpenFailed("not-backup");
  const version = r.formatVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) throw new OpenFailed("damaged");
  if (version > BACKUP_FORMAT_VERSION) {
    const by = typeof r.appVersion === "string" && /^[0-9A-Za-z.+-]{1,40}$/.test(r.appVersion) ? r.appVersion : null;
    throw new OpenFailed("too-new", by ? `Update ShowSteward first: this backup was made by ${by}.` : problems["too-new"]);
  }
  const text64 = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
  const counts = r.counts;
  if (
    !text64(r.id, 64) ||
    r.id.length === 0 ||
    !text64(r.installId, 64) ||
    !text64(r.appVersion, 40) ||
    !text64(r.madeAt, 40) ||
    Number.isNaN(Date.parse(r.madeAt)) ||
    !text64(r.channel, 60) ||
    typeof counts !== "object" ||
    counts === null ||
    Array.isArray(counts) ||
    Object.values(counts).some((v) => typeof v !== "number" || !Number.isFinite(v) || v < 0)
  )
    throw new OpenFailed("damaged");
  return {
    format: BACKUP_FORMAT,
    formatVersion: 1,
    id: r.id,
    installId: r.installId,
    appVersion: r.appVersion,
    madeAt: r.madeAt,
    channel: r.channel,
    counts: { ...(counts as Record<string, number>) },
  };
}

async function readHead(file: string, bytes: number): Promise<{ head: Buffer; size: number }> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(Math.min(bytes, size));
    await handle.read(head, 0, head.length, 0);
    return { head, size };
  } finally {
    await handle.close();
  }
}

/** A quick look: locked or not, and its size, from its header (and, unlocked, its directory and manifest). Nothing is unsealed. */
export async function peekBackup(file: string): Promise<{ locked: boolean; bytes: number } | { problem: "not-backup" | "damaged" | "missing" }> {
  let head: Buffer;
  let size: number;
  try {
    ({ head, size } = await readHead(file, SEAL_HEADER_BYTES));
  } catch (err) {
    return { problem: errCode(err) === "ENOENT" || errCode(err) === "ENOTDIR" ? "missing" : "damaged" };
  }
  if (isLockedHead(head)) {
    try {
      readSealHeader(head);
    } catch (err) {
      // A newer lock is still a locked backup: opening it says to update.
      if (err instanceof SealError && err.problem === "too-new") return { locked: true, bytes: size };
      return { problem: "damaged" };
    }
    return { locked: true, bytes: size };
  }
  if (!looksLikeZip(head)) return { problem: "not-backup" };
  let reader: ZipReader | null = null;
  try {
    reader = await openZipFile(file, zipLimits());
    const entry = reader.entries.get(MANIFEST);
    if (!entry || entry.size > MANIFEST_MAX_BYTES) return { problem: "not-backup" };
    parseManifest((await reader.read(MANIFEST)).toString("utf8"));
    return { locked: false, bytes: size };
  } catch (err) {
    if (err instanceof OpenFailed && err.problem === "not-backup") return { problem: "not-backup" };
    if (err instanceof OpenFailed && err.problem === "too-new") return { locked: false, bytes: size };
    return { problem: "damaged" };
  } finally {
    await reader?.close();
  }
}

/**
 * Opens a backup, checking the whole file before it returns (every entry's CRC-32; every sealed
 * piece). A locked file is unsealed into `tempDir` first, and that copy is removed on close or on
 * any problem. Never throws for a problem with the file: it returns which one, in plain words.
 */
export async function openBackup(
  file: string,
  o: { password: string | null; tempDir: string; maxFileBytes?: number; freeBytes?: (folder: string) => Promise<number | null> },
): Promise<OpenedBackup | { problem: OpenProblem; message: string }> {
  let plainCopy: string | null = null;
  let reader: ZipReader | null = null;
  const removeCopy = async (): Promise<void> => {
    if (plainCopy) await rm(plainCopy, { force: true }).catch(() => undefined);
    plainCopy = null;
  };
  try {
    let head: Buffer;
    let size: number;
    try {
      ({ head, size } = await readHead(file, SEAL_HEADER_BYTES));
    } catch {
      return { problem: "damaged", message: "That backup can't be read. It may have been moved or removed." };
    }
    if (o.maxFileBytes !== undefined && size > o.maxFileBytes) return { problem: "damaged", message: "This backup is too large." };
    const locked = isLockedHead(head);
    if (locked) {
      readSealHeader(head);
      if (o.password === null) throw new OpenFailed("needs-password");
      await mkdir(o.tempDir, { recursive: true });
      const noRoom = await noRoomFor(size, o.tempDir, "open this backup", o.freeBytes);
      if (noRoom) throw new OpenFailed("no-room", noRoom);
      plainCopy = path.join(o.tempDir, `unsealed-${randomUUID()}.zip`);
      const out = await open(plainCopy, "wx");
      try {
        const sink = fileSink(out);
        await unsealFile(file, o.password, (c) => sink.write(c));
      } finally {
        await out.close();
      }
    } else if (!looksLikeZip(head)) {
      throw new OpenFailed("not-backup");
    }

    reader = await openZipFile(plainCopy ?? file, zipLimits(o.maxFileBytes));
    const manifestEntry = reader.entries.get(MANIFEST);
    if (!manifestEntry) throw new OpenFailed("not-backup");
    if (manifestEntry.size > MANIFEST_MAX_BYTES) throw new OpenFailed("damaged");
    const manifest = parseManifest((await reader.read(MANIFEST)).toString("utf8"));
    await reader.verifyAll();

    const open_ = reader;
    const entryOf = (name: string) => {
      const e = open_.entries.get(name);
      if (!e) throw new Error(`This backup has no ${name}.`);
      return e;
    };
    return {
      manifest,
      locked,
      entries: [...open_.entries.values()].map((e) => ({ name: e.name, bytes: e.size })),
      async readText(entry, maxBytes = 64 * 1024 * 1024) {
        if (entryOf(entry).size > maxBytes) throw new Error(`${entry} in this backup is too large.`);
        const chunks: Buffer[] = [];
        await open_.pipe(entry, (c) => void chunks.push(c));
        return Buffer.concat(chunks).toString("utf8");
      },
      async extractTo(entry, dest) {
        entryOf(entry);
        await mkdir(path.dirname(dest), { recursive: true });
        const out = await open(dest, "w");
        try {
          const sink = fileSink(out);
          await open_.pipe(entry, (c) => sink.write(c));
          await out.sync();
        } catch (err) {
          await out.close().catch(() => undefined);
          await rm(dest, { force: true });
          throw err;
        }
        await out.close();
      },
      async close() {
        await open_.close();
        await removeCopy();
      },
    };
  } catch (err) {
    await reader?.close().catch(() => undefined);
    await removeCopy();
    if (err instanceof OpenFailed) return { problem: err.problem, message: err.message };
    if (err instanceof SealError) {
      const problem = err.problem === "not-locked" ? "not-backup" : err.problem;
      return { problem, message: problems[problem] };
    }
    if (err instanceof ZipError) return { problem: "damaged", message: problems.damaged };
    return { problem: "damaged", message: "That backup can't be read." };
  }
}
