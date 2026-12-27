import { appendFile, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Where log lines go. The real one is a rotating set of files; unit tests pass an in-memory fake.
 * Methods may reject; the diagnostics module catches every failure and degrades to memory only.
 */
export interface LogStorage {
  /** Folder shown to the user, or null when there is none. */
  readonly location: string | null;
  /** Append whole JSON lines (no trailing newline), oldest first. */
  append(lines: readonly string[]): Promise<void>;
  /** Every stored line, oldest first, across rotated files. */
  readLines(): Promise<string[]>;
  /** Write a support bundle; return the full path written. */
  writeBundle(fileName: string, content: string, filePath?: string): Promise<string>;
}

export interface FileLogStorageOptions {
  dir: string;
  /** Rotate when the current file would pass this size. Default 1 MiB. */
  maxFileBytes?: number;
  /** Files kept, the current one included. Default 5, so the total is capped at 5 MiB. */
  maxFiles?: number;
  /** File name stem. Default "showsteward": showsteward.log, showsteward.1.log, ... */
  baseName?: string;
}

/**
 * The window process's own log (apps/desktop/src/window/faults.ts): errors nobody caught there, in the same folder
 * as the Core's, at most two files of 512 KB. The window process writes it; the Core reads it for support bundles.
 */
export const WINDOW_LOG_FILES = { baseName: "window", maxFileBytes: 512 * 1024, maxFiles: 2 } as const;

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException | null)?.code === "ENOENT";

/**
 * Size-based rotation: `showsteward.log` is current; on rotation it becomes `.1.log`, `.1` becomes
 * `.2`, and the oldest is deleted. Each file stays under maxFileBytes (an entry is capped well
 * below it), so the folder never holds more than maxFiles * maxFileBytes. Calls are serialised.
 */
export function createFileLogStorage(options: FileLogStorageOptions): LogStorage {
  const dir = options.dir;
  const maxFileBytes = Math.max(256, options.maxFileBytes ?? 1024 * 1024);
  const maxFiles = Math.max(1, options.maxFiles ?? 5);
  const base = options.baseName ?? "showsteward";
  const fileAt = (n: number): string => path.join(dir, n === 0 ? `${base}.log` : `${base}.${n}.log`);

  let size: number | null = null; // current file size, read once
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  async function open(): Promise<number> {
    if (size !== null) return size;
    await mkdir(dir, { recursive: true });
    // Remove files beyond the cap (left by an older, larger setting).
    const pattern = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.(\\d+)\\.log$`);
    for (const name of await readdir(dir)) {
      const n = Number(pattern.exec(name)?.[1] ?? 0);
      if (n >= maxFiles) await unlink(path.join(dir, name)).catch(() => undefined);
    }
    try {
      size = (await stat(fileAt(0))).size;
    } catch (err) {
      if (!isMissing(err)) throw err;
      size = 0;
    }
    return size;
  }

  async function rotate(): Promise<void> {
    if (maxFiles === 1) {
      await unlink(fileAt(0)).catch((err: unknown) => {
        if (!isMissing(err)) throw err;
      });
    } else {
      await unlink(fileAt(maxFiles - 1)).catch((err: unknown) => {
        if (!isMissing(err)) throw err;
      });
      for (let n = maxFiles - 2; n >= 0; n--) {
        await rename(fileAt(n), fileAt(n + 1)).catch((err: unknown) => {
          if (!isMissing(err)) throw err;
        });
      }
    }
    size = 0;
  }

  return {
    location: dir,
    append: (lines) =>
      serial(async () => {
        try {
          let current = await open();
          let chunk = "";
          let chunkBytes = 0;
          for (const line of lines) {
            const text = `${line}\n`;
            const bytes = Buffer.byteLength(text);
            if (current + chunkBytes + bytes > maxFileBytes && current + chunkBytes > 0) {
              if (chunk) await appendFile(fileAt(0), chunk, "utf8");
              chunk = "";
              chunkBytes = 0;
              await rotate();
              current = 0;
            }
            chunk += text;
            chunkBytes += bytes;
          }
          if (chunk) await appendFile(fileAt(0), chunk, "utf8");
          size = current + chunkBytes;
        } catch (err) {
          size = null; // re-read the real size on the next attempt
          throw err;
        }
      }),
    readLines: () =>
      serial(async () => {
        const lines: string[] = [];
        for (let n = maxFiles - 1; n >= 0; n--) {
          try {
            lines.push(...(await readFile(fileAt(n), "utf8")).split("\n").filter((l) => l.length > 0));
          } catch (err) {
            if (!isMissing(err)) throw err;
          }
        }
        return lines;
      }),
    writeBundle: (fileName, content, filePath) =>
      serial(async () => {
        const target = filePath ?? path.join(dir, fileName);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, content, "utf8");
        return target;
      }),
  };
}
