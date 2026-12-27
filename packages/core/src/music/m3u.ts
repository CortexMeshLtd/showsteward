/**
 * M3U and M3U8 playlists. Reading one (S-M05 "Import") gives the files it names, in order. Nothing on
 * disk is looked at: the library is asked which of them it has. Writing one is "Export as M3U".
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

/** A playlist is a list of names. A file bigger than this is not one. */
export const MAX_M3U_BYTES = 5 * 1024 * 1024;

export interface M3uPlaylist {
  /** The playlist's own name (`#PLAYLIST:`), or null. */
  name: string | null;
  /** Full paths, in order. null for a line that isn't a file here (an internet address). */
  files: (string | null)[];
}

/** M3U8 is UTF-8. A plain M3U is in the computer's old character set, so one that isn't UTF-8 is read as Windows-1252. */
function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** `file` is where the playlist is: names in it may be relative to its folder. */
export function readM3u(bytes: Uint8Array, file: string): M3uPlaylist {
  const folder = path.dirname(file);
  let name: string | null = null;
  const files: (string | null)[] = [];
  for (const raw of decode(bytes).split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const own = /^#PLAYLIST:(.*)$/i.exec(line)?.[1]?.trim();
      if (own) name ??= own;
      continue;
    }
    files.push(toPath(line, folder));
  }
  return { name, files };
}

export interface M3uEntry {
  file: string;
  title: string;
  artist: string;
  durationMs: number;
}

/** The text of an M3U playlist, with full paths: it plays in other players on this computer. Always UTF-8, and it says so. */
export function writeM3u(name: string, entries: readonly M3uEntry[]): string {
  const line = (text: string): string => text.replace(/\s+/g, " ").trim();
  return [
    "#EXTM3U",
    "#EXTENC:UTF-8",
    `#PLAYLIST:${line(name)}`,
    ...entries.flatMap((e) => [
      // -1: the length is not known.
      `#EXTINF:${e.durationMs > 0 ? Math.round(e.durationMs / 1000) : -1},${line([e.artist, e.title].filter(Boolean).join(" - "))}`,
      e.file,
    ]),
    "",
  ].join("\r\n");
}

function toPath(line: string, folder: string): string | null {
  if (/^file:/i.test(line)) {
    try {
      return fileURLToPath(line);
    } catch {
      return null;
    }
  }
  // "C:\Music\a.mp3" is a path; "https://..." is not.
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(line)) return null;
  return path.resolve(folder, line);
}
