/**
 * A whole restore (decision 67, owner's changes of 2026-12-22): staged while ShowSteward runs, put in place at
 * the next start, before the settings are opened.
 *
 * Staging (`stageRestore`) reads the backup that was opened and checked whole, checks every part again on its
 * own, applies the arriving holds, and writes everything as plain files under `<data>/restore-pending.tmp-<id>`,
 * which is then renamed to `<data>/restore-pending` in one step, with `plan.json` saying what it holds. What is checked:
 * each settings area is brought to this version by its own migrations and parser; a media file must be the one its id
 * names, and pass the look at its content that an import takes (one that doesn't is left out, and said); a converted
 * file's original, which is never served, must only be the one its id names; the music library's index may hold tables
 * and indexes only. An undo is this PC's own copy, so its files are only checked against their ids.
 *
 * Applying (`applyPendingRestore`), at the next start, only moves files: what is here now goes to
 * `restore-pending/was`, and the staged copy takes its place. Every move is written to a journal before it is
 * made (lesson 7), so a failure, or a start after the power went, moves everything back as it was. It REPLACES
 * EVERYTHING: a settings area the backup doesn't hold goes back to its defaults, own animations (and alert sets, from before decision 92) not
 * in it are gone, and the music library's index is the backup's. NEVER_IN_BACKUP areas are never touched. Media
 * files are named by their content, so they are only added, never replaced or removed: those already here stay
 * on disk, so Undo has them.
 */
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { access, mkdir, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  actionStepsOf,
  BACKUP_SIGN_INS,
  isNeverInBackup,
  needsLook,
  needsWebKey,
  onAnotherComputer,
  RUN_PROGRAM_ACTION,
  type ActionNode,
  type AssetsIndex,
  type BackupAfterRestore,
  type BackupSignIn,
} from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { createNodeFileSystem, encodeDocument, findCredentialKeys, interpret, partsName, type AreaDefinition } from "../settings/index.js";
import { assetsArea, storedFileProblem, USER_ASSET_ID } from "../assets/index.js";
import { profilesArriving } from "../profiles/index.js";
import { webAndProgramsArea } from "../web-and-programs/index.js";
import { arrivingDatabaseProblem, LIBRARY_DB_FILE } from "../music-library/index.js";

/** `<data>/restore-pending`: a restore staged for the next start. */
export const RESTORE_PENDING_DIR = "restore-pending";
/** `<data>/restore-kept-<date>-<id>`: files of the streamer's a cut-off restore set aside and couldn't put back in their place. */
export const RESTORE_KEPT_DIR = "restore-kept";
/** `<data>/backups`: the whole backups taken before a restore, the walk-through record and a run's temporary files. */
export const BACKUPS_DIR = "backups";
/** `<data>/backups/whole`: the whole backup of what was here, taken before each restore, so it can be undone. */
export const WHOLE_DIR = "whole";
/** How many whole backups taken before a restore are kept (the newest). */
export const WHOLE_KEEP = 3;
/** `<data>/backups/after-restore.json`: X-22's walk-through, kept until it is done or closed. Never in a backup. */
export const WALK_FILE = "after-restore.json";
/** `<data>/backups/temp`: unlocked copies of locked backups and music snapshots, cleared at each start. */
export const TEMP_DIR = "temp";

/** Inside a backup file. */
export const ENTRY = {
  settings: "settings/",
  animations: "animations/",
  /** The drafts and earlier versions of own animations, beside them. */
  animationHistory: "animation-history/",
  sets: "animation-sets.json",
  files: "files/",
  filesList: "files.json",
  originals: "originals/",
  music: `music/${LIBRARY_DB_FILE}`,
  about: "about.json",
} as const;

/** An own animation, or what is kept of one ("my-burst.json", "my-burst.draft.json"). */
export const ANIMATION_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.json$/;
/** One ShowSteward could make nothing of and put aside (animations/library.ts): it goes along as it is, for whoever can. */
export const ANIMATION_ASIDE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.json\.unreadable$/;
export const ANIMATION_FOLDERS = [ENTRY.animations, ENTRY.animationHistory] as const;
const ORIGINAL_FILE = /^[0-9a-f]{32}\.[a-z0-9]{1,8}$/;
const AREA_NAME = /^[a-z][a-z0-9-]{0,31}$/;
/** A settings document or an animation is far smaller; anything bigger is not one. */
const MAX_TEXT_BYTES = 64 * 1024 * 1024;

export interface RestorePlan {
  version: 1;
  /** Puts back the whole backup taken before a restore. */
  undo: boolean;
  fromSetup: boolean;
  /** The whole backup taken before this one, in `<data>/backups/whole`, for Undo; null when there was nothing to keep. */
  before: string | null;
  /** The backup's own date, channel and whether another copy of ShowSteward made it. */
  madeAt: string;
  channel: string;
  otherPc: boolean;
  signIns: BackupSignIn[];
  look: string[];
  /** The folder the file came from: the schedule's folder when none is set (decision 67, "Coming back held"). */
  folder: string | null;
  areas: string[];
  files: number;
  stagedAt: string;
}

/**
 * What the walk-through file holds: the topic's record (null once it is closed), and the whole backup Undo would
 * use, which stays after the walk-through is closed so Undo still works from General (X-21), with what that restore was.
 */
export interface WalkRecord {
  restore: BackupAfterRestore["restore"];
  before: string | null;
  /** The restore the walk-through was about, kept once it is closed. */
  last?: WalkLast | null;
}
export interface WalkLast {
  at: string;
  madeAt: string;
  channel: string;
  undo: boolean;
}

export class RestoreRefused extends Error {
  readonly code: "too-new" | "damaged" | "not-backup" | "write-failed";
  constructor(code: RestoreRefused["code"], message: string) {
    super(message);
    this.name = "RestoreRefused";
    this.code = code;
  }
}

/** What stageRestore needs from an opened backup (engine/format.ts OpenedBackup). */
export interface StageSource {
  entries: readonly { name: string; bytes: number }[];
  readText(entry: string, maxBytes?: number): Promise<string>;
  extractTo(entry: string, dest: string): Promise<void>;
}

export interface StageOptions {
  dataRoot: string;
  source: StageSource;
  /** Every settings area this version knows. */
  areas: readonly AreaDefinition<unknown>[];
  /** What an area holds now, for its keepRunning (what is running is no part of a backup) and its fromBackup (what this PC trusts). */
  current: (area: string) => unknown;
  plan: Omit<RestorePlan, "version" | "areas" | "files" | "look" | "stagedAt"> & { look?: string[] };
  /** The version that made the backup, for "Update ShowSteward first". */
  madeBy: string;
  now: () => Date;
  logger: Logger;
}

export async function sha256OfFile(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** A rule or a show part's steps: how many wait for a look, or for their program to be chosen here. */
function heldSteps(nodes: readonly ActionNode[]): number {
  const waits = (step: Extract<ActionNode, { type: "action" }>): boolean =>
    needsLook(step.params) || (step.action === RUN_PROGRAM_ACTION && !step.params.program);
  return nodes.reduce((sum, node) => sum + actionStepsOf(node).filter(waits).length, 0);
}

/**
 * The arriving holds of decision 67 ("Coming back held"), for a backup that may have come from somewhere else:
 * rules' and shows' steps as for a file from elsewhere (their area's own forExport, which only holds steps and
 * takes out what belongs to another PC), AI assistants switched off, and nothing trusted that this PC (`now`) doesn't
 * trust already: a certificate comes back only by being shown and trusted here (the area's fromBackup). Everything else
 * is kept as it is: a backup keeps viewers' names. An undo is this PC's own copy, so nothing is held. The profiles not in
 * use (S-02) carry rules and running orders too: theirs are held the same way (`defs`: every area this version knows).
 */
function arriving(def: AreaDefinition<unknown>, value: unknown, now: unknown, undo: boolean, defs: ReadonlyMap<string, AreaDefinition<unknown>>): unknown {
  if (undo) return value;
  if ((def.name === "rules" || def.name === "shows") && def.forExport) return def.forExport(value);
  if (def.name === "profiles") return profilesArriving(value, defs);
  if (def.name === "assistants") return { ...(value as object), enabled: false };
  if (def.fromBackup) return def.fromBackup(value, now);
  return value;
}

/** Renames, tried again for a moment while a virus scanner or a sync program holds the file. */
const fs = createNodeFileSystem();
const rename = (from: string, to: string): Promise<void> => fs.rename(from, to);

/** How long all the music folders a backup names get to answer, and how many drives are asked at once. */
const FOLDERS_WAIT_MS = 2_000;
const DRIVES_AT_ONCE = 3;

const isThere = (folder: string): Promise<boolean> =>
  access(folder).then(
    () => true,
    () => false,
  );

/**
 * Which music folders a backup names aren't here (REL-14). One on a network is never asked about: a computer that is off
 * takes Windows 21 seconds to give up on, and a name in a file somebody else made must not make this PC sign in to it.
 * The others are asked one at a time for each drive, so a drive that doesn't answer holds up only itself.
 */
export async function lookForFolders(
  folders: readonly string[],
  exists: (folder: string) => Promise<boolean> = isThere,
  waitMs = FOLDERS_WAIT_MS,
): Promise<{ missing: number; unchecked: number }> {
  const drives = new Map<string, string[]>();
  let network = 0;
  for (const folder of folders) {
    if (onAnotherComputer(folder)) {
      network++;
      continue;
    }
    const drive = (/^[a-z]:/i.exec(folder)?.[0] ?? "/").toLowerCase();
    drives.set(drive, [...(drives.get(drive) ?? []), folder]);
  }
  const answers = new Map<string, boolean>();
  const left = [...drives.values()];
  let over = false;
  const ask = async (): Promise<void> => {
    for (let drive = left.shift(); drive && !over; drive = left.shift()) {
      for (const folder of drive) {
        if (over) return;
        const there = await exists(folder).catch(() => false);
        if (!over) answers.set(folder, there);
      }
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const time = new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)));
  await Promise.race([Promise.all(Array.from({ length: DRIVES_AT_ONCE }, ask)), time]);
  clearTimeout(timer);
  over = true;
  const asked = folders.length - network;
  return { missing: [...answers.values()].filter((there) => !there).length, unchecked: network + asked - answers.size };
}

/** How many rules and parts that need a key again are named; the rest are counted. */
const KEYS_NAMED = 8;

/** The rules and running orders with a web request whose key was left out of the backup, by name: those in use, then each profile's. */
function needWebKeys(values: ReadonlyMap<string, unknown>, isKept: (ref: string) => boolean): string[] {
  const quoted = (name: unknown): string => `"${typeof name === "string" ? name.slice(0, 50) : ""}"`;
  const inSetUp = (area: (name: string) => unknown, where: string): string[] => {
    const rules = (area("rules") as { rules?: { name?: unknown }[] } | undefined)?.rules ?? [];
    const shows = (area("shows") as { shows?: { name?: unknown }[] } | undefined)?.shows ?? [];
    return [
      ...rules.filter((rule) => needsWebKey(rule, isKept)).map((rule) => `${quoted(rule.name)}${where}`),
      ...shows.filter((show) => needsWebKey(show, isKept)).map((show) => `the running order ${quoted(show.name)}${where}`),
    ];
  };
  const profiles = values.get("profiles") as
    { profiles?: { id: string; name: string }[]; stored?: Record<string, Record<string, { data?: unknown }>> } | undefined;
  return [
    ...inSetUp((name) => values.get(name), ""),
    ...Object.entries(profiles?.stored ?? {}).flatMap(([id, setUp]) =>
      inSetUp((name) => setUp[name]?.data, ` in the profile ${quoted(profiles?.profiles?.find((p) => p.id === id)?.name)}`),
    ),
  ];
}

/** The lines of what else needs a look (X-22), one for each thing. The dashboard offers a page for each by its words (restore-format.ts, lookPlace). */
export const LOOK_LINES = {
  steps: (n: number) =>
    n === 1
      ? "1 step that runs a program, sends a web request, posts to Discord or acts in your home waits for you to look at it."
      : `${n} steps that run a program, send a web request, post to Discord or act in your home wait for you to look at them.`,
  webKey: (name: string) => `Type the key in the web request again in ${name}. A backup never holds it.`,
  moreWebKeys: (n: number) => `${n} more with a web request need their key typed again too.`,
  html: (n: number) =>
    n === 1
      ? "Your own HTML for 1 widget or alert waits for you to look at it. The built-in one is used until then."
      : `Your own HTML for ${n} widgets and alerts waits for you to look at it. The built-in ones are used until then.`,
  assistants: () => "AI assistants are switched off. Make a new key for each one you use.",
  remotes: () => "Decks and remote controls need pairing again.",
  foldersElsewhere: (n: number) =>
    n === 1
      ? "1 music folder is on another computer, so it waits for you. If it's yours, press Use this folder in Music, Settings, Sources."
      : `${n} music folders are on another computer, so they wait for you. If they're yours, press Use this folder in Music, Settings, Sources.`,
  foldersMissing: (n: number) =>
    n === 1
      ? "1 music folder isn't on this computer. Find it in Music, Settings, Sources."
      : `${n} music folders aren't on this computer. Find them in Music, Settings, Sources.`,
  foldersUnchecked: (n: number) =>
    n === 1
      ? "1 music folder is on a network, or on a drive that didn't answer. Check it in Music, Settings, Sources."
      : `${n} music folders are on a network, or on a drive that didn't answer. Check them in Music, Settings, Sources.`,
  filesLeft: (n: number) =>
    n === 1
      ? "1 of your files was left out: what is in it isn't a picture, video, sound or font ShowSteward can use."
      : `${n} of your files were left out: what is in them isn't a picture, video, sound or font ShowSteward can use.`,
};

/** What else needs a look after the restore, in plain words (X-22), from what is staged. */
async function lookWords(values: ReadonlyMap<string, unknown>, keptHere: ReadonlySet<string>): Promise<string[]> {
  const out: string[] = [];
  const rules = (values.get("rules") as { rules?: { actions: ActionNode }[] } | undefined)?.rules ?? [];
  const shows = (values.get("shows") as { shows?: { parts: { things: { action: ActionNode }[] }[] }[] } | undefined)?.shows ?? [];
  const held = heldSteps(rules.map((r) => r.actions)) + heldSteps(shows.flatMap((s) => s.parts.flatMap((p) => p.things.map((t) => t.action))));
  if (held > 0) out.push(LOOK_LINES.steps(held));
  const keys = needWebKeys(values, (ref) => keptHere.has(ref));
  for (const name of keys.slice(0, KEYS_NAMED)) out.push(LOOK_LINES.webKey(name));
  if (keys.length > KEYS_NAMED) out.push(LOOK_LINES.moreWebKeys(keys.length - KEYS_NAMED));
  // Decisions 72 and 76: a widget's own HTML from a file is not drawn on stream until it has been looked at.
  const looks = ((values.get("widget-looks") as { looks?: { held?: boolean }[] } | undefined)?.looks ?? []).filter((l) => l.held).length;
  if (looks > 0) out.push(LOOK_LINES.html(looks));
  const assistants = (values.get("assistants") as { assistants?: unknown[] } | undefined)?.assistants ?? [];
  if (assistants.length > 0) out.push(LOOK_LINES.assistants());
  const clients = (values.get("remote") as { clients?: unknown[] } | undefined)?.clients ?? [];
  if (clients.length > 0) out.push(LOOK_LINES.remotes());
  const sources = (values.get("music-library") as { sources?: { provider?: string; name?: string; held?: boolean }[] } | undefined)?.sources ?? [];
  const waiting = sources.filter((s) => s.held).length;
  if (waiting > 0) out.push(LOOK_LINES.foldersElsewhere(waiting));
  const folders = new Set(sources.flatMap((s) => (s.provider === "local" && !s.held && typeof s.name === "string" ? [s.name] : [])));
  const { missing, unchecked } = await lookForFolders([...folders]);
  if (missing > 0) out.push(LOOK_LINES.foldersMissing(missing));
  if (unchecked > 0) out.push(LOOK_LINES.foldersUnchecked(unchecked));
  return out;
}

/**
 * Stages a restore for the next start. Nothing that ShowSteward uses changes: on any problem the staged copy is
 * removed and the error says why in plain words. Returns the plan.
 */
export async function stageRestore(o: StageOptions): Promise<RestorePlan> {
  const log = o.logger.child("backups");
  const defs = new Map(o.areas.map((def) => [def.name, def]));
  const tmp = path.join(o.dataRoot, `${RESTORE_PENDING_DIR}.tmp-${randomUUID()}`);
  const final = path.join(o.dataRoot, RESTORE_PENDING_DIR);
  const tooNew = (): RestoreRefused => new RestoreRefused("too-new", `Update ShowSteward first: this backup was made by ${o.madeBy}.`);
  const damaged = (what: string): RestoreRefused => new RestoreRefused("damaged", `This backup is damaged (${what}), so nothing was changed.`);
  try {
    await mkdir(path.join(tmp, "settings"), { recursive: true });
    const values = new Map<string, unknown>();
    const areas: string[] = [];
    for (const { name } of o.source.entries) {
      if (!name.startsWith(ENTRY.settings) || !name.endsWith(".json")) continue;
      const area = name.slice(ENTRY.settings.length, -".json".length);
      if (!AREA_NAME.test(area)) throw damaged(`a settings part named "${area.slice(0, 40)}"`);
      // This PC and what is running now: never taken from a backup, whatever a file holds.
      if (isNeverInBackup(area)) continue;
      const def = defs.get(area);
      if (!def) {
        log.warn("a backup holds settings this version doesn't know; they are left out", { area });
        continue;
      }
      const result = interpret(def, await o.source.readText(name, MAX_TEXT_BYTES));
      if (result.kind === "too-new") throw tooNew();
      if (result.kind === "bad") throw damaged(`its "${area}" settings: ${result.reason}`);
      let value = arriving(def, result.value, o.current(area), o.plan.undo, defs);
      if (def.keepRunning) value = def.keepRunning(value, o.current(area));
      // As a reload from disk would read it, so the next start reads exactly this.
      value = def.parse(JSON.parse(JSON.stringify(value)));
      const flagged = findCredentialKeys(value, def.allowCredentialKeys);
      if (flagged.length > 0) {
        log.warn("a backup's settings hold something that looks like a key; that part is left out", { area, keys: flagged });
        continue;
      }
      values.set(area, value);
      await writeFile(path.join(tmp, "settings", `${area}.json`), encodeDocument(def.version, value));
      areas.push(area);
    }

    for (const folder of ANIMATION_FOLDERS) await mkdir(path.join(tmp, folder), { recursive: true });
    for (const { name } of o.source.entries) {
      const folder = ANIMATION_FOLDERS.find((f) => name.startsWith(f));
      if (!folder) continue;
      const file = name.slice(folder.length);
      const aside = ANIMATION_ASIDE.test(file);
      if (!aside && !ANIMATION_FILE.test(file)) throw damaged(`an animation named "${file.slice(0, 40)}"`);
      const text = await o.source.readText(name, MAX_TEXT_BYTES);
      try {
        if (!aside) JSON.parse(text);
      } catch {
        throw damaged(`the animation ${file}`);
      }
      await writeFile(path.join(tmp, folder, file), text);
    }
    if (o.source.entries.some((e) => e.name === ENTRY.sets)) {
      const text = await o.source.readText(ENTRY.sets, MAX_TEXT_BYTES);
      try {
        JSON.parse(text);
      } catch {
        throw damaged("the alert sets");
      }
      await writeFile(path.join(tmp, ENTRY.sets), text);
    }

    let files = 0;
    const filesLeft = new Set<string>();
    for (const { name } of o.source.entries) {
      const own = name.startsWith(ENTRY.files);
      if (!own && !name.startsWith(ENTRY.originals)) continue;
      const id = name.slice((own ? ENTRY.files : ENTRY.originals).length);
      if (!(own ? USER_ASSET_ID : ORIGINAL_FILE).test(id)) throw damaged(`a media file named "${id.slice(0, 40)}"`);
      const dest = path.join(tmp, own ? "files" : "originals", id);
      await mkdir(path.dirname(dest), { recursive: true });
      await o.source.extractTo(name, dest);
      // A media file's id is the start of its SHA-256: a file that doesn't match is not the one the library names.
      if ((await sha256OfFile(dest)).slice(0, 32) !== id.slice(0, 32)) throw damaged(`the media file ${id}`);
      const problem = own && !o.plan.undo ? await storedFileProblem(dest, id) : null;
      if (problem) {
        log.warn("a media file in a backup is left out", { id, problem });
        await rm(dest, { force: true });
        filesLeft.add(id);
        continue;
      }
      files++;
    }

    if (o.source.entries.some((e) => e.name === ENTRY.music)) {
      const dest = path.join(tmp, "music", LIBRARY_DB_FILE);
      await mkdir(path.dirname(dest), { recursive: true });
      await o.source.extractTo(ENTRY.music, dest);
      const head = Buffer.alloc(16);
      const handle = await open(dest, "r");
      try {
        await handle.read(head, 0, 16, 0);
      } finally {
        await handle.close();
      }
      if (head.toString("latin1") !== "SQLite format 3\0") throw damaged("the music library");
      const problem = o.plan.undo ? null : arrivingDatabaseProblem(dest);
      if (problem) throw damaged(`the music library: ${problem}`);
    }

    // Named in Your files with nothing behind it, one could only ever fail to play.
    const listed = values.get(assetsArea.name) as AssetsIndex | undefined;
    if (listed && filesLeft.size > 0) {
      const text = encodeDocument(assetsArea.version, { ...listed, items: listed.items.filter(({ id }) => !filesLeft.has(id)) });
      await writeFile(path.join(tmp, "settings", `${assetsArea.name}.json`), text);
    }

    const secrets = defs.has(webAndProgramsArea.name) ? (o.current(webAndProgramsArea.name) as { secrets: { ref: string }[] }).secrets : [];
    const keptHere = new Set(secrets.map(({ ref }) => ref));
    const look = [...(o.plan.look ?? (o.plan.undo ? [] : await lookWords(values, keptHere)))];
    if (filesLeft.size > 0) look.push(LOOK_LINES.filesLeft(filesLeft.size));

    const plan: RestorePlan = {
      version: 1,
      ...o.plan,
      look,
      areas,
      files,
      stagedAt: o.now().toISOString(),
    };
    await writeFile(path.join(tmp, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
    // One restore waits at a time: the newest choice wins.
    await rm(final, { recursive: true, force: true });
    await rename(tmp, final);
    log.info("a restore is staged for the next start", { undo: plan.undo, fromSetup: plan.fromSetup, areas: areas.length, files });
    return plan;
  } catch (err) {
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    if (err instanceof RestoreRefused) throw err;
    log.error("a restore could not be staged", { error: words(err) });
    throw new RestoreRefused("write-failed", `ShowSteward couldn't get the backup ready, so nothing was changed. ${words(err)}`);
  }
}

function parsePlan(text: string): RestorePlan | null {
  try {
    const plan = JSON.parse(text) as RestorePlan;
    if (plan.version !== 1 || !Array.isArray(plan.areas) || typeof plan.undo !== "boolean") return null;
    plan.signIns = (Array.isArray(plan.signIns) ? plan.signIns : []).filter((s): s is BackupSignIn => (BACKUP_SIGN_INS as readonly string[]).includes(s));
    plan.look = (Array.isArray(plan.look) ? plan.look : []).filter((s) => typeof s === "string").slice(0, 20);
    return plan;
  } catch {
    return null;
  }
}

interface Journal {
  moves: { from: string; to: string }[];
  done: boolean;
}

export type ApplyResult = { ok: true; plan: RestorePlan } | { ok: false; plan: RestorePlan | null; reason: string };

export interface ApplyDeps {
  dataRoot: string;
  /** Every settings area name this version knows. */
  areas: readonly string[];
  logger: Logger;
  now: () => Date;
  /** Tests: fail at this move (1 is the first), to prove everything goes back. */
  failAtMove?: number;
}

async function writeAtomic(file: string, text: string): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, text);
  await rename(temp, file);
}

/** Moves everything a journal moved back where it was, newest first. Never throws; says what couldn't be moved. */
async function rollBack(journal: Journal, log: Logger): Promise<string[]> {
  const stuck: string[] = [];
  for (const { from, to } of [...journal.moves].reverse()) {
    try {
      if (existsSync(to) && !existsSync(from)) {
        await mkdir(path.dirname(from), { recursive: true });
        await rename(to, from);
      }
    } catch (err) {
      stuck.push(from);
      log.error("a file could not be put back after a restore that failed", { file: from, error: words(err) });
    }
  }
  return stuck;
}

/**
 * After everything went back: a file still set aside in `was` has another of its name in its place, made by a start in
 * between when it couldn't be moved back (REL-20). It may be the only copy of the streamer's own, so it is kept beside
 * the data and never deleted with the rest.
 */
async function keepSetAside(journal: Journal, was: string, deps: ApplyDeps, log: Logger): Promise<void> {
  const left = journal.moves.filter(({ to }) => to.startsWith(was + path.sep) && existsSync(to));
  if (left.length === 0) return;
  const kept = path.join(deps.dataRoot, `${RESTORE_KEPT_DIR}-${deps.now().toISOString().slice(0, 10)}-${randomUUID().slice(0, 8)}`);
  await rename(was, kept);
  log.warn("files a restore had set aside are kept, as newer ones are in their place", { folder: kept, files: left.length });
}

/**
 * At start, after the IPC endpoint is claimed and BEFORE the settings are opened: puts a staged restore in place.
 * Null when none is waiting. Never throws: a failure moves everything back and says so.
 */
export async function applyPendingRestore(deps: ApplyDeps): Promise<ApplyResult | null> {
  const log = deps.logger.child("backups");
  const pending = path.join(deps.dataRoot, RESTORE_PENDING_DIR);
  // A staging cut off by a closed ShowSteward, and one finished but not tidied away.
  for (const name of await readdir(deps.dataRoot).catch(() => [] as string[])) {
    if (name.startsWith(`${RESTORE_PENDING_DIR}.tmp-`) || name.startsWith(`${RESTORE_PENDING_DIR}.done-`))
      await rm(path.join(deps.dataRoot, name), { recursive: true, force: true }).catch(() => undefined);
  }
  if (!existsSync(pending)) return null;
  const was = path.join(pending, "was");
  const journalFile = path.join(pending, "journal.json");
  const planText = await readFile(path.join(pending, "plan.json"), "utf8").catch(() => null);
  const plan = planText === null ? null : parsePlan(planText);

  // A start after an apply that was cut off (the power went): put back what it moved, then start again.
  const earlier = await readFile(journalFile, "utf8")
    .then((t) => JSON.parse(t) as Journal)
    .catch(() => null);
  if (earlier?.done) {
    await finishTidy(pending, deps, log);
    return null;
  }
  if (earlier) {
    log.warn("a restore was cut off part way; what it moved goes back first", { moves: earlier.moves.length });
    const stuck = await rollBack(earlier, log);
    if (stuck.length > 0) return { ok: false, plan, reason: "ShowSteward couldn't put every file back after a restore was cut off." };
    try {
      await keepSetAside(earlier, was, deps, log);
    } catch (err) {
      log.error("files a restore had set aside could not be kept, so it waits for the next start", { error: words(err) });
      return { ok: false, plan, reason: "ShowSteward couldn't put every file back after a restore was cut off." };
    }
    await rm(journalFile, { force: true });
    await rm(was, { recursive: true, force: true });
  }

  if (!plan) {
    log.error("a staged restore can't be read; it is removed and nothing changes");
    await rm(pending, { recursive: true, force: true }).catch(() => undefined);
    return { ok: false, plan: null, reason: "The restore that was waiting couldn't be read, so nothing was changed." };
  }

  const journal: Journal = { moves: [], done: false };
  let count = 0;
  const move = async (from: string, to: string): Promise<void> => {
    if (!existsSync(from)) return;
    await mkdir(path.dirname(to), { recursive: true });
    journal.moves.push({ from, to });
    await writeAtomic(journalFile, JSON.stringify(journal));
    if (++count === deps.failAtMove) throw new Error("a test stopped the restore here");
    await rename(from, to);
  };

  const settingsDir = path.join(deps.dataRoot, "settings");
  const mediaDir = path.join(deps.dataRoot, "media");
  const musicDir = path.join(deps.dataRoot, "music");
  try {
    // Settings: every area this version knows, apart from this PC and what is running now, which stay as they are.
    for (const area of deps.areas) {
      if (isNeverInBackup(area)) continue;
      // With its parts, so what is set aside is whole.
      for (const file of [`${area}.json`, partsName(area)]) await move(path.join(settingsDir, file), path.join(was, "settings", file));
      if (plan.areas.includes(area)) await move(path.join(pending, "settings", `${area}.json`), path.join(settingsDir, `${area}.json`));
    }
    // Own animations, and the alert sets of a backup from before decision 92 (moved into the themes at the next start): only the backup's.
    for (const folder of ANIMATION_FOLDERS) {
      await move(path.join(deps.dataRoot, folder), path.join(was, folder));
      await move(path.join(pending, folder), path.join(deps.dataRoot, folder));
    }
    await move(path.join(deps.dataRoot, ENTRY.sets), path.join(was, ENTRY.sets));
    await move(path.join(pending, ENTRY.sets), path.join(deps.dataRoot, ENTRY.sets));
    // The music library's index, before the library opens.
    for (const end of ["", "-wal", "-shm"]) await move(path.join(musicDir, LIBRARY_DB_FILE + end), path.join(was, "music", LIBRARY_DB_FILE + end));
    await move(path.join(pending, "music", LIBRARY_DB_FILE), path.join(musicDir, LIBRARY_DB_FILE));
    // Media files are named by their content: one already here is the same file, and stays.
    for (const [from, into] of [
      ["files", path.join(mediaDir, "assets")],
      ["originals", path.join(mediaDir, ".originals")],
    ] as const) {
      for (const id of await readdir(path.join(pending, from)).catch(() => [] as string[])) {
        if (!existsSync(path.join(into, id))) await move(path.join(pending, from, id), path.join(into, id));
      }
    }
  } catch (err) {
    log.error("a restore could not be put in place; everything goes back as it was", { error: words(err), moves: journal.moves.length });
    const stuck = await rollBack(journal, log);
    if (stuck.length === 0) {
      await rm(pending, { recursive: true, force: true }).catch(() => undefined);
      return { ok: false, plan, reason: "ShowSteward couldn't put the backup in place, so everything is as it was before." };
    }
    return {
      ok: false,
      plan,
      reason: "ShowSteward couldn't put the backup in place, and some files couldn't be put back. Use Undo to put back the whole backup taken before.",
    };
  }

  // Done: the walk-through first, then the journal says so, then the staged copy and what was here go.
  const walk: WalkRecord = {
    before: plan.before,
    restore: {
      at: deps.now().toISOString(),
      madeAt: plan.madeAt,
      channel: plan.channel,
      otherPc: plan.otherPc,
      fromSetup: plan.fromSetup,
      signIns: plan.signIns,
      done: [],
      later: [],
      look: plan.look,
      undoable: plan.before !== null,
      undo: plan.undo,
    },
  };
  const backupsDir = path.join(deps.dataRoot, BACKUPS_DIR);
  try {
    await mkdir(backupsDir, { recursive: true });
    await writeAtomic(path.join(backupsDir, WALK_FILE), `${JSON.stringify(walk, null, 2)}\n`);
  } catch (err) {
    log.warn("the walk-through after a restore could not be written", { error: words(err) });
  }
  journal.done = true;
  await writeAtomic(journalFile, JSON.stringify(journal)).catch(() => undefined);
  await finishTidy(pending, deps, log);
  log.info(plan.undo ? "the whole backup taken before a restore is back in place" : "a backup is in place", {
    areas: plan.areas.length,
    files: plan.files,
    fromSetup: plan.fromSetup,
  });
  return { ok: true, plan };
}

async function finishTidy(pending: string, deps: ApplyDeps, log: Logger): Promise<void> {
  const aside = path.join(deps.dataRoot, `${RESTORE_PENDING_DIR}.done-${randomUUID()}`);
  try {
    await rename(pending, aside);
    await rm(aside, { recursive: true, force: true });
  } catch (err) {
    log.warn("what a restore replaced could not be tidied away; it is tried again at the next start", { error: words(err) });
  }
}

/** X-22's record, or null. A record that can't be read is no walk-through. */
export async function readWalk(dataRoot: string): Promise<WalkRecord | null> {
  const text = await readFile(path.join(dataRoot, BACKUPS_DIR, WALK_FILE), "utf8").catch(() => null);
  if (text === null) return null;
  try {
    const walk = JSON.parse(text) as WalkRecord;
    if (!walk || typeof walk !== "object") return null;
    const restore = walk.restore && typeof walk.restore.at === "string" ? walk.restore : null;
    const l = walk.last;
    const last =
      l && typeof l === "object" && typeof l.at === "string" && typeof l.madeAt === "string" && typeof l.channel === "string"
        ? { at: l.at, madeAt: l.madeAt, channel: l.channel, undo: l.undo === true }
        : null;
    return { restore, before: typeof walk.before === "string" ? walk.before : null, last };
  } catch {
    return null;
  }
}

export async function writeWalk(dataRoot: string, walk: WalkRecord | null): Promise<void> {
  const file = path.join(dataRoot, BACKUPS_DIR, WALK_FILE);
  if (walk === null) return rm(file, { force: true });
  await mkdir(path.dirname(file), { recursive: true });
  await writeAtomic(file, `${JSON.stringify(walk, null, 2)}\n`);
}
