/**
 * Lists every music file in a folder and the folders inside it. It only looks: no file is opened.
 *
 * What could not be read is named, so that a folder someone else has locked is not taken for one whose
 * files have gone. A link to a folder is followed once, and never into the folder being read or one
 * that holds it, so links that go round in a circle end. A song that is itself a link is left out: the overlay
 * server plays only a file that is really in the folder it is listed in (overlay-server/files.ts), so it would be in the
 * library and never play (REL-25).
 */
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { MUSIC_LIMITS } from "@showsteward/protocol";
import { NOT_PLAYABLE, PLAYABLE } from "./read-tags.js";
import { isInside } from "./rules.js";

export interface FoundFile {
  size: number;
  mtime: number;
  ino: string | null;
  /** When it got here: its creation time where the disk keeps one. */
  created: number;
  /** The last time anything about it changed. */
  touched: number;
}

export interface Walked {
  /** By path inside the folder, with "/" between the parts. */
  files: Map<string, FoundFile>;
  /** Every folder that was read; "" is the top. */
  folders: Set<string>;
  /** A picture beside the music, by folder: the file's name. */
  covers: Map<string, string>;
  /** Folders and files that are there but could not be read. */
  unread: string[];
}

const COVER = /^(cover|folder|front)\.(jpe?g|png|webp)$/i;
const COVER_ORDER = ["cover", "folder", "front"];
/** Folders a system or a network drive keeps for itself. Names that start with "." are left out too. */
const NOT_MUSIC = new Set(["$recycle.bin", "system volume information", "@eadir", "#recycle", "lost+found"]);
const DEPTH = 40;
/** Files looked at together. Few, so that a slow network folder never uses all the threads Node reads files with. */
const TOGETHER = 2;

export const isMusicFile = (name: string): boolean => {
  const ext = path.extname(name).toLowerCase();
  return PLAYABLE.has(ext) || ext in NOT_PLAYABLE;
};

const codeOf = (err: unknown): string => String((err as NodeJS.ErrnoException | null)?.code ?? "");
const isGone = (err: unknown): boolean => ["ENOENT", "ENOTDIR"].includes(codeOf(err));
/** A name with half a character in it can't be written down and found again. */
const usable = (name: string): boolean => !/[\p{Cs}\ufffd]/u.test(name);

/** Throws when the folder itself can't be read. Returns null when `stopped` says to stop. */
export async function walk(root: string, options: { stopped: () => boolean; platform?: NodeJS.Platform }): Promise<Walked | null> {
  const platform = options.platform ?? process.platform;
  const walked: Walked = { files: new Map(), folders: new Set(), covers: new Map(), unread: [] };
  const followed = [await realpath(root)];
  const waiting: { at: string; depth: number }[] = [{ at: "", depth: 0 }];

  const look = async (at: string, full: string): Promise<void> => {
    try {
      const found = await stat(full, { bigint: true });
      if (!found.isFile()) return;
      const [mtime, born, changed] = [Number(found.mtimeMs), Number(found.birthtimeMs), Number(found.ctimeMs)];
      walked.files.set(at, {
        size: Number(found.size),
        mtime,
        ino: found.ino > 0n ? String(found.ino) : null,
        created: born > 0 ? born : mtime,
        touched: Math.max(mtime, born, changed),
      });
    } catch (err) {
      if (!isGone(err)) walked.unread.push(at);
    }
  };

  for (let next = waiting.pop(); next; next = waiting.pop()) {
    if (options.stopped()) return null;
    const { at, depth } = next;
    const full = at === "" ? root : path.join(root, ...at.split("/"));
    let entries;
    try {
      entries = await readdir(full, { withFileTypes: true });
    } catch (err) {
      if (at === "") throw err;
      if (!isGone(err)) walked.unread.push(at);
      continue;
    }
    walked.folders.add(at);
    const files: string[] = [];
    let cover: string | null = null;
    for (const entry of entries) {
      const { name } = entry;
      if (name.startsWith(".") || !usable(name) || NOT_MUSIC.has(name.toLowerCase())) continue;
      const inside = at === "" ? name : `${at}/${name}`;
      if (inside.length > MUSIC_LIMITS.path) continue;
      let folder = entry.isDirectory();
      // A link (a Windows junction too), or a disk that does not say what its entries are.
      if (entry.isSymbolicLink() || (!folder && !entry.isFile())) {
        try {
          const target = await stat(path.join(full, name));
          folder = target.isDirectory();
          if (!folder && !target.isFile()) continue;
          if (entry.isSymbolicLink()) {
            const real = await realpath(path.join(full, name));
            if (followed.some((seen) => isInside(seen, real, platform) || (folder && isInside(real, seen, platform)))) continue;
            if (folder) followed.push(real);
            // Every link to a file still here leads out of the folder. A cover may: it is read by the library, never served from there.
            else if (isMusicFile(name)) continue;
          }
        } catch {
          continue; // it leads nowhere
        }
      }
      if (folder) {
        if (depth < DEPTH) waiting.push({ at: inside, depth: depth + 1 });
      } else if (isMusicFile(name)) files.push(name);
      else if (COVER.test(name) && (cover === null || rank(name) < rank(cover))) cover = name;
    }
    if (cover !== null && files.length > 0) walked.covers.set(at, cover);
    let nextFile = 0;
    const lane = async (): Promise<void> => {
      while (nextFile < files.length && !options.stopped()) {
        const name = files[nextFile++] ?? "";
        await look(at === "" ? name : `${at}/${name}`, path.join(full, name));
      }
    };
    await Promise.all(Array.from({ length: TOGETHER }, lane));
  }
  return options.stopped() ? null : walked;
}

const rank = (cover: string): number => COVER_ORDER.indexOf(path.parse(cover).name.toLowerCase());
