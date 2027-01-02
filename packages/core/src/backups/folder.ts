/**
 * Where a scheduled backup folder is (decision 67, S-02 and S-60), and where a new PC looks for
 * backups (W-28). ShowSteward never talks to a cloud service: a folder is "cloud" only because it is
 * inside the folder that service's own app keeps (OneDrive from its environment variables, Dropbox
 * from its info.json, Google Drive for desktop by its "My Drive" folder).
 *
 * Nothing here opens a backup: findNewest reads file names and sizes only.
 */
import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import { readdir, readFile, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { BACKUP_EXTENSION, type BackupFolderNote } from "@showsteward/protocol";
import { createDriveLookup, type DriveLookup } from "./drive.js";
import { parseBackupFileName } from "./format.js";

export const BACKUP_FOLDER_NAME = "ShowSteward backups";

/** Where the Core may look for the streamer's folders: their environment (OneDrive, APPDATA) and home folder, and whether system drives (G:\My Drive) too. */
export interface BackupPlaces {
  env: NodeJS.ProcessEnv;
  home: string;
  systemDrives: boolean;
  /** How a drive's kind is found (tests); the system's own by default. */
  drive?: DriveLookup;
}

const within = (outer: string, inner: string): boolean => {
  const rel = path.relative(path.resolve(outer), path.resolve(inner));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
};

/**
 * Where W-28 looks for backups and S-60 tells a cloud folder, from the environment: this PC's own folders, or
 * none at all in a test run, so a test never reads the owner's Documents, OneDrive, Dropbox or Google Drive.
 * SHOWSTEWARD_BACKUP_HOME (tests) gives a home folder of its own instead, taken only in the temporary folder with a
 * data folder there and secrets in memory, as the other test hooks are; it is never taken by an installed copy.
 * Null: look nowhere.
 */
export function backupPlacesFrom(
  env: NodeJS.ProcessEnv,
  o: { home: string; temporary: string } = { home: os.homedir(), temporary: os.tmpdir() },
): BackupPlaces | null {
  const asked = env.SHOWSTEWARD_BACKUP_HOME;
  const throwaway = !!env.SHOWSTEWARD_DATA_DIR && within(o.temporary, env.SHOWSTEWARD_DATA_DIR);
  const inMemory = env.SHOWSTEWARD_SECRET_STORE === "memory";
  if (asked) return throwaway && inMemory && path.isAbsolute(asked) && within(o.temporary, asked) ? { env: {}, home: asked, systemDrives: false } : null;
  if (throwaway || inMemory || env.VITEST || env.PLAYWRIGHT_TEST || env.TEST_WORKER_INDEX) return null;
  return { env, home: o.home, systemDrives: true };
}

/** Free room on the folder's drive in bytes, or null when it can't be read. */
export async function freeBytes(folder: string): Promise<number | null> {
  try {
    const s = await statfs(folder);
    const free = Number(s.bavail) * Number(s.bsize);
    return Number.isFinite(free) && free >= 0 ? Math.floor(free) : null;
  } catch {
    return null;
  }
}

/** \\server\share\... (or //server/share/...): a network share, by its shape. */
export const isNetworkPath = (folder: string): boolean => /^(\\\\|\/\/)[^\\/]/.test(folder);

const win = (): boolean => process.platform === "win32";
const norm = (p: string): string => {
  const r = path.resolve(p);
  return win() ? r.toLowerCase() : r;
};
/** `inner` is `outer` or inside it. */
function inside(inner: string, outer: string): boolean {
  const a = norm(inner);
  const b = norm(outer).replace(/[\\/]+$/, "");
  return a === b || a.startsWith(b + path.sep);
}

/** Dropbox's folders, from the info.json its app writes (personal and business). */
function dropboxFolders(text: string): string[] {
  try {
    const info = JSON.parse(text) as Record<string, { path?: unknown } | undefined>;
    return Object.values(info)
      .map((v) => v?.path)
      .filter((p): p is string => typeof p === "string" && p.length > 0);
  } catch {
    return [];
  }
}

function dropboxInfoFiles(env: NodeJS.ProcessEnv, home: string): string[] {
  return [env.APPDATA, env.LOCALAPPDATA]
    .filter((d): d is string => !!d)
    .map((d) => path.join(d, "Dropbox", "info.json"))
    .concat(path.join(home, ".dropbox", "info.json"));
}

const oneDrives = (env: NodeJS.ProcessEnv): string[] => [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter((d): d is string => !!d);

/** Google Drive for desktop keeps "My Drive" (and "Shared drives") on its own drive letter, or under CloudStorage on a Mac. */
function googleDriveIn(folder: string): boolean {
  const parts = path.resolve(folder).split(/[\\/]+/);
  return parts.some((p) => p === "My Drive" || p === "Shared drives" || p === "Google Drive" || /^GoogleDrive-/.test(p));
}

/** The cloud service whose own folder holds `folder`, or null. */
async function cloudService(folder: string, env: NodeJS.ProcessEnv, home: string): Promise<string | null> {
  if (oneDrives(env).some((d) => inside(folder, d))) return "OneDrive";
  for (const info of dropboxInfoFiles(env, home)) {
    const text = await readFile(info, "utf8").catch(() => null);
    if (text && dropboxFolders(text).some((d) => inside(folder, d))) return "Dropbox";
  }
  if (googleDriveIn(folder)) return "Google Drive";
  // A Mac keeps each cloud app's folder under ~/Library/CloudStorage.
  const parts = path.resolve(folder).split(/[\\/]+/);
  const at = parts.indexOf("CloudStorage");
  const service = at >= 0 ? parts[at + 1] : undefined;
  if (service?.startsWith("OneDrive")) return "OneDrive";
  if (service?.startsWith("Dropbox")) return "Dropbox";
  return null;
}

/** Asks the system what kind of drive each folder is on, keeping each answer a while (drive.ts). Made when first needed. */
let systemDrives: DriveLookup | null = null;

/**
 * What kind of place a backup folder is: missing, network (\\server\share, or a mapped network drive), cloud (with its
 * service), same-disk (the same drive as ShowSteward's own data, so a dead disk loses both), removable, local, or
 * unknown when the system couldn't say what kind of drive it is (never taken for local). Free room comes from the drive.
 * `drive`: how a drive's kind is found (tests); the system's own by default.
 */
export async function folderNote(
  folder: string,
  o: { dataRoot: string; env: NodeJS.ProcessEnv; home: string; drive?: DriveLookup },
): Promise<BackupFolderNote> {
  const info = await stat(folder).catch(() => null);
  if (!info?.isDirectory()) return { kind: "missing", service: null, freeBytes: null };
  const free = await freeBytes(folder);
  if (isNetworkPath(folder)) return { kind: "network", service: null, freeBytes: free };
  const service = await cloudService(folder, o.env, o.home);
  if (service) return { kind: "cloud", service, freeBytes: free };
  const data = await stat(o.dataRoot).catch(() => null);
  const sameDisk = data ? data.dev === info.dev : norm(path.parse(path.resolve(folder)).root) === norm(path.parse(path.resolve(o.dataRoot)).root);
  if (sameDisk) return { kind: "same-disk", service: null, freeBytes: free };
  const drive = o.drive ?? (systemDrives ??= createDriveLookup());
  return { kind: await drive(folder), service: null, freeBytes: free };
}

/**
 * Where a new PC looks for backups without being asked: "ShowSteward backups" in Documents, and in
 * the OneDrive, Dropbox and Google Drive folders (and their Documents). Every place is a guess; none
 * is made. No duplicates.
 */
export function usualPlaces(o: { env: NodeJS.ProcessEnv; home: string; systemDrives?: boolean }): string[] {
  const roots: string[] = [o.home, path.join(o.home, "Documents")];
  for (const d of oneDrives(o.env)) roots.push(d, path.join(d, "Documents"));
  for (const info of dropboxInfoFiles(o.env, o.home)) {
    try {
      roots.push(...dropboxFolders(readFileSync(info, "utf8")));
    } catch {
      // No Dropbox there.
    }
  }
  roots.push(path.join(o.home, "Dropbox"));
  // Google Drive for desktop: its own drive letter on Windows (G: unless chosen otherwise), CloudStorage on a Mac.
  if (process.platform === "win32" && o.systemDrives !== false) roots.push("G:\\My Drive");
  roots.push(path.join(o.home, "Google Drive"), path.join(o.home, "Google Drive", "My Drive"));
  try {
    const cloud = path.join(o.home, "Library", "CloudStorage");
    for (const name of readdirSync(cloud)) {
      if (/^GoogleDrive-/.test(name)) roots.push(path.join(cloud, name, "My Drive"));
      if (/^(OneDrive|Dropbox)/.test(name)) roots.push(path.join(cloud, name));
    }
  } catch {
    // Not a Mac, or no cloud folders.
  }
  const seen = new Set<string>();
  const places: string[] = [];
  for (const root of roots) {
    const place = path.join(root, BACKUP_FOLDER_NAME);
    const key = norm(place);
    if (seen.has(key)) continue;
    seen.add(key);
    places.push(place);
  }
  return places;
}

/** The newest backup file in these folders, by the time in its name (or when it was last changed), from names and sizes only. */
export async function findNewest(places: string[]): Promise<{ path: string; name: string; at: string; bytes: number } | null> {
  let best: { path: string; name: string; at: string; bytes: number; t: number } | null = null;
  for (const place of places) {
    const entries = await readdir(place, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(BACKUP_EXTENSION)) continue;
      const file = path.join(place, entry.name);
      const info = await stat(file).catch(() => null);
      if (!info) continue;
      const t = parseBackupFileName(entry.name)?.at.getTime() ?? info.mtimeMs;
      if (!best || t > best.t) best = { path: file, name: entry.name, at: new Date(t).toISOString(), bytes: info.size, t };
    }
  }
  return best && { path: best.path, name: best.name, at: best.at, bytes: best.bytes };
}
