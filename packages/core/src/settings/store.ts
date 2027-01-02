import { dirname, join } from "node:path";
import { NEVER_EXPORTED } from "@showsteward/protocol";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import {
  deepFreeze,
  encodeDocument,
  interpret,
  isDocument,
  upgrade,
  type AreaDefinition,
  type BadReason,
  type Interpretation,
  type SettingsDocument,
} from "./area.js";
import {
  backupName,
  backupsFor,
  backupsToPrune,
  corruptName,
  corruptToPrune,
  formatStamp,
  LATEST,
  LATEST_AFTER_MS,
  LATEST_LIST_AFTER_MS,
  parseBackupName,
  ROLLING_BACKUP_INTERVAL_MS,
  type BackupInfo,
} from "./backups.js";
import { KeptUnsavedError, SettingsError } from "./errors.js";
import { createNodeFileSystem, TEMP_SUFFIX, type SettingsFileSystem } from "./fs.js";
import { findCredentialKeys } from "./guard.js";
import { createPartsKeeper, nameOf, partsName, putAll, readParts, withName, withoutName, type PartsKeeper } from "./parts.js";
import { DEFAULT_MAX_PROFILE_BYTES, parseProfileText, PROFILE_EXTENSION, PROFILE_FORMAT, PROFILE_FORMAT_VERSION, type ProfileDocument } from "./profile.js";
import { encodeInSlices, wholeText, withoutLongLists, type DocumentText } from "./slices.js";

export interface SettingsDeps {
  /** The settings folder, e.g. `%APPDATA%\ShowSteward\settings`. Created if missing. */
  root: string;
  clock: Clock;
  logger: Logger;
  /** Every area this app version knows, from `defineArea`. */
  areas: readonly AreaDefinition<unknown>[];
  /** Defaults to the real disk with atomic writes. Unit tests pass `createMemoryFileSystem()`. */
  fs?: SettingsFileSystem;
  maxProfileBytes?: number;
  /** When a file that could not be read or saved is tried again. Default: setTimeout, unref'd. */
  schedule?: Schedule;
}

/** How an area was loaded at start-up (or last imported). The UI can warn on anything but defaults/loaded. */
export type AreaStatus =
  | { state: "defaults" } // no file yet
  | { state: "loaded" }
  | { state: "migrated"; fromVersion: number; backup: string | null }
  | { state: "restored"; reason: BadReason; backup: string; movedAsideAs: string }
  | { state: "reset"; reason: BadReason; movedAsideAs: string }
  /**
   * The file is there but could not be read (locked by another program), or it was damaged and could
   * not be moved aside. It is left as it is and the area is read-only, on its newest good backup
   * (null: on the defaults), until the file can be read: it is tried again by itself.
   */
  | { state: "unreadable"; backup: string | null }
  /** The file is from a newer ShowSteward (the user downgraded). It is left untouched and the area is read-only. */
  | { state: "too-new"; fileVersion: number; knownVersion: number };

/** An area, by its definition (typed) or by name (for IPC, where values are validated by the area's parse). */
export type AreaRef<T> = AreaDefinition<T> | string;

export interface ProfileInspection {
  exportedAt: string;
  /** Areas this version knows, as named in the file. */
  areas: string[];
  /** Areas it does not know; an import skips them. */
  unknown: string[];
}

export interface ImportResult {
  imported: string[];
  /** Areas in the profile that this app version does not know. */
  skipped: string[];
}

export interface Settings {
  /** Cleans stray temp files and loads every area. Call once before anything else. */
  open(): Promise<void>;
  areaNames(): string[];
  get<T = unknown>(area: AreaRef<T>): T;
  /**
   * Validates (area parse + credential guard), updates memory and notifies subscribers at once,
   * then saves. Resolves when a save containing this value is on disk. Rapid calls coalesce:
   * at most one save runs per area and one more is queued, which writes the latest value.
   */
  set<T = unknown>(area: AreaRef<T>, value: T): Promise<void>;
  update<T = unknown>(area: AreaRef<T>, fn: (current: T) => T): Promise<void>;
  /**
   * As `set`, for a list of people as long as a big channel's (PERF-04): it is made into text a slice at a time, with a turn for
   * everything else in between. The entries of its long lists aren't checked, so only the module that made them may use it,
   * and nobody may change the value afterwards.
   */
  setLarge<T = unknown>(area: AreaRef<T>, value: T): Promise<void>;
  /**
   * One part of a large area (its `parts`), as a draft is of the looks: checked, heard and saved on its own, without going
   * through all the rest.
   */
  setPart(area: AreaRef<unknown>, id: string, part: unknown): Promise<void>;
  /**
   * As `set`, and what the area held before is gone from this computer: its backups and the damaged
   * files moved aside are deleted too. Resolves once they are; until then it is tried again as a save is.
   */
  setAndForget<T = unknown>(area: AreaRef<T>, value: T): Promise<void>;
  /**
   * Rewrites what an area's backups hold, each as its own version wrote it, where `change` gives
   * something else: for a value that should never have been saved as it was (the fifth review,
   * WEB5-3). A backup that can't be read is left alone. Resolves with how many were rewritten.
   */
  rewriteBackups(area: AreaRef<unknown>, change: (data: unknown) => unknown): Promise<number>;
  /** Called synchronously after every change. Returns an unsubscribe function. */
  subscribe<T = unknown>(area: AreaRef<T>, listener: (value: T) => void): () => void;
  status(area: AreaRef<unknown>): AreaStatus;
  /** Areas whose last save failed: memory is ahead of the disk, and saving is tried again by itself. */
  unsavedAreas(): string[];
  /**
   * Called once after whole areas were replaced from outside their own module (an import, a restore,
   * "Start fresh", a file that could be read at last), after every subscriber has heard its area.
   * For a module that keeps two areas in step. Returns an unsubscribe function.
   */
  onReplaced(listener: (areas: readonly string[]) => void): () => void;
  /** Waits for every pending save, tries once more to save what failed, and writes the copies that are behind. Call before exit. */
  flush(): Promise<void>;
  /**
   * Every area, or only `only` (S-25's ticks); names this version does not know are ignored. `from`: documents to
   * export in place of what some areas hold now (S-02's profiles not in use), each brought to this version first.
   */
  exportProfile(only?: readonly string[], from?: Readonly<Record<string, SettingsDocument>>): ProfileDocument;
  /** Writes the profile atomically, adding `.showsteward-profile` if missing. Returns the path written. */
  exportProfileTo(path: string, only?: readonly string[], from?: Readonly<Record<string, SettingsDocument>>): Promise<string>;
  /** `leaveOut`: areas the streamer chose not to bring in. All-or-nothing validation first; then a `pre-import` backup of each replaced area, then the saves. */
  importProfile(text: string, leaveOut?: readonly string[]): Promise<ImportResult>;
  importProfileFrom(path: string, leaveOut?: readonly string[]): Promise<ImportResult>;
  /**
   * A profile's areas checked as an import checks them (each brought to this version, without viewers' names, held where
   * it came from elsewhere), as documents of this version, without changing anything: for a set-up file that comes
   * in as a profile of its own (S-25). `skipped`: areas this version does not know, or that never come in.
   */
  readProfile(text: string, leaveOut?: readonly string[]): { documents: Record<string, SettingsDocument>; skipped: string[] };
  /** Reads a profile file and checks it without importing anything (S-25's question before an import). */
  inspectProfileFrom(path: string): Promise<ProfileInspection>;
  /** The same check on a profile's text (one carried inside a set-up zip). */
  inspectProfile(text: string): ProfileInspection;
  /** Every backup of an area this version knows, newest first (X-14). */
  listBackups(): Promise<BackupInfo[]>;
  /** A backup's value, brought to this version and checked. Throws `backup-invalid` when it can't be used. */
  readBackup(name: string): Promise<{ area: string; value: unknown }>;
  /**
   * X-14 Restore: puts each named backup back as its area's settings. All-or-nothing checks first,
   * then a `pre-restore` backup of each area it replaces (so a restore can be undone), then the
   * saves; subscribers hear each change. At most one backup per area.
   */
  restoreBackups(names: readonly string[]): Promise<{ restored: string[]; backups: string[] }>;
  /**
   * X-14 "Back up now": a `manual` backup of every area that has a file. Returns the backups made.
   * `reason` "pre-import" marks the backup taken before settings come across from another app (S-30).
   */
  backupNow(reason?: "manual" | "pre-import" | "pre-restore"): Promise<string[]>;
  /**
   * Decision 67's scheduled backups: every area's document as it is in memory now, all at one moment, as its
   * own version writes it. Not `forExport`: a backup is the streamer's own and keeps viewers' names. An area
   * from a newer ShowSteward gives the document it was read from. `credentialKeys` names (never the values of)
   * anything the credential guard flags, so the caller can leave that area out.
   */
  documents(only?: readonly string[]): { area: string; document: SettingsDocument; credentialKeys: string[] }[];
  /**
   * S-02 Profiles: whole documents take the place of what the named areas hold, as another profile is used. All or
   * nothing: each document is brought to this version and checked, and each area must be readable and not from a newer
   * ShowSteward, before anything happens. Then each area is backed up (`reason`; again, one that changes before it is
   * replaced), then `before` runs (the caller's undo
   * record; when it throws, nothing has changed), then the new values, which subscribers hear, and the saves.
   * Returns the areas replaced.
   */
  replaceAreas(documents: Readonly<Record<string, SettingsDocument>>, options: { reason: string; before?: () => Promise<void> }): Promise<string[]>;
  /**
   * X-06 "Start fresh": each named area goes back to its defaults. What it holds now is backed up
   * first (`pre-reset`); a backup that fails stops it before anything changes. Returns the areas reset.
   */
  resetToDefaults(names: readonly string[]): Promise<string[]>;
}

interface Runtime {
  def: AreaDefinition<unknown>;
  value: unknown;
  status: AreaStatus;
  /** Set while the area is too new: the raw document, kept so export carries it unchanged. */
  tooNew: SettingsDocument | null;
  /** Text of the last good document on disk (without its parts file); source of rolling and pre-import backups. */
  diskText: DocumentText | null;
  /** The value came through `setLarge`, and is made into text a slice at a time. */
  large: unknown;
  /** For an area with parts. */
  parts: PartsKeeper | null;
  lastBackupAt: number | null;
  /** The text the copy of what was saved last holds (backups.ts, "latest"); null when that isn't known. */
  copied: DocumentText | null;
  /** That copy is behind, and will be written. */
  cancelCopy: (() => void) | null;
  /** The writing of it, one after another. */
  copying: Promise<void>;
  /** The last save failed: what is in memory is not on disk. */
  unsaved: boolean;
  /** The next save also deletes every older copy (setAndForget). */
  forget: boolean;
  /** Tries in a row that failed, and the next one (a save, or the reading of an "unreadable" file). */
  failures: number;
  cancelRetry: (() => void) | null;
  /** The reading of an "unreadable" file under way, shared by everyone who asks for it. */
  rereading: Promise<boolean> | null;
  listeners: Set<(value: unknown) => void>;
  save: () => Promise<void>;
  idle: () => Promise<void>;
}

/** At most one save in flight and one queued; the queued one writes whatever is latest when it starts. */
function createCoalescingWriter(write: () => Promise<void>): { save: () => Promise<void>; idle: () => Promise<void> } {
  let running: Promise<void> | null = null;
  let queued: Promise<void> | null = null;
  const run = (): Promise<void> => {
    const p: Promise<void> = write().finally(() => {
      if (running === p) running = null;
    });
    running = p;
    return p;
  };
  return {
    save() {
      if (queued) return queued;
      if (!running) return run();
      queued = running
        .catch(() => undefined)
        .then(() => {
          queued = null;
          return run();
        });
      return queued;
    },
    idle: () => (queued ?? running ?? Promise.resolve()).catch(() => undefined),
  };
}

/** How long until a save that failed is tried again: longer each time. */
export const SAVE_RETRY_MS: readonly number[] = [5_000, 15_000, 60_000, 300_000];
/** The same for a file that could not be read. Short at first: a lock usually lasts a moment. */
export const READ_RETRY_MS: readonly number[] = [1_000, 2_000, 5_000, 15_000, 60_000];
/** The wait after this many failures in a row: the last one is kept. */
export const retryWait = (waits: readonly number[], failures: number): number => waits[Math.min(failures, waits.length - 1)] ?? 60_000;

/** The document in a file's text; null when there is none in it. */
function documentIn(text: string): SettingsDocument | null {
  try {
    const raw: unknown = JSON.parse(text);
    return isDocument(raw) ? raw : null;
  } catch {
    return null;
  }
}

const errCode = (e: unknown): string => (e as { code?: unknown } | null)?.code?.toString() ?? "unknown";

export function createSettings(deps: SettingsDeps): Settings {
  const fs = deps.fs ?? createNodeFileSystem();
  const log = deps.logger.child("settings");
  const schedule = deps.schedule ?? systemSchedule;
  const maxProfileBytes = deps.maxProfileBytes ?? DEFAULT_MAX_PROFILE_BYTES;
  const backupDir = join(deps.root, "backups");
  const mainPath = (name: string): string => join(deps.root, `${name}.json`);
  const now = (): Date => deps.clock.now();

  const areas = new Map<string, Runtime>();
  for (const def of deps.areas) {
    if (areas.has(def.name)) throw new SettingsError("invalid-definition", `Settings area "${def.name}" is registered twice.`, [def.name]);
    const rt: Runtime = {
      def,
      value: undefined,
      status: { state: "defaults" },
      tooNew: null,
      diskText: null,
      large: null,
      parts: def.parts ? createPartsKeeper(def.parts) : null,
      lastBackupAt: null,
      copied: null,
      cancelCopy: null,
      copying: Promise.resolve(),
      unsaved: false,
      forget: false,
      failures: 0,
      cancelRetry: null,
      rereading: null,
      listeners: new Set(),
      save: () => Promise.resolve(),
      idle: () => Promise.resolve(),
    };
    Object.assign(
      rt,
      createCoalescingWriter(() => persist(rt)),
    );
    areas.set(def.name, rt);
  }

  let opening: Promise<void> | null = null;
  let opened = false;

  const runtime = (area: AreaRef<unknown>): Runtime => {
    if (!opened) throw new SettingsError("not-open", "Settings used before open() finished.");
    const name = typeof area === "string" ? area : area.name;
    const rt = areas.get(name);
    if (!rt) throw new SettingsError("unknown-area", `No settings area "${name}".`, [name]);
    return rt;
  };

  /** Brings a caller's value to exactly what a reload from disk would produce, validated and frozen. */
  const normalise = (def: AreaDefinition<unknown>, input: unknown): unknown => {
    let json: string | undefined;
    try {
      json = JSON.stringify(input);
    } catch {
      json = undefined;
    }
    if (json === undefined) throw new SettingsError("invalid-value", `Value for "${def.name}" is not JSON.`, [def.name]);
    let value: unknown;
    try {
      value = def.parse(JSON.parse(json));
    } catch (cause) {
      throw Object.assign(new SettingsError("invalid-value", `Value for "${def.name}" failed validation.`, [def.name]), { cause });
    }
    const flagged = findCredentialKeys(value, def.allowCredentialKeys);
    if (flagged.length > 0) {
      throw new SettingsError("credential-in-settings", `"${def.name}" settings would hold credential-like values; keep them in the SecretStore.`, flagged);
    }
    return deepFreeze(value);
  };

  /** A checked value from a file or a backup, about to take the place of what the area holds now. */
  const inPlaceOf = (rt: Runtime, next: unknown): unknown => (rt.def.keepRunning ? normalise(rt.def, rt.def.keepRunning(next, rt.value)) : next);

  const defaultsFor = (def: AreaDefinition<unknown>): unknown => {
    try {
      return normalise(def, def.defaults);
    } catch {
      throw new SettingsError("invalid-definition", `Settings area "${def.name}" has defaults that fail its own parse.`, [def.name]);
    }
  };

  const notify = (rt: Runtime): void => {
    for (const listener of rt.listeners) {
      try {
        listener(rt.value);
      } catch {
        log.warn("settings listener threw", { area: rt.def.name });
      }
    }
  };

  const replacedListeners = new Set<(areas: readonly string[]) => void>();
  const notifyReplaced = (names: readonly string[]): void => {
    for (const listener of [...replacedListeners]) {
      try {
        listener(names);
      } catch {
        log.warn("a listener for replaced settings threw", { areas: names });
      }
    }
  };

  const retryLater = (rt: Runtime, waits: readonly number[], run: () => void): void => {
    rt.cancelRetry?.();
    const wait = retryWait(waits, rt.failures++);
    rt.cancelRetry = schedule(() => {
      rt.cancelRetry = null;
      run();
    }, wait);
  };
  const retryDone = (rt: Runtime): void => {
    rt.cancelRetry?.();
    rt.cancelRetry = null;
    rt.failures = 0;
  };

  const unreadable = (rt: Runtime): SettingsError =>
    new SettingsError("unreadable", "ShowSteward couldn't read this part of your settings, so it won't save over it. It keeps trying: try again in a moment.", [
      rt.def.name,
    ]);

  /** Writes a backup and prunes old ones. Returns its file name. Throws on failure. */
  const writeBackup = async (rt: Runtime, text: DocumentText, reason: string): Promise<string> => {
    const name = rt.def.name;
    const existing = await fs.list(backupDir);
    const stamp = formatStamp(now());
    let seq = 0;
    while (existing.includes(backupName(name, stamp, reason, seq))) seq++;
    const file = backupName(name, stamp, reason, seq);
    await fs.writeAtomic(join(backupDir, file), text);
    rt.lastBackupAt = now().getTime();
    const surplus = rt.def.oneBackup ? backupsFor(name, existing).map((b) => b.name) : backupsToPrune(name, [...existing, file]);
    for (const old of surplus) await fs.remove(join(backupDir, old));
    return file;
  };

  const holds = (text: DocumentText, value: unknown): boolean => {
    const raw: unknown = JSON.parse(wholeText(text));
    return isDocument(raw) && JSON.stringify(raw.data) === JSON.stringify(value);
  };

  /** What an area held when it was backed up before being replaced, and the backup. */
  interface Backed {
    held: unknown;
    file: string;
  }
  /** The backup of an area about to be replaced: what it holds now, on disk yet or not. Throws on failure. */
  const backUpHeld = async (rt: Runtime, reason: string): Promise<Backed> => {
    await rt.idle();
    const held = rt.value;
    // The file as it is, unless what is in memory is ahead of it. One from a newer ShowSteward is kept as it was read.
    const text = rt.diskText !== null && (rt.tooNew !== null || holds(rt.diskText, held)) ? rt.diskText : encodeDocument(rt.def.version, held);
    return { held, file: await writeBackup(rt, text, reason) };
  };
  /**
   * Areas are backed up one after another, so one can change between its backup and its replacement (a counter from
   * chat). What was really replaced (`was`) is then backed up too. Returns that backup, or null when there was no need.
   */
  const backUpReplaced = (rt: Runtime, was: unknown, backed: Backed | undefined, reason: string): Promise<string | null> =>
    backed === undefined || backed.held === was ? Promise.resolve(null) : tryBackup(rt, encodeDocument(rt.def.version, was), reason);

  /** An area about to be replaced whole, and its new value, worked out as it is put in place. */
  interface Replacement {
    rt: Runtime;
    next: () => unknown;
  }
  /**
   * The one way whole areas are replaced (an import, a restore, a profile, "Start fresh"), once the new values are checked.
   * Every area must be readable, and what each holds is backed up, before anything changes: a backup that fails stops it all
   * (`refusal`: what the streamer is told). Then `before` runs (the caller's undo record; when it throws, nothing has
   * changed), then every new value goes in, which subscribers hear, and the saves. Returns each area's backup, of what was
   * really there last.
   */
  async function replaceValues(
    chosen: readonly Replacement[],
    how: { reason: string; refusal: (area: string) => string; before?: (() => Promise<void>) | undefined },
  ): Promise<string[]> {
    const { reason } = how;
    for (const { rt } of chosen) await mustRead(rt);
    const backed = new Map<Runtime, Backed>();
    for (const { rt } of chosen) {
      const area = rt.def.name;
      try {
        backed.set(rt, await backUpHeld(rt, reason));
      } catch (e) {
        log.error("a backup before replacing settings failed; nothing was changed", { area, reason, code: errCode(e) });
        throw new SettingsError("write-failed", how.refusal(area), [area]);
      }
    }
    await how.before?.();
    // From here until every value is in, nothing waits: no area can change in between.
    const was = new Map(chosen.map(({ rt }) => [rt, rt.value] as const));
    for (const { rt, next } of chosen) {
      rt.value = next();
      rt.tooNew = null;
      rt.status = { state: "loaded" };
      notify(rt);
    }
    notifyReplaced(chosen.map(({ rt }) => rt.def.name));
    const late = Promise.all(chosen.map(async ({ rt }) => (await backUpReplaced(rt, was.get(rt), backed.get(rt), reason)) ?? backed.get(rt)?.file ?? []));
    await Promise.all(chosen.map(({ rt }) => rt.save()));
    return (await late).flat();
  }

  const tryBackup = async (rt: Runtime, text: DocumentText, reason: string): Promise<string | null> => {
    try {
      return await writeBackup(rt, text, reason);
    } catch (e) {
      log.warn("settings backup failed", { area: rt.def.name, reason, code: errCode(e) });
      return null;
    }
  };

  /** The copy of what was saved last is behind now: it is written soon, once for all that changes until then. */
  function copyLater(rt: Runtime): void {
    rt.cancelCopy ??= schedule(() => void copySaved(rt), rt.def.oneBackup ? LATEST_LIST_AFTER_MS : LATEST_AFTER_MS);
  }

  function copySaved(rt: Runtime): Promise<void> {
    rt.cancelCopy?.();
    rt.cancelCopy = null;
    return (rt.copying = rt.copying.then(() => copyOnce(rt)));
  }

  async function copyOnce(rt: Runtime): Promise<void> {
    const text = rt.diskText;
    if (text === null || text === rt.copied || rt.status.state === "too-new" || rt.status.state === "unreadable") return;
    const { name, oneBackup } = rt.def;
    try {
      if (oneBackup) await writeBackup(rt, text, "rolling");
      else {
        const old = backupsFor(name, await fs.list(backupDir)).filter((b) => b.reason === LATEST);
        rt.copied ??= old[0] ? await fs.readText(join(backupDir, old[0].name)).catch(() => null) : null;
        if (rt.copied === null || wholeText(rt.copied) !== wholeText(text)) {
          const file = backupName(name, formatStamp(now()), LATEST);
          await fs.writeAtomic(join(backupDir, file), text);
          for (const b of old) if (b.name !== file) await fs.remove(join(backupDir, b.name));
        }
      }
      rt.copied = text;
    } catch (e) {
      log.warn("the copy of what was saved last could not be written; trying again later", { area: name, code: errCode(e) });
      copyLater(rt);
    }
  }

  const backupDue = (rt: Runtime): boolean => {
    const since = rt.lastBackupAt === null ? Infinity : now().getTime() - rt.lastBackupAt;
    // Below zero: the computer's clock was set back since the last one.
    return since >= ROLLING_BACKUP_INTERVAL_MS || since < 0;
  };

  async function removeCorrupt(rt: Runtime): Promise<void> {
    for (const old of corruptToPrune(rt.def.name, await fs.list(deps.root), 0)) await fs.remove(join(deps.root, old));
  }

  const partsPath = (rt: Runtime): string => join(deps.root, partsName(rt.def.name));

  /** The area as it was last saved, as one document; null when it has no file. */
  async function savedText(rt: Runtime): Promise<DocumentText | null> {
    const apart = rt.parts?.apart();
    return apart ? encodeInSlices(rt.def.version, apart.value) : rt.diskText;
  }

  async function removeCopies(rt: Runtime): Promise<void> {
    // One being written has what is to be forgotten in it.
    await rt.copying;
    rt.copied = null;
    if (rt.parts) await fs.remove(partsPath(rt));
    for (const old of backupsFor(rt.def.name, await fs.list(backupDir))) await fs.remove(join(backupDir, old.name));
    rt.lastBackupAt = null;
    await removeCorrupt(rt);
  }

  /** An area with one backup, when its file has been read: the backup is the same again, and older copies go. */
  async function keepOneBackup(rt: Runtime, text: string): Promise<void> {
    if ((await tryBackup(rt, text, "rolling")) !== null) rt.copied = text;
    await removeCorrupt(rt).catch((e: unknown) => log.warn("could not clear old bad settings files", { area: rt.def.name, code: errCode(e) }));
  }

  async function writeOrRetry(rt: Runtime, file: string, text: DocumentText): Promise<void> {
    try {
      await fs.writeAtomic(file, text);
    } catch (e) {
      log.error("settings save failed; trying again later", { area: rt.def.name, code: errCode(e) });
      notSaved(rt);
      throw new KeptUnsavedError(rt.def.name, e);
    }
  }

  /** What was saved last is backed up, once in a while. */
  async function backUpSaved(rt: Runtime): Promise<void> {
    if (rt.def.oneBackup || !backupDue(rt)) return;
    const last = await savedText(rt);
    if (last !== null) await tryBackup(rt, last, "rolling");
  }

  async function persist(rt: Runtime): Promise<void> {
    if (rt.status.state === "unreadable") throw unreadable(rt); // the file on disk is the good one
    const { forget, value } = rt;
    const whole = rt.parts?.whole(value);
    if (!forget && rt.parts?.enough(value)) {
      const parts = rt.parts.text();
      await backUpSaved(rt);
      await writeOrRetry(rt, partsPath(rt), parts);
      rt.parts.written(value);
      return saved(rt);
    }
    const text = rt.large === value ? await encodeInSlices(rt.def.version, value) : encodeDocument(rt.def.version, value);
    if (!forget && rt.diskText !== text) await backUpSaved(rt);
    await writeOrRetry(rt, mainPath(rt.def.name), whole ? withName(text, whole.name) : text);
    rt.diskText = text;
    whole?.done();
    if (forget) {
      try {
        await removeCopies(rt);
      } catch (e) {
        log.error("older copies of settings to be forgotten could not be deleted; trying again later", { area: rt.def.name, code: errCode(e) });
        notSaved(rt);
        throw new SettingsError("write-failed", `Could not delete the backups of "${rt.def.name}" settings.`, [rt.def.name]);
      }
      rt.forget = false;
    } else {
      if (rt.def.oneBackup && backupDue(rt) && (await tryBackup(rt, text, "rolling")) !== null) rt.copied = text;
      // All in the whole file now. One left behind counts for nothing (parts.ts).
      if (rt.parts) await fs.remove(partsPath(rt)).catch((e: unknown) => log.warn("could not clear a parts file", { area: rt.def.name, code: errCode(e) }));
    }
    copyLater(rt);
    saved(rt);
  }

  function saved(rt: Runtime): void {
    if (rt.unsaved) log.info("settings saved after a save that failed", { area: rt.def.name });
    rt.unsaved = false;
    retryDone(rt);
  }

  /** Memory is ahead of the disk: saving is tried again, later each time, and once more when ShowSteward closes. */
  function notSaved(rt: Runtime): void {
    rt.unsaved = true;
    retryLater(rt, SAVE_RETRY_MS, () => void rt.save().catch(() => undefined));
  }

  async function removeStrayTemps(dir: string): Promise<void> {
    const names = await fs.list(dir).catch((e: unknown) => {
      log.warn("could not look for stray temp files", { code: errCode(e) });
      return [];
    });
    for (const name of names) {
      if (!name.endsWith(TEMP_SUFFIX)) continue;
      await fs.remove(join(dir, name)).catch((e: unknown) => log.warn("could not remove stray temp file", { file: name, code: errCode(e) }));
    }
  }

  const listBackupNames = (): Promise<string[]> =>
    fs.list(backupDir).catch((e: unknown) => {
      log.warn("could not list the settings backups", { code: errCode(e) });
      return [];
    });

  /** The newest backup that can be used, brought to this version. */
  async function newestGoodBackup(rt: Runtime, backupNames: readonly string[]): Promise<{ name: string; value: unknown } | null> {
    for (const backup of backupsFor(rt.def.name, backupNames)) {
      const text = await fs.readText(join(backupDir, backup.name)).catch(() => null);
      const result = text === null ? null : interpret(rt.def, text);
      if (result?.kind === "ok") return { name: backup.name, value: deepFreeze(result.value) };
    }
    return null;
  }

  /**
   * The file is there but can't be read, or can't be moved aside: it may hold the streamer's newest
   * work, so nothing is written over it. The area runs on its newest good backup, read-only, and the
   * file is tried again.
   */
  async function holdOff(rt: Runtime, backupNames: readonly string[]): Promise<void> {
    if (rt.status.state !== "unreadable") {
      const backup = await newestGoodBackup(rt, backupNames);
      rt.value = backup ? backup.value : defaultsFor(rt.def);
      rt.status = { state: "unreadable", backup: backup?.name ?? null };
    }
    retryLater(rt, READ_RETRY_MS, () => void reread(rt));
  }

  /** Reads an "unreadable" area's file again. True once the area can be changed again. */
  function reread(rt: Runtime): Promise<boolean> {
    if (rt.status.state !== "unreadable") return Promise.resolve(true);
    rt.rereading ??= rereadOnce(rt).finally(() => (rt.rereading = null));
    return rt.rereading;
  }

  async function rereadOnce(rt: Runtime): Promise<boolean> {
    const isHeld = (): boolean => rt.status.state === "unreadable";
    const before = rt.value;
    await load(rt, await listBackupNames());
    if (isHeld()) return false;
    retryDone(rt);
    log.info("a settings file could be read again", { area: rt.def.name, state: rt.status.state });
    if (rt.value !== before) notify(rt);
    notifyReplaced([rt.def.name]);
    return true;
  }

  /** Before an area is replaced whole: its file must be readable, so what it holds can be backed up first. */
  async function mustRead(rt: Runtime): Promise<void> {
    if (!(await reread(rt))) throw unreadable(rt);
  }

  /** A document's data with the parts in it, checked. Null when they can't be used with it. */
  function withParts(rt: Runtime, doc: SettingsDocument, list: ReadonlyMap<string, unknown>): (Interpretation<unknown> & { kind: "ok"; data: unknown }) | null {
    if (!rt.def.parts) return null;
    try {
      const data = putAll(rt.def.parts, doc.data, list);
      const result = upgrade(rt.def, { schemaVersion: doc.schemaVersion, data });
      return result.kind === "ok" ? { ...result, data } : null;
    } catch {
      return null;
    }
  }

  /** Parts that can't be used are kept beside the settings, as a damaged file is, and the settings are used without them. */
  async function partsAside(rt: Runtime): Promise<void> {
    const movedAsideAs = corruptName(rt.def.name, `${formatStamp(now())}-parts`);
    log.warn("a parts file can't be used; the settings are used without it", { area: rt.def.name, movedAsideAs });
    await fs
      .rename(partsPath(rt), join(deps.root, movedAsideAs))
      .catch((e: unknown) => log.warn("could not move a parts file aside", { area: rt.def.name, code: errCode(e) }));
  }

  /** The file was read and is bad: it is moved aside, and the area comes back from its newest good backup. */
  async function recover(rt: Runtime, reason: BadReason, backupNames: readonly string[], parts: ReadonlyMap<string, unknown> | null): Promise<void> {
    const name = rt.def.name;
    const movedAsideAs = corruptName(name, formatStamp(now()));
    try {
      await fs.rename(mainPath(name), join(deps.root, movedAsideAs));
    } catch (e) {
      log.error("could not move a bad settings file aside, so it is left as it is", { area: name, reason, code: errCode(e) });
      return holdOff(rt, backupNames);
    }
    try {
      for (const old of corruptToPrune(name, await fs.list(deps.root))) await fs.remove(join(deps.root, old));
    } catch (e) {
      log.warn("could not clear old bad settings files", { area: name, code: errCode(e) });
    }
    const backup = await newestGoodBackup(rt, backupNames);
    if (!backup) {
      rt.value = defaultsFor(rt.def);
      rt.status = { state: "reset", reason, movedAsideAs };
      log.error("settings file was bad and no backup was usable; using defaults", { area: name, reason, movedAsideAs });
      return;
    }
    // The parts are the streamer's newest work, and were in a file of their own: what still fits the backup goes into it.
    const joined = parts && withParts(rt, { schemaVersion: rt.def.version, data: backup.value }, parts);
    rt.value = joined ? deepFreeze(joined.value) : backup.value;
    rt.status = { state: "restored", reason, backup: backup.name, movedAsideAs };
    log.warn("settings file was bad; restored from backup", { area: name, reason, backup: backup.name, movedAsideAs });
    await rt.save().catch(() => undefined); // already logged, and tried again
  }

  async function load(rt: Runtime, backupNames: readonly string[]): Promise<void> {
    const { def } = rt;
    rt.lastBackupAt = backupsFor(def.name, backupNames).find((b) => b.reason !== LATEST)?.time ?? null;
    let text: string | null;
    let partsText: string | null;
    try {
      text = await fs.readText(mainPath(def.name));
      partsText = rt.parts ? await fs.readText(partsPath(rt)) : null;
    } catch (e) {
      log.error("settings file could not be read; it is left as it is and tried again", { area: def.name, code: errCode(e) });
      return holdOff(rt, backupNames);
    }
    if (text === null && rt.status.state === "unreadable") {
      // Gone since it could not be read: what is running carries on, and is saved at the next change.
      rt.status = { state: "loaded" };
      return;
    }
    if (text === null) {
      rt.value = defaultsFor(def);
      rt.status = { state: "defaults" };
      return;
    }
    const doc = rt.parts ? documentIn(text) : null;
    const name = doc && nameOf(doc);
    const parts = partsText === null ? null : readParts(partsText);
    // Those for an earlier save are all in this one.
    const list = parts && doc && doc.schemaVersion <= def.version && parts.on === name ? parts.list : null;
    const joined = doc && list ? withParts(rt, doc, list) : null;
    if (name !== null) text = withoutName(text);
    const result = joined ?? (doc ? upgrade(def, doc) : interpret(def, text));
    if (result.kind === "bad") return recover(rt, result.reason, backupNames, parts?.list ?? null);
    if (partsText !== null && (!parts || (list && !joined))) await partsAside(rt);
    if (result.kind === "too-new") {
      rt.value = defaultsFor(def);
      rt.tooNew = result.document;
      rt.diskText = text;
      rt.status = { state: "too-new", fileVersion: result.document.schemaVersion, knownVersion: def.version };
      log.warn("settings file is from a newer ShowSteward; leaving it untouched", {
        area: def.name,
        fileVersion: result.document.schemaVersion,
        knownVersion: def.version,
      });
      return;
    }
    rt.value = deepFreeze(result.value);
    const flagged = findCredentialKeys(rt.value, def.allowCredentialKeys);
    if (flagged.length > 0) log.warn("settings file holds credential-like keys", { area: def.name, keys: flagged });
    // One to be migrated is written whole, whatever its name.
    rt.parts?.loaded(rt.value, result.fromVersion === def.version ? name : null, joined && list);
    if (result.fromVersion === def.version) {
      rt.diskText = text;
      rt.status = { state: "loaded" };
      if (def.oneBackup) await keepOneBackup(rt, text);
      // Saved by a ShowSteward that made no copy, or that ended before it did.
      else copyLater(rt);
      return;
    }
    if (joined) text = encodeDocument(result.fromVersion, joined.data);
    const backup = await tryBackup(rt, text, `pre-migration-v${result.fromVersion}`);
    rt.diskText = text;
    rt.status = { state: "migrated", fromVersion: result.fromVersion, backup };
    log.info("settings migrated", { area: def.name, fromVersion: result.fromVersion, toVersion: def.version, backup });
    await rt.save().catch(() => undefined); // already logged; memory holds the migrated value
  }

  /** A profile's areas, each checked as an import checks it; throws on the first that can't be used. Nothing changes. */
  function acceptProfile(text: string, leaveOut: readonly string[]): { accepted: { rt: Runtime; value: unknown }[]; skipped: string[] } {
    if (!opened) throw new SettingsError("not-open", "Settings used before open() finished.");
    const profile = parseProfileText(text, maxProfileBytes);
    const accepted: { rt: Runtime; value: unknown }[] = [];
    const skipped: string[] = [];
    for (const [name, doc] of Object.entries(profile.areas)) {
      if (leaveOut.includes(name)) continue;
      const rt = areas.get(name);
      // What never leaves a PC does not come in from a file either, whoever put it there.
      if (!rt || NEVER_EXPORTED.includes(name)) {
        skipped.push(name);
        continue;
      }
      const result = upgrade(rt.def, doc);
      if (result.kind === "too-new") {
        throw new SettingsError("profile-too-new", `The "${name}" settings in this profile are from a newer ShowSteward.`, [name]);
      }
      if (result.kind === "bad") {
        throw new SettingsError("profile-invalid", `The "${name}" settings in this profile are not valid (${result.reason}).`, [name]);
      }
      // Also a file from a ShowSteward that left the names in.
      accepted.push({ rt, value: normalise(rt.def, rt.def.forExport ? rt.def.forExport(result.value) : result.value) });
    }
    return { accepted, skipped };
  }

  async function importProfile(text: string, leaveOut: readonly string[] = []): Promise<ImportResult> {
    const { accepted, skipped } = acceptProfile(text, leaveOut);
    await replaceValues(
      accepted.map(({ rt, value }) => ({
        rt,
        next: () => inPlaceOf(rt, value),
      })),
      { reason: "pre-import", refusal: (area) => `Could not back up "${area}" before importing; nothing was changed.` },
    );
    const imported = accepted.map(({ rt }) => rt.def.name);
    log.info("profile imported", { imported, skipped });
    return { imported, skipped };
  }

  const ensureOpen = (): void => {
    if (!opened) throw new SettingsError("not-open", "Settings used before open() finished.");
  };

  /** A document kept apart from the settings (a profile not in use), as it may leave this computer: brought to this version, without viewers' names. */
  function storedForExport(rt: Runtime, doc: SettingsDocument): SettingsDocument {
    const result = isDocument(doc) ? upgrade(rt.def, doc) : ({ kind: "bad", reason: "bad-envelope" } as const);
    if (result.kind === "too-new") return doc;
    if (result.kind === "bad")
      throw new SettingsError("profile-invalid", `The "${rt.def.name}" settings of that profile can't be used (${result.reason}).`, [rt.def.name]);
    return { schemaVersion: rt.def.version, data: rt.def.forExport ? rt.def.forExport(result.value) : result.value };
  }

  /** A backup's area runtime and its checked value. Throws `backup-invalid` with plain words. */
  async function loadBackup(name: string): Promise<{ rt: Runtime; value: unknown }> {
    ensureOpen();
    const info = parseBackupName(name);
    const rt = info ? areas.get(info.area) : undefined;
    if (!info || !rt) throw new SettingsError("backup-invalid", "That backup is not one ShowSteward can use.", [name]);
    const text = await fs.readText(join(backupDir, info.name)).catch((e: unknown) => {
      log.warn("a settings backup could not be read", { backup: info.name, code: errCode(e) });
      throw new SettingsError("backup-invalid", "That backup can't be read just now. Try again in a moment.", [name]);
    });
    if (text === null) throw new SettingsError("backup-invalid", "That backup is no longer there.", [name]);
    const result = interpret(rt.def, text);
    if (result.kind === "too-new") throw new SettingsError("backup-invalid", "That backup was made by a newer ShowSteward.", [name]);
    if (result.kind === "bad") throw new SettingsError("backup-invalid", "That backup is damaged and can't be used.", [name]);
    let value: unknown;
    try {
      value = normalise(rt.def, result.value);
    } catch {
      throw new SettingsError("backup-invalid", "That backup is damaged and can't be used.", [name]);
    }
    return { rt, value };
  }

  /** A new value in memory, which everyone hears of. Throws when the area can't be changed. */
  function change(rt: Runtime, next: () => unknown): Runtime {
    if (rt.status.state === "too-new") {
      throw new SettingsError("read-only", `"${rt.def.name}" settings were saved by a newer ShowSteward and are read-only.`, [rt.def.name]);
    }
    if (rt.status.state === "unreadable") throw unreadable(rt);
    rt.value = next();
    notify(rt);
    return rt;
  }

  /** One part as its area checks it, exactly as a reload from disk would give it. */
  function checkedPart(rt: Runtime, id: string, part: unknown): unknown {
    const { name, parts, allowCredentialKeys } = rt.def;
    if (!parts) throw new SettingsError("invalid-definition", `Settings area "${name}" has no parts.`, [name]);
    let value: unknown;
    try {
      value = parts.parse(JSON.parse(JSON.stringify(part)));
    } catch (cause) {
      throw Object.assign(new SettingsError("invalid-value", `A part of "${name}" failed validation.`, [name]), { cause });
    }
    const flagged = findCredentialKeys({ [id]: value }, allowCredentialKeys);
    if (flagged.length > 0)
      throw new SettingsError("credential-in-settings", `"${name}" settings would hold credential-like values; keep them in the SecretStore.`, flagged);
    return deepFreeze(value);
  }

  const settings: Settings = {
    open() {
      opening ??= (async () => {
        await fs.ensureDir(deps.root);
        await fs.ensureDir(backupDir);
        await removeStrayTemps(deps.root);
        await removeStrayTemps(backupDir);
        const backupNames = await listBackupNames();
        await Promise.all([...areas.values()].map((rt) => load(rt, backupNames)));
        opened = true;
        log.info("settings opened", {
          areas: Object.fromEntries([...areas.values()].map((rt) => [rt.def.name, rt.status.state])),
        });
      })();
      return opening;
    },

    areaNames: () => [...areas.keys()],

    get<T>(area: AreaRef<T>): T {
      return runtime(area).value as T;
    },

    async set<T>(area: AreaRef<T>, value: T): Promise<void> {
      const rt = runtime(area);
      return change(rt, () => normalise(rt.def, value)).save();
    },

    async setLarge<T>(area: AreaRef<T>, value: T): Promise<void> {
      const rt = runtime(area);
      return change(rt, () => {
        normalise(rt.def, withoutLongLists(value));
        return (rt.large = value);
      }).save();
    },

    async setPart(area, id, part) {
      const rt = runtime(area);
      return change(rt, () => {
        const checked = checkedPart(rt, id, part);
        return deepFreeze(rt.parts!.put(rt.value, id, checked));
      }).save();
    },

    update<T>(area: AreaRef<T>, fn: (current: T) => T): Promise<void> {
      return settings.set(area, fn(settings.get(area)));
    },

    async setAndForget<T>(area: AreaRef<T>, value: T): Promise<void> {
      const rt = runtime(area);
      change(rt, () => normalise(rt.def, value)).forget = true;
      return rt.save();
    },

    async rewriteBackups(area, change) {
      ensureOpen();
      const rt = runtime(area);
      let rewritten = 0;
      await rt.copying;
      rt.copied = null;
      for (const backup of backupsFor(rt.def.name, await fs.list(backupDir))) {
        const file = join(backupDir, backup.name);
        const text = await fs.readText(file).catch(() => null);
        if (text === null) continue;
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          continue;
        }
        if (!isDocument(raw)) continue;
        const data = change(raw.data);
        if (JSON.stringify(data) === JSON.stringify(raw.data)) continue;
        await fs.writeAtomic(file, encodeDocument(raw.schemaVersion, data));
        rewritten++;
      }
      if (rewritten > 0) log.info("settings backups rewritten", { area: rt.def.name, rewritten });
      return rewritten;
    },

    subscribe<T>(area: AreaRef<T>, listener: (value: T) => void): () => void {
      const rt = runtime(area);
      const l = listener as (value: unknown) => void;
      rt.listeners.add(l);
      return () => rt.listeners.delete(l);
    },

    status: (area) => runtime(area).status,

    unsavedAreas: () => [...areas.values()].filter((rt) => rt.unsaved).map((rt) => rt.def.name),

    onReplaced(listener) {
      replacedListeners.add(listener);
      return () => replacedListeners.delete(listener);
    },

    async flush() {
      await Promise.all(
        [...areas.values()].map(async (rt) => {
          await rt.idle();
          if (rt.unsaved) await rt.save().catch(() => undefined); // already logged
        }),
      );
      // Once all is saved: Windows may give no time for more.
      await Promise.all([...areas.values()].map((rt) => (rt.cancelCopy ? copySaved(rt) : rt.copying)));
    },

    exportProfile(only, from) {
      if (!opened) throw new SettingsError("not-open", "Settings used before open() finished.");
      const out: Record<string, SettingsDocument> = {};
      const flagged: string[] = [];
      for (const rt of areas.values()) {
        if (only && !only.includes(rt.def.name)) continue;
        const given = from && Object.hasOwn(from, rt.def.name) ? from[rt.def.name]! : null;
        const doc = given
          ? storedForExport(rt, given)
          : (rt.tooNew ?? { schemaVersion: rt.def.version, data: rt.def.forExport ? rt.def.forExport(rt.value) : rt.value });
        flagged.push(...findCredentialKeys(doc.data, rt.def.allowCredentialKeys).map((k) => `${rt.def.name}:${k}`));
        out[rt.def.name] = doc;
      }
      if (flagged.length > 0) {
        throw new SettingsError("credential-in-settings", "Settings hold credential-like values; refusing to export them.", flagged);
      }
      return { format: PROFILE_FORMAT, formatVersion: PROFILE_FORMAT_VERSION, exportedAt: now().toISOString(), areas: out };
    },

    async exportProfileTo(path, only, from) {
      const target = path.endsWith(PROFILE_EXTENSION) ? path : `${path}${PROFILE_EXTENSION}`;
      const profile = settings.exportProfile(only, from);
      const text = `${JSON.stringify(profile, null, 2)}\n`;
      await fs.ensureDir(dirname(target));
      await fs.writeAtomic(target, text);
      log.info("profile exported", { areas: Object.keys(profile.areas) });
      return target;
    },

    importProfile,

    readProfile(text, leaveOut = []) {
      const { accepted, skipped } = acceptProfile(text, leaveOut);
      const documents: Record<string, SettingsDocument> = {};
      for (const { rt, value } of accepted) documents[rt.def.name] = { schemaVersion: rt.def.version, data: value };
      return { documents, skipped };
    },

    async importProfileFrom(path, leaveOut) {
      const size = await fs.size(path);
      if (size === null) throw new SettingsError("profile-invalid", "Profile file not found.");
      if (size > maxProfileBytes) throw new SettingsError("profile-too-large", `Profile is larger than ${maxProfileBytes} bytes.`);
      const text = await fs.readText(path);
      if (text === null) throw new SettingsError("profile-invalid", "Profile file not found.");
      return importProfile(text, leaveOut);
    },

    async inspectProfileFrom(path) {
      ensureOpen();
      const size = await fs.size(path);
      if (size === null) throw new SettingsError("profile-invalid", "Profile file not found.");
      if (size > maxProfileBytes) throw new SettingsError("profile-too-large", `Profile is larger than ${maxProfileBytes} bytes.`);
      const text = await fs.readText(path);
      if (text === null) throw new SettingsError("profile-invalid", "Profile file not found.");
      return settings.inspectProfile(text);
    },

    inspectProfile(text) {
      ensureOpen();
      const profile = parseProfileText(text, maxProfileBytes);
      const names = Object.keys(profile.areas);
      return {
        exportedAt: typeof profile.exportedAt === "string" ? profile.exportedAt : "",
        areas: names.filter((n) => areas.has(n) && !NEVER_EXPORTED.includes(n)),
        unknown: names.filter((n) => !areas.has(n) || NEVER_EXPORTED.includes(n)),
      };
    },

    async listBackups() {
      ensureOpen();
      const names = await fs.list(backupDir);
      return names
        .map(parseBackupName)
        .filter((b): b is BackupInfo => b !== null && areas.has(b.area) && b.reason !== LATEST)
        .sort((a, b) => b.time - a.time || b.seq - a.seq || a.area.localeCompare(b.area));
    },

    async readBackup(name) {
      const { rt, value } = await loadBackup(name);
      return { area: rt.def.name, value };
    },

    async restoreBackups(names) {
      ensureOpen();
      const chosen: { rt: Runtime; value: unknown }[] = [];
      for (const name of names) {
        const loaded = await loadBackup(name);
        if (chosen.some((c) => c.rt === loaded.rt)) {
          throw new SettingsError("backup-invalid", "Choose one backup for each part of your settings.", [loaded.rt.def.name]);
        }
        if (loaded.rt.status.state === "too-new") {
          throw new SettingsError("read-only", `"${loaded.rt.def.name}" settings were saved by a newer ShowSteward and are read-only.`, [loaded.rt.def.name]);
        }
        chosen.push(loaded);
      }
      // Undo puts back what was there last: these are the backups of it.
      const backups = await replaceValues(
        chosen.map(({ rt, value }) => ({ rt, next: () => inPlaceOf(rt, value) })),
        { reason: "pre-restore", refusal: (area) => `Could not back up "${area}" before restoring; nothing was changed.` },
      );
      const restored = chosen.map(({ rt }) => rt.def.name);
      log.info("settings restored from backup", { restored, backups: [...names] });
      return { restored, backups };
    },

    async backupNow(reason = "manual") {
      ensureOpen();
      const made: string[] = [];
      for (const rt of areas.values()) {
        await rt.idle();
        const text = await savedText(rt);
        if (text === null) continue;
        try {
          made.push(await writeBackup(rt, text, reason));
        } catch (e) {
          log.error("backup failed", { area: rt.def.name, code: errCode(e) });
          throw new SettingsError("write-failed", `Could not back up "${rt.def.name}".`, [rt.def.name]);
        }
      }
      log.info(reason === "manual" ? "settings backed up by hand" : "settings backed up", { backups: made.length, reason });
      return made;
    },

    documents(only) {
      ensureOpen();
      const out: { area: string; document: SettingsDocument; credentialKeys: string[] }[] = [];
      for (const rt of areas.values()) {
        if (only && !only.includes(rt.def.name)) continue;
        const document = rt.tooNew ?? { schemaVersion: rt.def.version, data: rt.value };
        out.push({ area: rt.def.name, document, credentialKeys: findCredentialKeys(document.data, rt.def.allowCredentialKeys) });
      }
      return out;
    },

    async replaceAreas(documents, { reason, before }) {
      ensureOpen();
      const chosen: { rt: Runtime; value: unknown }[] = [];
      for (const [name, doc] of Object.entries(documents)) {
        const rt = areas.get(name);
        if (!rt) throw new SettingsError("unknown-area", `No settings area "${name}".`, [name]);
        if (rt.status.state === "too-new")
          throw new SettingsError("read-only", `"${name}" settings were saved by a newer ShowSteward and are read-only.`, [name]);
        if (!isDocument(doc)) throw new SettingsError("profile-invalid", `The "${name}" settings of that profile are damaged.`, [name]);
        const result = upgrade(rt.def, doc);
        if (result.kind === "too-new")
          throw new SettingsError("profile-too-new", `The "${name}" settings of that profile are from a newer ShowSteward.`, [name]);
        if (result.kind === "bad")
          throw new SettingsError("profile-invalid", `The "${name}" settings of that profile can't be used (${result.reason}).`, [name]);
        chosen.push({ rt, value: normalise(rt.def, result.value) });
      }
      await replaceValues(
        chosen.map(({ rt, value }) => ({ rt, next: () => inPlaceOf(rt, value) })),
        { reason, before, refusal: (area) => `Could not back up "${area}" first; nothing was changed.` },
      );
      const replaced = chosen.map(({ rt }) => rt.def.name);
      log.info("settings replaced", { replaced, reason });
      return replaced;
    },

    async resetToDefaults(names) {
      ensureOpen();
      const chosen = [...new Set(names)].map((name) => runtime(name)).filter((rt) => rt.status.state !== "too-new");
      await replaceValues(
        chosen.map((rt) => ({ rt, next: () => defaultsFor(rt.def) })),
        { reason: "pre-reset", refusal: (area) => `Could not back up "${area}" before starting it fresh; nothing was changed.` },
      );
      const reset = chosen.map((rt) => rt.def.name);
      log.info("settings started fresh", { reset });
      return reset;
    },
  };
  return settings;
}
