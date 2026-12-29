/**
 * The Studio's App pages (S-02 General, S-23 Diagnostics, S-25 Backups and moving, X-14 Restore from
 * backup): settings backups and restore, set-up files, the recent log and the support bundle.
 *
 * Paths come only from the window process's own dialogs (it alone is offered the methods that take
 * one). The support bundle is built and redacted by the diagnostics module, as it always is, and
 * saved here as a zip with the recent log beside it.
 *
 * A set-up file (.showsteward-profile) is the settings' profile JSON on its own, as before; when it
 * carries the streamer's own animations or files it is a zip (../zip) holding
 *
 *   profile.json            the profile, as settings/profile.ts writes it (the ticked parts only)
 *   animations/<n>.json     the streamer's own animations, one document each
 *   folders.json            the folder each is in, by its id, for those that aren't in Base (decision 92)
 *   files.json              [{ id, name, streamSafety }] for the files below
 *   files/<asset id>        the files themselves, as the media library keeps them
 *
 * An import takes only what the file holds, after a backup of everything: the parts of a profile's set-up in it
 * (PROFILE_AREAS) come in as a new profile, beside the one in use, which is left as it is (S-02, S-25); the parts every
 * profile shares come in only when ticked, replacing yours (each part backed up first); the animations it has that are
 * not here yet (one already here is kept as it is); the streamer's own roles its commands and rules pick, with nobody in
 * them, unless the shared parts are ticked; and its files, each added through the media library's own checks and opened and
 * saved again by ShowSteward, as every file from somebody else is. A file saved again has another id here, so the files
 * go in first, and the settings and animations then name them by the ids they have here.
 *
 * An export can be of a profile not in use (S-25's Profile): its own set-up, with the settings every profile shares.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  actionTreeSchema,
  ANIMATION_MAX_BYTES,
  animationFolderSchema,
  ASSET_LIMITS,
  BASE_FOLDER,
  EXPORT_PART_AREAS,
  EXPORT_PART_LABELS,
  GAME_FILE_LIST,
  EXPORT_PARTS,
  exportPartAreas,
  isProfileArea,
  isRestorableArea,
  ownRoleSchema,
  PROFILE_AREAS,
  profileNameFromFile,
  REGULARS_LIMITS,
  RESTORABLE_AREAS,
  settingsAreaLabel,
  webStepsForBundle,
  type ActionNode,
  type AnimationFolder,
  type AppMethodHandlers,
  type AssetImportResult,
  type BackupReason,
  type ExportPart,
  type HealthReport,
  type LogLine,
  type OwnRole,
  type OwnRolesSettings,
  type RestoreChange,
  type SettingsBackup,
  type StreamSafety,
} from "@showsteward/protocol";
import type { AnimationLibrary } from "../animations/index.js";
import { BUNDLE_LEFT_OUT, withoutViewers } from "./bundle-settings.js";
import type { AssetStore } from "../assets/index.js";
import { formatBytes, freeBytes } from "../backups/index.js";
import { farSteps, type FarSteps } from "../command-pack-files/index.js";
import type { Diagnostics, LogEntry } from "../diagnostics/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { groupsAndGamesWords } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { ProfilesRefused, type Profiles } from "../profiles/index.js";
import { ownRolesArea, sameRoleName } from "../regulars/index.js";
import { KEEP_DAYS, KEEP_RECENT, PROFILE_EXTENSION, SettingsError, type BackupInfo, type Settings, type SettingsDocument } from "../settings/index.js";
import { looksLikeZip, openZipFile, writeZipFile, ZipError, zipToBuffer, type ZipInput, type ZipReader } from "../zip/index.js";

type AppPagesMethod =
  | "diagnostics.getHealth"
  | "diagnostics.recentLog"
  | "diagnostics.saveBundle"
  | "settings.backups"
  | "settings.previewRestore"
  | "settings.restoreBackup"
  | "settings.backupNow"
  | "settings.exportPlan"
  | "settings.exportProfile"
  | "settings.inspectProfile"
  | "settings.importProfile";

export interface AppPagesDeps {
  settings: Settings;
  diagnostics: Pick<Diagnostics, "recent" | "createSupportBundle">;
  /** The health checks now, as the `diagnostics.health` topic sends them. */
  health: () => HealthReport;
  clock?: Clock;
  logger?: Logger;
  /** The streamer's own animations (S-25 "Overlays and your own animations"). Without it, none travel. */
  library?: Pick<AnimationLibrary, "list" | "get" | "has" | "save">;
  /** The streamer's own files (S-25's files option). Without it, none travel. */
  assets?: Pick<AssetStore, "list" | "resolve" | "prepare" | "remove">;
  /** Where files taken out of a set-up file wait while they are added (removed afterwards). */
  tempDir?: string;
  /** Free room on a folder's drive, or null when it can't be read. Default: the disk's own answer. */
  freeBytes?: (folder: string) => Promise<number | null>;
  /** S-02's profiles: an export of one not in use, and an import that comes in as a new one. Without it, a set-up file replaces the set-up in use. */
  profiles?: Pick<Profiles, "setUpOf" | "freeName" | "full" | "add" | "remove">;
}

const REASONS: readonly BackupReason[] = ["rolling", "pre-import", "pre-restore", "pre-switch", "manual"];

export function backupReason(reason: string): BackupReason {
  if (reason.startsWith("pre-migration")) return "pre-migration";
  return (REASONS as readonly string[]).includes(reason) ? (reason as BackupReason) : "other";
}

/** A backup as X-14 lists it; null for an area that is never put back. Its counts and "current" are added by settings.backups. */
export function toSettingsBackup(info: BackupInfo, extra: { summary: string[]; current: boolean } = { summary: [], current: false }): SettingsBackup | null {
  if (!isRestorableArea(info.area)) return null;
  const area = RESTORABLE_AREAS[info.area]!;
  return { name: info.name, area: info.area, label: area.label, time: info.time, reason: backupReason(info.reason), restart: area.restart, ...extra };
}

interface NamedRule {
  id: string;
  kind: string;
  name: string;
}

const KIND_WORDS: Readonly<Record<string, string>> = { alert: "Alert", command: "Command", reward: "Reward", timer: "Timed message", custom: "Rule" };
/** X-14's counts, in the mock-up's order: "15 alerts · 23 commands · 4 rules". */
const KIND_COUNTS: readonly [string, string, string][] = [
  ["alert", "alert", "alerts"],
  ["command", "command", "commands"],
  ["reward", "reward", "rewards"],
  ["timer", "timed message", "timed messages"],
  ["custom", "rule", "rules"],
];

const rulesOf = (value: unknown): NamedRule[] => {
  const list = (value as { rules?: unknown } | null)?.rules;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (r): r is NamedRule => typeof r === "object" && r !== null && typeof (r as NamedRule).id === "string" && typeof (r as NamedRule).name === "string",
  );
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const fingerprint = (value: unknown): string =>
  createHash("sha256")
    .update(JSON.stringify(value) ?? "")
    .digest("hex");
const ruleTitle = (r: NamedRule): string => `${KIND_WORDS[r.kind] ?? "Rule"}: "${r.name}"`.slice(0, 200);
const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** What a part of the settings holds, counted for X-14's and S-25's lines; empty when there is nothing to count. */
export function settingsSummary(area: string, value: unknown): string[] {
  if (area === "rules") {
    const rules = rulesOf(value);
    return KIND_COUNTS.map(([kind, one, many]) => [rules.filter((r) => r.kind === kind).length, one, many] as const)
      .filter(([n]) => n > 0)
      .map(([n, one, many]) => counted(n, one, many));
  }
  if (area === "counters") {
    const list = (value as { counters?: unknown } | null)?.counters;
    return Array.isArray(list) && list.length > 0 ? [counted(list.length, "counter", "counters")] : [];
  }
  if (area === "quotes") {
    const list = (value as { quotes?: unknown } | null)?.quotes;
    return Array.isArray(list) && list.length > 0 ? [counted(list.length, "quote", "quotes")] : [];
  }
  if (area === "overlay-layout") {
    // A backup from before there were several layouts holds one, as `layout`.
    const saved = value as { layouts?: unknown; layout?: unknown; groups?: unknown } | null;
    const listed = (held: { layouts?: unknown } | null): unknown[] => (Array.isArray(held?.layouts) ? (held.layouts as unknown[]) : []);
    // Decision 77: those of every group, whichever is in use.
    const groups = Array.isArray(saved?.groups) ? (saved.groups as ({ layouts?: unknown } | null)[]) : [];
    const layouts: readonly unknown[] = Array.isArray(saved?.layouts) ? [...listed(saved), ...groups.flatMap(listed)] : saved?.layout ? [saved.layout] : [];
    if (layouts.length === 0) return [];
    const widgets = layouts.reduce<number>((n, l) => {
      const list = (l as { widgets?: unknown } | null)?.widgets;
      return n + (Array.isArray(list) ? list.length : 0);
    }, 0);
    return [
      counted(layouts.length, "overlay layout", "overlay layouts"),
      ...(widgets > 0 ? [counted(widgets, "overlay widget", "overlay widgets")] : []),
      ...groupsAndGamesWords(saved),
    ];
  }
  return [];
}

/**
 * What restoring `backup` over `current` would do to one area, in X-14's words. Alerts, commands,
 * timers and rules are listed one by one; any other area is one line.
 */
export function restoreChanges(area: string, current: unknown, backup: unknown): RestoreChange[] {
  const label = settingsAreaLabel(area);
  if (same(current, backup)) return [{ kind: "same", title: label, detail: "Already as it was then" }];
  if (area !== "rules") return [{ kind: "back", title: label, detail: "Goes back to how it was then" }];
  const now = rulesOf(current);
  const then = rulesOf(backup);
  const changes: RestoreChange[] = [];
  for (const rule of now) {
    const old = then.find((r) => r.id === rule.id);
    if (!old) changes.push({ kind: "removed", title: ruleTitle(rule), detail: "Made since then, so it is removed" });
    else if (!same(old, rule)) changes.push({ kind: "back", title: ruleTitle(old), detail: "Goes back to how it was then" });
  }
  for (const rule of then) {
    if (!now.some((r) => r.id === rule.id)) changes.push({ kind: "returns", title: ruleTitle(rule), detail: "Deleted since then, so it comes back" });
  }
  if (changes.length === 0) changes.push({ kind: "back", title: label, detail: "Their order goes back to how it was then" });
  return changes;
}

const LOG_LEVELS = new Set(["debug", "info", "warn", "error"]);

/** S-23's recent log: newest first, warnings and problems only unless everything is asked for. */
export function logLines(entries: readonly LogEntry[], view: "warnings" | "everything", limit: number): LogLine[] {
  return entries
    .filter((e) => LOG_LEVELS.has(e.level) && (view === "everything" || e.level === "warn" || e.level === "error"))
    .slice(-limit)
    .reverse()
    .map((e) => ({ time: e.time.slice(0, 40), level: e.level, scope: e.scope.slice(0, 80), message: e.message.slice(0, 2000) }));
}

/**
 * The support bundle's log as plain lines, oldest first, read back from the bundle itself (so it is exactly as redacted);
 * then, under a heading of their own, the errors logged by ShowSteward's windows, when there are any.
 */
export function bundleLogText(bundleJson: string): string {
  let bundle: { logs?: unknown; windowLogs?: unknown };
  try {
    bundle = JSON.parse(bundleJson) as { logs?: unknown; windowLogs?: unknown };
  } catch {
    return "";
  }
  const logs = Array.isArray(bundle.logs) ? (bundle.logs as unknown[]) : [];
  const windowLogs = Array.isArray(bundle.windowLogs) ? (bundle.windowLogs as unknown[]) : [];
  if (!Array.isArray(bundle.logs) && windowLogs.length === 0) return "";
  const word = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  const line = (entry: unknown): string => {
    const e = (entry ?? {}) as { time?: unknown; level?: unknown; scope?: unknown; message?: unknown; fields?: unknown; unparsed?: unknown };
    if (typeof e.unparsed === "string") return e.unparsed;
    const fields = e.fields && typeof e.fields === "object" && Object.keys(e.fields).length > 0 ? `  ${JSON.stringify(e.fields)}` : "";
    return `${word(e.time)}  ${word(e.level).toUpperCase().padEnd(5)}  ${word(e.scope)}  ${word(e.message)}${fields}`;
  };
  const lines = logs.map(line);
  if (windowLogs.length > 0) lines.push(...(lines.length > 0 ? [""] : []), "Errors in ShowSteward's windows (logs/window.log)", ...windowLogs.map(line));
  return `${lines.join("\r\n")}\r\n`;
}

/** The file names inside a support bundle zip. */
export const BUNDLE_ENTRIES = { bundle: "showsteward-support.json", log: "recent-log.txt" } as const;

/** The entries of a set-up zip (see the top of this file). */
const SETUP = {
  profile: "profile.json",
  files: "files.json",
  animation: (n: number): string => `animations/${n}.json`,
  folders: "folders.json",
  file: (id: string): string => `files/${id}`,
};
const SETUP_ENTRY = /^(?:profile\.json|files\.json|folders\.json|animations\/[1-9][0-9]{0,3}\.json|files\/[0-9a-f]{32}\.[a-z0-9]{2,5})$/;
const USER_ASSET_IN_TEXT = /[0-9a-f]{32}\.(?:png|jpg|webp|gif|svg|webm|mp4|mp3|ogg|wav|ttf|otf|woff2)/g;
const LARGEST_FILE = Math.max(...Object.values(ASSET_LIMITS.maxBytes));
/** zip without zip64 stops at 4 GB. */
const MAX_SETUP_BYTES = 0xffffffff;
const MAX_PROFILE_JSON = 10 * 1024 * 1024;
/** Pictures, videos and sounds go in as they are and settings are text, so a real set-up file never unpacks to more than this. */
const maxUnpacked = (fileBytes: number): number => 256 * 1024 * 1024 + 4 * fileBytes;
/** What waits while the stream is on would keep the import waiting too, so it isn't started. */
const CONVERT_LATER =
  "One of its videos has to be opened and saved again, and you chose to leave that until the stream has ended. Nothing was changed. Import it after your stream.";

interface FileListing {
  id: string;
  name: string;
  streamSafety: StreamSafety;
}

interface ListedFile extends FileListing {
  bytes: number;
}

/** SettingsError messages are written for people and hold no values, so they cross IPC as they are. */
function ipcError(err: unknown): unknown {
  if (err instanceof ProfilesRefused) return new IpcMethodError("bad_request", err.message);
  if (err instanceof ZipError) return new IpcMethodError("bad_request", `That file can't be used. ${err.message}`);
  if (!(err instanceof SettingsError)) return err;
  switch (err.code) {
    case "not-open":
      return new IpcMethodError("unavailable", "Settings are still loading; try again.");
    case "backup-invalid":
    case "profile-invalid":
    case "profile-too-large":
    case "profile-too-new":
    case "read-only":
    case "unreadable":
    case "invalid-value":
    case "credential-in-settings":
      return new IpcMethodError("bad_request", err.message);
    default:
      return new IpcMethodError("internal", err.message);
  }
}

const guarded =
  <P, R>(run: (params: P) => Promise<R> | R) =>
  async (params: P): Promise<R> => {
    try {
      return await run(params);
    } catch (err) {
      throw ipcError(err);
    }
  };

const errCode = (e: unknown): string => (e as { code?: unknown } | null)?.code?.toString() ?? "unknown";

export function createAppPagesHandlers(deps: AppPagesDeps): Pick<AppMethodHandlers, AppPagesMethod> {
  const { settings } = deps;
  const now = (): Date => deps.clock?.now() ?? new Date();
  const log = deps.logger?.child("app-pages");
  const restartFor = (areas: readonly string[]): boolean => areas.some((a) => RESTORABLE_AREAS[a]?.restart === true);

  const chosenBackups = async (names: readonly string[]): Promise<{ area: string; value: unknown }[]> => {
    const read: { area: string; value: unknown }[] = [];
    for (const name of names) {
      const backup = await settings.readBackup(name);
      if (!isRestorableArea(backup.area)) throw new SettingsError("backup-invalid", "That part of your settings is never put back from a backup.", [name]);
      read.push(backup);
    }
    return read;
  };

  /** Backups never change once written, so what each holds is worked out once. */
  const described = new Map<string, { summary: string[]; fingerprint: string | null }>();
  const describe = async (info: BackupInfo): Promise<{ summary: string[]; current: boolean }> => {
    let known = described.get(info.name);
    if (!known) {
      try {
        const { area, value } = await settings.readBackup(info.name);
        known = { summary: settingsSummary(area, value), fingerprint: fingerprint(value) };
      } catch {
        known = { summary: [], fingerprint: null }; // damaged or too new: listed, never "current"
      }
      described.set(info.name, known);
    }
    return { summary: known.summary, current: known.fingerprint !== null && known.fingerprint === fingerprint(settings.get(info.area)) };
  };

  // ---- S-25: what an export holds ----

  /** A profile not in use's set-up (S-25's Profile), or null for the one in use, whose set-up is the settings. */
  type SetUp = Readonly<Record<string, SettingsDocument>> | null;
  const setUpFor = (profile: string | undefined): SetUp => (profile === undefined || !deps.profiles ? null : deps.profiles.setUpOf(profile));
  /** What an area holds in that set-up: its own copy for a part of a profile's set-up, else the settings (shared by every profile). */
  const valueOf = (area: string, setUp: SetUp): unknown => (setUp && Object.hasOwn(setUp, area) ? setUp[area]!.data : settings.get(area));

  const areasFor = (parts: readonly ExportPart[]): string[] => {
    const known = settings.areaNames();
    return [...new Set(parts.flatMap((p) => exportPartAreas(p, known)))];
  };
  const ownAnimationIds = (parts: readonly ExportPart[]): string[] =>
    deps.library && parts.includes("overlays")
      ? deps.library
          .list()
          .animations.filter((a) => !a.builtIn)
          .map((a) => a.id)
      : [];
  /** Files of the streamer's own the areas and animations name, by id, with their size and name. */
  const filesFor = async (areas: readonly string[], animations: readonly string[], setUp: SetUp = null): Promise<ListedFile[]> => {
    if (!deps.assets) return [];
    const text = [...areas.map((a) => JSON.stringify(valueOf(a, setUp))), ...animations.map((id) => JSON.stringify(deps.library!.get(id)))].join("\n");
    const named = new Set(text.match(USER_ASSET_IN_TEXT) ?? []);
    const mine = (await deps.assets.list({ origin: "mine" })).assets;
    return mine.filter((a) => named.has(a.id)).map((a) => ({ id: a.id, name: a.name, streamSafety: a.streamSafety, bytes: a.bytes }));
  };

  const exportTo = async (file: string, parts: readonly ExportPart[], withFiles: boolean, profile?: string): Promise<string> => {
    if (parts.length === 0) throw new SettingsError("invalid-value", "Tick at least one part of your set-up to export.");
    const areas = areasFor(parts);
    const setUp = setUpFor(profile);
    const from = setUp ?? undefined;
    const unread = areas.filter((a) => !(setUp && Object.hasOwn(setUp, a)) && settings.status(a).state === "unreadable");
    if (unread.length > 0)
      throw new SettingsError(
        "unreadable",
        `ShowSteward couldn't read this part of your settings yet, so it can't be saved to a file: ${unread.map(settingsAreaLabel).join(", ")}. It keeps trying: try again in a moment.`,
        unread,
      );
    const animations = ownAnimationIds(parts);
    const files = withFiles ? await filesFor(areas, animations, setUp) : [];
    if (animations.length === 0 && files.length === 0) return settings.exportProfileTo(file, areas, from);
    const target = file.endsWith(PROFILE_EXTENSION) ? file : `${file}${PROFILE_EXTENSION}`;
    const written = settings.exportProfile(areas, from);
    const library = deps.library!;
    const assets = deps.assets;
    async function* entries(): AsyncGenerator<ZipInput> {
      yield { name: SETUP.profile, data: `${JSON.stringify(written, null, 2)}\n`, deflate: true };
      for (const [i, id] of animations.entries()) yield { name: SETUP.animation(i + 1), data: JSON.stringify(library.get(id)), deflate: true };
      const folders = library.list().animations.filter((a) => !a.builtIn && a.folder !== BASE_FOLDER && animations.includes(a.id));
      if (folders.length > 0) yield { name: SETUP.folders, data: JSON.stringify(Object.fromEntries(folders.map((a) => [a.id, a.folder]))), deflate: true };
      if (files.length === 0 || !assets) return;
      yield { name: SETUP.files, data: JSON.stringify(files.map(({ id, name, streamSafety }) => ({ id, name, streamSafety }))), deflate: true };
      for (const f of files) {
        const resolved = await assets.resolve(f.id);
        if (!resolved) throw new SettingsError("write-failed", `"${f.name}" is missing from your files, so the set-up was not saved.`);
        yield { name: SETUP.file(f.id), data: await readFile(resolved.file) };
      }
    }
    await mkdir(path.dirname(target), { recursive: true });
    const partial = `${target}.${randomUUID().slice(0, 8)}.partial`;
    try {
      await writeZipFile(partial, entries(), now());
      await rename(partial, target);
    } catch (err) {
      await rm(partial, { force: true });
      if (err instanceof SettingsError) throw err;
      throw new SettingsError("write-failed", `Could not save the set-up file (${errCode(err)}).`);
    }
    log?.info("set-up exported", { areas, animations: animations.length, files: files.length });
    return target;
  };

  // ---- S-25: reading a set-up file ----

  /** The set-up zip, or null for a plain profile file. */
  const openSetup = async (file: string): Promise<ZipReader | null> => {
    const handle = await open(file, "r").catch(() => {
      throw new SettingsError("profile-invalid", "Profile file not found.");
    });
    const head = Buffer.alloc(4);
    try {
      await handle.read(head, 0, 4, 0);
    } finally {
      await handle.close();
    }
    if (!looksLikeZip(head)) return null;
    const zip = await openZipFile(file, {
      maxFileBytes: MAX_SETUP_BYTES,
      maxTotalBytes: maxUnpacked,
      maxEntryBytes: (name) =>
        name === SETUP.profile
          ? MAX_PROFILE_JSON
          : name === SETUP.files || name === SETUP.folders
            ? 1024 * 1024
            : name.startsWith("animations/")
              ? ANIMATION_MAX_BYTES
              : LARGEST_FILE,
    });
    const odd = [...zip.entries.keys()].find((name) => !SETUP_ENTRY.test(name));
    if (odd !== undefined || !zip.entries.has(SETUP.profile)) {
      await zip.close();
      if (zip.entries.has(GAME_FILE_LIST)) throw new ZipError("It is a game. Import it from Game layouts instead.");
      throw new ZipError("It is not a ShowSteward set-up file.");
    }
    return zip;
  };

  const fileListing = async (zip: ZipReader): Promise<FileListing[]> => {
    if (!zip.entries.has(SETUP.files)) return [];
    let listed: unknown;
    try {
      listed = JSON.parse((await zip.read(SETUP.files)).toString("utf8"));
    } catch (err) {
      if (err instanceof ZipError) throw err;
      throw new ZipError("It is damaged.");
    }
    if (!Array.isArray(listed)) throw new ZipError("It is damaged.");
    const files = listed.filter(
      (f): f is FileListing => typeof f === "object" && f !== null && typeof (f as FileListing).id === "string" && typeof (f as FileListing).name === "string",
    );
    // Each once: a list that names one file thousands of times would have it unpacked as often.
    const seen = new Set<string>();
    return files.filter((f) => zip.entries.has(SETUP.file(f.id)) && !seen.has(f.id) && seen.add(f.id));
  };

  /** The folder of each animation in it that isn't in Base. One of a theme that doesn't come with it is shown in Base (animations/library.ts). */
  const folderListing = async (zip: ZipReader): Promise<ReadonlyMap<string, AnimationFolder>> => {
    if (!zip.entries.has(SETUP.folders)) return new Map();
    let listed: unknown;
    try {
      listed = JSON.parse((await zip.read(SETUP.folders)).toString("utf8"));
    } catch (err) {
      if (err instanceof ZipError) throw err;
      throw new ZipError("It is damaged.");
    }
    return new Map(
      Object.entries(typeof listed === "object" && listed !== null ? listed : {}).flatMap(([id, folder]) => {
        const read = animationFolderSchema.safeParse(folder);
        return read.success ? [[id, read.data] as const] : [];
      }),
    );
  };

  /** What the steps in a set-up file's commands, rules and running orders do, for the question before it comes in. */
  const stepsIn = (text: string): FarSteps => {
    const from = ["rules", "shows"];
    let documents: Record<string, SettingsDocument>;
    try {
      ({ documents } = settings.readProfile(
        text,
        settings.areaNames().filter((a) => !from.includes(a)),
      ));
    } catch {
      return { does: [], more: 0, waiting: 0 }; // an import of it is refused, with why
    }
    const { rules } = (documents.rules?.data ?? {}) as { rules?: { actions?: unknown }[] };
    const { shows } = (documents.shows?.data ?? {}) as { shows?: { parts?: { things?: { action?: unknown }[] }[] }[] };
    const trees: unknown[] = [
      ...(Array.isArray(rules) ? rules.map((r) => r.actions) : []),
      ...(Array.isArray(shows) ? shows.flatMap((s) => s.parts ?? []).flatMap((p) => (p.things ?? []).map((t) => t.action)) : []),
    ];
    return farSteps(
      trees.flatMap((tree): ActionNode[] => {
        const read = actionTreeSchema.safeParse(tree);
        return read.success ? [read.data] : [];
      }),
      { animation: () => null, label: () => null },
    );
  };

  const inspect = async (file: string) => {
    const zip = await openSetup(file);
    if (!zip) {
      const text = await plainProfileText(file);
      return { ...settings.inspectProfile(text), roles: deps.profiles ? rolesToAdd(text) : [], steps: stepsIn(text), animations: 0, files: 0, filesBytes: 0 };
    }
    try {
      const text = (await zip.read(SETUP.profile)).toString("utf8");
      const found = settings.inspectProfile(text);
      const files = [...zip.entries.values()].filter((e) => e.name.startsWith("files/"));
      return {
        ...found,
        roles: deps.profiles ? rolesToAdd(text) : [],
        steps: stepsIn(text),
        animations: [...zip.entries.keys()].filter((n) => n.startsWith("animations/")).length,
        files: files.length,
        filesBytes: files.reduce((sum, e) => sum + e.size, 0),
      };
    } finally {
      await zip.close();
    }
  };

  /** The profile's text of a plain set-up file, as the store reads one (the same size limit). */
  const plainProfileText = async (file: string): Promise<string> => {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) throw new SettingsError("profile-invalid", "Profile file not found.");
    if (info.size > MAX_PROFILE_JSON) throw new SettingsError("profile-too-large", `Profile is larger than ${MAX_PROFILE_JSON} bytes.`);
    return readFile(file, "utf8").catch(() => {
      throw new SettingsError("profile-invalid", "Profile file not found.");
    });
  };

  /**
   * The roles of the streamer's own that the set-up in a file picks (S-13 "Or anyone with") and this PC doesn't have. A
   * role lets more people through, so one that is missing lets nobody through: they come in as names and colours, which
   * is all a file holds of them, with nobody in them, and the roles here stay as they are. One with the name of a role
   * here but another id is another role: it gets a name of its own, so nobody here is let through by a stranger's file.
   */
  const rolesToAdd = (text: string): OwnRole[] => {
    if (!settings.areaNames().includes(ownRolesArea.name)) return [];
    let theirs: OwnRole[];
    let setUp: string;
    try {
      const { documents } = settings.readProfile(
        text,
        settings.areaNames().filter((a) => !isProfileArea(a) && a !== ownRolesArea.name),
      );
      const { [ownRolesArea.name]: roles, ...rest } = documents;
      theirs = (roles?.data as OwnRolesSettings | undefined)?.roles ?? [];
      setUp = JSON.stringify(rest);
    } catch {
      return []; // roles of a newer ShowSteward: the rest of the file says for itself whether it can come in
    }
    const all = [...settings.get(ownRolesArea).roles];
    const added: OwnRole[] = [];
    for (const role of theirs) {
      if (!ownRoleSchema.safeParse(role).success || !setUp.includes(JSON.stringify(role.id)) || all.some((r) => r.id === role.id)) continue;
      if (all.length >= REGULARS_LIMITS.roles) break;
      let { name } = role;
      for (let n = 2; all.some((r) => sameRoleName(r.name, name)); n++) {
        const tail = ` ${n}`;
        name = `${role.name.slice(0, REGULARS_LIMITS.roleName - tail.length).trim()}${tail}`;
      }
      const own = { ...role, name };
      all.push(own);
      added.push(own);
    }
    return added;
  };

  /** Whether there is room for a set-up file's files, before any of them is written: each is staged, copied in and saved again, and what it was is kept. */
  const checkRoom = async (zip: ZipReader, listing: readonly FileListing[], folder: string): Promise<void> => {
    const sizes = listing.map((f) => zip.entries.get(SETUP.file(f.id))!.size);
    if (sizes.length === 0) return;
    const need = 2 * (sizes.reduce((sum, n) => sum + n, 0) + Math.max(...sizes));
    const free = await (deps.freeBytes ?? freeBytes)(folder);
    if (free !== null && free < need)
      throw new IpcMethodError(
        "bad_request",
        `There isn't room for the files in it: they need about ${formatBytes(need)} and ${formatBytes(free)} is free. Nothing was changed. Make some room on the disk, then try again.`,
      );
  };

  interface FilesIn {
    /** The id each file has here, by the one it has in the set-up file. */
    readonly ids: Map<string, string>;
    /** Those that weren't here, to take away again when the import is refused. */
    readonly added: string[];
    readonly refused: string[];
    count: number;
  }
  /** Adds a set-up file's files to the media library, each opened and saved again. One that can't be added is named, and the rest still come in. */
  const addFiles = async (zip: ZipReader, listing: readonly FileListing[], folder: string, into: FilesIn): Promise<void> => {
    const { assets } = deps;
    if (!assets || listing.length === 0) return;
    const staging = path.join(folder, `.setup-import-${randomUUID().slice(0, 8)}`);
    const add = async (f: FileListing, staged: string): Promise<AssetImportResult> => {
      const prepared = await assets.prepare({ path: staged, name: f.name, streamSafety: f.streamSafety, resave: true });
      if ("result" in prepared) return prepared.result;
      const wait = new AbortController();
      const result = await prepared.ready.finish({ signal: wait.signal, onHold: (held) => void (held && wait.abort()) });
      if (wait.signal.aborted && !result.added) throw new IpcMethodError("bad_request", CONVERT_LATER);
      return result;
    };
    try {
      for (const f of listing) {
        // An id is made from what is in the file, so one that is here already is this file.
        if (await assets.resolve(f.id)) {
          into.count++;
          continue;
        }
        const staged = path.join(staging, f.id);
        let refused: string | null = null;
        try {
          await mkdir(staging, { recursive: true });
          await writeFile(staged, await zip.read(SETUP.file(f.id)));
          const result = await add(f, staged);
          if (result.added) {
            into.count++;
            into.ids.set(f.id, result.asset.id);
            if (!result.duplicate) into.added.push(result.asset.id);
          } else refused = result.reason;
        } catch (err) {
          if (err instanceof IpcMethodError) throw err;
          log?.warn("a file in the set-up file was not added", { error: err });
          refused = "ShowSteward could not save it. Check there is space on the disk, then bring the set-up file in again.";
        }
        if (refused !== null && into.refused.length < 20) into.refused.push(`${f.name}: ${refused}`.slice(0, 300));
        await rm(staged, { force: true }).catch(() => undefined);
      }
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  };

  /**
   * Brings a set-up file in. With profiles (S-02): a backup of everything first; then the parts of a profile's set-up in
   * it make a new profile (`asProfile`), checked before anything changes, and only then the shared parts not left out
   * replace yours: a refusal at either leaves everything as it was. Without: every part not left out replaces yours, as before profiles.
   */
  const importFrom = async (file: string, leaveOut: readonly string[], asProfile: string | null) => {
    const before = Object.fromEntries(settings.areaNames().map((a) => [a, settings.get(a)]));
    const zip = await openSetup(file);
    /** What would refuse the settings, before anything of the file is added. */
    const check = (text: string): void => {
      const full = asProfile === null ? null : (deps.profiles?.full() ?? null);
      if (full !== null) throw new ProfilesRefused(full);
      settings.readProfile(text, leaveOut);
    };
    const bringIn = async (text: string) => {
      if (asProfile === null || !deps.profiles) return { done: await settings.importProfile(text, leaveOut), profile: null };
      const full = deps.profiles.full();
      if (full !== null) throw new ProfilesRefused(full);
      // Checked as an import checks them (held where they came from elsewhere), before anything changes.
      const read = settings.readProfile(
        text,
        settings.areaNames().filter((a) => !isProfileArea(a)),
      );
      const setUp = read.documents;
      const others = settings.readProfile(text, [...PROFILE_AREAS, ...leaveOut]).documents;
      await settings.backupNow("pre-import");
      const profile = Object.keys(setUp).length > 0 ? await deps.profiles.add(asProfile, setUp) : null;
      const shared = Object.keys(others);
      if (shared.length > 0) {
        let replaced = false;
        const off = settings.onReplaced((areas) => void (replaced ||= shared.every((a) => areas.includes(a))));
        try {
          await settings.importProfile(text, [...PROFILE_AREAS, ...leaveOut]);
        } catch (err) {
          if (!replaced) {
            // Nothing of the shared parts changed, so the profile goes again: the file did not come in.
            if (profile) await deps.profiles.remove(profile.id);
            throw err;
          }
          // They are in, and some are not on disk yet: the settings keep trying to save them.
          log?.warn("the shared settings of a set-up file could not all be saved yet", { error: err });
        } finally {
          off();
        }
      }
      if (profile && leaveOut.includes(ownRolesArea.name)) {
        const roles = rolesToAdd(text);
        if (roles.length > 0)
          await settings
            .update(ownRolesArea, (now) => ({ roles: [...now.roles, ...roles] }))
            .catch((err: unknown) => log?.warn("the roles of a set-up file could not be saved yet", { error: err }));
      }
      // `imported`: the parts of your settings replaced (the set-up went into the new profile). `skipped`: what this
      // version doesn't know, or never brings in, counted once.
      return { done: { imported: shared, skipped: read.skipped }, profile };
    };
    if (!zip && (asProfile === null || !deps.profiles)) {
      const done = await settings.importProfileFrom(file, leaveOut);
      return { done, profile: null, animations: 0, files: 0, filesRefused: [] as string[], before };
    }
    if (!zip) {
      const { done, profile } = await bringIn(await plainProfileText(file));
      return { done, profile, animations: 0, files: 0, filesRefused: [] as string[], before };
    }
    try {
      // The whole zip is read and checked before anything changes: a damaged one changes nothing.
      const profileText = (await zip.read(SETUP.profile)).toString("utf8");
      const listing = await fileListing(zip);
      const texts: string[] = [];
      for (const name of [...zip.entries.keys()].filter((n) => n.startsWith("animations/"))) {
        const text = (await zip.read(name)).toString("utf8");
        try {
          JSON.parse(text);
        } catch {
          throw new ZipError("It is damaged.");
        }
        texts.push(text);
      }
      const folders = await folderListing(zip);
      for (const f of listing) await zip.read(SETUP.file(f.id));
      check(profileText);
      const folder = deps.tempDir ?? path.dirname(file);
      if (deps.assets) await checkRoom(zip, listing, folder);

      // The files first, as one saved again has another id here; then the settings, all or nothing, each part backed up
      // before it is replaced. A refusal at either takes the files away again.
      const files: FilesIn = { ids: new Map(), added: [], refused: [], count: 0 };
      const here = (text: string): string => text.replace(USER_ASSET_IN_TEXT, (id) => files.ids.get(id) ?? id);
      let brought: Awaited<ReturnType<typeof bringIn>>;
      try {
        await addFiles(zip, listing, folder, files);
        brought = await bringIn(here(profileText));
      } catch (err) {
        for (const id of files.added)
          await deps.assets?.remove(id).catch((e: unknown) => log?.warn("a file of a refused set-up file could not be taken away", { error: e }));
        throw err;
      }
      const { done, profile } = brought;
      let animations = 0;
      if (deps.library) {
        for (const text of texts) {
          const doc = JSON.parse(here(text)) as unknown;
          const id = (doc as { id?: unknown } | null)?.id;
          if (typeof id !== "string" || deps.library.has(id)) continue;
          try {
            await deps.library.save(doc, undefined, folders.get(id));
            animations++;
          } catch (err) {
            log?.warn("an animation in the set-up file was not added", { error: err });
          }
        }
      }
      log?.info("set-up imported", { areas: done.imported, animations, files: files.count, refused: files.refused.length });
      return { done, profile, animations, files: files.count, filesRefused: files.refused, before };
    } finally {
      await zip.close();
    }
  };

  return {
    "diagnostics.getHealth": () => deps.health(),
    "diagnostics.recentLog": ({ view, limit }) => ({ lines: logLines(deps.diagnostics.recent(), view, limit ?? 200) }),
    "diagnostics.saveBundle": async ({ path: file }) => {
      let snapshot: unknown;
      try {
        // Who your viewers are does not help anyone fix a problem, so it stays out. Nor do a web request's address
        // (a webhook's key is in it), header values and body: only its site goes in (WEB5-4).
        snapshot = webStepsForBundle(withoutViewers(settings.exportProfile(settings.areaNames().filter((a) => !BUNDLE_LEFT_OUT.includes(a))).areas));
      } catch {
        snapshot = null; // still worth sending without them
      }
      const bundle = await deps.diagnostics.createSupportBundle({ settingsSnapshot: snapshot, save: false });
      const logEntries = bundle.manifest.contents.find((c) => c.section === "logs")?.count ?? 0;
      const partial = `${file}.${randomUUID().slice(0, 8)}.partial`;
      try {
        const zip = await zipToBuffer(
          [
            { name: BUNDLE_ENTRIES.bundle, data: bundle.content, deflate: true },
            { name: BUNDLE_ENTRIES.log, data: bundleLogText(bundle.content), deflate: true },
          ],
          now(),
        );
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(partial, zip);
        await rename(partial, file);
      } catch (err) {
        await rm(partial, { force: true }).catch(() => undefined);
        return { saved: false, path: null, error: `Couldn't save the support bundle (${errCode(err)}). Try another folder.`, logEntries };
      }
      log?.info("Support bundle created", { logEntries });
      return { saved: true, path: file, error: null, logEntries };
    },
    "settings.backups": guarded(async () => {
      const backups: SettingsBackup[] = [];
      for (const info of await settings.listBackups()) {
        if (!isRestorableArea(info.area)) continue;
        const backup = toSettingsBackup(info, await describe(info));
        if (backup) backups.push(backup);
      }
      return { backups, keepRecent: KEEP_RECENT, keepDays: KEEP_DAYS };
    }),
    "settings.previewRestore": guarded(async ({ names }) => {
      const backups = await chosenBackups(names);
      const changes = backups.flatMap(({ area, value }) => restoreChanges(area, settings.get(area), value));
      changes.push({ kind: "kept", title: "Animations, pictures, sounds and fonts", detail: "Files are never removed by a restore" });
      return { changes: changes.slice(0, 500), restart: restartFor(backups.map((b) => b.area)) };
    }),
    "settings.restoreBackup": guarded(async ({ names }) => {
      await chosenBackups(names);
      const done = await settings.restoreBackups(names);
      return { restored: done.restored.map(settingsAreaLabel), restart: restartFor(done.restored), undo: done.backups };
    }),
    "settings.backupNow": guarded(async () => ({ made: (await settings.backupNow()).length })),
    "settings.exportPlan": guarded(async ({ parts, files, profile }) => {
      const chosen = EXPORT_PARTS.filter((p) => parts.includes(p));
      const areas = areasFor(chosen);
      const animations = ownAnimationIds(chosen);
      const setUp = setUpFor(profile);
      const listed = files ? await filesFor(areas, animations, setUp) : [];
      return {
        parts: EXPORT_PARTS.map((part) => ({
          part,
          label: EXPORT_PART_LABELS[part],
          summary: exportPartAreas(part, settings.areaNames())
            .flatMap((a) => settingsSummary(a, valueOf(a, setUp)))
            .concat(
              part === "overlays" && ownAnimationIds(["overlays"]).length > 0 ? [counted(ownAnimationIds(["overlays"]).length, "animation", "animations")] : [],
            )
            .slice(0, 10),
        })),
        animations: animations.length,
        files: listed.length,
        filesBytes: listed.reduce((sum, f) => sum + f.bytes, 0),
      };
    }),
    "settings.exportProfile": guarded(async ({ path: file, parts, files, profile }) => ({
      path: await exportTo(file, parts ? EXPORT_PARTS.filter((p) => parts.includes(p)) : [...EXPORT_PARTS], files ?? false, profile),
    })),
    "settings.inspectProfile": guarded(async ({ path: file }) => {
      const found = await inspect(file);
      const aboutViewers = (area: string): boolean => EXPORT_PART_AREAS.viewers.includes(area);
      // With profiles, the parts of a set-up make the new profile, and the shared ones have a tick of their own.
      const setUp = (area: string): boolean => !deps.profiles || isProfileArea(area);
      return {
        exportedAt: found.exportedAt.slice(0, 64),
        areas: found.areas.filter((a) => !aboutViewers(a) && setUp(a)).map(settingsAreaLabel),
        viewers: found.areas.filter(aboutViewers).map(settingsAreaLabel),
        shared: found.areas.filter((a) => !aboutViewers(a) && !setUp(a)).map(settingsAreaLabel),
        profileName: deps.profiles ? deps.profiles.freeName(profileNameFromFile(path.basename(file))) : "",
        unknown: found.unknown.length,
        roles: found.roles.map((r) => r.name),
        does: found.steps.does,
        doesMore: found.steps.more,
        waiting: found.steps.waiting,
        animations: found.animations,
        files: found.files,
        filesBytes: found.filesBytes,
      };
    }),
    "settings.importProfile": guarded(async ({ path: file, viewers, shared }) => {
      // Without the shared tick, only the viewers' parts (when ticked) of the shared settings come in.
      const known = settings.areaNames();
      const leaveOut = deps.profiles
        ? known.filter((a) => !isProfileArea(a) && (EXPORT_PART_AREAS.viewers.includes(a) ? !viewers : !shared))
        : viewers
          ? []
          : EXPORT_PART_AREAS.viewers;
      const asProfile = deps.profiles ? deps.profiles.freeName(profileNameFromFile(path.basename(file))) : null;
      const { done, profile, animations, files, filesRefused, before } = await importFrom(file, leaveOut, asProfile);
      const changed = done.imported.filter((a) => !isProfileArea(a) && !same(before[a], settings.get(a)));
      return {
        imported: done.imported.map(settingsAreaLabel),
        skipped: done.skipped.length,
        restart: restartFor(changed),
        animations,
        files,
        filesRefused,
        profile,
      };
    }),
  };
}
