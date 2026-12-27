/**
 * What kind of drive a backup folder is on (S-60): a removable drive, a network drive (a mapped drive letter, or a
 * network volume on a Mac), or a local one. No native module: on Windows the drive letter's type comes from
 * PowerShell's Get-CimInstance Win32_LogicalDisk (DriveType 2 removable, 3 local, 4 network); on a Mac and Linux from
 * `mount`'s list. Each is run with execFile, no shell, and a time limit. "Could not tell" stays "could not tell"
 * (lesson 79): it is never taken for a local drive. A \\server\share path is known by its shape (folder.ts) and never
 * asks. Answers are kept for each drive letter (on a Mac and Linux, each folder) for a while, so a refresh doesn't start
 * PowerShell each time.
 */
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { windowsProgram } from "../windows-programs/index.js";

export type DriveKind = "local" | "removable" | "network" | "unknown";
export type DriveLookup = (folder: string) => Promise<DriveKind>;

/** How long a drive's answer is kept. A drive letter can be given to another drive, so not for ever. */
export const DRIVE_KEPT_MS = 10 * 60_000;
/** The longest PowerShell or `mount` may take. */
export const DRIVE_TIMEOUT_MS = 8_000;

/** Win32_LogicalDisk's DriveType, as PowerShell prints it. 5 (a CD or DVD) counts as removable; anything else is not known. */
export function driveTypeKind(stdout: string): DriveKind {
  switch (stdout.trim()) {
    case "2":
    case "5":
      return "removable";
    case "3":
      return "local";
    case "4":
      return "network";
    default:
      return "unknown";
  }
}

/** Network file systems as `mount` names them on a Mac and on Linux. */
const NETWORK_FS = /^(smbfs|afpfs|nfs|nfs4|webdav|cifs|smb3|fuse\.sshfs|ftp)$/i;

/** One line of `mount`'s list: "X on /mount/point (type, …)" on a Mac, "X on /mount/point type fstype (…)" on Linux. */
function parseMountLine(line: string): { point: string; type: string } | null {
  const linux = / on (.+) type (\S+) \(/.exec(line);
  if (linux) return { point: linux[1]!, type: linux[2]! };
  const mac = / on (.+) \(([^,)]+)/.exec(line);
  if (mac) return { point: mac[1]!, type: mac[2]!.trim() };
  return null;
}

/**
 * The kind of drive `folder` (a real path, links followed) is on, from `mount`'s list: the mount point that holds it
 * most closely. A network file system is a network drive; a volume under /Volumes (a Mac's other disks; the boot
 * volume is "/") or /media and /run/media (Linux) is removable; anything else is local. "unknown" when no line holds it.
 */
export function mountKind(mountList: string, folder: string): DriveKind {
  let best: { point: string; type: string } | null = null;
  for (const line of mountList.split(/\r?\n/)) {
    const m = parseMountLine(line);
    if (!m) continue;
    const point = m.point.replace(/\/+$/, "") || "/";
    const holds = point === "/" || folder === point || folder.startsWith(`${point}/`);
    if (holds && (!best || point.length > best.point.length)) best = { point, type: m.type };
  }
  if (!best) return "unknown";
  if (NETWORK_FS.test(best.type)) return "network";
  if (/^\/(Volumes|media|run\/media)\//.test(`${best.point}/`) && best.point !== "/") return "removable";
  return "local";
}

export type Run = (file: string, args: string[]) => Promise<string>;

const runFile: Run = (file, args) =>
  new Promise<string>((resolve, reject) => {
    execFile(file, args, { timeout: DRIVE_TIMEOUT_MS, windowsHide: true, encoding: "utf8", maxBuffer: 1024 * 1024 }, (err: Error | null, stdout: string) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });

/** The drive a Windows folder is on ("E:"), or null for a path with no drive letter. */
export const driveLetterOf = (folder: string): string | null => /^([a-z]):/i.exec(folder)?.[1]?.toUpperCase().concat(":") ?? null;

/**
 * A lookup that keeps each drive's answer for DRIVE_KEPT_MS. An "unknown" answer is not kept, so it is asked again at
 * the next refresh. `run` and `now` are passed in for tests.
 */
export function createDriveLookup(o: { platform?: NodeJS.Platform; run?: Run; now?: () => number } = {}): DriveLookup {
  const platform = o.platform ?? process.platform;
  const run = o.run ?? runFile;
  const now = o.now ?? Date.now;
  const kept = new Map<string, { kind: DriveKind; at: number }>();
  const remember = (key: string, kind: DriveKind): DriveKind => {
    if (kind !== "unknown") kept.set(key, { kind, at: now() });
    return kind;
  };
  const known = (key: string): DriveKind | null => {
    const k = kept.get(key);
    return k && now() - k.at < DRIVE_KEPT_MS ? k.kind : null;
  };

  return async (folder) => {
    if (platform === "win32") {
      const drive = driveLetterOf(folder);
      if (!drive) return "unknown";
      const had = known(drive);
      if (had) return had;
      try {
        const out = await run(windowsProgram("powershell"), [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `(Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='${drive}'").DriveType`,
        ]);
        return remember(drive, driveTypeKind(out));
      } catch {
        return "unknown";
      }
    }
    if (platform === "darwin" || platform === "linux") {
      let real: string;
      try {
        real = path.posix.normalize(await realpath(folder));
      } catch {
        return "unknown";
      }
      // Kept by the folder itself: its drive isn't known until `mount` has been read.
      const key = real;
      const had = known(key);
      if (had) return had;
      try {
        return remember(key, mountKind(await run("mount", []), real));
      } catch {
        return "unknown";
      }
    }
    return "unknown";
  };
}
