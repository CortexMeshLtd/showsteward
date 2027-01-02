/**
 * The index's file: `<data>/music/library.db`, on Node's built-in SQLite (decision record 9).
 *
 * The index can always be made again from the folders and the Plex server, so there are no
 * migrations: a file with another schema version, or a damaged one, is moved aside, a new one is
 * made, and what can still be read is carried over. That keeps the streamer's favourites, excluded
 * tracks and play history, each track's id (playlists hold those) and when it was added, so most files
 * need not be read again.
 *
 * A file that could not be opened for another reason (locked, no permission, disk full) is not
 * damaged: it is left alone and the caller is told.
 *
 * The file can also come out of a backup somebody else made (decision 67). ShowSteward's own holds only tables and
 * indexes, so one with anything that acts by itself (a trigger, a view, a virtual table) is refused before it is put in
 * place, and every connection is told not to trust what a file's own schema asks for.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { atWorkOn, type Logger } from "../ports/index.js";

/** Raise it on any change to the tables: the file is then made again. */
export const SCHEMA_VERSION = 1;

/** Tracks the streamer never wants to hear again. Not in the first files: one that is opened gets it. */
const EXCLUSIONS =
  "CREATE TABLE IF NOT EXISTS exclusions (provider TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (provider, id)) WITHOUT ROWID;";
/**
 * Work done once on an index, by its name (putting right what an older ShowSteward wrote). Not in the
 * first files either, and not carried over when the file is made again: the work is then done again.
 */
const ONE_OFFS = "CREATE TABLE IF NOT EXISTS one_offs (what TEXT PRIMARY KEY) WITHOUT ROWID;";
/**
 * The picture beside the music in each folder (cover.jpg, folder.jpg, front.jpg) as it was last read, and the
 * picture it gave: so a cover that is changed is read again and given to the tracks that had the old one. Not in
 * the first files either, and not carried over: without it, each cover is only read once more.
 */
const COVERS =
  "CREATE TABLE IF NOT EXISTS covers (source TEXT NOT NULL, folder TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, mtime INTEGER NOT NULL, artwork TEXT, PRIMARY KEY (source, folder)) WITHOUT ROWID;";

const SCHEMA = `
CREATE TABLE sources (id TEXT PRIMARY KEY, provider TEXT NOT NULL, checked_at INTEGER) WITHOUT ROWID;
CREATE TABLE folders (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL, path TEXT NOT NULL, sort TEXT NOT NULL,
  stream INTEGER NOT NULL, UNIQUE (source, path)
);
CREATE TABLE tracks (
  n INTEGER PRIMARY KEY, provider TEXT NOT NULL, id TEXT NOT NULL, source TEXT NOT NULL, folder INTEGER NOT NULL,
  file TEXT NOT NULL, file_sort TEXT NOT NULL, title TEXT NOT NULL, artist TEXT NOT NULL, album_artist TEXT, album TEXT,
  year INTEGER, disc INTEGER, number INTEGER, duration_ms INTEGER NOT NULL, format TEXT, artwork TEXT, added_at INTEGER NOT NULL,
  why TEXT, list_artist TEXT NOT NULL, artist_id TEXT, album_id TEXT, UNIQUE (provider, id)
);
CREATE INDEX tracks_album ON tracks (album_id);
CREATE INDEX tracks_artist ON tracks (artist_id);
CREATE INDEX tracks_folder ON tracks (folder);
CREATE INDEX tracks_source ON tracks (source);
CREATE TABLE words (n INTEGER PRIMARY KEY, title TEXT NOT NULL, everything TEXT NOT NULL);
CREATE TABLE albums (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, provider TEXT NOT NULL, folder INTEGER NOT NULL, title TEXT NOT NULL, artist TEXT NOT NULL,
  artist_id TEXT, year INTEGER, count INTEGER NOT NULL, duration_ms INTEGER NOT NULL, artwork TEXT, added_at INTEGER NOT NULL,
  sort TEXT NOT NULL, words TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE artists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, sort TEXT NOT NULL, words TEXT NOT NULL, artwork TEXT,
  local_tracks INTEGER NOT NULL, plex_tracks INTEGER NOT NULL, local_albums INTEGER NOT NULL, plex_albums INTEGER NOT NULL
) WITHOUT ROWID;
-- Every music file in the watched folders. "track" is null for one that can't be played ("format" says why).
CREATE TABLE files (
  source TEXT NOT NULL, path TEXT NOT NULL, name TEXT NOT NULL, track TEXT, format TEXT,
  size INTEGER NOT NULL, mtime INTEGER NOT NULL, ino TEXT, missing INTEGER, last_seen INTEGER, PRIMARY KEY (source, path)
) WITHOUT ROWID;
CREATE INDEX files_track ON files (track);
CREATE INDEX files_name ON files (name);
CREATE INDEX files_size ON files (size, mtime);
CREATE TABLE favourites (provider TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (provider, id)) WITHOUT ROWID;
CREATE TABLE plays (provider TEXT NOT NULL, id TEXT NOT NULL, count INTEGER NOT NULL, last INTEGER NOT NULL, PRIMARY KEY (provider, id)) WITHOUT ROWID;
CREATE INDEX plays_last ON plays (last);
${EXCLUSIONS}
${ONE_OFFS}
${COVERS}
`;

export type Row = Record<string, unknown>;

/** What could be read from the file before. */
export interface Salvage {
  sources: Row[];
  folders: Row[];
  tracks: Row[];
  files: Row[];
  favourites: Row[];
  plays: Row[];
  exclusions: Row[];
}
const CARRIED = ["sources", "folders", "tracks", "files", "favourites", "plays", "exclusions"] as const;

export interface OpenedDatabase {
  db: DatabaseSync;
  /** Why the file was made again; null when it was opened as it was, or is the first one. */
  rebuilt: "damaged" | "version" | null;
  /** What to put back into it. Call `finish` when that is done: until then the next start does it all again. */
  salvage: Salvage | null;
  finish(): void;
}

/** SQLITE_CORRUPT and SQLITE_NOTADB: what is in the file is damaged. */
export function isDamage(err: unknown): boolean {
  const code = (err as { errcode?: unknown } | null)?.errcode;
  return typeof code === "number" && ((code & 0xff) === 11 || (code & 0xff) === 26);
}

function prepare(db: DatabaseSync): void {
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000;");
}

/** Opens a file that may have come from somewhere else: nothing in its schema may call a function that reaches out of the file. */
function connect(file: string, options: { timeout: number; readOnly?: boolean }): DatabaseSync {
  const db = new DatabaseSync(file, options);
  db.exec("PRAGMA trusted_schema = OFF");
  return db;
}

/** Why an index out of a backup can't be used, or null: it can't be read, or it holds more than tables and indexes. */
export function arrivingDatabaseProblem(file: string): string | null {
  let db: DatabaseSync | null = null;
  try {
    db = connect(file, { timeout: 2000, readOnly: true });
    const parts = db.prepare("SELECT type, sql FROM sqlite_schema").all() as { type?: unknown; sql?: unknown }[];
    const odd = parts.some((p) => (p.type !== "table" && p.type !== "index") || (typeof p.sql === "string" && /^\s*CREATE\s+VIRTUAL\b/i.test(p.sql)));
    return odd ? "it holds more than a music library does" : null;
  } catch {
    return "it can't be read";
  } finally {
    try {
      db?.close();
    } catch {
      // It was damaged: nothing to lose.
    }
  }
}

export function memoryDatabase(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  return db;
}

const version = (db: DatabaseSync): number => Number((db.prepare("PRAGMA user_version").get() as { user_version?: unknown } | undefined)?.user_version ?? 0);

/** Every row that can be read: from the start, and from the end back to where the damage is. */
function readTable(db: DatabaseSync, table: string): Row[] {
  const rows: Row[] = [];
  try {
    for (const row of db.prepare(`SELECT * FROM ${table}`).iterate()) rows.push({ ...row });
    return rows;
  } catch {
    // The rest is read from the other end.
  }
  const back: Row[] = [];
  const seen = new Set(rows.map((row) => JSON.stringify(row)));
  const key = table === "tracks" ? "n" : table === "folders" || table === "sources" ? "id" : table === "files" ? "source DESC, path" : "provider DESC, id";
  try {
    for (const row of db.prepare(`SELECT * FROM ${table} ORDER BY ${key} DESC`).iterate()) {
      if (seen.has(JSON.stringify(row))) break;
      back.push({ ...row });
    }
  } catch {
    // That is all there is.
  }
  return rows.concat(back.reverse());
}

function salvageFrom(file: string, log: Logger): Salvage | null {
  let db: DatabaseSync | null = null;
  try {
    db = connect(file, { timeout: 2000 });
    const found: Partial<Salvage> = {};
    for (const table of CARRIED) found[table] = readTable(db, table);
    return found as Salvage;
  } catch (err) {
    log.warn("nothing could be read from the old music library file", { error: err });
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // It was damaged: nothing to lose.
    }
  }
}

const ASIDE = /^library\.old-\d+\.db$/;
/** Windows: an antivirus or a sync program can hold a file for a moment. */
function moveFile(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      if (attempt >= 10 || !["EPERM", "EBUSY", "EACCES"].includes(code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * attempt);
    }
  }
}

/** Opens the file, checks it, and makes it again when it has to. Throws when it can't be opened at all. */
export function openDatabase(file: string, options: { now: number; logger: Logger }): OpenedDatabase {
  const log = options.logger;
  const dir = path.dirname(file);
  mkdirSync(dir, { recursive: true });

  let why: "damaged" | "version" | "unfinished" | null = null;
  if (existsSync(file)) {
    let db: DatabaseSync | null = null;
    try {
      db = connect(file, { timeout: 2000 });
      const found = version(db);
      if (found === SCHEMA_VERSION) {
        const check = db.prepare("PRAGMA quick_check(1)").get() as { quick_check?: unknown } | undefined;
        if (check?.quick_check === "ok") {
          prepare(db);
          db.exec(EXCLUSIONS + ONE_OFFS + COVERS);
          return { db, rebuilt: null, salvage: null, finish: () => undefined };
        }
        why = "damaged";
      } else why = found === 0 ? "unfinished" : "version";
    } catch (err) {
      if (!isDamage(err)) {
        db?.close();
        throw err;
      }
      why = "damaged";
    }
    try {
      db?.close();
    } catch {
      // Damaged.
    }
  }

  const asides = (): string[] =>
    readdirSync(dir)
      .filter((name) => ASIDE.test(name))
      .sort();
  let old: string | null = null;
  if (why === "unfinished") {
    // The app ended while it was being made again: what it was made from is still beside it.
    for (const end of ["", "-wal", "-shm"]) rmSync(file + end, { force: true });
    const last = asides().at(-1);
    old = last ? path.join(dir, last) : null;
  } else if (why) {
    old = path.join(dir, `library.old-${String(options.now).padStart(14, "0")}.db`);
    moveFile(file, old);
    // What was written last may still be in the log beside it.
    if (existsSync(`${file}-wal`)) moveFile(`${file}-wal`, `${old}-wal`);
    rmSync(`${file}-shm`, { force: true });
    log.warn("the music library file is made again", { why });
  }
  const salvage = old ? salvageFrom(old, log) : null;

  const db = connect(file, { timeout: 2000 });
  prepare(db);
  db.exec(`BEGIN; ${SCHEMA} COMMIT;`);
  const damaged = why === "damaged";
  return {
    db,
    rebuilt: why === null ? null : why === "version" ? "version" : "damaged",
    salvage,
    finish() {
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      // A damaged file is kept, the newest one only, in case something else can still be read from it.
      const keep = damaged && old ? path.basename(old) : null;
      for (const name of asides()) {
        if (name === keep) continue;
        for (const end of ["", "-wal", "-shm"]) rmSync(path.join(dir, name + end), { force: true });
      }
    },
  };
}

/** The index's file name in the music folder (`<data>/music/library.db`). A restore puts one in place before the library opens. */
export const LIBRARY_DB_FILE = "library.db";

/**
 * Decision 67: a consistent copy of the index for a backup, with `VACUUM INTO` on a connection of its own that
 * only reads, so the library carries on meanwhile. It runs in a worker thread, so a big index never holds up the
 * Core (alerts and chat keep moving while a backup is made during a stream). Resolves false when there is no
 * index yet; rejects when it can't be read. `to` must not exist yet.
 */
export function snapshotDatabase(from: string, to: string): Promise<boolean> {
  if (!existsSync(from)) return Promise.resolve(false);
  const copied = new Promise<boolean>((resolve, reject) => {
    const worker = new Worker(SNAPSHOT_WORKER, { eval: true, workerData: { from, to } });
    let settled = false;
    worker.once("message", () => {
      settled = true;
      resolve(true);
    });
    worker.once("error", (err) => {
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    });
    worker.once("exit", (code) => {
      if (!settled) reject(new Error(`the music library snapshot stopped (${code})`));
    });
  });
  return atWorkOn("copying the music library's index", copied);
}

const SNAPSHOT_WORKER = `
const { workerData, parentPort } = require("node:worker_threads");
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(workerData.from, { readOnly: true, timeout: 5000 });
try {
  db.prepare("VACUUM INTO ?").run(workerData.to);
} finally {
  db.close();
}
parentPort.postMessage("done");
`;
