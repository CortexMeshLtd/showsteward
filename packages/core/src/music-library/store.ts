/**
 * The music library: one index (database.ts) that folders and Plex libraries are both read into, and
 * every list the windows show from it. `types.ts` is what the other music modules see of it.
 *
 * SQLite answers on the spot, so nothing here waits, and nothing here may take long: writers hand
 * over a few hundred tracks at a time, and the totals of each album and artist are kept up to date
 * as they are written rather than worked out for every list.
 *
 * Labels, notes and which folders there are live in the settings (area.ts), not in the index.
 */
import path from "node:path";
import type { DatabaseSync, SQLInputValue, StatementSync } from "node:sqlite";
import {
  MUSIC_LIMITS,
  STARTER_MUSIC_NAME,
  STARTER_MUSIC_SOURCE,
  type AppContract,
  type MethodName,
  type MethodParams,
  type MethodResult,
  type MusicAlbum,
  type MusicArtist,
  type MusicLabel,
  type MusicSelection,
  type MusicSource,
  type MusicStarter,
  type MusicTrack,
  type MusicTrackKey,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import type { TrackRef } from "../music/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { MAX_SOURCES, musicLibraryArea, type MusicLibrarySettings, type MusicSourceProvider, type StoredSource } from "./area.js";
import type { ArtworkStore } from "./artwork.js";
import { isDamage, memoryDatabase, openDatabase, type Row, type Salvage } from "./database.js";
import { clean, fold, isVarious, mainArtist, shortHash, sortKey, VARIOUS_ARTISTS, words } from "./text.js";
import type { LibraryChange, LibrarySource, LibraryStore, LibraryTrack, LibraryWriter } from "./types.js";

type Params<M extends MethodName<AppContract>> = MethodParams<AppContract, M>;
/** What the lists take; a caller with no filter may leave `query` out. */
type MaybeFiltered<M extends "musicLibrary.artists" | "musicLibrary.albums"> = Omit<Params<M>, "query"> & { query?: string };
type Result<M extends MethodName<AppContract>> = MethodResult<AppContract, M>;

/** What a source is doing, as `music.sources` says it. */
export type SourceStatus = MusicSource["status"];

export type LibraryErrorCode = "not_found" | "bad_request" | "unavailable";
/** The message is plain words for the streamer. */
export class LibraryError extends Error {
  readonly code: LibraryErrorCode;
  constructor(code: LibraryErrorCode, message: string) {
    super(message);
    this.name = "LibraryError";
    this.code = code;
  }
}

/** One music file in a watched folder, as the index has it. */
export interface IndexedFile {
  /** Inside the source, with "/" between the parts. */
  path: string;
  name: string;
  /** null: it can't be played, and `format` says what it is. */
  track: string | null;
  format: string | null;
  /** -1: its tags must be read again. */
  size: number;
  mtime: number;
  /** The disk's own number for the file, which a rename keeps; null when there is none. */
  ino: string | null;
  /** When it was found to be gone; null while it is there. */
  missing: number | null;
  /** For a missing one: when it was last there. */
  lastSeen: number | null;
}

/** A cover file beside the music (cover.jpg and the like), as it was when it was read. */
export interface KeptCover {
  /** Its file's name in the folder. */
  name: string;
  size: number;
  /** Whole milliseconds. */
  mtime: number;
  /** The picture it gave; null when it was not a picture. */
  artwork: string | null;
}

/** For the folders module: which file each local track is. */
export interface FileIndex {
  list(source: string): IndexedFile[];
  /** Where a track's file is, or was. */
  of(track: string): { source: string; file: IndexedFile } | null;
  at(source: string, path: string): IndexedFile | null;
  /** Files with this name in any folder that are there now. */
  named(name: string): { source: string; path: string; track: string | null }[];
  /** Tracks' files with this size and time, in any folder: where a moved one was. */
  sameAs(size: number, mtime: number): { source: string; file: IndexedFile }[];
  /** The picture beside the music in one folder of a source, as it was when last read; null: not read yet. */
  cover(source: string, folder: string): KeptCover | null;
  setCover(source: string, folder: string, cover: KeptCover): void;
  /**
   * The tracks in one folder of a source that a cover beside them is for: those with no picture, and, when `was` is
   * given, those with that picture (the one an older cover in the folder gave).
   */
  coverable(source: string, folder: string, was: string | null): string[];
  /** The tracks in one folder of a source, with their file's place and the title and artist they were given. */
  songsIn(source: string, folder: string): { track: string; path: string; title: string; artist: string }[];
  setArtwork(tracks: readonly string[], artwork: string): void;
  put(source: string, file: IndexedFile): void;
  /** Forgets files. Their tracks are the writer's to remove. */
  remove(source: string, paths: readonly string[]): void;
  /**
   * A track's file is now `to`; the track keeps its id, favourite, play count and whether it was excluded.
   * Returns the track the index had for that file, which is now part of this one; null: none.
   */
  move(track: string, to: { source: string; file: IndexedFile }): string | null;
  /** Sets each missing file's track to "can't be found" and every other one to playable. */
  refreshAvailability(source: string): void;
  /** A new track's id: the same for the same place, so a library made again has the ids playlists hold. */
  newId(source: string, path: string): string;
}

export interface MusicLibrary extends LibraryStore {
  /** Opens the file, or makes it again. Never throws: without a file the library works from memory and `health` says so. */
  open(): Promise<void>;
  close(): void;
  health(): HealthStatus;
  /** Resolves when the sources, labels and notes as they are now are on disk; rejects when they could not be saved. */
  saved(): Promise<void>;

  /** Keeps a source's name, label and note; a web player site has no tracks. `source()` does this for folders and Plex. */
  registerSource(source: { id: string; provider: MusicSourceProvider; name: string; label?: MusicLabel; note?: string }): void;
  storedSource(id: string): StoredSource | null;
  storedSources(provider?: MusicSourceProvider): StoredSource[];
  /** A source moved (another drive letter, a renamed library); everything in it stays as it is. */
  renameSource(id: string, name: string): void;
  /** The streamer pressed "Use this folder": it doesn't wait any more. */
  releaseSource(id: string): void;
  setLabel(params: Params<"musicLibrary.setLabel">): Promise<void>;
  setNote(params: Params<"musicLibrary.setNote">): Promise<void>;
  /** The label a folder has, its own or the one above it. */
  folderLabel(source: string, path: string): MusicLabel;
  /** The folders inside a source that have a label of their own. */
  ownLabels(source: string): string[];
  /** Folders with a label of their own were renamed: the label goes with them. */
  moveFolderLabels(source: string, moves: readonly { from: string; to: string }[]): void;
  /** What a source is doing now; null: worked out from its tracks. */
  setStatus(id: string, status: SourceStatus | null, more?: { network?: boolean }): void;
  /** When it was last checked. */
  setChecked(id: string, at: number): void;
  sources(): MusicSource[];
  /** Called after anything on `sources()` or `starter()` may have changed: at once for a change of the settings, else at most a few times a second. */
  onSources(listener: () => void): () => void;
  /**
   * ShowSteward's own starter music (STARTER_MUSIC_SOURCE): whether it is on, and how many of its tracks the library
   * has; null when this copy has none. It is a source of the library's own: not in `sources()` or the settings'
   * list, always "Play on stream", and its label and note can't be changed.
   */
  starter(): MusicStarter | null;
  /** Switches it on or off. Off takes its tracks out, keeping favourites, excluded tracks and plays for when it is back. */
  setStarter(on: boolean): Promise<void>;

  overview(): Result<"musicLibrary.overview">;
  /** Every track, A to Z by its title. */
  songs(params: Params<"musicLibrary.songs">): Result<"musicLibrary.songs">;
  /** `query`: only the ones with every one of these words in the name; none: all of them. */
  artists(params: MaybeFiltered<"musicLibrary.artists">): Result<"musicLibrary.artists">;
  artist(id: string): Result<"musicLibrary.artist">;
  /** `query`: the same, in the title or the artist. */
  albums(params: MaybeFiltered<"musicLibrary.albums">): Result<"musicLibrary.albums">;
  album(id: string): Result<"musicLibrary.album">;
  /** Everything but the playlists, which are the player's. */
  search(params: Params<"musicLibrary.search">): Omit<Result<"musicLibrary.search">, "playlists">;
  favourites(params: Params<"musicLibrary.favourites">): Result<"musicLibrary.favourites">;
  setFavourite(params: Params<"musicLibrary.setFavourite">): void;
  /** The tracks the streamer excluded, the newest first. */
  excludedTracks(params: Params<"musicLibrary.excluded">): Result<"musicLibrary.excluded">;
  folder(params: Params<"musicLibrary.folder">): Result<"musicLibrary.folder">;

  readonly files: FileIndex;
  /** Everything in `work` is written at once, or not at all. */
  transaction<T>(work: () => T): T;
  /** One track with all the index knows of it. */
  track(key: MusicTrackKey): (LibraryTrack & { source: string; why: string | null }) | null;
  /** Whether work done once, by its name, has been done on this index. A library made again does it again. */
  done(what: string): boolean;
  /** Records that it has. Inside `transaction`, with the work, so that it is never recorded without it. */
  setDone(what: string): void;
}

export interface MusicLibraryDeps {
  /** `<data>/music`. */
  dir: string;
  settings: Settings;
  artwork: ArtworkStore;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** This copy has the starter music (its files are there). Without it `starter()` is null and nothing of it is kept. */
  starter?: boolean;
}

export const MISSING_WHY = "Its file can't be found.";
const NOT_SAVED =
  "The music library's file could not be opened, so favourites, excluded tracks and play history can't be saved until ShowSteward is restarted.";
const DAMAGED = "The music library's file is damaged. Restart ShowSteward and it is made again from your music folders and Plex.";
/** Changes are told at most this often. */
const TELL_EVERY_MS = 400;

const TRACK = `SELECT t.n, t.provider, t.id, t.source, t.file, t.title, t.artist, t.album, t.album_id, t.artist_id, t.number, t.duration_ms, t.artwork,
  t.why, f.path, f.stream, EXISTS (SELECT 1 FROM favourites v WHERE v.provider = t.provider AND v.id = t.id) AS favourite,
  EXISTS (SELECT 1 FROM exclusions x WHERE x.provider = t.provider AND x.id = t.id) AS excluded`;
const FROM = "FROM tracks t JOIN folders f ON f.id = t.folder";
/** What the streamer marked or the player counted, by track: it is kept when a track goes and may come back. */
const MARKS = ["favourites", "exclusions", "plays"] as const;
const ALBUM = "SELECT a.*, f.stream FROM albums a JOIN folders f ON f.id = a.folder";
const EXCLUDED = "exclusions x ON x.provider = t.provider AND x.id = t.id";
const IN_ALBUM = "COALESCE(t.disc, 1), t.number IS NULL, t.number, t.file_sort, t.n";
const IN_ARTIST = `a.id IS NULL, a.year IS NULL, a.year DESC, a.sort, a.id, ${IN_ALBUM}`;
/** Folders before the files beside them, as S-M02 lists them, all the way down. */
const IN_FOLDERS = "f.sort || char(2) || t.file_sort, t.n";

const whereAll = (conditions: readonly string[]): string => (conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "");

const s = (v: unknown): string => (typeof v === "string" ? v : "");
const sn = (v: unknown): string | null => (typeof v === "string" ? v : null);
const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const nn = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const whole = (v: number | null | undefined, max = 100_000): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const ms = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(v))) : 0);
const artworkPath = (key: unknown): string | null => (typeof key === "string" ? `/music-art/${encodeURIComponent(key)}` : null);
const labelOf = (stream: unknown): MusicLabel => (stream === 1 ? "stream" : "listen-only");
const parentOf = (file: string): string => file.slice(0, Math.max(0, file.lastIndexOf("/")));

/** "Album/CD 2" is the same album as "Album/CD 1". */
const withoutDisc = (folder: string): string => folder.replace(/(^|\/)(?:cd|disc|disk)[ _-]*\d+$/i, "");
/** A folder's place in the order people expect, so that "A/B" sorts inside "A". */
const folderSort = (folder: string): string =>
  folder === ""
    ? ""
    : folder
        .split("/")
        .map((part) => `\u0001${sortKey(part)}`)
        .join("");

/** What a track's row holds that its reader decides, in the order `writeTrack` gives them. */
const COLUMNS = [
  "source",
  "folder",
  "file",
  "title",
  "artist",
  "album_artist",
  "album",
  "year",
  "disc",
  "number",
  "duration_ms",
  "format",
  "artwork",
  "added_at",
  "list_artist",
  "artist_id",
  "album_id",
  "file_sort",
  "why",
] as const;
const WRITE_TRACK = `INSERT INTO tracks (provider, id, ${COLUMNS.join(", ")}) VALUES (?, ?, ${COLUMNS.map(() => "?").join(", ")})
  ON CONFLICT (provider, id) DO UPDATE SET ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(", ")}`;
const ADD_PLAYS = `INSERT INTO plays (provider, id, count, last) VALUES (?, ?, ?, ?)
  ON CONFLICT (provider, id) DO UPDATE SET count = count + excluded.count, last = MAX(last, excluded.last)`;

interface SourceCount {
  tracks: number;
  albums: number;
  today: number;
  out: number;
  unplayable: number;
  /** Of the ones that can't be played. */
  formats: string[];
}
const NO_COUNT: SourceCount = { tracks: 0, albums: 0, today: 0, out: 0, unplayable: 0, formats: [] };
interface Counts {
  /** The day "added today" was counted for. */
  day: number;
  of: Map<string, SourceCount>;
}

export function createMusicLibrary(deps: MusicLibraryDeps): MusicLibrary {
  const log = deps.logger.child("music-library");
  const schedule = deps.schedule ?? systemSchedule;
  const nowMs = (): number => deps.clock.now().getTime();

  let db: DatabaseSync = memoryDatabase();
  let problem: string | null = null;
  const statements = new Map<string, StatementSync>();
  const folderIds = new Map<string, number>();
  const statuses = new Map<string, { status: SourceStatus | null; network: boolean }>();
  const listeners = new Set<(changed: LibraryChange) => void>();
  const sourceListeners = new Set<() => void>();
  let counts: Counts | null = null;

  // ---- the file ----

  function reading<T>(work: () => T): T {
    try {
      return work();
    } catch (err) {
      if (isDamage(err)) problem = DAMAGED;
      throw err;
    }
  }
  const prepare = (sql: string): StatementSync => {
    let statement = statements.get(sql);
    if (!statement) {
      statement = db.prepare(sql);
      statements.set(sql, statement);
    }
    return statement;
  };
  const all = (sql: string, ...values: SQLInputValue[]): Row[] => reading(() => prepare(sql).all(...values));
  const allNamed = (sql: string, values: Record<string, SQLInputValue>): Row[] => reading(() => prepare(sql).all(values));
  const get = (sql: string, ...values: SQLInputValue[]): Row | undefined => reading(() => prepare(sql).get(...values));
  const run = (sql: string, ...values: SQLInputValue[]): number => reading(() => Number(prepare(sql).run(...values).changes));

  // ---- telling others ----

  let telling: (() => void) | null = null;
  let toldAt = -Infinity;
  /** What to tell `listeners` of; null: only the sources changed. */
  let news: LibraryChange | null = null;
  function sayAll(tells: Iterable<() => void>): void {
    for (const say of tells) {
      try {
        say();
      } catch (err) {
        log.warn("a listener to the music library threw", { error: err });
      }
    }
  }

  /** "marks": favourites and play counts. A track excluded, or put back, is "tracks": it changes what can play. */
  function tell(changed: "tracks" | "marks" | "sources"): void {
    if (changed === "tracks") counts = null;
    if (changed !== "sources") news = { tracks: changed === "tracks" || news?.tracks === true };
    if (telling) return;
    telling = schedule(
      () => {
        telling = null;
        toldAt = nowMs();
        const now = news;
        news = null;
        sayAll([...(now ? [...listeners].map((listener) => () => listener(now)) : []), ...sourceListeners]);
      },
      Math.max(50, Math.min(TELL_EVERY_MS, toldAt + TELL_EVERY_MS - nowMs())),
    );
  }

  // ---- settings ----

  let saving: Promise<void> = Promise.resolve();
  let ours = false;
  const prefs = (): MusicLibrarySettings => deps.settings.get(musicLibraryArea);
  function save(change: (now: MusicLibrarySettings) => MusicLibrarySettings): Promise<void> {
    ours = true;
    try {
      saving = deps.settings.set(musicLibraryArea, change(prefs()));
    } finally {
      ours = false;
    }
    saving.catch((err: unknown) => log.warn("could not save the music sources", { error: err }));
    return saving;
  }
  /** The starter music while it is on: a source of the library's own, never in the settings' list. */
  const builtIn = (): StoredSource | null =>
    deps.starter && prefs().starterMusic ? { id: STARTER_MUSIC_SOURCE, provider: "local", name: STARTER_MUSIC_NAME, label: "stream", note: "" } : null;
  const isBuiltIn = (id: string): boolean => id === STARTER_MUSIC_SOURCE;
  /** The settings' sources, with the starter music while it is on. */
  const allStored = (): StoredSource[] => {
    const own = builtIn();
    return own ? [...prefs().sources, own] : prefs().sources;
  };
  const stored = (id: string): StoredSource | null => prefs().sources.find((source) => source.id === id) ?? (isBuiltIn(id) ? builtIn() : null);

  /**
   * The settings with every "Do not stream" the index still has, while they come from an older backup, or from
   * nothing, and can't be saved. Music kept from viewers is not let through because a file was locked or damaged.
   */
  let kept: MusicLibrarySettings | null = null;
  const labelled = (): MusicLibrarySettings => kept ?? prefs();

  /** The label a source had when its tracks were taken out, for if it comes back: "Do not stream" is not lost on the way. */
  const labelsBefore = new Map<string, MusicLabel>();
  function labelInIndex(id: string): MusicLabel | undefined {
    const row = get("SELECT stream FROM folders WHERE source = ? AND path = ''", id);
    return row ? labelOf(row.stream) : undefined;
  }

  /** The label a folder has: its own, the nearest one above it, or its source's. A source nobody knows gives nothing away. */
  function labeller(source: string): (folder: string) => MusicLabel {
    const found = labelled();
    const own = new Map(found.folderLabels.filter((f) => f.source === source).map((f) => [f.path, f.label]));
    const whole = found.sources.find((x) => x.id === source)?.label ?? (isBuiltIn(source) && builtIn() ? "stream" : "listen-only");
    return (folder) => nearest(own, whole, folder);
  }
  function nearest(own: ReadonlyMap<string, MusicLabel>, whole: MusicLabel, folder: string): MusicLabel {
    for (let at = folder; own.size > 0 && at !== ""; at = parentOf(at)) {
      const label = own.get(at);
      if (label) return label;
    }
    return whole;
  }

  function relabel(source: string): void {
    const label = labeller(source);
    transaction(() => {
      // Every place with a label of its own has a row, music directly in it or not: `stricter` reads the labels back from here.
      if (!source.startsWith("web/")) for (const folder of ["", ...ownLabels(source)]) folderId(source, folder);
      for (const row of all("SELECT id, path, stream FROM folders WHERE source = ?", source)) {
        const stream = label(s(row.path)) === "stream" ? 1 : 0;
        if (stream !== row.stream) run("UPDATE folders SET stream = ? WHERE id = ?", stream, n(row.id));
      }
    });
    tell("tracks");
  }

  function register(source: { id: string; provider: MusicSourceProvider; name: string; label?: MusicLabel; note?: string }): void {
    // The starter music is the library's own: nothing of it is saved.
    if (isBuiltIn(source.id)) return;
    const name = source.provider === "local" ? source.name : clean(source.name, MUSIC_LIMITS.path);
    if (!source.id.startsWith(`${source.provider}/`) || source.id.length > 200 || !name || name.length > MUSIC_LIMITS.path)
      throw new LibraryError("bad_request", "That is not a music source ShowSteward knows.");
    const before = stored(source.id);
    if (!before) {
      if (prefs().sources.length >= MAX_SOURCES) throw new LibraryError("bad_request", `ShowSteward can keep up to ${MAX_SOURCES} music sources.`);
      const added: StoredSource = {
        id: source.id,
        provider: source.provider,
        name,
        label: source.label ?? labelsBefore.get(source.id) ?? labelInIndex(source.id) ?? "stream",
        note: clean(source.note, MUSIC_LIMITS.note),
      };
      void save((now) => ({ ...now, sources: [...now.sources, added] }));
    } else if (before.name !== name) {
      void save((now) => ({ ...now, sources: now.sources.map((x) => (x.id === source.id ? { ...x, name } : x)) }));
    } else return;
    tell("sources");
  }

  /**
   * `now` with "Do not stream" wherever the index has it; `now` itself when it has them all. A folder that plays on
   * stream in both still does, whatever is closed above it.
   */
  function stricter(now: MusicLibrarySettings): MusicLibrarySettings {
    let { sources, folderLabels } = now;
    for (const { id, label } of now.sources) {
      const rows = all("SELECT path, stream FROM folders WHERE source = ?", id);
      const withAbove = (folder: string): string[] => (folder === "" ? [""] : [folder, ...withAbove(parentOf(folder))]);
      const playing = rows.filter((row) => row.stream === 1).map((row) => s(row.path));
      const open = new Set(playing.flatMap(withAbove));
      const closed = rows.filter((row) => row.stream !== 1).map((row) => s(row.path));
      const quiet = new Set(closed.flatMap((folder) => [folder, ...withAbove(folder).filter((above) => !open.has(above))]));
      if (quiet.size === 0) continue;
      const given = new Map(now.folderLabels.filter((x) => x.source === id).map((x) => [x.path, x.label]));
      const own = new Map(given);
      const whole = quiet.has("") ? "listen-only" : label;
      // The folders above come first: one label there is enough for what is inside.
      for (const folder of [...quiet, ...playing].sort((a, b) => a.length - b.length)) {
        const its = quiet.has(folder) ? "listen-only" : nearest(given, label, folder);
        if (folder !== "" && nearest(own, whole, folder) !== its) own.set(folder, its);
      }
      if (whole === label && own.size === given.size && [...own].every(([folder, its]) => given.get(folder) === its)) continue;
      sources = sources.map((x) => (x.id === id ? { ...x, label: whole } : x));
      folderLabels = [...folderLabels.filter((x) => x.source !== id), ...[...own].map(([at, its]) => ({ source: id, path: at, label: its }))];
    }
    return sources === now.sources ? now : { ...now, sources, folderLabels };
  }

  const setSourceLabel = (id: string, label: MusicLabel): Promise<void> =>
    save((now) => ({ ...now, sources: now.sources.map((x) => (x.id === id ? { ...x, label } : x)) }));

  // ---- writing ----

  let depth = 0;
  const dirtyAlbums = new Set<string>();
  const dirtyArtists = new Set<string>();

  function transaction<T>(work: () => T): T {
    if (depth > 0) return work();
    reading(() => db.exec("BEGIN IMMEDIATE"));
    depth++;
    try {
      const result = work();
      for (const id of dirtyAlbums) refreshAlbum(id);
      for (const id of dirtyArtists) refreshArtist(id);
      reading(() => db.exec("COMMIT"));
      return result;
    } catch (err) {
      folderIds.clear();
      try {
        db.exec("ROLLBACK");
      } catch {
        // It had already been undone.
      }
      throw err;
    } finally {
      depth--;
      dirtyAlbums.clear();
      dirtyArtists.clear();
    }
  }

  function folderId(source: string, folder: string): number {
    const key = `${source}\u0000${folder}`;
    let id = folderIds.get(key) ?? nn(get("SELECT id FROM folders WHERE source = ? AND path = ?", source, folder)?.id);
    if (id === null) {
      const stream = labeller(source)(folder) === "stream" ? 1 : 0;
      run("INSERT INTO folders (source, path, sort, stream) VALUES (?, ?, ?, ?)", source, folder, folderSort(folder), stream);
      id = n(get("SELECT last_insert_rowid() AS id")?.id);
    }
    folderIds.set(key, id);
    return id;
  }

  /** Albums go by their artist and title. Files without an album artist go by the folder they share, so a compilation stays in one piece. */
  function albumIdFor(
    source: string,
    provider: string,
    t: { folder: string; album: string | null; albumArtist: string | null; artist: string },
  ): string | null {
    if (!t.album) return null;
    const artist = t.albumArtist ?? t.artist;
    const by = provider === "local" && !t.albumArtist ? `folder:${withoutDisc(t.folder)}` : `artist:${isVarious(artist) ? "" : fold(artist)}`;
    return shortHash([source, by, fold(t.album)].join("\u0000"));
  }

  /** `why` it can't be played; absent: as it was. */
  function writeTrack(source: string, provider: "local" | "plex", raw: LibraryTrack, why?: string | null): void {
    if (!raw.id || raw.id.length > 1000) return;
    const file = clean(raw.file);
    const title = clean(raw.title) || file || "Untitled";
    const artist = clean(raw.artist);
    const albumArtist = clean(raw.albumArtist) || null;
    const album = clean(raw.album) || null;
    const listed = albumArtist && !isVarious(albumArtist) ? albumArtist : mainArtist(artist);
    const artistId = listed ? shortHash(fold(listed)) : null;
    const albumId = albumIdFor(source, provider, { folder: raw.folder, album, albumArtist, artist });
    const before = get("SELECT * FROM tracks WHERE provider = ? AND id = ?", provider, raw.id);
    const values: Record<(typeof COLUMNS)[number], SQLInputValue> = {
      source,
      folder: folderId(source, raw.folder),
      file,
      title,
      artist,
      album_artist: albumArtist,
      album,
      year: whole(raw.year, 9999) || null,
      disc: whole(raw.disc),
      number: whole(raw.number),
      duration_ms: ms(raw.durationMs),
      format: clean(raw.format, 20) || null,
      artwork: raw.artwork !== null && raw.artwork.length <= 200 ? raw.artwork : null,
      added_at: ms(raw.addedAt),
      list_artist: listed,
      artist_id: artistId,
      album_id: albumId,
      file_sort: sortKey(file),
      why: why === undefined ? sn(before?.why) : why,
    };
    // A library read again is mostly what it was: that costs nothing.
    if (before && COLUMNS.every((column) => before[column] === values[column])) return;
    for (const id of [before?.album_id, albumId]) if (typeof id === "string") dirtyAlbums.add(id);
    for (const id of [before?.artist_id, artistId]) if (typeof id === "string") dirtyArtists.add(id);
    run(WRITE_TRACK, provider, raw.id, ...COLUMNS.map((column) => values[column]));
    const row = n((before ?? get("SELECT n FROM tracks WHERE provider = ? AND id = ?", provider, raw.id))?.n);
    const found = fold(title);
    const everything = [found, ...new Set([fold(artist), fold(listed)]), fold(album ?? "")].filter(Boolean).join(" / ");
    run("INSERT OR REPLACE INTO words (n, title, everything) VALUES (?, ?, ?)", row, found, everything);
  }

  /** `forget`: its favourite, its play count and whether it was excluded too. Without, they are there again if the track comes back. */
  function removeTrack(provider: string, id: string, forget: boolean): void {
    const before = get("SELECT n, album_id, artist_id FROM tracks WHERE provider = ? AND id = ?", provider, id);
    if (!before) return;
    if (typeof before.album_id === "string") dirtyAlbums.add(before.album_id);
    if (typeof before.artist_id === "string") dirtyArtists.add(before.artist_id);
    run("DELETE FROM tracks WHERE n = ?", n(before.n));
    run("DELETE FROM words WHERE n = ?", n(before.n));
    if (forget) for (const table of MARKS) run(`DELETE FROM ${table} WHERE provider = ? AND id = ?`, provider, id);
    if (provider === "local") run("DELETE FROM files WHERE track = ?", id);
  }

  function refreshAlbum(id: string): void {
    const total = get(
      `SELECT COUNT(*) AS count, SUM(duration_ms) AS duration, MIN(added_at) AS added, MAX(year) AS year, COUNT(DISTINCT artist_id) AS artists
       FROM tracks WHERE album_id = ?`,
      id,
    );
    const first = get(`SELECT * FROM tracks t WHERE album_id = ? ORDER BY ${IN_ALBUM} LIMIT 1`, id);
    if (!total || !first) {
      run("DELETE FROM albums WHERE id = ?", id);
      return;
    }
    const various = n(total.artists) > 1 || isVarious(s(first.album_artist));
    const artist = various ? VARIOUS_ARTISTS : s(first.list_artist);
    const artwork = sn(get(`SELECT artwork FROM tracks t WHERE album_id = ? AND artwork IS NOT NULL ORDER BY ${IN_ALBUM} LIMIT 1`, id)?.artwork);
    const title = s(first.album);
    run(
      `INSERT OR REPLACE INTO albums (id, source, provider, folder, title, artist, artist_id, year, count, duration_ms, artwork, added_at, sort, words)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      s(first.source),
      s(first.provider),
      n(first.folder),
      title,
      artist,
      various ? null : sn(first.artist_id),
      nn(total.year),
      n(total.count),
      n(total.duration),
      artwork,
      n(total.added),
      sortKey(title),
      `${fold(title)} / ${fold(artist)}`,
    );
  }

  function refreshArtist(id: string): void {
    const total = get(
      `SELECT SUM(provider = 'local') AS lt, SUM(provider = 'plex') AS pt,
         COUNT(DISTINCT CASE WHEN provider = 'local' THEN album_id END) AS la, COUNT(DISTINCT CASE WHEN provider = 'plex' THEN album_id END) AS pa
       FROM tracks WHERE artist_id = ?`,
      id,
    );
    if (n(total?.lt) + n(total?.pt) === 0) {
      run("DELETE FROM artists WHERE id = ?", id);
      return;
    }
    // The spelling most of the tracks have.
    const name = s(get("SELECT list_artist FROM tracks WHERE artist_id = ? GROUP BY list_artist ORDER BY COUNT(*) DESC, list_artist LIMIT 1", id)?.list_artist);
    const artwork = sn(get("SELECT artwork FROM tracks WHERE artist_id = ? AND artwork IS NOT NULL ORDER BY year DESC, album_id, n LIMIT 1", id)?.artwork);
    run(
      `INSERT OR REPLACE INTO artists (id, name, sort, words, artwork, local_tracks, plex_tracks, local_albums, plex_albums)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      name,
      sortKey(name),
      fold(name),
      artwork,
      n(total?.lt),
      n(total?.pt),
      n(total?.la),
      n(total?.pa),
    );
  }

  // ---- rows ----

  const toTrack = (row: Row): MusicTrack => ({
    provider: row.provider === "plex" ? "plex" : "local",
    id: s(row.id),
    source: s(row.source),
    folder: s(row.path),
    title: s(row.title),
    artist: s(row.artist),
    album: sn(row.album),
    albumId: sn(row.album_id),
    artistId: sn(row.artist_id),
    durationMs: n(row.duration_ms),
    artwork: artworkPath(row.artwork),
    label: labelOf(row.stream),
    available: row.why === null,
    why: sn(row.why),
    favourite: row.favourite === 1,
    excluded: row.excluded === 1,
  });
  const toRef = (row: Row): TrackRef => ({
    provider: s(row.provider),
    id: s(row.id),
    source: s(row.source),
    metadata: { title: s(row.title), artist: s(row.artist), album: sn(row.album), durationMs: n(row.duration_ms), artwork: artworkPath(row.artwork) },
  });
  const toAlbum = (row: Row): MusicAlbum => ({
    id: s(row.id),
    title: s(row.title),
    artist: s(row.artist),
    artistId: sn(row.artist_id),
    year: nn(row.year),
    count: n(row.count),
    durationMs: n(row.duration_ms),
    provider: row.provider === "plex" ? "plex" : "local",
    label: labelOf(row.stream),
    artwork: artworkPath(row.artwork),
  });
  const toArtist = (row: Row, only: "all" | "local" | "plex" = "all"): MusicArtist => ({
    id: s(row.id),
    name: s(row.name),
    albums: (only === "plex" ? 0 : n(row.local_albums)) + (only === "local" ? 0 : n(row.plex_albums)),
    tracks: (only === "plex" ? 0 : n(row.local_tracks)) + (only === "local" ? 0 : n(row.plex_tracks)),
    providers: [...(n(row.local_tracks) > 0 ? (["local"] as const) : []), ...(n(row.plex_tracks) > 0 ? (["plex"] as const) : [])],
    artwork: artworkPath(row.artwork),
  });
  const trackRow = (key: MusicTrackKey): Row | undefined =>
    key.provider === "local" || key.provider === "plex" ? get(`${TRACK} ${FROM} WHERE t.provider = ? AND t.id = ?`, key.provider, key.id) : undefined;

  const formatOf = (row: Row): string => clean(sn(row.format), 20) || "Unknown";

  function countsNow(): Counts["of"] {
    const day = new Date(nowMs()).setHours(0, 0, 0, 0);
    if (counts?.day === day) return counts.of;
    const found: Counts["of"] = new Map();
    for (const row of all(
      `SELECT source, COUNT(*) AS tracks, COUNT(DISTINCT album_id) AS albums, SUM(added_at >= ?) AS today, SUM(why IS NOT NULL) AS out
       FROM tracks GROUP BY source`,
      day,
    ))
      found.set(s(row.source), { ...NO_COUNT, tracks: n(row.tracks), albums: n(row.albums), today: n(row.today), out: n(row.out) });
    for (const row of all("SELECT source, format, COUNT(*) AS count FROM files WHERE track IS NULL GROUP BY source, format ORDER BY count DESC, format")) {
      const of = found.get(s(row.source)) ?? NO_COUNT;
      found.set(s(row.source), { ...of, unplayable: of.unplayable + n(row.count), formats: [...of.formats, formatOf(row)] });
    }
    counts = { day, of: found };
    return found;
  }

  function toSource(source: StoredSource): MusicSource {
    const count = countsNow().get(source.id);
    const set = statuses.get(source.id);
    let status = set?.status ?? null;
    if (!status && source.provider === "plex" && count && count.tracks > 0 && count.out === count.tracks)
      status = { state: "unreachable", why: s(get("SELECT why FROM tracks WHERE source = ? AND why IS NOT NULL LIMIT 1", source.id)?.why) };
    status ??= { state: "ready", checkedAt: nn(get("SELECT checked_at FROM sources WHERE id = ?", source.id)?.checked_at), addedToday: 0 };
    return {
      id: source.id,
      provider: source.provider,
      name: source.name,
      label: source.label,
      note: source.note,
      tracks: count?.tracks ?? 0,
      status: status.state === "ready" ? { ...status, addedToday: count?.today ?? 0 } : status,
      network: set?.network ?? false,
      unplayable: count?.unplayable ?? 0,
      ...(source.provider === "local" ? { albums: count?.albums ?? 0, unplayableFormats: count?.formats.slice(0, 20) ?? [] } : {}),
      ...(source.held ? { held: true } : {}),
    };
  }

  const ORDER: Readonly<Record<MusicSourceProvider, number>> = { local: 0, plex: 1, web: 2 };
  const sources = (): MusicSource[] => [...labelled().sources].sort((a, b) => ORDER[a.provider] - ORDER[b.provider]).map(toSource);

  const ownLabels = (source: string): string[] =>
    labelled()
      .folderLabels.filter((x) => x.source === source)
      .map((x) => x.path);

  function notBuiltIn(id: string): void {
    if (isBuiltIn(id))
      throw new LibraryError("bad_request", "ShowSteward's starter music always plays on stream. Switch it off on Sources if you don't want it.");
  }

  function knownSource(id: string): StoredSource {
    const source = stored(id);
    if (!source) throw new LibraryError("not_found", "That folder or library is no longer in ShowSteward.");
    return source;
  }

  function setChecked(id: string, at: number): void {
    run(
      "INSERT INTO sources (id, provider, checked_at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET checked_at = excluded.checked_at",
      id,
      id.slice(0, id.indexOf("/")),
      at,
    );
    tell("sources");
  }

  const toFile = (row: Row): IndexedFile => ({
    path: s(row.path),
    name: s(row.name),
    track: sn(row.track),
    format: sn(row.format),
    size: n(row.size),
    mtime: n(row.mtime),
    ino: sn(row.ino),
    missing: nn(row.missing),
    lastSeen: nn(row.last_seen),
  });

  const fromRow = (row: Row, folder: string): LibraryTrack => ({
    id: s(row.id),
    folder,
    file: s(row.file),
    title: s(row.title),
    artist: s(row.artist),
    albumArtist: sn(row.album_artist),
    album: sn(row.album),
    year: nn(row.year),
    disc: nn(row.disc),
    number: nn(row.number),
    durationMs: n(row.duration_ms),
    format: sn(row.format),
    artwork: sn(row.artwork),
    addedAt: n(row.added_at),
  });

  function putFile(source: string, file: IndexedFile): void {
    run(
      "INSERT OR REPLACE INTO files (source, path, name, track, format, size, mtime, ino, missing, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      source,
      file.path,
      file.name,
      file.track,
      file.format,
      file.size,
      file.mtime,
      file.ino,
      file.missing,
      file.lastSeen,
    );
    // One that can't be played changes no track, which is when they are counted again otherwise.
    if (file.track === null) counts = null;
  }

  // ---- putting back what could be read from the file before ----

  function putBack(old: Salvage): void {
    const folders = new Map(old.folders.map((row) => [row.id, s(row.path)] as const));
    const known = new Set(allStored().map((source) => source.id));
    const withFile = new Set(old.files.map((row) => row.track));
    let tracks = 0;
    let bad = 0;
    const each = (rows: readonly Row[], put: (row: Row) => void): void => {
      for (const row of rows) {
        try {
          put(row);
        } catch {
          bad++; // damaged: left out
        }
      }
    };
    transaction(() => {
      each(old.sources, (row) => {
        if (known.has(s(row.id)) && typeof row.checked_at === "number") setChecked(s(row.id), row.checked_at);
      });
      each(old.files, (row) => {
        if (known.has(s(row.source)) && s(row.path)) putFile(s(row.source), { ...toFile(row), name: s(row.name) || (s(row.path).split("/").at(-1) ?? "") });
      });
      each(old.tracks, (row) => {
        const provider = row.provider;
        const source = s(row.source);
        if (!known.has(source) || (provider !== "local" && provider !== "plex") || !s(row.id)) return;
        const folder = folders.get(row.folder) ?? "";
        writeTrack(source, provider, fromRow(row, folder), sn(row.why));
        tracks++;
        // Its file's own row could not be read: the next scan reads the file again, for the same track.
        if (provider === "plex" || withFile.has(row.id)) return;
        const name = s(row.file);
        const file = { path: folder ? `${folder}/${name}` : name, name, track: s(row.id), format: null, size: -1, mtime: 0, ino: null };
        putFile(source, { ...file, missing: null, lastSeen: null });
      });
      each(old.favourites, (row) => {
        if (s(row.id)) run("INSERT OR IGNORE INTO favourites (provider, id, at) VALUES (?, ?, ?)", s(row.provider), s(row.id), n(row.at));
      });
      each(old.exclusions, (row) => {
        if (s(row.id)) run("INSERT OR IGNORE INTO exclusions (provider, id, at) VALUES (?, ?, ?)", s(row.provider), s(row.id), n(row.at));
      });
      each(old.plays, (row) => {
        if (s(row.id))
          run("INSERT OR IGNORE INTO plays (provider, id, count, last) VALUES (?, ?, ?, ?)", s(row.provider), s(row.id), n(row.count), n(row.last));
      });
      // As it was, for when the settings are not the newest ones: `stricter` decides. One with no music directly in it too.
      each(old.folders, (row) => {
        if (!known.has(s(row.source))) return;
        const id = folderId(s(row.source), s(row.path));
        if (row.stream === 0) run("UPDATE folders SET stream = 0 WHERE id = ?", id);
      });
    });
    log.info("the music library was put back", {
      tracks,
      favourites: old.favourites.length,
      excluded: old.exclusions.length,
      played: old.plays.length,
      bad,
    });
  }

  // ---- searching ----

  function search(params: Params<"musicLibrary.search">): Omit<Result<"musicLibrary.search">, "playlists"> {
    const look = words(params.query);
    if (look.length === 0) return { totals: { tracks: 0, albums: 0, artists: 0, playlists: 0 }, tracks: [], albums: [], artists: [], note: null };
    const only = params.source === "all" ? null : params.source;
    const given = { q: look.join(" "), ...Object.fromEntries(look.map((word, i) => [`w${i}`, word])) };
    const named = only ? { ...given, provider: only } : given;
    /** Every word is somewhere in it, or begins a word of it. */
    const has = (column: string): string => look.map((_, i) => `instr(${column}, :w${i}) > 0`).join(" AND ");
    const begins = (column: string): string => look.map((_, i) => `instr(' ' || ${column}, ' ' || :w${i}) > 0`).join(" AND ");
    const from = (table: string): string => (only ? `AND ${table}.provider = :provider` : "");
    const stream = params.streamOnly ? "AND f.stream = 1" : "";

    const tracks = allNamed(
      `${TRACK}, COUNT(*) OVER () AS total, CASE
         WHEN w.title = :q THEN 0
         WHEN substr(w.title, 1, length(:q)) = :q THEN 1
         WHEN instr(' ' || w.title, ' ' || :q) > 0 THEN 2
         WHEN ${begins("w.title")} THEN 3
         WHEN ${begins("w.everything")} THEN 4
         ELSE 5 END AS score
       FROM words w JOIN tracks t ON t.n = w.n JOIN folders f ON f.id = t.folder
       WHERE ${has("w.everything")} ${from("t")} ${stream}
       ORDER BY score, t.list_artist COLLATE NOCASE, t.album, ${IN_ALBUM} LIMIT 100`,
      named,
    );
    const score = (column: string): string =>
      `CASE WHEN ${column} = :q THEN 0 WHEN substr(${column}, 1, length(:q)) = :q THEN 1 WHEN ${begins(column)} THEN 2 ELSE 3 END`;
    const albums = allNamed(
      `SELECT a.*, f.stream, COUNT(*) OVER () AS total FROM albums a JOIN folders f ON f.id = a.folder
       WHERE ${has("a.words")} ${from("a")} ${stream} ORDER BY ${score("a.words")}, a.sort, a.id LIMIT 24`,
      named,
    );
    const artists = allNamed(
      `SELECT r.*, COUNT(*) OVER () AS total FROM artists r WHERE ${has("r.words")} ${only ? `AND r.${only}_tracks > 0` : ""}
       ${params.streamOnly ? `AND EXISTS (SELECT 1 ${FROM} WHERE t.artist_id = r.id AND f.stream = 1 ${from("t")})` : ""}
       ORDER BY ${score("r.words")}, r.sort, r.id LIMIT 24`,
      params.streamOnly ? named : given,
    );
    const offline = only !== "local" && sources().some((x) => x.provider === "plex" && x.status.state === "unreachable");
    return {
      totals: { tracks: n(tracks[0]?.total), albums: n(albums[0]?.total), artists: n(artists[0]?.total), playlists: 0 },
      tracks: tracks.map(toTrack),
      albums: albums.map(toAlbum),
      artists: artists.map((row) => toArtist(row, params.source)),
      note: offline ? "Your Plex server is offline, so its music is shown from the last sync." : null,
    };
  }

  // ---- what readers write through ----

  function writer(id: string, provider: "local" | "plex"): LibraryWriter {
    return {
      upsert(tracks) {
        // A late answer about a source that has since been taken out must not bring its tracks back.
        if (tracks.length === 0 || !stored(id)) return;
        transaction(() => {
          // Why a track can't be played is said on its own (setUnavailable): new details don't change it.
          for (const track of tracks) writeTrack(id, provider, track);
          if (provider === "plex") setChecked(id, nowMs());
        });
        tell("tracks");
      },
      remove(ids, { forget = false } = {}) {
        if (ids.length === 0) return;
        transaction(() => {
          for (const track of ids)
            if (get("SELECT 1 AS yes FROM tracks WHERE provider = ? AND id = ? AND source = ?", provider, track, id)) removeTrack(provider, track, forget);
        });
        tell("tracks");
      },
      setUnavailable(ids, why) {
        const reason = why === null ? null : clean(why);
        const changed = transaction(() => {
          if (ids === "all") return run("UPDATE tracks SET why = ? WHERE source = ? AND why IS NOT ?", reason, id, reason);
          const one = "UPDATE tracks SET why = ? WHERE provider = ? AND id = ? AND source = ? AND why IS NOT ?";
          return ids.reduce((sum, track) => sum + run(one, reason, provider, track, id, reason), 0);
        });
        if (changed > 0) tell("tracks");
      },
      ids: () => all("SELECT id FROM tracks WHERE source = ?", id).map((row) => s(row.id)),
    };
  }

  /**
   * Takes out the tracks of a source that is no longer in the settings. `forget`: the streamer removed it, so
   * its favourites, excluded tracks and play counts go too. Without, they stay, with which file was which track, for if it comes back.
   */
  function takeOut(id: string, forget: boolean): void {
    statuses.delete(id);
    const label = labelInIndex(id);
    if (label) labelsBefore.set(id, label);
    transaction(() => {
      for (const row of all("SELECT DISTINCT artist_id AS id FROM tracks WHERE source = ? AND artist_id IS NOT NULL", id)) dirtyArtists.add(s(row.id));
      for (const table of forget ? MARKS : [])
        run(`DELETE FROM ${table} WHERE EXISTS (SELECT 1 FROM tracks t WHERE t.provider = ${table}.provider AND t.id = ${table}.id AND t.source = ?)`, id);
      run("DELETE FROM words WHERE n IN (SELECT n FROM tracks WHERE source = ?)", id);
      run("DELETE FROM files WHERE source = ? AND (? OR track IS NULL OR missing IS NOT NULL)", id, forget ? 1 : 0);
      // Not the size it has: the file is read again when the source is back.
      run("UPDATE files SET size = -1, mtime = 0, ino = NULL WHERE source = ?", id);
      for (const table of ["albums", "tracks", "folders", "covers"]) run(`DELETE FROM ${table} WHERE source = ?`, id);
      run("DELETE FROM sources WHERE id = ?", id);
      folderIds.clear();
    });
    tell("tracks");
  }

  const state = (): string => deps.settings.status(musicLibraryArea).state;
  /** Whether the settings say what there is: a locked or damaged file is not an empty one. */
  const settled = (): boolean => !["unreadable", "too-new", "reset"].includes(state());

  /** The settings can change from outside (a backup put back) and name fewer sources. The starter music is known while it is on. */
  function forgetUnknown(): void {
    if (!settled()) return;
    const known = new Set(allStored().map((source) => source.id));
    for (const row of all("SELECT DISTINCT source FROM folders")) if (!known.has(s(row.source))) takeOut(s(row.source), false);
  }

  /**
   * What was put in place from outside (a backup, "Start fresh"), with the Plex libraries and web player
   * sites as they are now: which of those are in use is kept by their own settings, not here. Their labels are
   * the ones put in place. `whole`: what was here did not say which there are, as the file could not be read.
   */
  function withOthers(now: MusicLibrarySettings, was: MusicLibrarySettings, whole: boolean): MusicLibrarySettings {
    const here = was.sources.filter((source) => source.provider !== "local");
    const sources = now.sources.filter((source) => source.provider === "local" || !whole || here.some((x) => x.id === source.id));
    return { ...now, sources: [...sources, ...here.filter((source) => !sources.some((x) => x.id === source.id))] };
  }

  const files: FileIndex = {
    list: (source) => all("SELECT * FROM files WHERE source = ?", source).map(toFile),
    of(track) {
      const row = get("SELECT * FROM files WHERE track = ?", track);
      return row ? { source: s(row.source), file: toFile(row) } : null;
    },
    at(source, file) {
      const row = get("SELECT * FROM files WHERE source = ? AND path = ?", source, file);
      return row ? toFile(row) : null;
    },
    named: (name) =>
      all("SELECT source, path, track FROM files WHERE name = ? AND missing IS NULL LIMIT 200", name).map((row) => ({
        source: s(row.source),
        path: s(row.path),
        track: sn(row.track),
      })),
    sameAs: (size, mtime) =>
      all("SELECT * FROM files WHERE size = ? AND mtime = ? AND track IS NOT NULL LIMIT 50", size, mtime).map((row) => ({
        source: s(row.source),
        file: toFile(row),
      })),
    cover(source, folder) {
      const row = get("SELECT name, size, mtime, artwork FROM covers WHERE source = ? AND folder = ?", source, folder);
      return row ? { name: s(row.name), size: n(row.size), mtime: n(row.mtime), artwork: sn(row.artwork) } : null;
    },
    setCover(source, folder, cover) {
      run(
        "INSERT OR REPLACE INTO covers (source, folder, name, size, mtime, artwork) VALUES (?, ?, ?, ?, ?, ?)",
        source,
        folder,
        cover.name,
        cover.size,
        Math.trunc(cover.mtime),
        cover.artwork,
      );
    },
    coverable: (source, folder, was) =>
      all(
        "SELECT t.id FROM folders d JOIN tracks t ON t.folder = d.id WHERE d.source = ? AND d.path = ? AND t.provider = 'local' AND (t.artwork IS NULL OR t.artwork = ?)",
        source,
        folder,
        was,
      ).map((row) => s(row.id)),
    songsIn: (source, folder) =>
      all(
        "SELECT f.track, f.path, t.title, t.artist FROM folders d JOIN tracks t ON t.folder = d.id JOIN files f ON f.track = t.id WHERE d.source = ? AND d.path = ? AND t.provider = 'local'",
        source,
        folder,
      ).map((row) => ({ track: s(row.track), path: s(row.path), title: s(row.title), artist: s(row.artist) })),
    setArtwork(tracks, artwork) {
      transaction(() => {
        for (const id of tracks) {
          const row = get("SELECT album_id, artist_id FROM tracks WHERE provider = 'local' AND id = ?", id);
          if (!row || run("UPDATE tracks SET artwork = ? WHERE provider = 'local' AND id = ?", artwork, id) === 0) continue;
          if (typeof row.album_id === "string") dirtyAlbums.add(row.album_id);
          if (typeof row.artist_id === "string") dirtyArtists.add(row.artist_id);
        }
      });
      tell("tracks");
    },
    put: putFile,
    remove(source, paths) {
      transaction(() => {
        for (const file of paths) run("DELETE FROM files WHERE source = ? AND path = ?", source, file);
      });
      tell("tracks");
    },
    move(track, to) {
      const row = get("SELECT * FROM tracks WHERE provider = 'local' AND id = ?", track);
      if (!row || !stored(to.source)) return null;
      const joined = transaction(() => {
        // Anything the index had for the file there now is the same song, found before it was recognised.
        const there = sn(get("SELECT track FROM files WHERE source = ? AND path = ?", to.source, to.file.path)?.track);
        if (there !== null && there !== track) {
          for (const table of ["favourites", "exclusions"]) {
            const mark = get(`SELECT at FROM ${table} WHERE provider = 'local' AND id = ?`, there);
            if (mark) run(`INSERT OR IGNORE INTO ${table} (provider, id, at) VALUES ('local', ?, ?)`, track, n(mark.at));
          }
          const heard = get("SELECT count, last FROM plays WHERE provider = 'local' AND id = ?", there);
          if (heard) run(ADD_PLAYS, "local", track, n(heard.count), n(heard.last));
          removeTrack("local", there, true);
        }
        run("DELETE FROM files WHERE track = ?", track);
        putFile(to.source, { ...to.file, track });
        writeTrack(to.source, "local", { ...fromRow(row, parentOf(to.file.path)), file: to.file.name }, null);
        return there !== null && there !== track ? there : null;
      });
      tell("tracks");
      return joined;
    },
    refreshAvailability(source) {
      const gone = "CASE WHEN id IN (SELECT track FROM files WHERE source = ?1 AND missing IS NOT NULL AND track IS NOT NULL) THEN ?2 END";
      if (run(`UPDATE tracks SET why = ${gone} WHERE source = ?1 AND why IS NOT ${gone}`, source, MISSING_WHY) > 0) tell("tracks");
    },
    newId(source, file) {
      for (let i = 1; ; i++) {
        const id = shortHash([source, file, ...(i > 1 ? [String(i)] : [])].join("\u0000"));
        // Taken: the file that was here first has since moved, and its track still goes by this.
        if (!get("SELECT 1 AS yes FROM tracks WHERE provider = 'local' AND id = ?1 UNION SELECT 1 FROM files WHERE track = ?1", id)) return id;
      }
    },
  };

  let unsubscribe: (() => void) | null = null;

  /** Whether the settings are the streamer's newest: not a backup's, or none, in place of a file that was locked or damaged. */
  const newest = (): boolean => !["unreadable", "too-new", "reset", "restored"].includes(state());
  /** Saves the labels that were kept, once the settings can be saved. */
  function saveKept(): void {
    const strict = kept;
    if (strict && !["unreadable", "too-new"].includes(state())) void save(() => strict);
  }

  return {
    async open() {
      const file = path.join(deps.dir, "library.db");
      try {
        // A moment for whoever has it open (an antivirus, a backup) to let go.
        let opened: ReturnType<typeof openDatabase> | null = null;
        for (let attempt = 1; !opened; attempt++) {
          try {
            opened = openDatabase(file, { now: nowMs(), logger: log });
          } catch (err) {
            if (attempt >= 5) throw err;
            await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
          }
        }
        db.close();
        db = opened.db;
        statements.clear();
        folderIds.clear();
        counts = null;
        problem = null;
        if (opened.salvage) putBack(opened.salvage);
        opened.finish();
      } catch (err) {
        problem = NOT_SAVED;
        log.error("the music library's file could not be opened", { error: err });
      }
      const labels = (now: MusicLibrarySettings): string => JSON.stringify([now.sources.map((x) => [x.id, x.label]), now.folderLabels, now.starterMusic]);
      let applied = labels(prefs());
      forgetUnknown();
      const strict = newest() ? prefs() : stricter(prefs());
      kept = strict === prefs() ? null : strict;
      for (const source of prefs().sources) relabel(source.id);
      let was = prefs();
      let wasSettled = settled();
      // Every change comes through here, from a window or from outside (a backup put back).
      const changed = deps.settings.subscribe(musicLibraryArea, (now) => {
        if (!ours) {
          const all = withOthers(now, was, wasSettled);
          const whole = newest() ? all : stricter(all);
          if (JSON.stringify(whole) !== JSON.stringify(now)) return void save(() => whole);
        }
        const wasKept = kept !== null;
        kept = null;
        for (const source of was.sources) if (!now.sources.some((x) => x.id === source.id)) labelsBefore.set(source.id, source.label);
        was = now;
        wasSettled = settled();
        const next = labels(now);
        if (next !== applied || wasKept) {
          applied = next;
          forgetUnknown();
          for (const source of now.sources) relabel(source.id);
        }
        tell("sources");
        // The settings are what the streamer changes: said now, or a page opened before the next tell is given the ones from before.
        sayAll([...sourceListeners]);
      });
      const replaced = deps.settings.onReplaced((areas) => {
        if (areas.includes(musicLibraryArea.name)) saveKept();
      });
      unsubscribe = () => {
        changed();
        replaced();
      };
      saveKept();
      if (problem) return;
      const used = all("SELECT DISTINCT artwork FROM tracks WHERE artwork IS NOT NULL").map((row) => s(row.artwork));
      void deps.artwork.sweep(used).catch((err: unknown) => log.warn("old album pictures were not deleted", { error: err }));
    },

    close() {
      unsubscribe?.();
      unsubscribe = null;
      telling?.();
      telling = null;
      statements.clear();
      folderIds.clear();
      try {
        db.close();
      } catch {
        // Closed already.
      }
      // Anything still asking gets an empty library, not an error.
      db = memoryDatabase();
    },

    health: () => (problem ? { state: "degraded", reason: problem } : { state: "ok" }),
    saved: () => saving,

    artwork: deps.artwork,
    files,
    transaction,
    done: (what) => get("SELECT 1 AS yes FROM one_offs WHERE what = ?", what) !== undefined,
    setDone(what) {
      run("INSERT OR IGNORE INTO one_offs (what) VALUES (?)", what);
    },

    source(source: LibrarySource) {
      register(source);
      return writer(source.id, source.provider);
    },
    registerSource: register,
    storedSource: stored,
    storedSources: (provider) => allStored().filter((source) => !provider || source.provider === provider),
    renameSource(id, name) {
      knownSource(id);
      void save((now) => ({ ...now, sources: now.sources.map((x) => (x.id === id ? { ...x, name } : x)) }));
    },
    releaseSource(id) {
      knownSource(id);
      void save((now) => ({ ...now, sources: now.sources.map(({ held, ...x }) => (held && x.id !== id ? { ...x, held } : x)) }));
    },

    removeSource(id, { forget = false } = {}) {
      // First, while what it has is still known: the change of the settings takes it out without forgetting.
      takeOut(id, forget);
      void save((now) => ({ ...now, sources: now.sources.filter((x) => x.id !== id), folderLabels: now.folderLabels.filter((x) => x.source !== id) }));
      if (forget) labelsBefore.delete(id);
    },

    async setLabel({ source, path: folder = "", label }) {
      notBuiltIn(source);
      knownSource(source);
      if (folder === "") {
        if (label === null) throw new LibraryError("bad_request", "Choose a label.");
        return setSourceLabel(source, label);
      }
      return save((now) => {
        const others = now.folderLabels.filter((x) => x.source !== source || x.path !== folder);
        return { ...now, folderLabels: label === null ? others : [...others, { source, path: folder, label }] };
      });
    },
    async setNote({ source, note }) {
      notBuiltIn(source);
      knownSource(source);
      return save((now) => ({ ...now, sources: now.sources.map((x) => (x.id === source ? { ...x, note: clean(note, MUSIC_LIMITS.note) } : x)) }));
    },
    sourceLabel: (source) => labelled().sources.find((x) => x.id === source)?.label ?? "stream",
    setSourceLabel(source, label) {
      // Not for a source it does not have: "Do not stream" must not be lost without a word.
      if (knownSource(source).label !== label) void setSourceLabel(source, label);
    },
    folderLabel: (source, folder) => labeller(source)(folder),
    ownLabels,
    moveFolderLabels(source, moves) {
      if (moves.length === 0) return;
      const to = new Map(moves.map((move) => [move.from, move.to]));
      const moved = new Set(to.values());
      void save((now) => ({
        ...now,
        folderLabels: now.folderLabels
          .filter((x) => x.source !== source || !moved.has(x.path))
          .map((x) => (x.source === source ? { ...x, path: to.get(x.path) ?? x.path } : x)),
      }));
    },

    setStatus(id, status, more) {
      statuses.set(id, { status, network: more?.network ?? statuses.get(id)?.network ?? false });
      tell("sources");
    },
    setChecked,
    sources,
    onSources(listener) {
      sourceListeners.add(listener);
      return () => sourceListeners.delete(listener);
    },
    starter: () =>
      deps.starter ? { on: prefs().starterMusic, tracks: prefs().starterMusic ? (countsNow().get(STARTER_MUSIC_SOURCE)?.tracks ?? 0) : 0 } : null,
    async setStarter(on) {
      if (!deps.starter) throw new LibraryError("bad_request", "This copy of ShowSteward has no starter music.");
      if (prefs().starterMusic === on) return;
      const saved = save((now) => ({ ...now, starterMusic: on }));
      // Out at once, so nothing of it plays once it is off; its marks are kept for when it is back.
      if (!on) takeOut(STARTER_MUSIC_SOURCE, false);
      tell("sources");
      await saved;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // ---- what the player asks ----

    select(selection: Exclude<MusicSelection, { kind: "playlist" }>) {
      switch (selection.kind) {
        case "tracks":
          return selection.tracks.map(trackRow).flatMap((row) => (row ? [toRef(row)] : []));
        case "album":
          return all(`${TRACK} ${FROM} WHERE t.album_id = ? ORDER BY ${IN_ALBUM}`, selection.id).map(toRef);
        case "artist":
          return all(`${TRACK} ${FROM} LEFT JOIN albums a ON a.id = t.album_id WHERE t.artist_id = ? ORDER BY ${IN_ARTIST}`, selection.id).map(toRef);
        case "folder":
          return all(
            `${TRACK} ${FROM} WHERE t.source = ?1 AND (?2 = '' OR f.path = ?2 OR substr(f.path, 1, length(?2) + 1) = ?2 || '/') ORDER BY ${IN_FOLDERS}`,
            selection.source,
            selection.path,
          ).map(toRef);
        case "favourites":
          return all(`${TRACK} ${FROM} JOIN favourites v ON v.provider = t.provider AND v.id = t.id ORDER BY v.at DESC, t.n`).map(toRef);
      }
    },
    rows: (keys) =>
      keys.map((key) => {
        const row = trackRow(key);
        return row ? toTrack(row) : null;
      }),
    any: () => get("SELECT 1 AS yes FROM tracks LIMIT 1") !== undefined,
    all: (provider) =>
      (provider === "local"
        ? all(`${TRACK} ${FROM} WHERE t.provider = 'local' ORDER BY t.source, ${IN_FOLDERS}`)
        : all(`${TRACK} ${FROM} LEFT JOIN albums a ON a.id = t.album_id WHERE t.provider = 'plex' ORDER BY t.list_artist COLLATE NOCASE, ${IN_ARTIST}`)
      ).map(toRef),
    standing: () =>
      all(
        `SELECT t.provider, t.id, t.why, f.stream, EXISTS (SELECT 1 FROM exclusions x WHERE x.provider = t.provider AND x.id = t.id) AS excluded ${FROM}`,
      ).map((row) => ({
        provider: s(row.provider),
        id: s(row.id),
        label: labelOf(row.stream),
        why: sn(row.why),
        excluded: row.excluded === 1,
      })),
    excluded: (key) => get("SELECT 1 AS yes FROM exclusions WHERE provider = ? AND id = ?", key.provider, key.id) !== undefined,
    label(key) {
      // A web player site is a source of its own ("web/<site>"), with no tracks.
      if (key.provider === "web") return stored(`web/${key.id}`)?.label ?? "stream";
      const row = trackRow(key);
      // Not in the library: nobody has said viewers may hear it.
      return row ? labelOf(row.stream) : "listen-only";
    },
    played(key, at) {
      if (key.provider !== "local" && key.provider !== "plex") return;
      run(ADD_PLAYS, key.provider, key.id, 1, ms(at));
      tell("marks");
    },
    track(key) {
      const row = get(
        "SELECT t.*, f.path AS folder_path FROM tracks t JOIN folders f ON f.id = t.folder WHERE t.provider = ? AND t.id = ?",
        key.provider,
        key.id,
      );
      return row ? { ...fromRow(row, s(row.folder_path)), source: s(row.source), why: sn(row.why) } : null;
    },

    // ---- the windows' lists ----

    overview() {
      const listed = sources();
      const total = get(
        `SELECT COUNT(*) AS tracks, SUM(t.provider = 'local') AS local, SUM(f.stream) AS stream,
           SUM(t.provider = 'local' AND t.why IS NOT NULL) AS missing ${FROM}`,
      );
      return {
        tracks: n(total?.tracks),
        localTracks: n(total?.local),
        plexTracks: n(total?.tracks) - n(total?.local),
        folders: listed.filter((x) => x.provider === "local").length,
        plexLibraries: listed.filter((x) => x.provider === "plex").length,
        streamTracks: n(total?.stream),
        // The starter music too while it is on: it is always "Play on stream".
        streamSources: listed.filter((x) => x.provider !== "web" && x.label === "stream").length + (builtIn() ? 1 : 0),
        notForStreamTracks: n(total?.tracks) - n(total?.stream),
        missing: n(total?.missing),
        excluded: n(get(`SELECT COUNT(*) AS total FROM tracks t JOIN ${EXCLUDED}`)?.total),
        recentlyPlayed: all(`${TRACK} ${FROM} JOIN plays p ON p.provider = t.provider AND p.id = t.id ORDER BY p.last DESC LIMIT 12`).map(toTrack),
        recentlyAdded: all(`${ALBUM} ORDER BY a.added_at DESC, a.sort, a.id LIMIT 12`).map(toAlbum),
      };
    },

    songs({ source, offset, limit }) {
      const where = source === "all" ? "" : `WHERE provider = '${source}'`;
      return {
        total: n(get(`SELECT COUNT(*) AS total FROM tracks ${where}`)?.total),
        // Which ones first, so only a page of them is looked up in full.
        tracks: all(
          `${TRACK} ${FROM} WHERE t.n IN (SELECT n FROM tracks ${where} ORDER BY title COLLATE NOCASE, n LIMIT ? OFFSET ?)
           ORDER BY t.title COLLATE NOCASE, t.n`,
          limit,
          offset,
        ).map(toTrack),
      };
    },
    artists({ source, query = "", offset, limit }) {
      const look = words(query);
      const where = whereAll([...(source === "all" ? [] : [`${source}_tracks > 0`]), ...look.map(() => "instr(words, ?) > 0")]);
      return {
        total: n(get(`SELECT COUNT(*) AS total FROM artists ${where}`, ...look)?.total),
        artists: all(`SELECT * FROM artists ${where} ORDER BY sort, id LIMIT ? OFFSET ?`, ...look, limit, offset).map((row) => toArtist(row, source)),
      };
    },
    artist(id) {
      const artist = get("SELECT * FROM artists WHERE id = ?", id);
      if (!artist) throw new LibraryError("not_found", "That artist is no longer in your library.");
      const mine = `${ALBUM} WHERE a.id IN (SELECT album_id FROM tracks WHERE artist_id = ?) ORDER BY a.year IS NULL, a.year DESC, a.sort, a.id LIMIT 500`;
      return {
        artist: toArtist(artist),
        albums: all(mine, id).map(toAlbum),
        tracks: all(`${TRACK} ${FROM} LEFT JOIN albums a ON a.id = t.album_id WHERE t.artist_id = ? ORDER BY ${IN_ARTIST} LIMIT 2000`, id).map(toTrack),
      };
    },
    albums({ source, sort, query = "", offset, limit }) {
      const look = words(query);
      const where = whereAll([...(source === "all" ? [] : [`a.provider = '${source}'`]), ...look.map(() => "instr(a.words, ?) > 0")]);
      const order = sort === "title" ? "a.sort, a.artist, a.id" : "a.added_at DESC, a.sort, a.id";
      return {
        total: n(get(`SELECT COUNT(*) AS total FROM albums a ${where}`, ...look)?.total),
        albums: all(`${ALBUM} ${where} ORDER BY ${order} LIMIT ? OFFSET ?`, ...look, limit, offset).map(toAlbum),
      };
    },
    album(id) {
      const album = get(`${ALBUM} WHERE a.id = ?`, id);
      if (!album) throw new LibraryError("not_found", "That album is no longer in your library.");
      const formats = all("SELECT DISTINCT format FROM tracks WHERE album_id = ? LIMIT 2", id);
      return {
        album: toAlbum(album),
        where: stored(s(album.source))?.name ?? "",
        format: formats.length === 1 ? sn(formats[0]?.format) : null,
        tracks: all(`${TRACK} ${FROM} WHERE t.album_id = ? ORDER BY ${IN_ALBUM} LIMIT 1000`, id).map((row) => ({
          number: nn(row.number),
          track: toTrack(row),
        })),
      };
    },
    search,
    favourites({ offset, limit }) {
      const liked = "favourites v ON v.provider = t.provider AND v.id = t.id";
      return {
        total: n(get(`SELECT COUNT(*) AS total FROM tracks t JOIN ${liked}`)?.total),
        tracks: all(`${TRACK} ${FROM} JOIN ${liked} ORDER BY v.at DESC, t.n LIMIT ? OFFSET ?`, limit, offset).map(toTrack),
      };
    },
    setFavourite({ tracks, on }) {
      if (problem) throw new LibraryError("unavailable", problem);
      const at = nowMs();
      transaction(() => {
        for (const key of tracks) {
          if (!on) run("DELETE FROM favourites WHERE provider = ? AND id = ?", key.provider, key.id);
          else if (trackRow(key)) run("INSERT OR IGNORE INTO favourites (provider, id, at) VALUES (?, ?, ?)", key.provider, key.id, at);
        }
      });
      tell("marks");
    },
    excludedTracks: ({ offset, limit }) => ({
      total: n(get(`SELECT COUNT(*) AS total FROM tracks t JOIN ${EXCLUDED}`)?.total),
      tracks: all(`${TRACK}, x.at ${FROM} JOIN ${EXCLUDED} ORDER BY x.at DESC, t.n LIMIT ? OFFSET ?`, limit, offset).map((row) => ({
        track: toTrack(row),
        at: n(row.at),
      })),
    }),
    setExcluded({ tracks, on }) {
      if (problem) throw new LibraryError("unavailable", problem);
      const at = nowMs();
      const changed = transaction(() =>
        tracks.reduce((sum, key) => {
          if (!on) return sum + run("DELETE FROM exclusions WHERE provider = ? AND id = ?", key.provider, key.id);
          return trackRow(key) ? sum + run("INSERT OR IGNORE INTO exclusions (provider, id, at) VALUES (?, ?, ?)", key.provider, key.id, at) : sum;
        }, 0),
      );
      if (changed > 0) tell("tracks");
      return changed;
    },

    folder({ source, path: at }) {
      const of = knownSource(source);
      const label = labeller(source);
      const under = at === "" ? "" : `${at}/`;
      const inside = new Map<string, number>();
      const count = (folder: string, tracks: number): void => {
        if (folder === at || !folder.startsWith(under)) return;
        const name = folder.slice(under.length).split("/")[0] ?? "";
        inside.set(name, (inside.get(name) ?? 0) + tracks);
      };
      for (const row of all("SELECT f.path, COUNT(*) AS count FROM folders f JOIN tracks t ON t.folder = f.id WHERE f.source = ? GROUP BY f.id", source))
        count(s(row.path), n(row.count));
      const unplayable: { file: string; format: string }[] = [];
      for (const row of all("SELECT path, name, format FROM files WHERE source = ? AND track IS NULL ORDER BY path", source)) {
        const folder = parentOf(s(row.path));
        count(folder, 0);
        if (folder === at) unplayable.push({ file: clean(s(row.name)), format: formatOf(row) });
      }
      const own = new Set(ownLabels(source));
      const folders = [...inside]
        .map(([name, tracks]) => ({ name, path: under + name, tracks, label: label(under + name), ownLabel: own.has(under + name), sort: sortKey(name) }))
        .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : a.name < b.name ? -1 : 1))
        .slice(0, 2000)
        .map(({ sort: _, ...folder }) => folder);
      return {
        source: toSource(of),
        path: at,
        label: label(at),
        folders,
        tracks: all(`${TRACK} ${FROM} WHERE f.source = ? AND f.path = ? ORDER BY t.file_sort, t.n LIMIT 2000`, source, at).map((row) => ({
          file: s(row.file),
          track: toTrack(row),
        })),
        unplayable: unplayable.slice(0, 500),
      };
    },
  };
}
