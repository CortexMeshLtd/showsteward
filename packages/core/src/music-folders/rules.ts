/** Which folders may be added, and why not in plain words. Pure: the caller has looked at the disk. */
import path from "node:path";
import { onAnotherComputer } from "@showsteward/protocol";

export interface PlatformFacts {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  /** ShowSteward's own data folder. */
  dataRoot: string;
}

const lib = (platform: NodeJS.Platform): path.PlatformPath => (platform === "win32" ? path.win32 : path.posix);

/** \\server\share, however it is written. Not \\?\C:\, which is another way to write a path on this PC. */
export const isNetworkPath = onAnotherComputer;

/** File names are the same in capitals on Windows and, as it comes, on a Mac. */
const same = (text: string, platform: NodeJS.Platform): string => (platform === "win32" || platform === "darwin" ? text.toLowerCase() : text);

/** Whether `inner` is `outer` or somewhere in it. */
export function isInside(outer: string, inner: string, platform: NodeJS.Platform): boolean {
  const { sep } = lib(platform);
  const a = same(outer, platform);
  const b = same(inner, platform);
  return a === b || b.startsWith(a.endsWith(sep) ? a : a + sep);
}

const SYSTEM: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: ["/System", "/Library", "/Applications", "/usr", "/bin", "/sbin", "/private/etc"],
  linux: ["/usr", "/etc", "/bin", "/lib", "/proc", "/sys", "/dev", "/boot"],
};

/**
 * null: it may be added. `folder` is as the streamer chose it and `real` the same with links followed (a
 * network drive's letter becomes its \\server\share). `watched`: the folders there are, both ways too.
 */
export function refusal(folder: string, real: string, watched: readonly { name: string; real: string | null }[], facts: PlatformFacts): string | null {
  const { platform, env } = facts;
  const p = lib(platform);
  if (!isNetworkPath(real) && p.parse(real).root === real)
    return "That is a whole drive. Choose the folder on it that your music is in, so ShowSteward doesn't search everything else.";
  const windows = env.SystemRoot ?? env.SYSTEMROOT ?? env.windir ?? "C:\\Windows";
  if (platform === "win32" && isInside(windows, real, platform)) return "That folder belongs to Windows. Choose the folder your music is in.";
  if ((SYSTEM[platform] ?? []).some((system) => isInside(system, real, platform)))
    return "That folder belongs to the system. Choose the folder your music is in.";
  if (isInside(facts.dataRoot, real, platform)) return "That folder is ShowSteward's own. Choose the folder your music is in.";
  for (const other of watched) {
    const theirs = [other.name, ...(other.real ? [other.real] : [])];
    const ours = [folder, real];
    const some = (test: (a: string, b: string) => boolean): boolean => theirs.some((a) => ours.some((b) => test(a, b)));
    if (some((a, b) => same(a, platform) === same(b, platform))) return "ShowSteward already watches that folder.";
    if (some((a, b) => isInside(a, b, platform)))
      return `That folder is inside ${other.name}, which ShowSteward already watches, so its music is in your library.`;
    if (some((a, b) => isInside(b, a, platform)))
      return `${other.name}, which ShowSteward already watches, is inside that folder. Remove it first, then add this one.`;
  }
  return null;
}
