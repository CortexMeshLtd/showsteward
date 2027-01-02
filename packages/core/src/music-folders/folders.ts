/**
 * The streamer's music folders (S-M02, S-M15): which are watched, reading what is in them into the
 * library, and keeping up with them. No file is ever changed, moved or deleted.
 *
 * A folder is read in three steps. Its files are listed (walk.ts); what is new, changed or gone is
 * worked out against the index; then only new and changed files are opened for their tags (reader.ts).
 * Reading everything again is therefore cheap, and every way of noticing a change (the system's own
 * messages, the half-hourly look at network folders, "Scan now") does the same thing.
 *
 * - A file that has moved keeps its track, so its favourite and its places in playlists: a new file is
 *   matched with a gone one by its size and time, or by the disk's own number for it.
 * - A track is only ever taken out because the streamer said so. One whose file is gone waits in
 *   Missing files; a whole folder that can't be reached keeps all its tracks, marked so.
 * - "Could not be read" is never taken for "gone".
 * - A folder on another computer that came with a backup is held (music-library/area.ts): nothing asks whether it is
 *   there, opens or watches it until the streamer presses "Use this folder". `ask` itself refuses it.
 * - A song with no tags is named from its file's name, and how that name is read depends on the names
 *   beside it (hintsFrom). So when a folder gains or loses files, the songs in it that were named from
 *   their file and would now be named otherwise are read again, keeping their tracks.
 */
import { watch as watchFolder } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import {
  IPC_MAX_MESSAGE_BYTES,
  sameFolderPath,
  STARTER_MUSIC_SOURCE,
  withoutTail,
  type MusicLabel,
  type musicMissingSchema,
  type MusicOutcome,
} from "@showsteward/protocol";
import type { MusicProvider, TrackRef } from "../music/index.js";
import { clean, LibraryError, shortHash, type IndexedFile, type LibraryTrack, type LibraryWriter, type MusicLibrary } from "../music-library/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { createTagReader, type TagReader } from "./reader.js";
import { hintsFrom, NAME_HINTS, namesFrom, NOT_PLAYABLE, UNREADABLE, type NameHint, type ReadResult } from "./read-tags.js";
import { isInside, isNetworkPath, refusal } from "./rules.js";
import { walk, type FoundFile, type Walked } from "./walk.js";

type Missing = (typeof musicMissingSchema)["_output"];

/** Stops watching. */
export type Watch = (folder: string, changed: () => void, failed: (err: unknown) => void) => () => void;

export interface MusicFoldersDeps {
  library: MusicLibrary;
  /** ShowSteward's own folder, which can't be added. */
  dataRoot: string;
  /** The player's playlists: how many hold each local track, and taking tracks out of them all. */
  playlists: {
    count(ids: readonly string[]): ReadonlyMap<string, number>;
    forget(ids: readonly string[]): void;
    /** Two files turned out to be one song: where a playlist or the queue has the first track, it has the second now. */
    replace(moves: ReadonlyMap<string, string>): void;
  };
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  reader?: TagReader;
  watch?: Watch;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  timings?: Partial<typeof TIMINGS>;
  /**
   * The starter music's folder (built-in-assets/starter-music), read like a folder while the library says it is on
   * (`MusicLibrary.starter`). It is never in Missing files and can't be removed, only switched off.
   */
  starterDir?: string;
}

export const TIMINGS = {
  /** After ShowSteward starts, so that the first look does not slow the start. */
  startMs: 1_500,
  /** Quiet for this long after a change before looking, and never longer than the second. */
  quietMs: 1_000,
  longestMs: 10_000,
  /** A file touched less than this ago (or, by a network folder's clock, yet to be) may still be being copied: it must look the same twice, this far apart. */
  settleMs: 2_000,
  freshMs: 10_000,
  /** Network folders can't say when they change. */
  networkMs: 30 * 60_000,
  /** Is the folder still there? */
  thereMs: 30_000,
  /** Is it back? */
  backMs: 10_000,
  /** A folder watched for less than this before watching it failed can't really be watched. */
  watchedMs: 60_000,
  /** How long a folder may take to answer. */
  probeMs: 15_000,
  /** How long "Look again" waits for the answer: under the 10 seconds a page gives it. */
  lookAgainMs: 8_000,
  /** A file that could not be opened is tried again after this, then twice as long, five times. */
  retryMs: 30_000,
};

export interface MusicFolders {
  /** Watches the folders in the settings, and looks at each. */
  start(): void;
  stop(): Promise<void>;
  /** "Add a folder": refused in plain words when it can't be. */
  add(folder: string, label?: MusicLabel): Promise<MusicOutcome>;
  remove(id: string): Promise<void>;
  /** "Use this folder": a held one is opened and watched from now on. */
  use(id: string): Promise<void>;
  /**
   * Switches the starter music on or off (`MusicLibrary.setStarter`), and stops or starts reading its folder in the
   * same turn: off and on again at once must read it again, not find it still "ready" with its tracks taken out.
   */
  setStarter(on: boolean): Promise<void>;
  /** "Scan now". Answers at once. */
  scan(id?: string): void;
  /** "Look again" on Missing files: resolves once every folder has been looked at, so that what is still missing then is. */
  lookAgain(): Promise<void>;
  missing(): Missing;
  /** "Find the folder", "Find the file" and "Use that one". */
  find(group: string, chosen: string): Promise<{ found: number; stillMissing: number }>;
  removeMissing(group: string): void;
  /** The "local" music source, for the player. */
  readonly provider: MusicProvider;
  /** A track's file on this computer, for /music-files/<id>; null when it is not in the library or has gone. */
  fileOf(trackId: string): string | null;
  /**
   * The tracks these files are, in order, for importing a playlist (S-M05): by full path, then by file
   * name when only one file has that name. Case is ignored. null for one the library doesn't have.
   */
  findFiles(files: readonly string[]): (TrackRef | null)[];
  /** Resolves when nothing is being looked at or read (tests). */
  settled(): Promise<void>;
}

interface Folder {
  readonly id: string;
  root: string;
  /** With links and drive letters followed, once it has been reached. */
  real: string | null;
  network: boolean;
  /** Came with a backup and is on another computer: not touched until the streamer says so. */
  readonly held: boolean;
  writer: LibraryWriter;
  state: "new" | "ready" | "unreachable";
  why: string | null;
  /** What was found the last time it was read. */
  folders: Set<string> | null;
  scanning: boolean;
  /** Look again when this look is over. */
  again: "quiet" | "asked" | null;
  /** Whether it is there, being asked; late once the time allowed for the answer ran out. */
  probing: { answer: Promise<string>; late: boolean } | null;
  /** Files seen once that may still be being copied. */
  settling: Map<string, { size: number; mtime: number; at: number }>;
  /** Files that could not be opened, and how often. */
  busy: Map<string, number>;
  /** Pictures beside the music that were not pictures. */
  badCovers: Set<string>;
  unwatch: (() => void) | null;
  /** The system does not say when it changes: looked at every half hour. */
  unwatchable: boolean;
  /** Watching it failed this many times, each soon after it began. */
  watchFailed: number;
  /** The next look, and the ones after that wait longer when a look found nothing. */
  next: { cancel: () => void; at: number } | null;
  firstChange: number | null;
  restMs: number;
  lastLook: number;
  /** For a folder that has gone: one with the same files. */
  suggestion: string | null;
  /** The settings don't name it any more, so nothing more is written for it. Back in them, it is begun afresh. */
  dropped: boolean;
}

/** Under a held folder, and why its music doesn't play. */
export const HELD_FOLDER = "This folder is on another computer and came with a backup, so ShowSteward hasn't opened it. Press Use this folder if it's yours.";

/** Rows written in one go. */
const PIECE = 50;
const pause = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const parentOf = (file: string): string => file.slice(0, Math.max(0, file.lastIndexOf("/")));
/** S-M15: the most folders, tracks of one folder, and tracks in all that are listed. Every one is counted. */
const MISSING_LISTED = { groups: 200, inGroup: 500, tracks: 2_000 };
/** The same in bytes, with room for what is put round an answer: long names in some languages take a lot. */
const MISSING_BYTES = IPC_MAX_MESSAGE_BYTES - 64 * 1024;
/** Watching a folder is given up after it has failed this often, each soon after it began. */
const WATCH_TRIES = 3;
/** Two files as long as this, with the same name, title and artist, are the same song saved twice. */
const SAME_LENGTH_MS = 2_000;
const nameOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1);
/** Recorded in the index once a folder's songs named from their files have been checked against the names beside them. */
const NAMES_CHECKED = "names from the folder";
/** How long a track's loudness tag is waited for before it plays. Reading only the tags of a file on this PC takes a few milliseconds. */
const GAIN_WAIT_MS = 1_500;

/** What the names beside each file in a listing say about its own name. Worked out once for each folder in it. */
function hinter(listed: Walked): (at: string) => NameHint {
  let byFolder: Map<string, string[]> | null = null;
  const hints = new Map<string, (name: string) => NameHint>();
  return (at) => {
    const parent = parentOf(at);
    let hint = hints.get(parent);
    if (!hint) {
      if (!byFolder) {
        byFolder = new Map();
        for (const file of listed.files.keys()) {
          const names = byFolder.get(parentOf(file));
          if (names) names.push(nameOf(file));
          else byFolder.set(parentOf(file), [nameOf(file)]);
        }
      }
      hint = hintsFrom(byFolder.get(parent) ?? [nameOf(at)]);
      hints.set(parent, hint);
    }
    return hint(nameOf(at));
  };
}
const codeOf = (err: unknown): string => String((err as NodeJS.ErrnoException | null)?.code ?? "");
const bad = (message: string): LibraryError => new LibraryError("bad_request", message);

const systemWatch: Watch = (folder, changed, failed) => {
  const watcher = watchFolder(folder, { recursive: true, persistent: false }, () => changed());
  watcher.on("error", failed);
  return () => watcher.close();
};

export function createMusicFolders(deps: MusicFoldersDeps): MusicFolders {
  const { library } = deps;
  const log = deps.logger.child("music-folders");
  const schedule = deps.schedule ?? systemSchedule;
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  const t = { ...TIMINGS, ...deps.timings };
  const reader = deps.reader ?? createTagReader({ logger: log });
  const startWatch = deps.watch ?? systemWatch;
  const nowMs = (): number => deps.clock.now().getTime();

  /**
   * A track's loudness tag (ReplayGain or Opus's R128), read from its file just before it plays, in the tag reader's
   * thread. Not kept in the index, so a tag added or changed later is used the next time it plays. One that takes
   * longer than GAIN_WAIT_MS is not waited for: the page then measures the track as it plays, as for one with no tag.
   */
  async function loudnessTag(file: string): Promise<number | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), GAIN_WAIT_MS)));
    const answer = await Promise.race([reader.read({ file, folderName: "", gainOnly: true }), waited]);
    clearTimeout(timer);
    return answer?.result === "gain" ? answer.gainDb : null;
  }

  const folders = new Map<string, Folder>();
  let running = false;
  let unsubscribe: (() => void) | null = null;
  const timers = new Set<() => void>();
  /** Folders on this PC and network folders are each read one at a time, so a share that hangs holds up only others like it. */
  const lanes = { near: Promise.resolve(), far: Promise.resolve() };
  let work = 0;
  const idle: (() => void)[] = [];

  const later = (run: () => void, after: number): (() => void) => {
    const cancel = schedule(() => {
      timers.delete(cancel);
      run();
    }, after);
    timers.add(cancel);
    return () => {
      timers.delete(cancel);
      cancel();
    };
  };
  const here = (folder: Folder): boolean => {
    if (!running || folders.get(folder.id) !== folder) return false;
    folder.dropped ||= library.storedSource(folder.id) === null;
    return !folder.dropped;
  };
  const fullPath = (folder: { root: string }, inside: string): string => (inside === "" ? folder.root : path.join(folder.root, ...inside.split("/")));
  const same = (a: string, b: string): boolean => isInside(a, b, platform) && isInside(b, a, platform);

  // ---- is it there ----

  async function probe(folder: Folder): Promise<{ ok: true } | { ok: false; why: string }> {
    if (folder.held) return { ok: false, why: HELD_FOLDER };
    const away = folder.network
      ? "The network folder can't be reached. The computer it is on may be switched off."
      : "The drive isn't plugged in, or the folder has been moved or renamed.";
    // An answer is still awaited from a time that ran out: asking again would only tie up another thread.
    if (folder.probing?.late) return { ok: false, why: away };
    // Already being asked, as when a look starts while the check every little while waits for a slow drive:
    // that answer is this one's too. Taking the question for "not there" marked a folder that was there gone.
    const asking = folder.probing ?? ask(folder);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        asking.late = true;
        reject(Object.assign(new Error("no answer"), { code: "ETIMEDOUT" }));
      }, t.probeMs);
      timer.unref();
    });
    try {
      folder.real = await Promise.race([asking.answer, limit]);
      folder.network = isNetworkPath(folder.root) || isNetworkPath(folder.real);
      return { ok: true };
    } catch (err) {
      const code = codeOf(err);
      if (code === "EACCES" || code === "EPERM") return { ok: false, why: "ShowSteward isn't allowed to open this folder." };
      if (folder.network) return { ok: false, why: away };
      const drive = path.parse(folder.root).root;
      const driveThere = await stat(drive).then(
        () => true,
        () => false,
      );
      const unplugged = !driveThere || /^\/(?:Volumes|media|mnt|run\/media)\//.test(folder.root);
      return { ok: false, why: unplugged ? "The drive isn't plugged in." : "The folder isn't there any more. It may have been moved or renamed." };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Asks whether the folder is there; its real path when it is. */
  function ask(folder: Folder): NonNullable<Folder["probing"]> {
    const asking = {
      answer: (async () => {
        if (folder.held) throw Object.assign(new Error("a held folder is not opened"), { code: "EHELD" });
        const found = await stat(folder.root);
        if (!found.isDirectory()) throw Object.assign(new Error("not a folder"), { code: "ENOTDIR" });
        return realpath(folder.root);
      })(),
      late: false,
    };
    folder.probing = asking;
    const answered = (): void => {
      if (folder.probing === asking) folder.probing = null;
    };
    void asking.answer.then(answered, answered);
    return asking;
  }

  function unreachable(folder: Folder, why: string): void {
    const news = folder.state !== "unreachable" || folder.why !== why;
    folder.state = "unreachable";
    folder.why = why;
    folder.unwatch?.();
    folder.unwatch = null;
    folder.watchFailed = 0;
    if (news) {
      log.info("a music folder can't be reached", { why });
      folder.writer.setUnavailable("all", why);
      void suggestRoot(folder).catch((err: unknown) => log.debug("no other place was found for a music folder", { error: err }));
    }
    library.setStatus(folder.id, { state: "unreachable", why }, { network: folder.network });
  }

  // ---- when to look ----

  /** Looks at it after `after`; a look already planned sooner stands. */
  function plan(folder: Folder, after: number): void {
    if (!here(folder) || folder.held) return;
    const at = nowMs() + after;
    if (folder.next && folder.next.at <= at) return;
    folder.next?.cancel();
    folder.next = {
      at,
      cancel: later(() => {
        folder.next = null;
        look(folder, "quiet");
      }, after),
    };
  }

  /** Something changed in it. Waits until it goes quiet, as when an album is being copied. */
  function changed(folder: Folder): void {
    if (!here(folder)) return;
    const now = nowMs();
    folder.firstChange ??= now;
    const quiet = Math.min(t.quietMs, Math.max(0, folder.firstChange + t.longestMs - now));
    // Looking at files can itself be reported as a change on some disks: looks that find nothing are spaced out.
    const at = Math.max(now + quiet, folder.lastLook + folder.restMs);
    folder.next?.cancel();
    folder.next = null;
    plan(folder, at - now);
  }

  function look(folder: Folder, why: "quiet" | "asked"): void {
    if (!here(folder) || folder.held) return;
    if (folder.scanning) {
      if (folder.again !== "asked") folder.again = why;
      return;
    }
    folder.scanning = true;
    folder.next?.cancel();
    folder.next = null;
    folder.firstChange = null;
    if (why === "asked" && folder.state !== "unreachable")
      library.setStatus(folder.id, { state: "scanning", done: 0, total: null }, { network: folder.network });
    work++;
    const lane = folder.network ? "far" : "near";
    const turn = lanes[lane].then(() => scan(folder, why));
    lanes[lane] = turn
      .catch((err: unknown) => {
        log.error("a music folder could not be read", { error: err });
        if (here(folder)) {
          library.setStatus(folder.id, { state: "ready", checkedAt: null, addedToday: 0 });
          plan(folder, 60_000);
        }
      })
      .then(() => {
        folder.scanning = false;
        folder.lastLook = nowMs();
        const again = folder.again;
        folder.again = null;
        if (again) look(folder, again);
        if (--work === 0) for (const done of idle.splice(0)) done();
      });
  }

  function keepWatch(folder: Folder): void {
    if (folder.unwatch || folder.network || folder.unwatchable) return;
    const since = nowMs();
    const failed = (err: unknown): void => {
      folder.unwatch?.();
      folder.unwatch = null;
      folder.watchFailed = nowMs() - since < t.watchedMs ? folder.watchFailed + 1 : 1;
      folder.unwatchable = folder.watchFailed >= WATCH_TRIES;
      log.info("the system stopped reporting changes in a music folder", { error: err, halfHourly: folder.unwatchable });
      // The drive may have just been pulled out.
      plan(folder, t.quietMs);
    };
    try {
      folder.unwatch = startWatch(folder.root, () => changed(folder), failed);
    } catch (err) {
      log.info("the system can't report changes in a music folder, so it is looked at every half hour", { error: err });
      folder.unwatchable = true;
    }
  }

  /** Every little while: is each folder still there, or back, and is it time to look at one that can't say. */
  function tick(): void {
    if (!running) return;
    const now = nowMs();
    for (const folder of folders.values()) {
      if (folder.scanning || folder.next || folder.held) continue;
      const every = folder.state === "unreachable" ? (folder.network ? 3 * t.backMs : t.backMs) : t.thereMs;
      if (now - folder.lastLook >= t.networkMs && (folder.network || folder.unwatchable || platform === "darwin")) look(folder, "quiet");
      else if (folder.state !== "new" && now - (checkedThere.get(folder) ?? folder.lastLook) >= every) {
        checkedThere.set(folder, now);
        void probe(folder).then((found) => {
          if (here(folder) && !folder.scanning && found.ok !== (folder.state === "ready")) look(folder, "quiet");
        });
      }
    }
    later(tick, Math.min(t.backMs, t.thereMs));
  }
  const checkedThere = new WeakMap<Folder, number>();

  // ---- looking ----

  async function scan(folder: Folder, why: "quiet" | "asked"): Promise<void> {
    if (!here(folder)) return;
    const there = await probe(folder);
    if (!here(folder)) return;
    if (!there.ok) return unreachable(folder, there.why);
    let walked: Walked | null;
    try {
      walked = await walk(folder.root, { stopped: () => !here(folder), platform });
    } catch (err) {
      const still = await probe(folder);
      if (!here(folder)) return;
      return unreachable(
        folder,
        still.ok ? (["EACCES", "EPERM"].includes(codeOf(err)) ? "ShowSteward isn't allowed to open this folder." : "This folder can't be read.") : still.why,
      );
    }
    if (!walked || !here(folder)) return;
    // Pulled out while it was being read: what was not listed has not gone.
    const after = await probe(folder);
    if (!here(folder)) return;
    if (!after.ok) return unreachable(folder, after.why);

    const first = folder.state === "new" && library.files.list(folder.id).length === 0;
    const back = folder.state === "unreachable";
    folder.state = "ready";
    folder.why = null;
    folder.suggestion = null;
    folder.folders = walked.folders;
    keepWatch(folder);

    const hint = hinter(walked);
    const { toRead, waiting, changes } = await compare(folder, walked, why === "asked", hint);
    if (!here(folder)) return;
    library.files.refreshAvailability(folder.id);
    if (back) log.info("a music folder is back");

    const total = walked.files.size;
    const progress = (done: number): void => library.setStatus(folder.id, { state: "scanning", done, total }, { network: folder.network });
    const busy = toRead.length > 0 ? await readAll(folder, toRead, hint, first, (left) => progress(total - waiting - left)) : 0;
    if (!here(folder)) return;
    const covers = await addCovers(folder, walked);
    if (!here(folder)) return;

    folder.restMs = changes + toRead.length + waiting + covers > 0 ? 0 : Math.min(60_000, Math.max(5_000, folder.restMs * 2));
    if (toRead.length > 0) log.info("a music folder was read", { files: total, read: toRead.length, waiting, busy });
    library.setChecked(folder.id, nowMs());
    if (waiting > 0) {
      progress(total - waiting);
      plan(folder, t.settleMs);
      return;
    }
    library.setStatus(folder.id, { state: "ready", checkedAt: nowMs(), addedToday: 0 }, { network: folder.network });
    if (busy > 0) plan(folder, t.retryMs * 2 ** Math.min(4, Math.max(0, ...folder.busy.values()) - 1));
  }

  /** What is new, changed, moved and gone. Writes everything but the tags. */
  async function compare(
    folder: Folder,
    walked: Walked,
    retry: boolean,
    hint: (at: string) => NameHint,
  ): Promise<{ toRead: string[]; waiting: number; changes: number }> {
    const { files } = library;
    const rows = new Map(files.list(folder.id).map((row) => [row.path, row] as const));
    if (!(await renamed(folder, walked, rows, hint))) return { toRead: [], waiting: 0, changes: 0 };
    const unread = (at: string): boolean => walked.unread.some((gone) => at === gone || at.startsWith(`${gone}/`));
    const gone = [...rows.values()].filter((row) => !walked.files.has(row.path) && !unread(row.path));
    const goneByIno = new Map(gone.flatMap((row) => (row.track && row.ino ? [[row.ino, row] as const] : [])));
    const toRead: string[] = [];
    const wasThere = foldersOf(rows.keys());
    const taken = new Set<string>();
    const now = nowMs();
    let waiting = 0;
    let changes = 0;
    let since = performance.now();
    const breathe = async (): Promise<void> => {
      if (performance.now() - since < 10) return;
      await pause();
      since = performance.now();
    };
    if (retry) folder.busy.clear();

    for (const [at, found] of walked.files) {
      await breathe();
      if (!here(folder)) return { toRead: [], waiting: 0, changes };
      const row = rows.get(at);
      if (row?.missing !== null && row !== undefined) {
        files.put(folder.id, { ...row, missing: null, lastSeen: null });
        changes++;
      }
      if (row && row.size === found.size && row.mtime === found.mtime) continue;
      if (!row) {
        const old = await movedFrom(folder, at, found, walked, goneByIno, taken);
        if (old) {
          taken.add(old.file.track ?? "");
          await followLabel(folders.get(old.source) ?? folder, parentOf(old.file.path), folder, parentOf(at), wasThere);
          const sameFile = old.file.size === found.size && old.file.mtime === found.mtime;
          files.move(old.file.track ?? "", {
            source: folder.id,
            file: { ...toIndexed(at, found, old.file.track), format: old.file.format, size: sameFile ? found.size : -1 },
          });
          changes++;
          if (sameFile) continue;
        }
      }
      if ((folder.busy.get(at) ?? 0) >= 5) continue;
      // Still being copied? It must be the same twice, a moment apart.
      const before = folder.settling.get(at);
      const settled = before !== undefined && before.size === found.size && before.mtime === found.mtime && now - before.at >= t.settleMs * 0.9;
      if (!settled && now - found.touched < t.freshMs) {
        if (before?.size !== found.size || before.mtime !== found.mtime) folder.settling.set(at, { size: found.size, mtime: found.mtime, at: now });
        waiting++;
        continue;
      }
      folder.settling.delete(at);
      toRead.push(at);
    }
    for (const at of folder.settling.keys()) if (!walked.files.has(at)) folder.settling.delete(at);

    const lastSeen = library.sources().find((source) => source.id === folder.id)?.status;
    const seenAt = lastSeen?.state === "ready" ? lastSeen.checkedAt : null;
    for (let i = 0; i < gone.length; i += PIECE) {
      if (!here(folder)) return { toRead: [], waiting: 0, changes };
      library.transaction(() => {
        for (const row of gone.slice(i, i + PIECE)) {
          // It may have been moved, or found by the streamer, since the list was made.
          const still = files.at(folder.id, row.path);
          if (!still || still.missing !== null || still.track !== row.track) continue;
          changes++;
          // A track that was not read again since its folder came back has nothing to show as missing.
          if (still.track === null || !library.track({ provider: "local", id: still.track })) files.remove(folder.id, [still.path]);
          else files.put(folder.id, { ...still, missing: now, lastSeen: still.lastSeen ?? seenAt ?? folder.lastLook });
        }
      });
      await pause();
    }
    return { toRead: toRead.sort(), waiting, changes };
  }

  const toIndexed = (at: string, found: FoundFile, track: string | null): IndexedFile => ({
    path: at,
    name: nameOf(at),
    track,
    format: null,
    size: found.size,
    mtime: found.mtime,
    ino: found.ino,
    missing: null,
    lastSeen: null,
  });

  /**
   * Songs named from their file's name that the names beside them now say are named otherwise: their
   * size is forgotten, here and in the index, so they are read again and keep their tracks. Only folders
   * that gained or lost a file are looked at, and every folder once (for libraries read before names were
   * read by their folder). A song counts as named from its file when its title and artist are what one
   * way of reading the name gives. False when the folder went meanwhile.
   */
  async function renamed(folder: Folder, walked: Walked, rows: Map<string, IndexedFile>, hint: (at: string) => NameHint): Promise<boolean> {
    const key = `${NAMES_CHECKED} ${folder.id}`;
    const everything = !library.done(key);
    const changed = new Set<string>();
    if (!everything) {
      for (const at of walked.files.keys()) if (!rows.has(at)) changed.add(parentOf(at));
      for (const at of rows.keys()) if (!walked.files.has(at)) changed.add(parentOf(at));
    }
    const look = new Set<string>();
    for (const [at, row] of rows) if (row.track !== null && walked.files.has(at) && (everything || changed.has(parentOf(at)))) look.add(parentOf(at));
    const again: string[] = [];
    for (const where of look) {
      await pause();
      if (!here(folder)) return false;
      for (const song of library.files.songsIn(folder.id, where)) {
        const at = song.path;
        if (!walked.files.has(at) || rows.get(at)?.track !== song.track) continue;
        const is = (names: { title: string; artist: string }): boolean => clean(names.title) === song.title && clean(names.artist) === song.artist;
        if (!is(namesFrom(nameOf(at), hint(at))) && NAME_HINTS.some((other) => is(namesFrom(nameOf(at), other)))) again.push(at);
      }
    }
    if (!here(folder)) return false;
    if (again.length === 0 && !everything) return true;
    library.transaction(() => {
      for (const at of again) {
        const row = rows.get(at);
        if (!row) continue;
        const forgotten = { ...row, size: -1 };
        library.files.put(folder.id, forgotten);
        rows.set(at, forgotten);
      }
      if (everything) library.setDone(key);
    });
    if (again.length > 0) log.info("songs named from their files are read again, by the names beside them", { files: again.length });
    return true;
  }

  /** The track this new file was, when it has only been moved or renamed. */
  async function movedFrom(
    folder: Folder,
    at: string,
    found: FoundFile,
    walked: Walked,
    goneByIno: ReadonlyMap<string, IndexedFile>,
    taken: ReadonlySet<string>,
  ): Promise<{ source: string; file: IndexedFile } | null> {
    if (found.size === 0) return null;
    const byIno = found.ino ? goneByIno.get(found.ino) : undefined;
    if (byIno && !taken.has(byIno.track ?? "") && (byIno.size === found.size || byIno.mtime === found.mtime)) return { source: folder.id, file: byIno };
    const candidates: { source: string; file: IndexedFile }[] = [];
    for (const one of library.files.sameAs(found.size, found.mtime)) {
      if (taken.has(one.file.track ?? "")) continue;
      if (one.source === folder.id) {
        if (!walked.files.has(one.file.path)) candidates.push(one);
        continue;
      }
      // In another folder: only when that one can be reached and the file is not there.
      const other = folders.get(one.source);
      if (!other || other.state === "unreachable") continue;
      const there = await stat(fullPath(other, one.file.path)).then(
        () => true,
        (err: unknown) => !["ENOENT", "ENOTDIR"].includes(codeOf(err)),
      );
      if (!there && (await stat(other.root).then(Boolean, () => false))) candidates.push(one);
    }
    const name = nameOf(at).toLowerCase();
    const named = candidates.filter((one) => one.file.name.toLowerCase() === name);
    // Several that could be it and none by its name: guessing could give one song another's place.
    return named[0] ?? (candidates.length === 1 ? (candidates[0] ?? null) : null);
  }

  /**
   * A track moves with its folder, which had a label of its own: the label goes first, or "Do not stream"
   * music would be "Play on stream" for as long as it takes. Not when the folder is still there, or when
   * the new place was there before: then the streamer put the track somewhere else, with that place's label.
   */
  async function followLabel(from: Folder, was: string, to: Folder, now: string, wasThere: (folder: string) => boolean): Promise<void> {
    if (was === now && from === to) return;
    const labelled = library.ownLabels(from.id);
    let own = was;
    while (own !== "" && !labelled.includes(own)) own = parentOf(own);
    const rest = was.slice(own.length);
    const at = now.endsWith(rest) ? now.slice(0, now.length - rest.length) : "";
    if (own === "" || at === "" || wasThere(at) || library.ownLabels(to.id).includes(at)) return;
    const label = library.folderLabel(from.id, own);
    const still = await stat(fullPath(from, own)).then(
      () => true,
      () => false,
    );
    if (still) return;
    if (from === to) library.moveFolderLabels(from.id, [{ from: own, to: at }]);
    else if (library.folderLabel(to.id, at) !== label) void library.setLabel({ source: to.id, path: at, label }).catch(() => undefined);
  }
  /** Which folders the index had files in. */
  const foldersOf = (paths: Iterable<string>): ((folder: string) => boolean) => {
    const known = new Set<string>();
    for (const at of paths) for (let up = parentOf(at); up !== "" && !known.has(up); up = parentOf(up)) known.add(up);
    return (folder) => known.has(folder);
  };

  /** Opens the files for their tags, two at a time, and writes them a few at a time. Returns how many could not be opened. */
  async function readAll(
    folder: Folder,
    toRead: readonly string[],
    hint: (at: string) => NameHint,
    first: boolean,
    progress: (left: number) => void,
  ): Promise<number> {
    let next = 0;
    let left = toRead.length;
    let busy = 0;
    let shown = 0;
    let ready: { at: string; result: ReadResult; artwork: string | null; found: FoundFile }[] = [];
    let wroteAt = nowMs();
    progress(left);
    const write = (): void => {
      const batch = ready;
      ready = [];
      wroteAt = nowMs();
      if (batch.length === 0 || !here(folder)) return;
      const tracks: LibraryTrack[] = [];
      library.transaction(() => {
        for (const { at, result, artwork, found } of batch) {
          // Looked up now and not before the file was read: it may have been recognised as a moved one since.
          const row = library.files.at(folder.id, at);
          const indexed = toIndexed(at, found, row?.track ?? null);
          if (result.result === "track") {
            const id = row?.track ?? library.files.newId(folder.id, at);
            const known = row?.track ? library.track({ provider: "local", id }) : null;
            // Not new: the folder, or the index, is being read again from nothing.
            const addedAt = known?.addedAt ?? (first || row?.track ? Math.min(nowMs(), found.created) : nowMs());
            library.files.put(folder.id, { ...indexed, track: id });
            tracks.push({ ...result, id, folder: parentOf(at), file: nameOf(at), artwork, addedAt });
            // Two files in one batch must not be given the same id.
            folder.writer.upsert(tracks.splice(0));
          } else if (result.result === "unplayable") {
            // A song that can't be read now keeps its place: it may have been caught half written.
            if (row?.track && result.format === UNREADABLE) library.files.put(folder.id, indexed);
            else {
              if (row?.track) folder.writer.remove([row.track]);
              library.files.put(folder.id, { ...indexed, track: null, format: result.format });
            }
          }
        }
      });
      library.setChecked(folder.id, nowMs());
    };
    const one = async (): Promise<void> => {
      while (next < toRead.length && here(folder)) {
        const at = toRead[next++] ?? "";
        const full = fullPath(folder, at);
        const known = NOT_PLAYABLE[path.extname(at).toLowerCase()];
        let found: FoundFile | null = null;
        let result: ReadResult;
        try {
          const now = await stat(full, { bigint: true });
          const mtime = Number(now.mtimeMs);
          const created = Number(now.birthtimeMs) > 0 ? Number(now.birthtimeMs) : mtime;
          found = { size: Number(now.size), mtime, ino: now.ino > 0n ? String(now.ino) : null, created, touched: mtime };
          const parent = parentOf(at);
          const folderName = parent === "" ? path.basename(folder.root) : nameOf(parent);
          result = known ? { result: "unplayable", format: known } : await reader.read({ file: full, folderName, hint: hint(at) });
        } catch (err) {
          result = { result: "busy", code: codeOf(err) };
        }
        if (!here(folder)) return;
        if (result.result === "busy" || !found) {
          busy++;
          folder.busy.set(at, (folder.busy.get(at) ?? 0) + 1);
        } else {
          folder.busy.delete(at);
          const picture = result.result === "track" ? result.picture : null;
          const artwork = picture ? await library.artwork.put(picture).catch(() => null) : null;
          ready.push({ at, result, artwork, found });
        }
        left--;
        if (ready.length >= 40 || nowMs() - wroteAt >= 500) write();
        if (nowMs() - shown >= 250) {
          shown = nowMs();
          progress(left);
        }
      }
    };
    await Promise.all([one(), one()]);
    write();
    return busy;
  }

  /**
   * cover.jpg or folder.jpg, for tracks with no picture of their own. A cover is read again when its size or time
   * has changed since (or it is another file), and the new picture replaces the old cover's on the tracks that had
   * it; a track's own picture is never replaced. What each cover was is kept in the index (`files.cover`).
   */
  async function addCovers(folder: Folder, walked: Walked): Promise<number> {
    let added = 0;
    for (const [where, name] of walked.covers) {
      const cover = where === "" ? name : `${where}/${name}`;
      let size: number;
      let mtime: number;
      try {
        const found = await stat(fullPath(folder, cover));
        size = found.size;
        mtime = Math.trunc(found.mtimeMs);
      } catch {
        continue; // gone since the folder was listed: the next look says what is there
      }
      if (!here(folder)) return added;
      const kept = library.files.cover(folder.id, where);
      const same = kept !== null && kept.name === name && kept.size === size && kept.mtime === mtime;
      if (same && library.files.coverable(folder.id, where, null).length === 0) continue;
      const bad = `${cover}\n${size}\n${mtime}`;
      if (folder.badCovers.has(bad)) continue;
      try {
        const key = await library.artwork.put(await readFile(fullPath(folder, cover)));
        if (!here(folder)) return added;
        if (!key) {
          folder.badCovers.add(bad);
          continue;
        }
        // Read before it is written: the tracks the old cover's picture was given to take the new one.
        const was = kept && kept.artwork !== key ? kept.artwork : null;
        const tracks = library.files.coverable(folder.id, where, was);
        if (tracks.length > 0) {
          library.files.setArtwork(tracks, key);
          added += tracks.length;
        }
        library.files.setCover(folder.id, where, { name, size, mtime, artwork: key });
      } catch (err) {
        log.debug("a cover beside the music could not be read", { error: err });
      }
    }
    return added;
  }

  // ---- which folders ----

  function begin(id: string, root: string, held = false): Folder {
    const folder: Folder = {
      id,
      root,
      real: null,
      network: isNetworkPath(root),
      held,
      writer: library.source({ id, provider: "local", name: root }),
      state: held ? "unreachable" : "new",
      why: held ? HELD_FOLDER : null,
      folders: null,
      scanning: false,
      again: null,
      probing: null,
      settling: new Map(),
      busy: new Map(),
      badCovers: new Set(),
      unwatch: null,
      unwatchable: false,
      watchFailed: 0,
      next: null,
      firstChange: null,
      restMs: 0,
      lastLook: 0,
      suggestion: null,
      dropped: false,
    };
    folders.set(id, folder);
    if (held) {
      folder.writer.setUnavailable("all", HELD_FOLDER);
      library.setStatus(id, { state: "unreachable", why: HELD_FOLDER }, { network: true });
    }
    return folder;
  }
  function end(folder: Folder): void {
    folders.delete(folder.id);
    folder.unwatch?.();
    folder.unwatch = null;
    folder.next?.cancel();
    folder.next = null;
  }

  /** Follows the settings: a folder added here, or one that came or went with a backup put back. */
  function follow(after: number): void {
    if (!running) return;
    const wanted = new Map(
      library
        .storedSources("local")
        .flatMap((source) =>
          source.id !== STARTER_MUSIC_SOURCE
            ? [[source.id, { root: source.name, held: source.held === true }] as const]
            : deps.starterDir
              ? [[source.id, { root: deps.starterDir, held: false }] as const]
              : [],
        ),
    );
    for (const folder of [...folders.values()]) {
      const now = wanted.get(folder.id);
      if (folder.dropped || now?.root !== folder.root || now.held !== folder.held) end(folder);
    }
    for (const [id, { root, held }] of wanted) if (!folders.has(id)) plan(begin(id, root, held), after);
  }

  /** A folder that may be added, or the reason it may not. */
  async function check(chosen: string, except?: Folder): Promise<{ root: string; real: string } | { refused: string }> {
    if (!path.isAbsolute(chosen) || chosen.includes("\0")) return { refused: "That folder can't be opened. Choose another." };
    const parsed = path.resolve(chosen);
    const root = parsed.length > path.parse(parsed).root.length ? withoutTail(parsed, "\\/") : parsed;
    let real: string;
    try {
      if (!(await stat(root)).isDirectory()) return { refused: "That is a file. Choose the folder it is in." };
      await readdir(root);
      real = await realpath(root);
    } catch (err) {
      if (["EACCES", "EPERM"].includes(codeOf(err)))
        return { refused: "ShowSteward isn't allowed to open that folder. Choose another, or change who may open it." };
      return { refused: "That folder can't be opened. Check that it is still there, then try again." };
    }
    const watched = [...folders.values()].filter((folder) => folder !== except).map((folder) => ({ name: folder.root, real: folder.real }));
    const refused = refusal(root, real, watched, { platform, env, dataRoot: deps.dataRoot });
    return refused ? { refused } : { root, real };
  }

  function newSourceId(real: string): string {
    const base = `local/${shortHash(platform === "linux" ? real : real.toLowerCase())}`;
    for (let i = 1; ; i++) {
      const id = i === 1 ? base : `${base}-${i}`;
      // Taken: the folder that was first here has been found somewhere else since.
      if (!library.storedSource(id)) return id;
    }
  }

  // ---- Missing files (S-M15) ----

  interface Group {
    id: string;
    folder: Folder;
    /** Inside the folder; "" is its top. */
    at: string;
    kind: "root" | "folder" | "files";
    rows: IndexedFile[];
  }

  function groups(): Group[] {
    const found: Group[] = [];
    for (const folder of folders.values()) {
      // ShowSteward's own files: nothing for the streamer to find. A held folder isn't missing: it waits.
      if (folder.id === STARTER_MUSIC_SOURCE || folder.held) continue;
      const tracks = library.files.list(folder.id).filter((row) => row.track !== null);
      if (folder.state === "unreachable") {
        if (tracks.length > 0) found.push({ id: shortHash(`${folder.id}\u0000root`), folder, at: "", kind: "root", rows: tracks });
        continue;
      }
      const by = new Map<string, Group>();
      for (const row of tracks) {
        if (row.missing === null) continue;
        let at = parentOf(row.path);
        let kind: Group["kind"] = "files";
        // The highest folder that has gone, so that an artist's three albums are found in one go.
        for (let up = at; folder.folders && up !== "" && !folder.folders.has(up); up = parentOf(up)) {
          at = up;
          kind = "folder";
        }
        const id = shortHash([folder.id, kind, at].join("\u0000"));
        const group = by.get(id) ?? { id, folder, at, kind, rows: [] };
        group.rows.push(row);
        by.set(id, group);
      }
      found.push(...by.values());
    }
    return found;
  }

  function groupOf(id: string): Group {
    const group = groups().find((one) => one.id === id);
    if (!group) throw bad("Those files are no longer missing.");
    return group;
  }

  const within = (group: Group, row: IndexedFile): string => (group.at === "" ? row.path : row.path.slice(group.at.length + 1));

  type Song = Pick<LibraryTrack, "title" | "artist" | "durationMs">;
  const songOf = (track: string | null): Song | null => (track === null ? null : library.track({ provider: "local", id: track }));
  const named = (text: string): string => clean(text).toLowerCase();

  /**
   * Whether a file with the name a missing one had is that song. Many albums have an "01.mp3", so it must be
   * the same file, or the same song saved again. `there` is what is known of it; null: nothing yet.
   */
  function isSong(row: IndexedFile, size: number, there: Song | null): boolean {
    const was = songOf(row.track);
    if (!was || !there) return size === row.size;
    if (named(was.title) !== named(there.title)) return false;
    const artists = [named(was.artist), named(there.artist)];
    return size === row.size || ((artists.includes("") || artists[0] === artists[1]) && Math.abs(was.durationMs - there.durationMs) <= SAME_LENGTH_MS);
  }

  /** A folder in the library with the same files in it. */
  function suggest(group: Group): string | null {
    if (group.kind === "root") return group.folder.suggestion;
    const [first] = group.rows;
    if (group.kind !== "folder" || !first) return null;
    const rest = within(group, first);
    for (const one of library.files.named(first.name)) {
      const folder = folders.get(one.source);
      if (folder?.state !== "ready" || (one.path !== rest && !one.path.endsWith(`/${rest}`))) continue;
      const base = one.path.slice(0, Math.max(0, one.path.length - rest.length - 1));
      const prefix = base === "" ? "" : `${base}/`;
      const isThere = (row: IndexedFile): boolean => {
        const there = library.files.at(folder.id, prefix + within(group, row));
        return there?.missing === null && isSong(row, there.size, songOf(there.track));
      };
      if (group.rows.every(isThere)) return fullPath(folder, base);
    }
    return null;
  }

  /** The whole folder has gone: beside where it was, and at the same place on another drive. */
  async function suggestRoot(folder: Folder): Promise<void> {
    folder.suggestion = null;
    if (folder.network) return;
    const rows = library.files.list(folder.id).filter((row) => row.track !== null);
    const some = rows.filter((_, i) => i % Math.max(1, Math.floor(rows.length / 5)) === 0).slice(0, 5);
    if (some.length === 0) return;
    const isIt = async (root: string): Promise<boolean> => {
      for (const row of some) {
        const found = await stat(fullPath({ root }, row.path)).catch(() => null);
        if (!found?.isFile() || found.size !== row.size) return false;
      }
      return true;
    };
    const { root: drive } = path.parse(folder.root);
    const parent = path.dirname(folder.root);
    const beside = await readdir(parent, { withFileTypes: true }).catch(() => []);
    const places = beside.filter((entry) => entry.isDirectory()).slice(0, 300);
    const tries = places.map((entry) => path.join(parent, entry.name));
    if (platform === "win32" && /^[a-z]:\\$/i.test(drive)) {
      for (const letter of "DEFGHIJKLMNOPQRSTUVWXYZ") if (letter !== drive[0]?.toUpperCase()) tries.push(`${letter}:\\${folder.root.slice(3)}`);
    }
    for (const place of tries) {
      if (!here(folder) || folder.state !== "unreachable") return;
      if (same(place, folder.root) || !(await isIt(place)) || "refused" in (await check(place, folder))) continue;
      if (!here(folder) || folder.state !== "unreachable") return;
      folder.suggestion = place;
      library.setStatus(folder.id, { state: "unreachable", why: folder.why ?? "" });
      return;
    }
  }

  async function find(id: string, chosen: string): Promise<{ found: number; stillMissing: number }> {
    const group = groupOf(id);
    const isFile = await stat(chosen).then(
      (found) => found.isFile(),
      () => null,
    );
    if (isFile === null || !path.isAbsolute(chosen)) throw bad("That can't be opened. Check that it is still there, then try again.");
    const place = path.resolve(isFile ? path.dirname(chosen) : chosen);
    const listed = await walk(place, { stopped: () => !running, platform }).catch(() => null);
    if (!listed) throw bad("ShowSteward can't read that folder. Choose another.");
    const hint = hinter(listed);

    // Where each one is now: at the same place inside it, or anywhere in it by its name.
    const byName = new Map<string, string[]>();
    for (const at of listed.files.keys()) byName.set(nameOf(at).toLowerCase(), [...(byName.get(nameOf(at).toLowerCase()) ?? []), at]);
    const pairs: { row: IndexedFile; at: string }[] = [];
    const used = new Set<string>();
    /** The song a file in `place` is, as the library has it. */
    const known = (at: string): Song | null => {
      const where = watching(place);
      return where ? songOf(library.files.at(where.folder.id, where.at === "" ? at : `${where.at}/${at}`)?.track ?? null) : null;
    };
    /** Each file is opened once, however many songs it may be. */
    const opened = new Map<string, Promise<Song | null>>();
    const read = (at: string): Promise<Song | null> => {
      const song = opened.get(at) ?? readSong(at);
      opened.set(at, song);
      return song;
    };
    const readSong = async (at: string): Promise<Song | null> => {
      const found = await reader.read({ file: path.join(place, ...at.split("/")), folderName: "", hint: hint(at) }).catch(() => null);
      return found?.result === "track" ? found : null;
    };
    const sizeOf = (at: string): number => listed.files.get(at)?.size ?? -1;
    for (const row of group.rows) {
      const inside = within(group, row);
      const places = [...(listed.files.has(inside) ? [inside] : []), ...(byName.get(row.name.toLowerCase()) ?? []).filter((at) => at !== inside)];
      // The same size first: the same file, most likely.
      places.sort((a, b) => Number(sizeOf(b) === row.size) - Number(sizeOf(a) === row.size));
      for (const at of places) {
        if (used.has(at) || !isSong(row, sizeOf(at), known(at) ?? (sizeOf(at) === row.size ? null : await read(at)))) continue;
        used.add(at);
        pairs.push({ row, at });
        break;
      }
    }
    if (isFile) {
      // The streamer says this one file is it, whatever it is called now.
      const name = path.basename(chosen);
      if (!listed.files.has(name)) throw bad("That isn't a music file ShowSteward can play.");
      if (!pairs.some((pair) => pair.at === name)) {
        const open = group.rows.filter((row) => !pairs.some((pair) => pair.row === row));
        const row = open.length === 1 ? open[0] : await byTags(chosen, hint(name), open);
        // A song of its own is not taken out to be another. One with no title in its tags goes by its file's name.
        const song = known(name);
        const another =
          row && song && named(song.title) !== named(namesFrom(name, hint(name)).title) && named(song.title) !== named(songOf(row.track)?.title ?? song.title);
        if (!row || another) throw bad("That file doesn't look like any of these. Choose the one with the same title.");
        pairs.push({ row, at: name });
      }
    }
    if (pairs.length === 0) throw bad("None of these songs are in that folder.");
    const answer = { found: pairs.length, stillMissing: group.rows.length - pairs.length };
    if (!here(group.folder)) throw bad("Those files are no longer missing.");

    // The whole watched folder is somewhere else now: it moves, with its label, note and tracks as they are.
    if (group.kind === "root" && !isFile) {
      const moved = await check(place, group.folder);
      if (!("refused" in moved)) {
        library.renameSource(group.folder.id, moved.root);
        follow(0);
        look(folders.get(group.folder.id) ?? group.folder, "asked");
        await library.saved();
        return answer;
      }
      if (!watching(place)) throw bad(moved.refused);
    }

    let target = watching(place);
    if (!target) {
      if (isFile) throw bad("That file isn't in a folder ShowSteward watches. Move it into one of them, or add the folder it is in.");
      const added = await check(place);
      if ("refused" in added) throw bad(added.refused);
      // Not a folder it knew: it is watched from now on, with the label the songs had.
      const source = newSourceId(added.real);
      library.registerSource({ id: source, provider: "local", name: added.root, label: library.folderLabel(group.folder.id, group.at) });
      target = { folder: folders.get(source) ?? begin(source, added.root), at: "" };
    }
    const { folder, at: base } = target;
    const inIndex = (at: string): string => (base === "" ? at : `${base}/${at}`);
    const wasThere = foldersOf(library.files.list(folder.id).map((row) => row.path));
    for (const { row, at } of pairs) await followLabel(group.folder, parentOf(row.path), folder, parentOf(inIndex(at)), wasThere);
    for (let i = 0; i < pairs.length; i += PIECE) {
      const joined = new Map<string, string>();
      library.transaction(() => {
        for (const { row, at } of pairs.slice(i, i + PIECE)) {
          const found = listed.files.get(at);
          const where = inIndex(at);
          // Its tags are read again at the next look.
          if (!found || !row.track) continue;
          const there = library.files.move(row.track, { source: folder.id, file: { ...toIndexed(where, found, row.track), size: -1 } });
          if (there) joined.set(there, row.track);
        }
      });
      if (joined.size > 0) deps.playlists.replace(joined);
      await pause();
    }
    look(folder, "asked");
    if (folder !== group.folder) look(group.folder, "quiet");
    await library.saved();
    return answer;
  }

  /** The watched folder a place is in, and where in it. */
  function watching(place: string): { folder: Folder; at: string } | null {
    for (const folder of folders.values()) {
      for (const root of [folder.root, folder.real]) {
        if (folder.state === "unreachable" || root === null || !isInside(root, place, platform)) continue;
        return { folder, at: path.relative(root, place).split(path.sep).join("/") };
      }
    }
    return null;
  }

  async function byTags(file: string, hint: NameHint, rows: readonly IndexedFile[]): Promise<IndexedFile | undefined> {
    const read = await reader.read({ file, folderName: "", hint });
    if (read.result !== "track") return undefined;
    const title = clean(read.title).toLowerCase();
    const tracks = rows.map((row) => ({ row, track: library.track({ provider: "local", id: row.track ?? "" }) }));
    const alike = tracks.filter(({ track }) => track?.title.toLowerCase() === title);
    return alike.length === 1 ? alike[0]?.row : undefined;
  }

  // ---- for the player ----

  const trackFile = (id: string): { full: string; row: IndexedFile; folder: Folder } | null => {
    const of = library.files.of(id);
    const folder = of ? folders.get(of.source) : undefined;
    return of && folder ? { full: fullPath(folder, of.file.path), row: of.file, folder } : null;
  };
  const provider: MusicProvider = {
    id: "local",
    displayName: "Music folders",
    capabilities: {
      playback: "full",
      search: false,
      browse: false,
      playlists: "none",
      artwork: true,
      urlsExpire: false,
    },
    async resolve(track) {
      const file = trackFile(track.id);
      if (!file) throw new Error("It is no longer in your music folders.");
      if (file.folder.state === "unreachable") throw new Error(file.folder.why ?? "Its folder can't be reached.");
      const there = await stat(file.full).then(
        (found) => found.isFile(),
        () => false,
      );
      if (there) {
        const gainDb = await loudnessTag(file.full);
        return { url: `/music-files/${encodeURIComponent(track.id)}`, ...(gainDb === null ? {} : { gainDb }) };
      }
      // Noticed here first: the next look says so everywhere.
      plan(file.folder, 0);
      throw new Error("Its file can't be found. It may have been moved, renamed or deleted.");
    },
    available: (track) => library.rows([{ provider: "local", id: track.id }])[0]?.available === true,
    health() {
      const out = [...folders.values()].filter((folder) => folder.state === "unreachable");
      const [first] = out;
      if (!first) return { state: "ok" };
      return { state: "degraded", reason: out.length === 1 ? `${first.root}: ${first.why ?? ""}` : `${out.length} music folders can't be reached.` };
    },
  };

  async function use(id: string): Promise<void> {
    if (library.storedSource(id)?.provider !== "local") throw bad("ShowSteward isn't watching that folder.");
    library.releaseSource(id);
    follow(0);
    const folder = folders.get(id);
    if (folder) look(folder, "asked");
    await library.saved();
  }

  return {
    provider,

    start() {
      if (running) return;
      running = true;
      follow(t.startMs);
      for (const folder of folders.values()) {
        if (folder.held) continue;
        const last = library.sources().find((source) => source.id === folder.id);
        if (last?.status.state === "ready") folder.lastLook = last.status.checkedAt ?? 0;
        library.setStatus(folder.id, null, { network: folder.network });
      }
      // Straight away, within the same save: a folder added is there for whoever added it.
      unsubscribe = library.onSources(() => follow(0));
      later(tick, Math.min(t.backMs, t.thereMs));
    },

    async stop() {
      running = false;
      unsubscribe?.();
      unsubscribe = null;
      for (const folder of [...folders.values()]) end(folder);
      for (const cancel of timers) cancel();
      timers.clear();
      reader.stop();
      // A folder on a network that doesn't answer is not waited for.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.all([lanes.near, lanes.far]), new Promise((resolve) => (timer = setTimeout(resolve, 1_000)))]);
      clearTimeout(timer);
    },

    use,

    async add(chosen, label) {
      // Choosing the folder that waits is saying it may be used.
      const waiting = path.isAbsolute(chosen)
        ? [...folders.values()].find((folder) => folder.held && sameFolderPath(path.resolve(chosen), folder.root))
        : undefined;
      if (waiting) {
        if (label) await library.setLabel({ source: waiting.id, label });
        await use(waiting.id);
        return { ok: true, message: null };
      }
      const checked = await check(chosen);
      if ("refused" in checked) return { ok: false, message: checked.refused };
      const id = newSourceId(checked.real);
      library.registerSource({ id, provider: "local", name: checked.root, label });
      if (running) look(folders.get(id) ?? begin(id, checked.root), "asked");
      await library.saved();
      return { ok: true, message: null };
    },

    async remove(id) {
      if (id === STARTER_MUSIC_SOURCE) throw bad("ShowSteward's starter music can't be removed. Switch it off on Sources instead.");
      if (library.storedSource(id)?.provider !== "local") throw bad("ShowSteward isn't watching that folder.");
      const folder = folders.get(id);
      if (folder) end(folder);
      library.removeSource(id, { forget: true });
      await library.saved();
    },

    async setStarter(on) {
      const saved = library.setStarter(on);
      follow(0);
      await saved;
    },

    scan(id) {
      if (id !== undefined && !folders.has(id)) throw bad("ShowSteward isn't watching that folder.");
      if (id !== undefined && folders.get(id)?.held) throw bad(HELD_FOLDER);
      for (const folder of id === undefined ? folders.values() : [folders.get(id)]) if (folder) look(folder, "asked");
    },

    missing() {
      const all = groups();
      let bytes = 0;
      const fits = (part: unknown): boolean => (bytes += Buffer.byteLength(JSON.stringify(part)) + 1) <= MISSING_BYTES;
      const listed: (Missing["groups"][number] & { rows: IndexedFile[] })[] = [];
      for (const group of all.slice(0, MISSING_LISTED.groups)) {
        const head = {
          id: group.id,
          folder: fullPath(group.folder, group.at),
          folderGone: group.kind !== "files",
          count: group.rows.length,
          tracks: [],
          suggestion: suggest(group),
        };
        if (!fits(head)) break;
        listed.push({ ...head, rows: [...group.rows].sort((a, b) => (a.path < b.path ? -1 : 1)).slice(0, MISSING_LISTED.inGroup) });
      }
      // One of each folder in turn, so that each shows some of its own.
      const turns: { group: (typeof listed)[number]; row: IndexedFile }[] = [];
      for (let i = 0; i < MISSING_LISTED.inGroup; i++)
        for (const group of listed) {
          const row = group.rows[i];
          if (row && turns.length < MISSING_LISTED.tracks) turns.push({ group, row });
        }
      const counts = deps.playlists.count(turns.map(({ row }) => row.track ?? ""));
      for (const { group, row } of turns) {
        const id = row.track ?? "";
        const song = library.track({ provider: "local", id });
        const track = {
          provider: "local" as const,
          id,
          title: song?.title ?? clean(row.name),
          artist: song?.artist ?? "",
          file: clean(row.name),
          lastSeen: row.lastSeen,
          playlists: counts.get(id) ?? 0,
        };
        if (!fits(track)) break;
        group.tracks.push(track);
      }
      return { count: all.reduce((sum, group) => sum + group.rows.length, 0), groups: listed.map(({ rows: _, ...group }) => group) };
    },

    find,

    removeMissing(id) {
      const group = groupOf(id);
      const ids = group.rows.flatMap((row) => (row.track ? [row.track] : []));
      deps.playlists.forget(ids);
      if (group.kind === "root") {
        // The folder itself has gone, with everything in it: it is not watched any more either.
        end(group.folder);
        library.removeSource(group.folder.id, { forget: true });
        return;
      }
      for (let i = 0; i < ids.length; i += 1000) group.folder.writer.remove(ids.slice(i, i + 1000), { forget: true });
    },

    fileOf(id) {
      const file = trackFile(id);
      return file && file.row.missing === null && file.folder.state !== "unreachable" ? file.full : null;
    },

    findFiles(files) {
      // A playlist may have been written on another computer, so names are compared without case.
      const byPath = new Map<string, Map<string, string>>();
      const byName = new Map<string, string | null>();
      for (const folder of folders.values()) {
        const paths = new Map<string, string>();
        for (const row of library.files.list(folder.id)) {
          if (!row.track) continue;
          paths.set(row.path.toLowerCase(), row.track);
          const name = row.name.toLowerCase();
          byName.set(name, byName.has(name) ? null : row.track);
        }
        byPath.set(folder.id, paths);
      }
      return files.map((file) => {
        let track: string | null | undefined;
        if (path.isAbsolute(file)) {
          const full = path.resolve(file);
          const where = watching(path.dirname(full));
          if (where) track = byPath.get(where.folder.id)?.get((where.at === "" ? path.basename(full) : `${where.at}/${path.basename(full)}`).toLowerCase());
        }
        track ??= byName.get((file.split(/[\\/]/).at(-1) ?? "").toLowerCase());
        return track ? (library.select({ kind: "tracks", tracks: [{ provider: "local", id: track }] })[0] ?? null) : null;
      });
    },

    lookAgain: () =>
      new Promise((resolve) => {
        for (const folder of folders.values()) look(folder, "asked");
        if (work === 0) return resolve();
        const cancel = later(resolve, t.lookAgainMs);
        idle.push(() => {
          cancel();
          resolve();
        });
      }),
    settled: () => (work === 0 ? Promise.resolve() : new Promise((resolve) => idle.push(resolve))),
  };
}
