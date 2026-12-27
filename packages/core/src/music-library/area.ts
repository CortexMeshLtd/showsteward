/**
 * The `music-library` settings area: where the music is and how the streamer labelled it. It is the
 * streamer's own work, so it is kept with their settings (backed up, never in a set-up file) and not in
 * the index, which can be built again at any time.
 *
 * A folder on another computer that comes with a backup is held, as a widget's HTML from a file is: only asking whether
 * it is there would have Windows sign in to that computer, whoever wrote its name. One this PC already uses isn't.
 */
import { MUSIC_LIMITS, onAnotherComputer, sameFolderPath, type MusicLabel } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export type MusicSourceProvider = "local" | "plex" | "web";

export interface StoredSource {
  /** "local/…", "plex/…" or "web/…". */
  id: string;
  provider: MusicSourceProvider;
  /** The folder's path, the library's name, or the site's name. */
  name: string;
  label: MusicLabel;
  note: string;
  /** A folder that waits for "Use this folder": music-folders/folders.ts touches nothing in it until then. */
  held?: true;
}

export interface StoredFolderLabel {
  source: string;
  /** Inside the source, with "/" between the parts; never "". */
  path: string;
  label: MusicLabel;
}

export interface MusicLibrarySettings {
  sources: StoredSource[];
  /** Folders inside a source with a label of their own (S-M02). */
  folderLabels: StoredFolderLabel[];
  /** ShowSteward's own starter music (S-M10) is in the library. On unless the streamer switched it off. */
  starterMusic: boolean;
}

export const MAX_SOURCES = 300;
const MAX_FOLDER_LABELS = 2000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);

/**
 * Not "stream" when it can't be read: "Do not stream" music must not reach viewers because a value
 * was damaged. A label that was never set is "stream" (decision record 50), and is written as that.
 */
const label = (v: unknown): MusicLabel => (v === "stream" || v === undefined ? "stream" : "listen-only");

function parseSource(v: unknown): StoredSource | null {
  if (!isObject(v)) return null;
  const id = text(v.id, 200);
  const name = text(v.name, MUSIC_LIMITS.path);
  const provider = v.provider;
  if (!id || !name || (provider !== "local" && provider !== "plex" && provider !== "web") || !id.startsWith(`${provider}/`)) return null;
  return {
    id,
    provider,
    name,
    label: label(v.label),
    note: (text(v.note, 1000) ?? "").slice(0, MUSIC_LIMITS.note),
    ...(v.held === true && provider === "local" ? { held: true as const } : {}),
  };
}

function parseFolderLabel(v: unknown): StoredFolderLabel | null {
  if (!isObject(v)) return null;
  const source = text(v.source, 200);
  const path = text(v.path, MUSIC_LIMITS.path);
  return source && path ? { source, path, label: label(v.label) } : null;
}

const list = <T>(v: unknown, max: number, item: (x: unknown) => T | null, key: (x: T) => string): T[] => {
  const seen = new Map<string, T>();
  if (Array.isArray(v)) {
    for (const raw of v) {
      const parsed = item(raw);
      if (parsed && seen.size < max && !seen.has(key(parsed))) seen.set(key(parsed), parsed);
    }
  }
  return [...seen.values()];
};

/** Whether this PC already uses the folder: chosen here, or let in here. The backup's own word for it counts for nothing. */
const usedHere = (folder: StoredSource, now: MusicLibrarySettings): boolean =>
  now.sources.some((own) => own.provider === "local" && !own.held && sameFolderPath(own.name, folder.name));

function fromBackup(next: MusicLibrarySettings, now: MusicLibrarySettings): MusicLibrarySettings {
  return {
    ...next,
    sources: next.sources.map((source): StoredSource => {
      if (source.provider !== "local" || !onAnotherComputer(source.name)) return source;
      const { held: _, ...folder } = source;
      return usedHere(source, now) ? folder : { ...folder, held: true };
    }),
  };
}

export const musicLibraryArea = defineArea<MusicLibrarySettings>({
  name: "music-library",
  version: 1,
  defaults: { sources: [], folderLabels: [], starterMusic: true },
  parse(data) {
    if (!isObject(data)) throw new Error("music library settings must be an object");
    return {
      sources: list(data.sources, MAX_SOURCES, parseSource, (s) => s.id),
      folderLabels: list(data.folderLabels, MAX_FOLDER_LABELS, parseFolderLabel, (f) => `${f.source}\u0000${f.path}`),
      starterMusic: data.starterMusic !== false,
    };
  },
  fromBackup,
});
