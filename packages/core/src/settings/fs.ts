import { randomBytes } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, normalize } from "node:path";
import { wholeText, type DocumentText } from "./slices.js";

/**
 * The file operations settings needs. The real one does atomic writes; the in-memory one lets
 * unit tests run without a disk. Paths are built with node:path `join`.
 */
export interface SettingsFileSystem {
  /** The file's text, or null if it does not exist. Throws when it is there but can't be read: locked is not "missing". */
  readText(path: string): Promise<string | null>;
  /** Size in bytes, or null if it does not exist. */
  size(path: string): Promise<number | null>;
  /**
   * Replaces the file so that a reader (or a crash) sees either the old or the new content, never a mix. A long text goes a
   * piece at a time, with a turn for everything else in between. `mode` is the new file's permissions where the system has
   * them (0o600: this account only).
   */
  writeAtomic(path: string, text: DocumentText, mode?: number): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Deletes the file; a missing file is not an error. */
  remove(path: string): Promise<void>;
  /** File names (not paths) in the folder; [] if it does not exist. */
  list(dir: string): Promise<string[]>;
  ensureDir(dir: string): Promise<void>;
}

/** Suffix of in-progress atomic writes; strays are deleted at start-up. */
export const TEMP_SUFFIX = ".tmp";

const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_DELAYS_MS = [10, 20, 40, 80, 160, 320];

const codeOf = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | null)?.code;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Windows: antivirus, indexers and sync tools briefly lock files, so reads and renames fail with EPERM/EBUSY. */
async function withRetry<T>(op: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await op();
    } catch (e) {
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !RETRY_CODES.has(codeOf(e) ?? "")) throw e;
      await sleep(delay);
    }
  }
}

/** The most of a text made into bytes at once. */
const WRITE_CHARS = 512 * 1024;

/** The text in pieces of at most `most`, never cut inside a character. */
export function* inPieces(text: DocumentText, most = WRITE_CHARS): Generator<string> {
  for (const part of typeof text === "string" ? [text] : text) {
    let from = 0;
    while (from < part.length) {
      let to = Math.min(part.length, from + most);
      const last = part.charCodeAt(to - 1);
      if (to < part.length && last >= 0xd800 && last <= 0xdbff) to--;
      yield part.slice(from, to);
      from = to;
    }
  }
}

export function createNodeFileSystem(): SettingsFileSystem {
  return {
    async readText(path) {
      try {
        return await withRetry(() => readFile(path, "utf8"));
      } catch (e) {
        if (codeOf(e) === "ENOENT") return null;
        throw e;
      }
    },
    async size(path) {
      try {
        return (await withRetry(() => stat(path))).size;
      } catch (e) {
        if (codeOf(e) === "ENOENT") return null;
        throw e;
      }
    },
    async writeAtomic(path, text, mode) {
      // Temp file in the same folder (rename is only atomic within a volume), flushed before the rename.
      const temp = `${path}.${process.pid}-${randomBytes(4).toString("hex")}${TEMP_SUFFIX}`;
      try {
        const handle = await open(temp, "w", mode);
        try {
          // Each goes on from where the last ended.
          for (const piece of inPieces(text)) await handle.writeFile(piece, "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        // On Windows libuv renames with MoveFileEx(MOVEFILE_REPLACE_EXISTING).
        await withRetry(() => rename(temp, path));
      } catch (e) {
        await rm(temp, { force: true }).catch(() => undefined);
        throw e;
      }
      if (process.platform !== "win32") {
        // Persist the rename itself. Windows cannot open a folder for flushing; NTFS journals the rename.
        try {
          const folder = await open(dirname(path), "r");
          try {
            await folder.sync();
          } finally {
            await folder.close();
          }
        } catch {
          // Best effort.
        }
      }
    },
    async rename(from, to) {
      await withRetry(() => rename(from, to));
    },
    async remove(path) {
      await withRetry(() => rm(path, { force: true }));
    },
    async list(dir) {
      try {
        return await withRetry(() => readdir(dir));
      } catch (e) {
        if (codeOf(e) === "ENOENT") return [];
        throw e;
      }
    },
    async ensureDir(dir) {
      await mkdir(dir, { recursive: true });
    },
  };
}

/** An in-memory SettingsFileSystem for unit tests. `files` is exposed so tests can corrupt or inspect it. */
export interface MemoryFileSystem extends SettingsFileSystem {
  readonly files: Map<string, string>;
}

export function createMemoryFileSystem(initial: Record<string, string> = {}): MemoryFileSystem {
  const files = new Map<string, string>(Object.entries(initial).map(([p, t]) => [normalize(p), t]));
  const enoent = (path: string): Error => Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" });
  return {
    files,
    readText: (path) => Promise.resolve(files.get(normalize(path)) ?? null),
    size: (path) => {
      const text = files.get(normalize(path));
      return Promise.resolve(text === undefined ? null : Buffer.byteLength(text));
    },
    writeAtomic: (path, text) => {
      files.set(normalize(path), wholeText(text));
      return Promise.resolve();
    },
    rename: (from, to) => {
      const text = files.get(normalize(from));
      if (text === undefined) return Promise.reject(enoent(from));
      files.delete(normalize(from));
      files.set(normalize(to), text);
      return Promise.resolve();
    },
    remove: (path) => {
      files.delete(normalize(path));
      return Promise.resolve();
    },
    list: (dir) => {
      const d = normalize(dir);
      return Promise.resolve([...files.keys()].filter((p) => dirname(p) === d).map((p) => basename(p)));
    },
    ensureDir: () => Promise.resolve(),
  };
}
