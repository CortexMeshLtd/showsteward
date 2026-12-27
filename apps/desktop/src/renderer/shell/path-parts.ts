/**
 * A folder path split for showing (UX-026, lesson 59): the folder's own name, which is what a streamer
 * knows it by, and the path it is in. The parent is cut at its START on screen (path-text.tsx), so the
 * part next to the name stays; the whole path is never changed, only split.
 *
 *   "C:\Users\me\Music\Stream music"   → "Stream music" in "C:\Users\me\Music"
 *   "D:\Music\"                        → "Music" in "D:\"
 *   "D:\"                              → "D:\" on its own
 *   "\\attic\share\Music"              → "Music" in "\\attic\share"
 *   "\\attic\share"                    → "share" in "\\attic"
 *   "/home/me/Music"                   → "Music" in "/home/me"
 *   "C:/Users/me/Music"                → "Music" in "C:/Users/me" (the separators as written)
 */

export interface PathParts {
  /** The last folder's name; a drive or "/" on its own is its whole path ("D:\"). */
  readonly name: string;
  /** Everything before the name, as written, with no separator at its end except a root's own ("D:\", "/"). "" when there is nothing before it. */
  readonly parent: string;
}

const TRAILING = /[\\/]+$/;

/** The part of a path that is not a folder's name: "\\server\share\", "C:\", "/", or "". */
function rootOf(path: string): { root: string; kind: "unc" | "drive" | "slash" | "none" } {
  const unc = /^[\\/]{2}[^\\/]+[\\/]+[^\\/]+[\\/]*/.exec(path);
  if (unc) return { root: unc[0], kind: "unc" };
  const drive = /^[A-Za-z]:[\\/]*/.exec(path);
  if (drive) return { root: drive[0], kind: "drive" };
  const slash = /^[\\/]+/.exec(path);
  if (slash) return { root: slash[0], kind: "slash" };
  return { root: "", kind: "none" };
}

/** A root as it is shown: "C:\" for "C:\\\", "/" for "//", "\\server\share" for "\\server\share\". */
function shownRoot(root: string, kind: ReturnType<typeof rootOf>["kind"]): string {
  if (kind === "drive") return root.slice(0, 3);
  if (kind === "slash") return root.startsWith("\\\\") || root.startsWith("//") ? root.slice(0, 2) : root.slice(0, 1);
  return root.replace(TRAILING, "");
}

const lastSeparator = (text: string): number => Math.max(text.lastIndexOf("\\"), text.lastIndexOf("/"));

export function pathParts(path: string): PathParts {
  const { root, kind } = rootOf(path);
  const rest = path.slice(root.length).replace(TRAILING, "");
  if (!rest) {
    const whole = shownRoot(root, kind);
    if (kind !== "unc") return { name: whole, parent: "" };
    // A share on its own: known by the share's name, on its server.
    const cut = lastSeparator(whole);
    return { name: whole.slice(cut + 1), parent: whole.slice(0, cut).replace(TRAILING, "") };
  }
  const cut = lastSeparator(rest);
  const name = rest.slice(cut + 1);
  const inner = cut < 0 ? "" : rest.slice(0, cut).replace(TRAILING, "");
  if (inner) return { name, parent: root + inner };
  return { name, parent: root ? shownRoot(root, kind) : "" };
}
