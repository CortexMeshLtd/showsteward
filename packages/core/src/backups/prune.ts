/**
 * Keep-N for scheduled backups (decision 67): removes only files this copy of ShowSteward made.
 *
 * A file is removed only when it is in the made list, the list says it was written to this folder, it
 * is still there under the same name, as an ordinary file, and its size and SHA-256 are still the ones
 * written down when it was made. Anything else in the folder is never touched: other files, a backup
 * another copy made, one a person renamed or changed, a .partial.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, unlink } from "node:fs/promises";
import path from "node:path";
import { BACKUP_EXTENSION, type BackupMade } from "@showsteward/protocol";

/** The same folder, however it was written (case and separators on Windows, a trailing slash). */
export function sameFolder(a: string, b: string): boolean {
  const norm = (p: string): string => {
    const r = path.resolve(p);
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

/** A plain file name of ours: no folder in it. */
const plainName = (name: string): boolean =>
  name.length > BACKUP_EXTENSION.length &&
  path.basename(name) === name &&
  !name.includes("/") &&
  !name.includes("\\") &&
  name.toLowerCase().endsWith(BACKUP_EXTENSION);

const newestFirst = (a: BackupMade, b: BackupMade): number => Date.parse(b.at) - Date.parse(a.at) || b.name.localeCompare(a.name);

/** The ones to remove: those made into `folder`, oldest first, beyond the newest `keep`. */
export function choosePrunes(made: BackupMade[], keep: number, folder: string): BackupMade[] {
  const here = made.filter((m) => sameFolder(m.folder, folder)).sort(newestFirst);
  return here.slice(Math.max(0, keep)).reverse();
}

export async function sha256File(p: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(p)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export interface PruneResult {
  removed: BackupMade[];
  /** The made list without those removed, in its order. */
  kept: BackupMade[];
  /** Ones it would have removed but didn't: "gone" (not there), "renamed" (the same file under another name), "changed". */
  refused: { made: BackupMade; why: "changed" | "gone" | "renamed" }[];
}

/** Removes the oldest of its own backups in `folder` beyond the newest `keep`, as choosePrunes says, after checking each. */
export async function pruneOwn(made: BackupMade[], keep: number, folder: string, o: { hashFile?(p: string): Promise<string> } = {}): Promise<PruneResult> {
  const hashFile = o.hashFile?.bind(o) ?? sha256File;
  const removed: BackupMade[] = [];
  const refused: PruneResult["refused"] = [];
  for (const m of choosePrunes(made, keep, folder)) {
    if (!plainName(m.name)) {
      refused.push({ made: m, why: "changed" });
      continue;
    }
    const file = path.join(folder, m.name);
    const info = await lstat(file).catch(() => null);
    if (!info) {
      refused.push({ made: m, why: (await renamedTo(folder, m, hashFile)) ? "renamed" : "gone" });
      continue;
    }
    if (!info.isFile() || info.size !== m.bytes || (await hashFile(file).catch(() => null)) !== m.sha256) {
      refused.push({ made: m, why: "changed" });
      continue;
    }
    try {
      await unlink(file);
      removed.push(m);
    } catch {
      refused.push({ made: m, why: "gone" });
    }
  }
  return { removed, kept: made.filter((m) => !removed.includes(m)), refused };
}

/** The same bytes under another name in the folder (read only; files of another size are not opened). */
async function renamedTo(folder: string, m: BackupMade, hashFile: (p: string) => Promise<string>): Promise<boolean> {
  const names = await readdir(folder).catch(() => [] as string[]);
  for (const name of names) {
    if (name === m.name) continue;
    const file = path.join(folder, name);
    const info = await lstat(file).catch(() => null);
    if (!info?.isFile() || info.size !== m.bytes) continue;
    if ((await hashFile(file).catch(() => null)) === m.sha256) return true;
  }
  return false;
}
