/**
 * Scheduled backups and whole restores, the Core's side (decision 67; S-02, S-60, S-61, X-14, X-21, X-22, W-28).
 *
 * Runs: after each stream (2 minutes after the stream has ended, the one place that decides it, lesson 156), or
 * daily or weekly at a time; a run missed while ShowSteward was closed is made 2 minutes after it is ready. A
 * scheduled run never starts while live or rehearsing: it is owed (`owedSince`, kept, so it survives a restart,
 * lesson 97) and made when the stream or rehearsal ends. Back up now works at any time, slowly while live. One run
 * at a time. Keep-N runs only after a good run and removes only files this copy made (the engine's pruneOwn).
 *
 * A folder that can't be reached: nothing is written anywhere else; Activity, the state's problem (amber, lesson
 * 74) and Diagnostics say so, and one toast does when not live (while live it waits for the end). It is tried again
 * at the next due time and at start. When a run works again the warning goes (lesson 80).
 *
 * The password is in the system's secure store, registered with diagnostics so the log never holds it, and is
 * never in a backup, a settings file or a support bundle. It is only used to make backups: a restore always asks.
 *
 * Restore: see restore.ts. `restore` checks the whole file (openBackup did), waits while live, takes a whole backup of
 * what is here into `<data>/backups/whole` (the newest 3 kept) and a `pre-restore` Automatic backup of every area,
 * stages the backup, and asks the window process to start the Core again (`backups.restartAsked`).
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  BACKUP_AFTER_STREAM_MS,
  BACKUP_CATCH_UP_MS,
  BACKUP_EXTENSION,
  BACKUP_MADE_MAX,
  BACKUP_PARTIAL_EXTENSION,
  BACKUP_SIGN_INS,
  isNeverInBackup,
  settingsAreaLabel,
  withoutWebKeys,
  type BackupAfterRestore,
  type BackupChosen,
  type BackupFile,
  type BackupFolderNote,
  type BackupList,
  type BackupMade,
  type BackupPreview,
  type BackupRunOutcome,
  type BackupSchedule,
  type BackupSignIn,
  type BackupsState,
} from "@showsteward/protocol";
import { assetsArea } from "../assets/index.js";
import type { HealthStatus } from "../diagnostics/index.js";
import { snapshotDatabase, LIBRARY_DB_FILE } from "../music-library/index.js";
import { groupsAndGamesIn, overlayLayoutArea } from "../overlay/index.js";
import { atWorkOn, systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import { encodeDocument, type AreaDefinition, type Settings } from "../settings/index.js";
import { setupArea } from "../setup/index.js";
import { BACKUP_PASSWORD_SECRET, backupScheduleArea } from "./area.js";
import {
  backupFileName,
  BackupError,
  backupPlacesFrom,
  findNewest,
  folderNote,
  formatBytes,
  needsAttention,
  nextDueAt,
  noRoomFor,
  openBackup,
  owedAtStart,
  parseBackupFileName,
  peekBackup,
  pruneOwn,
  sameFolder,
  usualPlaces,
  writeBackupFile,
  estimateBytes,
  type BackupPlaces,
  type BackupSource,
  type BackupSourceFile,
  type BackupSourceText,
  type OpenedBackup,
} from "./engine.js";
import {
  applyPendingRestore,
  ANIMATION_FILE,
  ANIMATION_ASIDE,
  ANIMATION_FOLDERS,
  BACKUPS_DIR,
  ENTRY,
  readWalk,
  RestoreRefused,
  stageRestore,
  TEMP_DIR,
  WHOLE_DIR,
  WHOLE_KEEP,
  writeWalk,
  type ApplyResult,
  type WalkRecord,
} from "./restore.js";

/** While live or rehearsing, a run waits this long between pieces, so the stream isn't touched (decision 67). */
export const LIVE_PACE_MS = 100;
/** While OBS loses frames on stream, a run stands still and looks this often whether it still does (decision 67). */
export const DROPS_LOOK_MS = 1_000;
/** The longest a timer waits before it looks at the clock again (a computer that slept, a clock set forward). */
const RECHECK_MS = 60 * 60_000;
/** State is sent at most this often while a run moves on. */
const PROGRESS_EVERY_MS = 500;

export type OnAir = "live" | "rehearsal" | null;

export interface BackupsDeps {
  dataRoot: string;
  settings: Settings;
  /** Every settings area this version knows (coreAreas). */
  areas: readonly AreaDefinition<unknown>[];
  secrets: SecretStore;
  /** So the log never holds the password (diagnostics.registerSecret). */
  registerSecret: (value: string) => void;
  clock: Clock;
  schedule?: Schedule;
  logger: Logger;
  appVersion: string;
  /** The Twitch channel signed in (its login), or "". */
  channel: () => string;
  /** Live or rehearsing now (lesson 156: stream status decides "live"). */
  onAir: () => OnAir;
  /** OBS says frames are being lost now. */
  droppingFrames: () => boolean;
  /** The services this copy uses now, to sign in to again after a restore (X-22), Twitch first. */
  signIns: () => BackupSignIn[];
  publishState: (state: BackupsState) => void;
  publishAfterRestore: (walk: BackupAfterRestore) => void;
  publishRestart: (reason: "restore" | "undo") => void;
  /** An Activity line (D-19). */
  note: (line: { text: string; tone: "warn" | "err" | null }) => void;
  /** A toast in the windows. */
  toast: (title: string, text: string) => void;
  /**
   * Where to find OneDrive, Dropbox, Google Drive and Documents (backupPlacesFrom); null looks nowhere. Default: from
   * this process's environment, which is nowhere in a test run.
   */
  places?: BackupPlaces | null;
  /** Tests: the wait between pieces while live. */
  livePaceMs?: number;
  /** Free room on a folder's drive, or null when it can't be read. Default: the disk's own answer. */
  freeBytes?: (folder: string) => Promise<number | null>;
}

export interface Backups {
  /** Right after the settings are opened, before anything else reads them: the arriving changes of a restore. */
  afterOpen(applied: ApplyResult | null): Promise<void>;
  /**
   * A whole backup before an update changes the streamer's set-up, named by `before` ("Before …") so that they know why it is
   * there. It stays until they delete it. Throws when it can't be made.
   */
  keepBefore(before: string): Promise<string>;
  /** Once every part has started and added what it comes with. Timers, catch-up. Returns the stop. */
  start(): () => void;
  /** Stops a run under way (its .partial goes) and waits for it. */
  stop(): Promise<void>;
  /** The `stream.ended` bus event (not a test). */
  streamEnded(): void;
  /** Live or rehearsal changed: owed runs, a waiting restore and a held toast go once it is over. */
  onAirChanged(): void;
  state(): BackupsState;
  afterRestore(): BackupAfterRestore;
  health(): HealthStatus;
  /** A run is under way (the quit question). */
  running(): boolean;

  setSchedule(change: { on?: boolean; when?: BackupSchedule["when"]; time?: string; day?: BackupSchedule["day"]; keep?: number }): Promise<BackupsState>;
  setFolder(folder: string): Promise<BackupsState>;
  setPassword(password: string): Promise<BackupsState>;
  clearPassword(): Promise<BackupsState>;
  runNow(): Promise<{ started: boolean; message: string | null }>;
  stopRun(): Promise<BackupsState>;
  list(): Promise<BackupList>;
  inspect(name: string): Promise<BackupChosen>;
  inspectPath(file: string): Promise<BackupChosen>;
  unlock(token: string, password: string): Promise<{ ok: boolean; message: string | null }>;
  preview(token: string): Promise<BackupPreview>;
  restore(token: string, fromSetup: boolean): Promise<{ state: "restarting" | "waiting"; before: string | null }>;
  undoRestore(): Promise<{ state: "restarting" | "waiting"; before: string | null }>;
  markAfterRestore(step: string, as: "done" | "later"): Promise<BackupAfterRestore>;
  /**
   * X-22: the services signed in now. Each the restored backup used and the walk-through hasn't ticked is ticked done,
   * as Twitch is (a sign-in left for later and made since moves to done). OBS is never named: it has a step of its own.
   */
  signedIn(names: readonly BackupSignIn[]): Promise<void>;
  closeAfterRestore(): Promise<BackupAfterRestore>;
}

/** A plain-words refusal the window shows as it is. */
export class BackupsRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupsRefused";
  }
}

/** Put a staged restore in place: at start, after the IPC endpoint is claimed and before settings.open(). */
export const applyRestoreAtStart = (o: {
  dataRoot: string;
  areas: readonly AreaDefinition<unknown>[];
  logger: Logger;
  clock: Clock;
}): Promise<ApplyResult | null> => applyPendingRestore({ dataRoot: o.dataRoot, areas: o.areas.map((a) => a.name), logger: o.logger, now: () => o.clock.now() });

const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const samePath = sameFolder;
/** "OneDrive\ShowSteward backups": the last two parts of a folder, as Activity says it. */
export function shortFolder(folder: string): string {
  const parts = folder.split(/[\\/]+/).filter(Boolean);
  return parts.length <= 2 ? folder : parts.slice(-2).join(path.sep);
}
/** "22 December 2026, 23:14", local time. */
export function whenWords(at: Date): string {
  const date = at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${date}, ${time}`;
}
function sinceWords(at: Date, now: Date): string {
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  return `on ${at.toLocaleDateString("en-GB", { day: "numeric", month: "long" })} at ${time}`;
}

/** What doesn't come back from a backup, in plain words (X-21, W-28). */
export const NOT_BACK: readonly string[] = [
  "Sign-ins: sign in again to Twitch and to each service the backup used.",
  "AI assistants' keys: make a new key for each assistant.",
  "Decks and remote controls: pair them again.",
  "Steps that run a program, send a web request or act in your home wait for you to look at them.",
  "Window positions, how far setup got and what is running now stay as they are on this computer.",
  "Your own read-aloud voices stay on the computer that made them.",
  "Music files: the music library's own parts come back, and the files stay where they are.",
];

interface Chosen {
  token: string;
  file: string;
  name: string;
  bytes: number;
  locked: boolean;
  opened: OpenedBackup | null;
  problem: string | null;
}

interface Run {
  controller: AbortController;
  by: "now" | "scheduled";
  phase: "preparing" | "writing" | "checking" | "finishing";
  doneBytes: number;
  totalBytes: number;
  /** Standing still while OBS loses frames. */
  paused: boolean;
  done: Promise<void>;
}

export function createBackups(deps: BackupsDeps): Backups {
  const log = deps.logger.child("backups");
  const schedule = deps.schedule ?? systemSchedule;
  const places = deps.places !== undefined ? deps.places : backupPlacesFrom(process.env);
  // Looking nowhere: no environment, and a home folder that isn't there.
  const env = places?.env ?? {};
  const home = places?.home ?? path.join(deps.dataRoot, "no-home");
  const backupsDir = path.join(deps.dataRoot, BACKUPS_DIR);
  const wholeDir = path.join(backupsDir, WHOLE_DIR);
  const tempDir = path.join(backupsDir, TEMP_DIR);
  const now = (): Date => deps.clock.now();
  const defs = new Map(deps.areas.map((def) => [def.name, def]));

  const sched = (): BackupSchedule => deps.settings.get(backupScheduleArea);
  const change = (fn: (s: BackupSchedule) => BackupSchedule): Promise<void> => deps.settings.update(backupScheduleArea, fn);

  let current: Run | null = null;
  let note: BackupFolderNote | null = null;
  let passwordStored = false;
  let estimate: number | null = null;
  let madeCount = 0;
  let startProblem: string | null = null;
  let walk: WalkRecord | null = null;
  /** X-22's ticks for sign-ins made again, one after another. */
  let ticking: Promise<void> = Promise.resolve();
  let chosen: Chosen | null = null;
  /** A restore or an undo chosen while live: made when the stream ends. */
  let waitingRestore: { kind: "restore"; token: string; fromSetup: boolean } | { kind: "undo" } | null = null;
  let restoring = false;
  /** A toast held while live. */
  let heldToast: { title: string; text: string } | null = null;
  let dueTimer: (() => void) | null = null;
  let soonTimer: (() => void) | null = null;
  let started = false;
  /** ShowSteward is quitting: a run cut short stays owed, so it is made at the next start ("Close now and make it next time"). */
  let quitting = false;
  let lastSent = "";
  let lastProgressAt = 0;

  // ---- State ----

  function problemOf(s: BackupSchedule): BackupsState["problem"] {
    const attention = s.on && s.folder !== null && needsAttention(s, now(), s.switchedOnAt);
    if (s.last && !s.last.ok && s.failuresInRow > 0)
      return { reason: s.last.reason ?? "The backup wasn't made.", code: s.last.code ?? "unknown", missed: s.failuresInRow, attention };
    if (attention) {
      const since = s.lastGoodAt ? `since ${whenWords(new Date(s.lastGoodAt))}` : "yet";
      return { reason: `No backup has been made ${since}.`, code: "overdue", missed: 0, attention: true };
    }
    return null;
  }

  function state(): BackupsState {
    const s = sched();
    const onAir = deps.onAir();
    const due = s.on && s.folder !== null && s.when !== "after-stream" ? nextDueAt(s, now()) : null;
    return {
      schedule: {
        on: s.on,
        folder: s.folder,
        folderNote: s.folder === null ? null : note,
        when: s.when,
        time: s.time,
        day: s.day,
        keep: s.keep,
        locked: s.locked,
        passwordStored,
        passwordSetAt: s.passwordSetAt,
      },
      running: current && {
        phase: current.phase,
        doneBytes: current.doneBytes,
        totalBytes: current.totalBytes,
        slow: onAir !== null,
        paused: current.paused,
        by: current.by,
      },
      last: s.last,
      lastGoodAt: s.lastGoodAt,
      nextAt: due ? due.toISOString() : null,
      waiting: s.on && s.owedSince !== null && !current ? onAir : null,
      due: s.owedSince !== null && s.folder !== null && !current && onAir === null,
      problem: problemOf(s),
      estimateBytes: estimate,
      madeCount,
    };
  }

  function publish(): void {
    const next = state();
    const key = JSON.stringify(next);
    if (key === lastSent) return;
    lastSent = key;
    deps.publishState(next);
  }

  /** The folder's note, the password's presence, the size of a backup now and how many of ours are in the folder. */
  async function refresh(): Promise<void> {
    const s = sched();
    try {
      note = s.folder === null ? null : await folderNote(s.folder, { dataRoot: deps.dataRoot, env, home, ...(places?.drive ? { drive: places.drive } : {}) });
    } catch (err) {
      log.warn("could not look at the backup folder", { error: words(err) });
    }
    try {
      passwordStored = (await deps.secrets.get(BACKUP_PASSWORD_SECRET)) !== null;
    } catch {
      passwordStored = false;
    }
    try {
      estimate = estimateBytes(await buildSource({ files: true, snapshot: false }));
    } catch (err) {
      log.warn("could not work out how big a backup would be", { error: words(err) });
    }
    const folder = sched().folder;
    madeCount = folder === null ? 0 : sched().made.filter((m) => samePath(m.folder, folder) && existsSync(path.join(folder, m.name))).length;
    publish();
  }

  // ---- What a backup holds ----

  /** `whole`: the copy taken on this PC before a restore, for its undo, which holds what is left out of a backup (an area's forBackup, and the keys in web requests). */
  function documents(whole: boolean): BackupSourceText[] {
    const texts: BackupSourceText[] = [];
    for (const { area, document, credentialKeys } of deps.settings.documents()) {
      if (isNeverInBackup(area)) continue;
      if (credentialKeys.length > 0) {
        // Never a key in a backup: that part is left out, and the log says which (never the value).
        log.warn("a settings part holds something that looks like a key, so it is left out of the backup", { area, keys: credentialKeys });
        continue;
      }
      const def = deps.areas.find((d) => d.name === area);
      const data = !whole && def?.forBackup && document.schemaVersion === def.version ? def.forBackup(def.parse(document.data)) : document.data;
      // The keys in web requests, here for every area: rules, running orders, and both again in the profiles not in use.
      texts.push({ entry: `${ENTRY.settings}${area}.json`, text: encodeDocument(document.schemaVersion, whole ? data : withoutWebKeys(data)) });
    }
    return texts;
  }

  async function fileOf(entry: string, file: string, compress: boolean): Promise<BackupSourceFile | null> {
    try {
      const info = await stat(file);
      return info.isFile() ? { entry, path: file, bytes: info.size, compress } : null;
    } catch {
      log.warn("a file for the backup is not there; it is left out", { entry });
      return null;
    }
  }

  /**
   * Everything a new PC needs except sign-ins: every settings area apart from NEVER_IN_BACKUP, as the values in
   * memory at one moment (not forExport: a backup keeps viewers' names); own animations, with their drafts and earlier versions; the media
   * library's own files with files.json; a snapshot of the music library's index. `files: false` (a whole backup
   * taken before a restore) leaves the media files out: a restore never removes one, so Undo has them on disk.
   */
  async function buildSource(o: { files: boolean; snapshot: boolean; tempFiles?: string[] }): Promise<BackupSource> {
    const texts = documents(!o.files);
    const settingsCount = texts.length;
    const overlay = texts.find((t) => t.entry === `${ENTRY.settings}${overlayLayoutArea.name}.json`)?.text;
    const held = groupsAndGamesIn(overlay === undefined ? null : (JSON.parse(overlay) as { data?: unknown }).data);
    let animations = 0;
    for (const folder of ANIMATION_FOLDERS) {
      for (const name of (await readdir(path.join(deps.dataRoot, folder)).catch(() => [] as string[])).sort()) {
        const aside = ANIMATION_ASIDE.test(name);
        if (!aside && !ANIMATION_FILE.test(name)) continue;
        const text = await readFile(path.join(deps.dataRoot, folder, name), "utf8").catch(() => null);
        if (text === null) continue;
        texts.push({ entry: `${folder}${name}`, text });
        if (folder === ENTRY.animations && !aside) animations++;
      }
    }
    const sets = await readFile(path.join(deps.dataRoot, ENTRY.sets), "utf8").catch(() => null);
    if (sets !== null) texts.push({ entry: ENTRY.sets, text: sets });

    const files: BackupSourceFile[] = [];
    const items = deps.settings.get(assetsArea).items;
    texts.push({
      entry: ENTRY.filesList,
      text: `${JSON.stringify(
        items.map((i) => ({ id: i.id, name: i.name, streamSafety: i.streamSafety, bytes: i.bytes })),
        null,
        2,
      )}\n`,
    });
    const mediaDir = path.join(deps.dataRoot, "media");
    if (o.files) {
      for (const item of items) {
        const one = await fileOf(`${ENTRY.files}${item.id}`, path.join(mediaDir, "assets", item.id), false);
        if (one) files.push(one);
        if (item.original) {
          const original = await fileOf(`${ENTRY.originals}${item.original.file}`, path.join(mediaDir, ".originals", item.original.file), false);
          if (original) files.push(original);
        }
      }
    }
    const db = path.join(deps.dataRoot, "music", LIBRARY_DB_FILE);
    if (o.snapshot) {
      await mkdir(tempDir, { recursive: true });
      const copy = path.join(tempDir, `music-${randomUUID()}.db`);
      o.tempFiles?.push(copy);
      if (await snapshotDatabase(db, copy)) {
        const one = await fileOf(ENTRY.music, copy, true);
        if (one) files.push(one);
      }
    } else {
      const one = await fileOf(ENTRY.music, db, true);
      if (one) files.push(one);
    }
    const signIns = deps.signIns();
    texts.push({ entry: ENTRY.about, text: `${JSON.stringify({ signIns }, null, 2)}\n` });
    return {
      manifest: {
        installId: await installId(),
        appVersion: deps.appVersion,
        madeAt: now().toISOString(),
        channel: deps.channel(),
        counts: {
          settings: settingsCount,
          // Decision 77: said in the preview, when there are any.
          layoutGroups: held.groups,
          games: held.games,
          animations,
          files: files.filter((f) => f.entry.startsWith(ENTRY.files)).length,
          filesBytes: files.filter((f) => f.entry.startsWith(ENTRY.files)).reduce((sum, f) => sum + f.bytes, 0),
        },
      },
      texts,
      files,
    };
  }

  async function installId(): Promise<string> {
    const had = sched().installId;
    if (had) return had;
    const id = randomUUID();
    await change((s) => ({ ...s, installId: s.installId ?? id }));
    return sched().installId ?? id;
  }

  // ---- Runs ----

  function holdOrToast(title: string, text: string): void {
    if (deps.onAir() !== null) heldToast = { title, text };
    else deps.toast(title, text);
  }

  async function ran(outcome: BackupRunOutcome, made: BackupMade | null, folder: string): Promise<void> {
    if (outcome.ok && made) {
      await change((s) => ({
        ...s,
        made: [...s.made, made].slice(-BACKUP_MADE_MAX),
        last: outcome,
        lastGoodAt: outcome.at,
        failuresInRow: 0,
        owedSince: null,
      }));
      deps.note({ text: `Backup saved to ${shortFolder(folder)} (${formatBytes(made.bytes)}${made.locked ? ", locked" : ""})`, tone: null });
      log.info("backup saved", { bytes: made.bytes, locked: made.locked });
      await keepNewest(folder);
      return;
    }
    if (outcome.code === "stopped" && quitting) {
      // Whatever the switch says: the question on Quit promises it for a Back up now too.
      await change((s) => ({ ...s, owedSince: s.owedSince ?? outcome.at }));
      log.info("backup cut short by quitting; made at the next start");
      return;
    }
    if (outcome.code === "stopped") {
      // Stopped by hand: not a missed run, and not owed any more.
      await change((s) => ({ ...s, last: outcome, owedSince: null }));
      deps.note({ text: "Backup stopped: nothing was written, and earlier backups are as they were", tone: null });
      log.info("backup stopped");
      return;
    }
    // Tried again at the next due time and at start, not at once (it would only fail again).
    await change((s) => ({ ...s, last: outcome, failuresInRow: s.failuresInRow + 1, owedSince: null }));
    const reason = (outcome.reason ?? "it couldn't be written").replace(/\.$/, "");
    deps.note({ text: `Backup not made: ${reason}`, tone: "warn" });
    log.warn("backup not made", { code: outcome.code, reason: outcome.reason });
    holdOrToast("Backup not made", `${reason}. ShowSteward tries again at the next backup time.`);
  }

  /** Keep-N: only after a good run, only this copy's own files in this folder, and only those unchanged (pruneOwn). */
  async function keepNewest(folder: string): Promise<void> {
    const s = sched();
    const ours = s.made.filter((m) => samePath(m.folder, folder));
    try {
      const { removed, refused } = await pruneOwn(ours, s.keep, folder);
      for (const one of removed) deps.note({ text: `Older backup removed: ${one.name} (keeping the newest ${s.keep})`, tone: null });
      for (const { made, why } of refused) log.info("an older backup was left as it is", { why, at: made.at });
      // Removed, gone, renamed or changed: none of them is ours to look after any more.
      const drop = new Set([...removed, ...refused.map((r) => r.made)].map((m) => `${m.folder}\n${m.name}`));
      if (drop.size > 0) await change((x) => ({ ...x, made: x.made.filter((m) => !drop.has(`${m.folder}\n${m.name}`)) }));
    } catch (err) {
      log.warn("older backups could not be looked at", { error: words(err) });
    }
  }

  function outcomeOf(at: string, err: unknown): BackupRunOutcome {
    const code = err instanceof BackupError ? err.code : "write-failed";
    const reason = err instanceof BackupError ? err.message : `The backup couldn't be written (${words(err)}).`;
    return { at, ok: false, name: null, bytes: null, locked: sched().locked, reason: reason.slice(0, 400), code };
  }

  /** The wait between a run's pieces: none off stream, a little on stream, and as long as it takes while OBS loses frames. */
  async function pace(run: Run): Promise<void> {
    const { signal } = run.controller;
    while (deps.onAir() !== null && deps.droppingFrames() && !signal.aborted) {
      if (!run.paused) {
        run.paused = true;
        log.info("OBS is losing frames, so the backup waits");
        publish();
      }
      await new Promise<void>((resolve) => {
        const cancel = schedule(() => {
          signal.removeEventListener("abort", stopped);
          resolve();
        }, DROPS_LOOK_MS);
        const stopped = (): void => {
          cancel();
          resolve();
        };
        signal.addEventListener("abort", stopped, { once: true });
      });
    }
    if (run.paused) {
      run.paused = false;
      publish();
    }
    if (deps.onAir() !== null && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, deps.livePaceMs ?? LIVE_PACE_MS));
  }

  async function runOnce(run: Run): Promise<void> {
    const s = sched();
    const folder = s.folder;
    const at = now().toISOString();
    const temps: string[] = [];
    if (folder === null) return;
    try {
      let password: string | null = null;
      if (s.locked) {
        password = await deps.secrets.get(BACKUP_PASSWORD_SECRET).catch(() => null);
        if (password === null) {
          await ran(
            {
              at,
              ok: false,
              name: null,
              bytes: null,
              locked: true,
              reason: "The password isn't in this computer's secure store. Set it again on Backups and moving.",
              code: "no-password",
            },
            null,
            folder,
          );
          return;
        }
        deps.registerSecret(password);
      }
      const source = await buildSource({ files: true, snapshot: true, tempFiles: temps });
      run.phase = "writing";
      publish();
      const written = await writeBackupFile({
        folder,
        name: backupFileName(source.manifest.channel, now()),
        source,
        password,
        signal: run.controller.signal,
        onProgress: (p) => {
          run.phase = p.phase;
          run.doneBytes = p.doneBytes;
          run.totalBytes = p.totalBytes;
          const t = Date.now();
          if (t - lastProgressAt >= PROGRESS_EVERY_MS) {
            lastProgressAt = t;
            publish();
          }
        },
        // While live or rehearsing it runs at its slowest, and not at all while OBS loses frames (decision 67): the stream comes first.
        pace: () => pace(run),
        skipMissing: true,
      });
      if (written.skipped.length > 0) log.info("files deleted during the backup were left out", { count: written.skipped.length });
      const made: BackupMade = {
        name: written.name,
        folder,
        bytes: written.bytes,
        id: written.id,
        sha256: written.sha256,
        at,
        locked: written.locked,
      };
      await ran({ at, ok: true, name: written.name, bytes: written.bytes, locked: written.locked, reason: null, code: null }, made, folder);
    } catch (err) {
      await ran(outcomeOf(at, err), null, folder).catch((e: unknown) => log.error("a backup's outcome could not be saved", { error: words(e) }));
    } finally {
      for (const file of temps) await rm(file, { force: true }).catch(() => undefined);
    }
  }

  function begin(by: "now" | "scheduled"): { started: boolean; message: string | null } {
    if (current) return { started: false, message: "A backup is being made already." };
    if (restoring) return { started: false, message: "A restore is under way." };
    if (sched().folder === null) return { started: false, message: "Choose a folder for your backups first." };
    const run: Run = { controller: new AbortController(), by, phase: "preparing", doneBytes: 0, totalBytes: 0, paused: false, done: Promise.resolve() };
    current = run;
    run.done = runOnce(run)
      .catch((err: unknown) => log.error("a backup run failed", { error: words(err) }))
      .finally(() => {
        if (current === run) current = null;
        void refresh();
        arm();
      });
    publish();
    return { started: true, message: null };
  }

  /**
   * A scheduled run that is owed: made now, or waits for the end of the stream or rehearsal. One made meanwhile (Back up now in
   * the 2 minutes after a stream) leaves nothing owed. With the schedule off, only a Back up now that quitting cut short is.
   */
  function tryScheduled(): void {
    const s = sched();
    if (s.owedSince === null || s.folder === null || current) return;
    if (deps.onAir() !== null) {
      log.info("a backup is owed and waits for the stream to end", { onAir: deps.onAir() });
      publish();
      return;
    }
    begin("scheduled");
  }

  function owe(at: Date): Promise<void> {
    return change((s) => ({ ...s, owedSince: s.owedSince ?? at.toISOString() }));
  }

  function soon(ms: number): void {
    // What was still being noted as ShowSteward closed is made at the next start.
    if (quitting) return;
    soonTimer?.();
    soonTimer = schedule(() => {
      soonTimer = null;
      tryScheduled();
    }, ms);
  }

  /** The due time that has had its turn: the timer can go off, and the run be over, within the same millisecond. */
  let hadItsTurn = 0;

  /** The daily or weekly timer. Looks at the clock again at least hourly. */
  function arm(): void {
    dueTimer?.();
    dueTimer = null;
    if (!started) return;
    const s = sched();
    if (!s.on || s.folder === null || s.when === "after-stream") return;
    const due = nextDueAt(s, new Date(Math.max(now().getTime(), hadItsTurn + 1)));
    if (!due) return;
    const wait = Math.max(0, due.getTime() - now().getTime());
    dueTimer = schedule(
      () => {
        dueTimer = null;
        if (now().getTime() < due.getTime()) return arm();
        hadItsTurn = due.getTime();
        void owe(due)
          .catch((err: unknown) => log.warn("could not note an owed backup", { error: words(err) }))
          .then(() => {
            tryScheduled();
            arm();
          });
      },
      Math.min(wait, RECHECK_MS),
    );
  }

  // ---- Choosing a backup for a restore ----

  const PROBLEM_WORDS: Readonly<Record<string, string>> = {
    "not-backup": "This file isn't a ShowSteward backup.",
    damaged: "This backup is damaged and can't be used. Nothing was changed.",
    missing: "That file can't be found. It may have been moved or removed.",
  };

  async function forget(): Promise<void> {
    const was = chosen;
    chosen = null;
    await was?.opened?.close().catch(() => undefined);
  }

  const asChosen = (c: Chosen): BackupChosen => ({
    token: c.token,
    name: c.name.slice(0, 260),
    bytes: c.bytes,
    locked: c.locked,
    needsPassword: c.locked && c.opened === null && c.problem === null,
    problem: c.problem,
  });

  const room = deps.freeBytes ? { freeBytes: deps.freeBytes } : {};

  async function choose(file: string): Promise<BackupChosen> {
    // A new choice replaces the last (lesson 20), and its unlocked copy goes.
    await forget();
    const c: Chosen = { token: randomUUID(), file, name: path.basename(file), bytes: 0, locked: false, opened: null, problem: null };
    chosen = c;
    const peek = await atWorkOn("looking at a backup", peekBackup(file));
    if ("problem" in peek) {
      c.problem = PROBLEM_WORDS[peek.problem] ?? "This backup can't be used.";
      return asChosen(c);
    }
    c.bytes = peek.bytes;
    c.locked = peek.locked;
    if (!c.locked) {
      const opened = await atWorkOn("reading a backup", openBackup(file, { password: null, tempDir, ...room }));
      if (chosen !== c) {
        if (!("problem" in opened)) await opened.close();
        throw new BackupsRefused("Another backup was chosen meanwhile.");
      }
      if ("problem" in opened) c.problem = opened.message;
      else c.opened = opened;
    }
    log.info("a backup was chosen to restore", { locked: c.locked, bytes: c.bytes, problem: c.problem !== null });
    return asChosen(c);
  }

  function chosenFor(token: string): Chosen {
    if (!chosen || chosen.token !== token) throw new BackupsRefused("Choose the backup again.");
    return chosen;
  }
  function openedFor(token: string): OpenedBackup {
    const c = chosenFor(token);
    if (c.problem) throw new BackupsRefused(c.problem);
    if (!c.opened) throw new BackupsRefused("Type the backup's password first.");
    return c.opened;
  }

  /** On ShowSteward's first run, each area as it came: its starter alerts, the first layout. Null when anything was here before. */
  let asNew: ReadonlyMap<string, unknown> | null = null;
  function noteNew(): void {
    const names = deps.settings.areaNames().filter((name) => !isNeverInBackup(name));
    if (names.every((name) => deps.settings.status(name).state === "defaults")) asNew = new Map(names.map((name) => [name, deps.settings.get(name)]));
  }

  /** An area without what the dashboard chooses by itself on a new copy, setup being open or not: which way up its layout is. */
  const chosenByMe = (name: string, value: unknown): unknown => (name === "dashboard-layout" ? { ...(value as object), chosen: null, picked: null } : value);

  /** Anything here that a restore would replace: then the warning says so. */
  async function anythingHere(): Promise<boolean> {
    for (const name of deps.settings.areaNames()) {
      if (isNeverInBackup(name)) continue;
      if (deps.settings.status(name).state !== "defaults") return true;
      if (asNew && !isDeepStrictEqual(chosenByMe(name, asNew.get(name)), chosenByMe(name, deps.settings.get(name)))) return true;
    }
    const animations = await readdir(path.join(deps.dataRoot, "animations")).catch(() => [] as string[]);
    return animations.some((n) => ANIMATION_FILE.test(n)) || existsSync(path.join(deps.dataRoot, ENTRY.sets));
  }

  async function signInsOf(opened: OpenedBackup): Promise<BackupSignIn[]> {
    let listed: unknown[] = [];
    if (opened.entries.some((e) => e.name === ENTRY.about)) {
      try {
        const about = JSON.parse(await opened.readText(ENTRY.about, 64 * 1024)) as { signIns?: unknown };
        if (Array.isArray(about.signIns)) listed = about.signIns;
      } catch {
        listed = [];
      }
    }
    const found = BACKUP_SIGN_INS.filter((s) => listed.includes(s));
    // Twitch first, always: everything else needs it.
    return opened.manifest.channel && !found.includes("twitch") ? ["twitch", ...found] : found;
  }

  /**
   * The whole backup of what is here now, unlocked, in ShowSteward's own folder; the newest 3 are kept. One with a name of
   * its own (`before`) isn't counted among them, and stays.
   */
  async function takeWhole(before?: string): Promise<string> {
    await mkdir(wholeDir, { recursive: true });
    const source = await buildSource({ files: false, snapshot: true, tempFiles: [] });
    const temps = source.files.filter((f) => f.path.startsWith(tempDir)).map((f) => f.path);
    try {
      const written = await writeBackupFile({
        folder: wholeDir,
        name: before === undefined ? backupFileName(source.manifest.channel, now()) : `${before}, ${stampIn(backupFileName("", now()))}`,
        source,
        password: null,
        signal: new AbortController().signal,
      });
      log.info("a whole backup of what was here was taken first", { bytes: written.bytes, before: before ?? "a restore" });
      if (before === undefined) await keepNewestWhole(written.name);
      return written.name;
    } finally {
      for (const file of temps) await rm(file, { force: true }).catch(() => undefined);
    }
  }

  const stampIn = (name: string): string => name.slice("ShowSteward backup ".length);

  async function keepNewestWhole(keep: string): Promise<void> {
    const names = (await readdir(wholeDir).catch(() => [] as string[])).filter((n) => parseBackupFileName(n) !== null);
    const dated = await Promise.all(names.map(async (name) => ({ name, at: (await stat(path.join(wholeDir, name)).catch(() => null))?.mtimeMs ?? 0 })));
    dated.sort((a, b) => b.at - a.at || (a.name === keep ? -1 : b.name === keep ? 1 : b.name.localeCompare(a.name)));
    for (const old of dated.slice(WHOLE_KEEP)) {
      if (old.name === keep) continue;
      await rm(path.join(wholeDir, old.name), { force: true }).catch(() => undefined);
    }
  }

  async function stage(opened: OpenedBackup, o: { undo: boolean; fromSetup: boolean; folder: string | null }): Promise<string | null> {
    if (restoring) throw new BackupsRefused("A restore is under way already.");
    if (current) throw new BackupsRefused("A backup is being made. Wait for it to finish, or stop it, then try again.");
    restoring = true;
    try {
      // Before anything is written: everything in it is put beside what is here until the next start.
      const noRoom = await noRoomFor(
        opened.entries.reduce((sum, e) => sum + e.bytes, 0),
        deps.dataRoot,
        "put this backup back",
        deps.freeBytes,
      );
      if (noRoom) throw new BackupsRefused(`${noRoom} Nothing was changed.`);
      let before: string;
      // Always, on a new PC too.
      try {
        before = await takeWhole();
        await deps.settings.backupNow("pre-restore");
      } catch (err) {
        log.error("the backup of what is here could not be taken, so the restore was not made", { error: words(err) });
        throw new BackupsRefused(`ShowSteward couldn't save a backup of what is here first, so nothing was changed. ${words(err)}`);
      }
      const m = opened.manifest;
      try {
        await stageRestore({
          dataRoot: deps.dataRoot,
          source: opened,
          areas: deps.areas,
          current: (area) => deps.settings.get(area),
          plan: {
            undo: o.undo,
            fromSetup: o.fromSetup,
            before,
            madeAt: m.madeAt,
            channel: m.channel,
            otherPc: sched().installId !== null && m.installId !== sched().installId,
            signIns: await signInsOf(opened),
            folder: o.folder,
          },
          madeBy: m.appVersion,
          now,
          logger: deps.logger,
        });
      } catch (err) {
        if (err instanceof RestoreRefused) throw new BackupsRefused(err.message);
        throw err;
      }
      deps.publishRestart(o.undo ? "undo" : "restore");
      return before;
    } finally {
      restoring = false;
    }
  }

  async function restoreChosen(token: string, fromSetup: boolean): Promise<string | null> {
    const c = chosenFor(token);
    const opened = openedFor(token);
    const before = await stage(opened, { undo: false, fromSetup, folder: path.dirname(c.file) });
    await forget();
    return before;
  }

  async function undoNow(): Promise<string | null> {
    const before = walk?.before ?? null;
    const file = before && path.join(wholeDir, before);
    if (!file || !existsSync(file)) throw new BackupsRefused("The whole backup taken before the restore isn't there any more, so it can't be undone.");
    const opened = await openBackup(file, { password: null, tempDir });
    if ("problem" in opened) throw new BackupsRefused(opened.message);
    try {
      return await stage(opened, { undo: true, fromSetup: false, folder: null });
    } finally {
      await opened.close().catch(() => undefined);
    }
  }

  function afterRestore(): BackupAfterRestore {
    const restore = walk?.restore ?? null;
    const undoable = walk?.before ? existsSync(path.join(wholeDir, walk.before)) : false;
    // X-21's Undo: the last restore (not an undo) while the whole backup taken before it is still there, closed or not.
    const last = restore ?? walk?.last ?? null;
    const canUndo = undoable && last && !last.undo ? { at: last.at, madeAt: last.madeAt, channel: last.channel } : null;
    return { restore: restore ? { ...restore, undoable } : null, canUndo };
  }

  async function saveWalk(next: WalkRecord | null): Promise<BackupAfterRestore> {
    await writeWalk(deps.dataRoot, next);
    walk = next;
    const out = afterRestore();
    deps.publishAfterRestore(out);
    return out;
  }

  /** What a waiting restore does once the stream has ended; its outcome goes to Activity, as nobody waits for it. */
  async function runWaitingRestore(): Promise<void> {
    const waiting = waitingRestore;
    waitingRestore = null;
    if (!waiting) return;
    try {
      if (waiting.kind === "undo") await undoNow();
      else await restoreChosen(waiting.token, waiting.fromSetup);
    } catch (err) {
      log.warn("a restore that waited for the stream to end was not made", { error: words(err) });
      deps.note({ text: `Restore not made: ${words(err).replace(/\.$/, "")}`, tone: "warn" });
      holdOrToast("Restore not made", words(err));
    }
  }

  // ---- The service ----

  const service: Backups = {
    keepBefore: (before) => takeWhole(before),

    async afterOpen(applied) {
      walk = await readWalk(deps.dataRoot);
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      await installId().catch((err: unknown) => log.warn("could not note this copy's id", { error: words(err) }));
      if (!applied) return;
      if (!applied.ok) {
        startProblem = applied.reason;
        deps.note({ text: `Restore not made: ${applied.reason.replace(/\.$/, "")}`, tone: "err" });
        log.error("restore-failed", { reason: applied.reason });
        return;
      }
      const { plan } = applied;
      try {
        // In setup (W-28) the rest of the wizard is skipped: the app opens on Home with the walk-through.
        if (plan.fromSetup) await deps.settings.update(setupArea, (s) => ({ ...s, status: "finished" as const }));
        // The schedule comes back off: it stays as it was here, and an empty one gets the folder the file came from.
        if (plan.folder && sched().folder === null) {
          const folder = plan.folder;
          await change((s) => ({ ...s, on: false, folder: s.folder ?? folder }));
        }
      } catch (err) {
        log.warn("a change after a restore could not be saved", { error: words(err) });
      }
      const made = new Date(plan.madeAt);
      deps.note({
        text: plan.undo
          ? "Put back everything as it was before the restore"
          : `Restored the backup from ${Number.isNaN(made.getTime()) ? "an unknown date" : whenWords(made)}${plan.otherPc ? " (made on another PC)" : ""}`,
        tone: null,
      });
    },

    start() {
      started = true;
      noteNew();
      const s = sched();
      void refresh();
      void keepNewestWhole("");
      arm();
      // A run missed while ShowSteward was closed, or one that wasn't made: 2 minutes after it is ready. With the schedule
      // off, one that quitting cut short (nothing else is owed then).
      const missed = s.on ? owedAtStart(s, now(), s.switchedOnAt) || (s.last !== null && !s.last.ok && s.last.code !== "stopped") : s.owedSince !== null;
      if (s.folder !== null && missed) {
        void owe(now())
          .catch(() => undefined)
          .then(() => {
            publish();
            soon(BACKUP_CATCH_UP_MS);
          });
      }
      deps.publishAfterRestore(afterRestore());
      return () => {
        started = false;
        dueTimer?.();
        soonTimer?.();
        dueTimer = soonTimer = null;
      };
    },

    async stop() {
      started = false;
      quitting = true;
      // One waiting for the stream to end is only in memory: said, so nobody thinks it was made.
      if (waitingRestore) {
        waitingRestore = null;
        log.warn("ShowSteward closed before the stream ended, so a waiting restore was not made");
        deps.note({ text: "Restore not made: ShowSteward closed before the stream ended. Choose the backup again to make it", tone: "warn" });
      }
      dueTimer?.();
      soonTimer?.();
      dueTimer = soonTimer = null;
      const run = current;
      run?.controller.abort();
      await run?.done;
      await forget();
    },

    streamEnded() {
      const s = sched();
      if (!s.on || s.folder === null || s.when !== "after-stream") return;
      // Noted at once, so a restart in the 2 minutes still makes it (lesson 97).
      void owe(now())
        .catch((err: unknown) => log.warn("could not note an owed backup", { error: words(err) }))
        .then(() => {
          publish();
          soon(BACKUP_AFTER_STREAM_MS);
        });
    },

    onAirChanged() {
      publish();
      if (deps.onAir() !== null) return;
      if (heldToast) {
        const { title, text } = heldToast;
        heldToast = null;
        deps.toast(title, text);
      }
      if (waitingRestore) void runWaitingRestore();
      // A daily time that fell while live, or a run owed when a rehearsal ended.
      if (sched().owedSince !== null && !soonTimer) soon(BACKUP_AFTER_STREAM_MS);
    },

    state,
    afterRestore,

    health() {
      if (startProblem) return { state: "degraded", reason: startProblem };
      const s = sched();
      if (!s.on || s.folder === null) return { state: "off", off: "not-set-up", reason: "Whole copies to a folder are not set up." };
      const problem = problemOf(s);
      if (problem) {
        const reason = problem.reason.replace(/\.$/, "");
        return { state: "degraded", reason: problem.missed >= 2 ? `The last ${problem.missed} weren't made: ${reason}.` : `${reason}.` };
      }
      if (s.lastGoodAt) return { state: "ok", reason: `Last saved ${sinceWords(new Date(s.lastGoodAt), now())}.` };
      return { state: "ok", reason: "Switched on. No backup has been made yet." };
    },

    running: () => current !== null,

    async setSchedule(params) {
      const s = sched();
      if (params.on === true && s.folder === null) throw new BackupsRefused("Choose a folder for your backups first.");
      await change((x) => ({
        ...x,
        ...(params.on !== undefined ? { on: params.on } : {}),
        ...(params.when !== undefined ? { when: params.when } : {}),
        ...(params.time !== undefined ? { time: params.time } : {}),
        ...(params.day !== undefined ? { day: params.day } : {}),
        ...(params.keep !== undefined ? { keep: params.keep } : {}),
        // Switched off: nothing is owed any more.
        ...(params.on === false ? { owedSince: null } : {}),
        ...(params.on === true && !x.on ? { switchedOnAt: now().toISOString() } : {}),
      }));
      log.info("backup schedule changed", { on: sched().on, when: sched().when, keep: sched().keep });
      arm();
      publish();
      return state();
    },

    async setFolder(folder) {
      if (!path.isAbsolute(folder)) throw new BackupsRefused("Choose a folder with the folder dialog.");
      const resolved = path.resolve(folder);
      const info = await stat(resolved).catch(() => null);
      if (!info?.isDirectory()) throw new BackupsRefused(`${resolved} can't be found.`);
      // The old folder's backups stay where they are (decision 67).
      await change((s) => ({ ...s, folder: resolved }));
      log.info("backup folder chosen");
      await refresh();
      arm();
      return state();
    },

    async setPassword(password) {
      deps.registerSecret(password);
      try {
        await deps.secrets.set(BACKUP_PASSWORD_SECRET, password);
      } catch (err) {
        log.warn("the backup password could not be kept in the secure store", { code: (err as { code?: unknown }).code });
        throw new BackupsRefused("This computer's secure store isn't working, so the password can't be kept. New backups stay unlocked.");
      }
      passwordStored = true;
      await change((s) => ({ ...s, locked: true, passwordSetAt: now().toISOString() }));
      log.info("backups are locked with a password from now on");
      publish();
      return state();
    },

    async clearPassword() {
      await change((s) => ({ ...s, locked: false, passwordSetAt: null }));
      try {
        await deps.secrets.delete(BACKUP_PASSWORD_SECRET);
        passwordStored = false;
      } catch (err) {
        log.warn("the backup password could not be removed from the secure store", { code: (err as { code?: unknown }).code });
        passwordStored = (await deps.secrets.get(BACKUP_PASSWORD_SECRET).catch(() => null)) !== null;
      }
      log.info("new backups are not locked");
      publish();
      return state();
    },

    runNow() {
      return Promise.resolve(begin("now"));
    },

    async stopRun() {
      current?.controller.abort();
      await current?.done;
      return state();
    },

    async list() {
      const s = sched();
      const files: BackupFile[] = [];
      if (s.folder !== null) {
        const folder = s.folder;
        for (const name of await readdir(folder).catch(() => [] as string[])) {
          if (!name.endsWith(BACKUP_EXTENSION) || name.endsWith(BACKUP_PARTIAL_EXTENSION)) continue;
          const info = await stat(path.join(folder, name)).catch(() => null);
          if (!info?.isFile()) continue;
          const named = parseBackupFileName(name);
          files.push({
            name: name.slice(0, 260),
            bytes: info.size,
            at: (named?.at ?? info.mtime).toISOString(),
            channel: (named?.channel ?? "").slice(0, 60),
            ours: s.made.some((m) => m.name === name && samePath(m.folder, folder)),
          });
        }
        files.sort((a, b) => b.at.localeCompare(a.at));
      }
      // On a new copy, the newest backup in the usual places (file names only).
      const found = s.folder === null ? (places ? await findNewest(usualPlaces(places)).catch(() => null) : null) : null;
      return { folder: s.folder, files: files.slice(0, 500), found };
    },

    async inspect(name) {
      const folder = sched().folder;
      if (folder === null) throw new BackupsRefused("Choose a folder for your backups first, or choose a file.");
      if (path.basename(name) !== name || name.includes("..") || !name.endsWith(BACKUP_EXTENSION))
        throw new BackupsRefused("That isn't a backup in your backup folder.");
      return choose(path.join(folder, name));
    },

    async inspectPath(file) {
      if (!path.isAbsolute(file)) throw new BackupsRefused("Choose the backup with the file dialog.");
      return choose(path.resolve(file));
    },

    async unlock(token, password) {
      const c = chosenFor(token);
      if (!c.locked) return { ok: true, message: null };
      deps.registerSecret(password);
      const opened = await atWorkOn("reading a backup", openBackup(c.file, { password, tempDir, ...room }));
      if (chosen !== c) {
        if (!("problem" in opened)) await opened.close();
        throw new BackupsRefused("Another backup was chosen meanwhile.");
      }
      if ("problem" in opened) {
        log.info("a backup was not unlocked", { problem: opened.problem });
        return { ok: false, message: opened.problem === "wrong-password" ? "That password doesn't open this backup" : opened.message };
      }
      await c.opened?.close().catch(() => undefined);
      c.opened = opened;
      return { ok: true, message: null };
    },

    async preview(token) {
      const opened = openedFor(token);
      const m = opened.manifest;
      const areas = opened.entries
        .filter((e) => e.name.startsWith(ENTRY.settings) && e.name.endsWith(".json"))
        .map((e) => e.name.slice(ENTRY.settings.length, -".json".length))
        .filter((area) => !isNeverInBackup(area) && defs.has(area));
      const labels = [...new Set(areas.map(settingsAreaLabel))];
      const counted = (count: number | undefined, one: string, many: string) => (count ? [{ label: count === 1 ? one : many, count }] : []);
      const groupsAndGames = [...counted(m.counts.layoutGroups, "layout group", "layout groups"), ...counted(m.counts.games, "game", "games")];
      const fileEntries = opened.entries.filter((e) => e.name.startsWith(ENTRY.files));
      const here = deps.channel();
      return {
        madeAt: m.madeAt,
        channel: m.channel.slice(0, 60),
        version: m.appVersion.slice(0, 40),
        otherChannel: here && m.channel && here.toLowerCase() !== m.channel.toLowerCase() ? here.slice(0, 60) : null,
        otherPc: sched().installId !== null && m.installId !== sched().installId,
        replacesHere: await anythingHere(),
        // The layout groups and games are said with the layouts they belong to.
        comesBack: labels
          .flatMap((label) => [{ label: label.slice(0, 80), count: null }, ...(label === settingsAreaLabel(overlayLayoutArea.name) ? groupsAndGames : [])])
          .slice(0, 60),
        files: fileEntries.length,
        filesBytes: fileEntries.reduce((sum, e) => sum + e.bytes, 0),
        animations: opened.entries.filter((e) => e.name.startsWith(ENTRY.animations) && e.name.endsWith(".json")).length,
        signIns: await signInsOf(opened),
        notBack: [...NOT_BACK],
        waitsForStream: deps.onAir() !== null,
      };
    },

    async restore(token, fromSetup) {
      openedFor(token);
      if (deps.onAir() !== null) {
        waitingRestore = { kind: "restore", token, fromSetup };
        log.info("a restore waits for the stream to end");
        return { state: "waiting", before: null };
      }
      return { state: "restarting", before: await restoreChosen(token, fromSetup) };
    },

    async undoRestore() {
      if (deps.onAir() !== null) {
        waitingRestore = { kind: "undo" };
        log.info("an undo of a restore waits for the stream to end");
        return { state: "waiting", before: null };
      }
      return { state: "restarting", before: await undoNow() };
    },

    async markAfterRestore(step, as) {
      const restore = walk?.restore;
      if (!walk || !restore) return afterRestore();
      const other = as === "done" ? "later" : "done";
      const next = {
        ...restore,
        [as]: [...restore[as].filter((s) => s !== step), step].slice(-40),
        [other]: restore[other].filter((s) => s !== step),
      };
      return saveWalk({ ...walk, restore: next });
    },

    signedIn(names) {
      // One at a time: each reads the walk the one before saved.
      ticking = ticking
        .then(async () => {
          const restore = walk?.restore;
          if (!walk || !restore) return;
          // OBS's name is also its step's: ticking it would pass the overlay check by.
          const tick = names.filter((n) => n !== "obs" && restore.signIns.includes(n) && !restore.done.includes(n));
          if (tick.length === 0) return;
          const next = {
            ...restore,
            done: [...restore.done, ...tick].slice(-40),
            later: restore.later.filter((s) => !tick.some((n) => n === s)),
          };
          await saveWalk({ ...walk, restore: next });
        })
        .catch((err: unknown) => log.warn("a sign-in made again could not be ticked", { error: words(err) }));
      return ticking;
    },

    async closeAfterRestore() {
      // The whole backup taken before stays, and what the restore was, so Undo still works from General (X-21).
      const r = walk?.restore;
      return saveWalk(
        walk ? { ...walk, restore: null, last: r ? { at: r.at, madeAt: r.madeAt, channel: r.channel, undo: r.undo } : (walk.last ?? null) } : null,
      );
    },
  };
  return service;
}
