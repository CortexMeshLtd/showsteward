/**
 * Reading files out of an Electron app archive (app.asar), read only. Intermission V1 installs its
 * pages and its command videos inside one (decision record 59), and FFmpeg can't read inside it, so
 * a video is copied out to a file of its own first.
 *
 * The layout (electron/asar): bytes 0 to 3 hold 4, the size of the next field; bytes 4 to 7 the
 * header's size H. The header at 8 is a Chromium pickle: its payload size (4 bytes), the length of
 * a JSON string (4 bytes), then the JSON, which lists every folder and file:
 * `{ "files": { "public": { "files": { "a.webm": { "size": 10, "offset": "0" } } } } }`. A file's
 * bytes start at 8 + H + its offset (a string, as it may be larger than a 32-bit number). A file
 * marked `unpacked` sits in the folder `app.asar.unpacked` beside the archive instead.
 *
 * The Core runs inside Electron's own Node (ELECTRON_RUN_AS_NODE), whose `fs` treats an archive as a
 * folder; Electron's `original-fs` reads it as the file it is. Plain Node's `fs` does that already.
 */
import type * as Fs from "node:fs";
import * as nodeFs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/** Largest header read: a big app's list of files is a few megabytes. */
const MAX_HEADER_BYTES = 64 * 1024 * 1024;

export interface AsarEntry {
  /** Inside the archive, with "/": "public/media/commands/cmd_party.webm". */
  path: string;
  size: number;
  /** From the start of the archive's file data; -1 for an unpacked file. */
  offset: number;
  unpacked: boolean;
}

export interface AsarIndex {
  file: string;
  /** Where the file data starts. */
  dataStart: number;
  entries: Map<string, AsarEntry>;
}

let fsUsed: typeof Fs | null = null;
/** The file system that reads an archive as a file: Electron's original-fs inside Electron, Node's own outside it. */
function plainFs(): typeof Fs {
  if (fsUsed) return fsUsed;
  fsUsed = nodeFs;
  if (process.versions.electron !== undefined) {
    try {
      fsUsed = createRequire(import.meta.url)("original-fs") as typeof Fs;
    } catch {
      // Node's own, which Electron may have told to leave archives alone (process.noAsar).
    }
  }
  return fsUsed;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

async function readAt(handle: Fs.promises.FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const { bytesRead } = await handle.read(buffer, done, length - done, position + done);
    if (bytesRead === 0) throw new Error("the archive ends early");
    done += bytesRead;
  }
  return buffer;
}

/** Every file in the archive. Throws with a plain reason when it isn't one. */
export async function readAsarIndex(file: string): Promise<AsarIndex> {
  const handle = await plainFs().promises.open(file, "r");
  try {
    const sizes = await readAt(handle, 0, 8);
    if (sizes.readUInt32LE(0) !== 4) throw new Error("it is not an app archive");
    const headerSize = sizes.readUInt32LE(4);
    if (headerSize < 8 || headerSize > MAX_HEADER_BYTES) throw new Error("its list of files is damaged");
    const header = await readAt(handle, 8, headerSize);
    const length = header.readUInt32LE(4);
    if (length > headerSize - 8) throw new Error("its list of files is damaged");
    let root: unknown;
    try {
      root = JSON.parse(header.subarray(8, 8 + length).toString("utf8"));
    } catch {
      throw new Error("its list of files is damaged");
    }
    const entries = new Map<string, AsarEntry>();
    const walk = (node: unknown, at: string, depth: number): void => {
      if (!isObj(node) || !isObj(node.files) || depth > 64) return;
      for (const [name, child] of Object.entries(node.files)) {
        if (!isObj(child) || name === "" || name === "." || name === ".." || name.includes("/") || name.includes("\\")) continue;
        const where = at ? `${at}/${name}` : name;
        if (isObj(child.files)) walk(child, where, depth + 1);
        else if (typeof child.size === "number" && Number.isSafeInteger(child.size) && child.size >= 0) {
          const unpacked = child.unpacked === true;
          const offset = unpacked ? -1 : Number(child.offset);
          if (!unpacked && (!Number.isSafeInteger(offset) || offset < 0)) continue;
          entries.set(where, { path: where, size: child.size, offset, unpacked });
        }
      }
    };
    walk(root, "", 0);
    return { file, dataStart: 8 + headerSize, entries };
  } finally {
    await handle.close();
  }
}

/** Copies one file out of the archive to `dest`. */
export async function copyAsarFile(index: AsarIndex, entry: AsarEntry, dest: string): Promise<void> {
  const fs = plainFs();
  if (entry.unpacked) {
    await fs.promises.copyFile(path.join(`${index.file}.unpacked`, ...entry.path.split("/")), dest);
    return;
  }
  const handle = await fs.promises.open(index.file, "r");
  try {
    const out = await fs.promises.open(dest, "w");
    try {
      const chunk = 1024 * 1024;
      for (let done = 0; done < entry.size; done += chunk) {
        const bytes = await readAt(handle, index.dataStart + entry.offset + done, Math.min(chunk, entry.size - done));
        await out.write(bytes);
      }
    } finally {
      await out.close();
    }
  } finally {
    await handle.close();
  }
}

/** Whether a path is a file, read with the file system that sees an archive as a file. */
export async function isPlainFile(file: string): Promise<{ size: number } | null> {
  try {
    const info = await plainFs().promises.stat(file);
    return info.isFile() ? { size: info.size } : null;
  } catch {
    return null;
  }
}
