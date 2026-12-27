/**
 * Static file resolution: content types, the inside-the-root check, symlink check, and an open
 * file ready to stream. `resolveInside` and `contentTypeFor` are pure; `openFile` touches disk.
 */
import { createHash } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

/** Only these extensions are served. Anything else in a mounted folder is "not found". */
export const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".woff2": "font/woff2",
};

export function contentTypeFor(file: string): string | null {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? null;
}

function isInside(root: string, candidate: string): boolean {
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return candidate.startsWith(prefix);
}

/** The absolute path of `segments` under `root`, or null if it would land outside (or on) the root. */
export function resolveInside(root: string, segments: readonly string[]): string | null {
  const base = path.resolve(root);
  const full = path.resolve(base, ...segments);
  return isInside(base, full) ? full : null;
}

/** One file ready to send. */
export interface Representation {
  readonly size: number;
  /** Strong validator from size and modification time (or content hash for built-in files). */
  readonly etag: string;
  readonly lastModified: Date | null;
  readonly contentType: string;
  /** Bytes start..end inclusive. Call at most once; the file is closed when the stream ends. */
  stream(start: number, end: number): Readable;
  /** Closes the file when no body is sent (HEAD, 304, 416, errors). Safe to call twice. */
  release(): Promise<void>;
}

/**
 * Opens `segments` under `root` (index.html when `directory`). Null when the path leaves the root,
 * through `..` or a symlink or junction, is not a regular file, or has a type not in CONTENT_TYPES.
 */
export async function openFile(root: string, segments: readonly string[], directory: boolean): Promise<Representation | null> {
  const full = resolveInside(root, directory ? [...segments, "index.html"] : segments);
  if (!full) return null;
  const contentType = contentTypeFor(full);
  if (!contentType) return null;
  return openFileAt(root, full, contentType);
}

/**
 * Opens `full`, which must be inside `root` (checked again after links and junctions are
 * followed), and sends it as `contentType`. For files whose type is known from elsewhere (the
 * asset store's index), not from their name.
 */
export async function openFileAt(root: string, full: string, contentType: string): Promise<Representation | null> {
  if (!isInside(path.resolve(root), path.resolve(full))) return null;
  let real: string;
  let realRoot: string;
  try {
    [realRoot, real] = await Promise.all([realpath(root), realpath(full)]);
  } catch {
    return null; // missing file or root
  }
  if (!isInside(realRoot, real)) return null; // a link inside the root points outside it
  let handle;
  try {
    handle = await open(real, "r");
  } catch {
    return null;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) {
      await handle.close();
      return null;
    }
    let released = false;
    const fileHandle = handle;
    return {
      size: stat.size,
      etag: `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`,
      lastModified: stat.mtime,
      contentType,
      stream(start, end) {
        released = true;
        return fileHandle.createReadStream({ start, end, autoClose: true });
      },
      async release() {
        if (released) return;
        released = true;
        await fileHandle.close().catch(() => undefined);
      },
    };
  } catch {
    await handle.close().catch(() => undefined);
    return null;
  }
}

/** A built-in file held in memory (the check page). */
export interface VirtualFile {
  readonly body: Buffer;
  readonly contentType: string;
  readonly etag: string;
}

export function virtualFile(contentType: string, text: string): VirtualFile {
  const body = Buffer.from(text, "utf8");
  return { body, contentType, etag: `"v-${createHash("sha256").update(body).digest("hex").slice(0, 16)}"` };
}

export function representVirtual(file: VirtualFile): Representation {
  return {
    size: file.body.length,
    etag: file.etag,
    lastModified: null,
    contentType: file.contentType,
    stream: (start, end) => Readable.from([file.body.subarray(start, end + 1)]),
    release: () => Promise.resolve(),
  };
}
