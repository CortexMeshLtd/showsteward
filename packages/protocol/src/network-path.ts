/**
 * Paths on another computer. Windows signs in to whatever server a path like \\server\share names, and only asking whether
 * such a file is there is enough. So a path that came from somebody else is never opened, watched or asked about until the
 * streamer has said so. Pure: nothing here touches a disk.
 */

/**
 * The server a Windows path names; null for a path on this PC, a mapped drive's letter included. "" when it is
 * written in a way that could lead anywhere (\\.\GLOBALROOT\…).
 */
export function serverOf(file: string): string | null {
  const path = file.replaceAll("/", "\\");
  const device = /^\\(?:\\[?.]|\?\?)\\(.*)$/s.exec(path);
  if (device) {
    const inside = device[1] ?? "";
    if (/^[a-z]:\\/i.test(inside)) return null;
    return /^UNC\\([^\\]*)/i.exec(inside)?.[1] ?? "";
  }
  return /^\\\\([^\\]*)/.exec(path)?.[1] ?? null;
}

/**
 * Whether opening `path` would reach another computer: a server's name, in any of the ways Windows takes one, or the
 * folders where a Mac or Linux connects to whatever computer is named in them. The streamer's own network counts too.
 */
export const onAnotherComputer = (path: string): boolean => serverOf(path) !== null || /^\/(?:net|Network)(?:\/|$)/.test(path);

/** Two spellings of one folder: capitals, the kind of slash and one at the end don't matter. */
export function sameFolderPath(a: string, b: string): boolean {
  const plain = (path: string): string => path.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
  return plain(a) === plain(b);
}
