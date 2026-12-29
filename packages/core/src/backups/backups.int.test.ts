/**
 * Scheduled backups and whole restores on a real disk (decision 67): real settings, the engine's real file, lock,
 * keep-N and schedule modules, and the restore put in place the way the next start does it.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ADDRESS_KEY_LEFT_OUT,
  BACKUP_AFTER_STREAM_MS,
  BACKUP_CATCH_UP_MS,
  BACKUP_EXTENSION,
  PROFILES_DEFAULTS,
  type BackupsState,
} from "@showsteward/protocol";
import { overlayArea, updatesArea, windowsArea } from "../app/index.js";

import { assetsArea } from "../assets/index.js";
import { assistantsArea } from "../assistants/index.js";
import { createDiagnostics, type Diagnostics } from "../diagnostics/index.js";
import { homeAssistantArea, type HomeAssistantSettings } from "../home-assistant/index.js";
import { PRETEND_HA_CERTS } from "../home-assistant/testing.js";
import { rulesArea } from "../engine/index.js";
import { hueArea, type HueSettings } from "../hue/index.js";
import { modViewArea } from "../modview/index.js";
import { musicLibraryArea } from "../music-library/index.js";
import { DEFAULT_OVERLAY_SETTINGS, overlayLayoutArea, type SavedOverlay } from "../overlay/index.js";
import { networkAtRest, pretendTime, realTime, until } from "../ports/testing.js";
import { profilesArea } from "../profiles/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createSettings, type AreaDefinition, type Settings } from "../settings/index.js";
import { setupArea } from "../setup/index.js";
import { showsArea } from "../shows/index.js";
import { BACKUP_PASSWORD_SECRET, backupScheduleArea } from "./area.js";
import { openBackup, writeBackupFile, type OpenedBackup } from "./engine.js";
import { applyPendingRestore, lookForFolders, RESTORE_KEPT_DIR, RESTORE_PENDING_DIR, stageRestore, type ApplyResult } from "./restore.js";
import { applyRestoreAtStart, createBackups, type Backups, type OnAir } from "./service.js";

const PASSWORD = "correct horse battery staple";
const windowPlace = (x: number) => ({
  monitor: { id: 1, label: "DELL", x: 0, y: 0, width: 1920, height: 1080, scale: 1 },
  ...{ x, y: 6, width: 900, height: 700, maximized: true, fullScreen: false, offEdge: false },
});
const ALL: readonly AreaDefinition<unknown>[] = [updatesArea, overlayArea, windowsArea, setupArea, modViewArea, assistantsArea, assetsArea, backupScheduleArea];

let dir: string;
let data: string;
let folder: string;
let diagnostics: Diagnostics;
/** 23:14 by this PC's own clock, which is what a daily time and the words for a date go by. */
const EVENING = new Date(2026, 11, 22, 23, 14).getTime();
const clock = { ms: EVENING, now: () => new Date(clock.ms) };
let onAir: OnAir = null;
let timers: { run: () => void; ms: number; live: boolean }[] = [];
const schedule = (run: () => void, ms: number): (() => void) => {
  const timer = { run, ms, live: true };
  timers.push(timer);
  return () => void (timer.live = false);
};
/** Waits until a timer of this length is set. */
const armed = (ms: number): Promise<void> => until(() => timers.some((t) => t.live && t.ms === ms));
/** Waits until the folder holds this many backups, then for the run to end. */
async function backupsMade(copy: Copy, n: number): Promise<void> {
  await until(async () => (await backupsIn(folder)).length >= n);
  await settled(copy);
  expect(await backupsIn(folder)).toHaveLength(n);
}
/** Runs the waiting timers of this length. */
function fire(ms: number): number {
  const due = timers.filter((t) => t.live && t.ms === ms);
  for (const t of due) {
    t.live = false;
    t.run();
  }
  return due.length;
}

interface Copy {
  settings: Settings;
  backups: Backups;
  secrets: ReturnType<typeof createMemorySecretStore>;
  notes: { text: string; tone: string | null }[];
  toasts: { title: string; text: string }[];
  restarts: string[];
  states: BackupsState[];
}

const cleanUp: (() => void)[] = [];
const copies: Copy[] = [];
async function startCopy(
  o: {
    areas?: readonly AreaDefinition<unknown>[];
    applied?: ApplyResult | null;
    secrets?: Copy["secrets"];
    freeBytes?: (folder: string) => Promise<number | null>;
  } = {},
): Promise<Copy> {
  const settings = createSettings({ root: path.join(data, "settings"), clock, logger: diagnostics.logger, areas: o.areas ?? ALL });
  await settings.open();
  const copy: Copy = { settings, secrets: o.secrets ?? createMemorySecretStore(), notes: [], toasts: [], restarts: [], states: [] } as unknown as Copy;
  copy.backups = createBackups({
    dataRoot: data,
    settings,
    areas: o.areas ?? ALL,
    secrets: copy.secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    clock,
    schedule,
    logger: diagnostics.logger,
    appVersion: "2.0.0",
    channel: () => "comedymonkey",
    onAir: () => onAir,
    signIns: () => ["twitch", "plex"],
    publishState: (state) => copy.states.push(state),
    publishAfterRestore: () => undefined,
    publishRestart: (reason) => copy.restarts.push(reason),
    note: (line) => copy.notes.push(line),
    toast: (title, text) => copy.toasts.push({ title, text }),
    places: { env: {}, home: path.join(dir, "home"), systemDrives: false },
    livePaceMs: 1,
    ...(o.freeBytes ? { freeBytes: o.freeBytes } : {}),
  });
  await copy.backups.afterOpen(o.applied ?? null);
  copies.push(copy);
  return copy;
}
async function stopCopy(copy: Copy): Promise<void> {
  await copy.backups.stop();
  await copy.settings.flush();
  copies.splice(copies.indexOf(copy), 1);
}
/** A run answers when it starts: wait for it to end. */
const settled = (copy: Copy): Promise<void> => until(() => !copy.backups.running());
async function backupsIn(where: string): Promise<string[]> {
  return (await readdir(where).catch(() => [] as string[])).filter((n) => n.endsWith(BACKUP_EXTENSION)).sort();
}
async function schedOn(copy: Copy, change: Parameters<Backups["setSchedule"]>[0] = {}): Promise<void> {
  await copy.backups.setFolder(folder);
  await copy.backups.setSchedule({ on: true, ...change });
}
async function opened(file: string, password: string | null = null): Promise<OpenedBackup> {
  const o = await openBackup(file, { password, tempDir: path.join(dir, "open-temp") });
  if ("problem" in o) throw new Error(o.message);
  return o;
}

/** A real picture of 10 by 10, with just enough in it for the media library to read (as assets/fixtures.ts makes them). */
function png(seed = 0): Buffer {
  const u32 = (n: number): Buffer => Buffer.from([0, 0, 0, n]);
  const chunk = (type: string, body = Buffer.alloc(0)): Buffer => Buffer.concat([u32(body.length), Buffer.from(type, "latin1"), body, Buffer.alloc(4)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.concat([u32(10), u32(10), Buffer.from([8, 6, 0, 0, 0])])),
    chunk("IDAT", Buffer.from([seed])),
    chunk("IEND"),
  ]);
}

/** A media file of the streamer's own, named by its content as the media library names it. */
async function ownFile(settings: Settings, text: string): Promise<string> {
  // A small real picture, another for each text.
  const bytes = png(createHash("sha256").update(text).digest()[0]);
  const id = `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.png`;
  await mkdir(path.join(data, "media", "assets"), { recursive: true });
  await writeFile(path.join(data, "media", "assets", id), bytes);
  const item = {
    id,
    name: text,
    kind: "image" as const,
    format: "png" as const,
    bytes: bytes.length,
    width: 10,
    height: 10,
    durationMs: null,
    alpha: false,
    streamSafety: "do-not-stream" as const,
    addedAt: clock.ms,
  };
  await settings.update(assetsArea, (index) => ({ items: [...index.items.filter((i) => i.id !== id), item] }));
  return id;
}
async function ownAnimation(name: string, text = '{"id":"x"}', folder = "animations"): Promise<void> {
  await mkdir(path.join(data, folder), { recursive: true });
  await writeFile(path.join(data, folder, name), text);
}

/** Stops the copy, puts the staged restore in place as the next start does, and starts a new copy on it. */
async function restart(copy: Copy, areas: readonly AreaDefinition<unknown>[] = ALL): Promise<{ copy: Copy; applied: ApplyResult | null }> {
  await stopCopy(copy);
  const applied = await applyRestoreAtStart({ dataRoot: data, areas, logger: diagnostics.logger, clock });
  return { copy: await startCopy({ areas, applied, secrets: copy.secrets }), applied };
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-backups-"));
  data = path.join(dir, "data");
  folder = path.join(dir, "ShowSteward backups");
  await mkdir(folder, { recursive: true });
  await mkdir(data, { recursive: true });
  clock.ms = EVENING;
  onAir = null;
  timers = [];
  diagnostics = createDiagnostics({ logDir: path.join(data, "logs"), clock, app: { version: "2.0.0" }, systemInfo: () => ({ platform: "test" }) });
});
afterEach(async () => {
  realTime();
  for (const undo of cleanUp.splice(0)) undo();
  for (const copy of [...copies]) await stopCopy(copy);
  await diagnostics.close();
  await rm(dir, { recursive: true, force: true });
});

describe("what a backup holds", () => {
  it("holds every area but NEVER_IN_BACKUP, the media library's own files and own animations, and never the password", async () => {
    const copy = await startCopy();
    await copy.settings.set(updatesArea, { channel: "beta", checkAutomatically: false });
    await copy.settings.set(windowsArea, { places: { dashboard: windowPlace(1) }, compactMode: false, openExtras: [] });
    const id = await ownFile(copy.settings, "picture one");
    await ownAnimation("mine-1.json");
    await schedOn(copy);
    await copy.backups.setPassword(PASSWORD);
    expect(await copy.secrets.get(BACKUP_PASSWORD_SECRET)).toBe(PASSWORD);
    expect(copy.backups.state().schedule).toMatchObject({ locked: true, passwordStored: true });

    expect(await copy.backups.runNow()).toEqual({ started: true, message: null });
    await settled(copy);
    const [name] = await backupsIn(folder);
    expect(name).toMatch(/^ShowSteward backup comedymonkey \d{4}-\d{2}-\d{2} \d{2}-\d{2}\.showsteward-backup$/);
    expect(copy.backups.state().last).toMatchObject({ ok: true, name, locked: true });
    expect(copy.notes.at(-1)?.text).toMatch(/^Backup saved to .*ShowSteward backups \(.+, locked\)$/);

    // A restore always asks for the password, on this PC too.
    expect(await openBackup(path.join(folder, name!), { password: null, tempDir: path.join(dir, "t") })).toMatchObject({ problem: "needs-password" });
    const file = await opened(path.join(folder, name!), PASSWORD);
    const entries = file.entries.map((e) => e.name);
    expect(entries).toEqual(expect.arrayContaining(["settings/updates.json", "settings/assets.json", `files/${id}`, "animations/mine-1.json", "files.json"]));
    for (const never of ["windows", "setup", "mod-view", "backup-schedule"]) expect(entries).not.toContain(`settings/${never}.json`);
    expect(JSON.parse(await file.readText("settings/updates.json"))).toEqual({ schemaVersion: 1, data: { channel: "beta", checkAutomatically: false } });
    expect(JSON.parse(await file.readText("files.json"))).toEqual([{ id, name: "picture one", streamSafety: "do-not-stream", bytes: 58 }]);
    await file.close();

    // The password is nowhere but the secure store: not in the file, the settings or the log.
    await copy.settings.flush();
    await diagnostics.close();
    const raw = await readFile(path.join(folder, name!));
    expect(raw.includes(Buffer.from(PASSWORD))).toBe(false);
    for (const where of [path.join(data, "settings"), path.join(data, "settings", "backups"), path.join(data, "logs")]) {
      for (const one of await readdir(where).catch(() => [] as string[])) {
        const text = await readFile(path.join(where, one)).catch(() => Buffer.alloc(0));
        expect(text.includes(Buffer.from(PASSWORD)), `${where}/${one}`).toBe(false);
      }
    }
    diagnostics = createDiagnostics({ logDir: path.join(data, "logs"), clock, app: { version: "2.0.0" }, systemInfo: () => ({ platform: "test" }) });
  });

  it("takes the music library's index as a snapshot, and puts it in place before the library opens", async () => {
    const copy = await startCopy();
    await mkdir(path.join(data, "music"), { recursive: true });
    const db = new DatabaseSync(path.join(data, "music", "library.db"));
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE favourites (id TEXT); INSERT INTO favourites VALUES ('first');");
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    db.exec("INSERT INTO favourites VALUES ('after');");
    db.close();
    await writeFile(path.join(data, "music", "library.db-shm"), "left over");

    const [name] = await backupsIn(folder);
    const chosen = await copy.backups.inspect(name!);
    expect(chosen).toMatchObject({ locked: false, needsPassword: false, problem: null });
    await copy.backups.restore(chosen.token, false);
    await restart(copy);
    const back = new DatabaseSync(path.join(data, "music", "library.db"));
    expect(
      back
        .prepare("SELECT id FROM favourites")
        .all()
        .map((r) => (r as { id: string }).id),
    ).toEqual(["first"]);
    back.close();
    expect(existsSync(path.join(data, "music", "library.db-shm"))).toBe(false);
  });
});

describe("the keys in web requests", () => {
  it("are left out of a backup in every place that has one, are said by name after a restore, and come back with Undo", async () => {
    const TOKEN = "Zq3xK9vLp2RtY7wQ1mN8bC4dF6gH0jS5";
    const url = `https://discord.com/api/webhooks/123456789012345678/${TOKEN}`;
    const areas = [...ALL, rulesArea, showsArea, profilesArea];
    const step = { type: "action", action: "web.request", params: { url, method: "POST", headers: [], body: "{}" } };
    const program = { type: "action", action: "program.run", params: { program: "C:\\Tools\\lights.exe", args: "", startIn: null } };
    const rules = (name: string) =>
      rulesArea.parse({
        rules: [{ id: "r-1", name, triggers: [{ event: "twitch.follow" }], actions: { type: "sequence", steps: [step, program], stopOnError: false } }],
      });
    let copy = await startCopy({ areas });
    await copy.settings.set(rulesArea, rules("Tell Discord"));
    await copy.settings.set(profilesArea, {
      ...PROFILES_DEFAULTS,
      profiles: [...PROFILES_DEFAULTS.profiles, { id: "p-1", name: "Charity", createdAt: 1 }],
      stored: { "p-1": { rules: { schemaVersion: rulesArea.version, data: rules("Tell the charity") } } },
    });
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = await backupsIn(folder);
    const file = await opened(path.join(folder, name!));
    for (const entry of file.entries.filter((e) => e.name.startsWith("settings/"))) expect(await file.readText(entry.name), entry.name).not.toContain(TOKEN);
    expect(await file.readText("settings/rules.json")).toContain(ADDRESS_KEY_LEFT_OUT);
    expect(await file.readText("settings/profiles.json")).toContain(ADDRESS_KEY_LEFT_OUT);
    await file.close();

    const chosen = await copy.backups.inspectPath(path.join(folder, name!));
    await copy.backups.restore(chosen.token, false);
    const plan = JSON.parse(await readFile(path.join(data, RESTORE_PENDING_DIR, "plan.json"), "utf8")) as { look: string[] };
    expect(plan.look).toContain('Type the key in the web request again in "Tell Discord". A backup never holds it.');
    expect(plan.look).toContain('Type the key in the web request again in "Tell the charity" in the profile "Charity". A backup never holds it.');
    copy = (await restart(copy, areas)).copy;
    expect(JSON.stringify(copy.settings.get(rulesArea))).not.toContain(TOKEN);
    // Decision 67, in a profile not in use too: a web request does nothing until it is looked at, and a program has to be chosen again.
    const stepsOf = (saved: ReturnType<typeof rules>) =>
      (saved.rules[0]!.actions as { steps: { params: Record<string, unknown> }[] }).steps.map((s) => s.params);
    const inProfile = rulesArea.parse(copy.settings.get(profilesArea).stored["p-1"]!.rules!.data);
    for (const saved of [copy.settings.get(rulesArea), inProfile])
      expect(stepsOf(saved)).toMatchObject([{ needsLook: true }, { program: null, startIn: null }]);

    // The copy kept on this PC for Undo is whole, and taken though all of this was set up since ShowSteward first started.
    await copy.backups.undoRestore();
    copy = (await restart(copy, areas)).copy;
    expect(copy.settings.get(rulesArea)).toEqual(rules("Tell Discord"));
    expect(JSON.stringify(copy.settings.get(profilesArea))).toContain(TOKEN);
  });
});

describe("a restore", () => {
  it("replaces everything, leaves NEVER_IN_BACKUP alone, and Undo puts it all back", async () => {
    // The backup comes from a copy that has no overlay settings of its own (an older ShowSteward).
    const older = ALL.filter((a) => a !== overlayArea);
    let copy = await startCopy({ areas: older });
    await copy.settings.set(updatesArea, { channel: "beta", checkAutomatically: false });
    await copy.settings.set(assistantsArea, { enabled: true, port: 0, assistants: [] });
    const kept = await ownFile(copy.settings, "in the backup");
    await ownAnimation("in-backup.json", '{"n":1}');
    await ownAnimation("in-backup.draft.json", '{"html":"half a ta"}', "animation-history");
    // One ShowSteward could make nothing of is put aside, and comes along as it is.
    await ownAnimation("broken.json.unreadable", "{ half of it");
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = await backupsIn(folder);
    await stopCopy(copy);

    // What is here now: other settings, an animation and a file the backup doesn't have, and this PC's windows.
    copy = await startCopy();
    await copy.settings.set(updatesArea, { channel: "stable", checkAutomatically: true });
    await copy.settings.set(overlayArea, { port: 5000 });
    const windows = { places: { dashboard: windowPlace(5) }, compactMode: true, openExtras: ["window01"] };
    await copy.settings.set(windowsArea, windows);
    const added = await ownFile(copy.settings, "added since");
    await ownAnimation("since.json", '{"n":2}');
    await ownAnimation("since.json", '{"versions":[]}', "animation-history");
    for (const name of ["in-backup.json", "broken.json.unreadable"]) await rm(path.join(data, "animations", name));

    const chosen = await copy.backups.inspect(name!);
    const preview = await copy.backups.preview(chosen.token);
    expect(preview).toMatchObject({
      channel: "comedymonkey",
      version: "2.0.0",
      replacesHere: true,
      files: 1,
      animations: 1,
      signIns: ["twitch", "plex"],
      waitsForStream: false,
    });
    const result = await copy.backups.restore(chosen.token, false);
    expect(result.state).toBe("restarting");
    expect(result.before).toMatch(/\.showsteward-backup$/);
    expect(copy.restarts).toEqual(["restore"]);
    expect(existsSync(path.join(data, "backups", "whole", result.before!))).toBe(true);
    // Each part replaced has its own pre-restore Automatic backup too.
    expect((await readdir(path.join(data, "settings", "backups"))).some((n) => n.includes("pre-restore"))).toBe(true);
    // Nothing has changed yet.
    expect(copy.settings.get(updatesArea).channel).toBe("stable");

    const after = await restart(copy);
    copy = after.copy;
    expect(after.applied).toMatchObject({ ok: true });
    expect(copy.settings.get(updatesArea)).toEqual({ channel: "beta", checkAutomatically: false });
    // Not in the backup: back to its defaults.
    expect(copy.settings.get(overlayArea)).toEqual(overlayArea.defaults);
    expect(copy.settings.status(overlayArea).state).toBe("defaults");
    // This PC stays as it is.
    expect(copy.settings.get(windowsArea)).toEqual(windows);
    // Assistants come back switched off.
    expect(copy.settings.get(assistantsArea).enabled).toBe(false);
    // Own animations are the backup's, and only the backup's, with what their editor kept.
    expect((await readdir(path.join(data, "animations"))).sort()).toEqual(["broken.json.unreadable", "in-backup.json"]);
    expect(await readdir(path.join(data, "animation-history"))).toEqual(["in-backup.draft.json"]);
    // The media library's index is the backup's; a file added since stays on disk for Undo.
    expect(copy.settings.get(assetsArea).items.map((i) => i.id)).toEqual([kept]);
    expect(existsSync(path.join(data, "media", "assets", kept))).toBe(true);
    expect(existsSync(path.join(data, "media", "assets", added))).toBe(true);
    expect(existsSync(path.join(data, RESTORE_PENDING_DIR))).toBe(false);
    expect(copy.notes.at(-1)?.text).toMatch(/^Restored the backup from 22 December 2026, \d\d:\d\d$/);
    expect(copy.backups.afterRestore().restore).toMatchObject({
      channel: "comedymonkey",
      signIns: ["twitch", "plex"],
      undoable: true,
      undo: false,
      fromSetup: false,
    });
    // X-22 ticks a service the backup used once it is signed in again, one left for later too; never OBS (it has its own
    // step) or a service the backup didn't use.
    await copy.backups.markAfterRestore("plex", "later");
    await copy.backups.signedIn(["plex", "obs", "discord"]);
    expect(copy.backups.afterRestore().restore).toMatchObject({ done: ["plex"], later: [] });
    await copy.backups.signedIn(["twitch", "plex"]);
    expect(copy.backups.afterRestore().restore).toMatchObject({ done: ["plex", "twitch"], later: [] });
    // The schedule here was set, so it stays as it was.
    expect(copy.settings.get(backupScheduleArea)).toMatchObject({ on: true, folder });
    // Closed, X-22 goes, and Undo is still offered (X-21), as what that restore was.
    const closed = await copy.backups.closeAfterRestore();
    expect(closed.restore).toBeNull();
    expect(closed.canUndo).toMatchObject({ channel: "comedymonkey" });

    // Undo: everything as it was before the restore.
    expect(await copy.backups.undoRestore()).toMatchObject({ state: "restarting" });
    expect(copy.restarts).toEqual(["undo"]);
    const undone = await restart(copy);
    copy = undone.copy;
    expect(undone.applied).toMatchObject({ ok: true, plan: { undo: true } });
    expect(copy.settings.get(updatesArea)).toEqual({ channel: "stable", checkAutomatically: true });
    expect(copy.settings.get(overlayArea)).toEqual({ port: 5000 });
    expect(copy.settings.get(windowsArea)).toEqual(windows);
    expect(
      copy.settings
        .get(assetsArea)
        .items.map((i) => i.id)
        .sort(),
    ).toEqual([added, kept].sort());
    expect((await readdir(path.join(data, "animations"))).sort()).toEqual(["since.json"]);
    expect(copy.notes.at(-1)?.text).toBe("Put back everything as it was before the restore");
    // An undo is not undone from General: X-22 says it was put back, and nothing is offered.
    expect(copy.backups.afterRestore()).toMatchObject({ restore: { undo: true }, canUndo: null });
  });

  it("says it replaces what was set up in ShowSteward's first run, and not what a new copy comes with (RESTORE-FIRST-RUN)", async () => {
    const other = await startCopy();
    await schedOn(other);
    await other.backups.runNow();
    await settled(other);
    const [name] = await backupsIn(folder);
    await stopCopy(other);
    await rm(data, { recursive: true, force: true });

    const copy = await startCopy();
    // What a new copy adds itself, before its last parts start.
    await copy.settings.set(overlayArea, { port: 5000 });
    cleanUp.push(copy.backups.start());
    await copy.backups.setFolder(folder);
    const here = async (): Promise<boolean> => (await copy.backups.preview((await copy.backups.inspect(name!)).token)).replacesHere;
    expect(await here()).toBe(false);
    const was = copy.settings.get(updatesArea);
    await copy.settings.set(updatesArea, { ...was, checkAutomatically: !was.checkAutomatically });
    expect(await here()).toBe(true);
    await copy.settings.set(updatesArea, was);
    expect(await here()).toBe(false);
    await ownAnimation("mine.json");
    expect(await here()).toBe(true);
  });

  it("brings back every layout group and game with the one in use, says how many there are, and Undo puts back the ones here", async () => {
    const areas = [...ALL, overlayLayoutArea];
    let copy = await startCopy({ areas });
    // The picture and the animation are only in Racing, which isn't in use.
    const picture = await ownFile(copy.settings, "racing logo");
    await ownAnimation("racing.json");
    const { layouts, defaultLayout, scenes, ...rest } = DEFAULT_OVERLAY_SETTINGS;
    const group = (id: string, name: string, number: number, widgets = layouts[0]!.widgets) => ({
      id,
      name,
      layouts: [{ id: `${id}-main`, name: "Main", widgets, number }],
      defaultLayout: `${id}-main`,
      scenes: [],
    });
    const logo = { id: "w-logo", type: "image", x: 0, y: 0, width: 100, height: 100, layer: 5, visible: true, props: { asset: picture } };
    const { id, name, ...minecraft } = group("g-minecraft", "Minecraft", 2);
    const saved: SavedOverlay = {
      ...rest,
      ...minecraft,
      group: { id, name },
      groups: [{ id: "default", name: "Default", layouts, defaultLayout, scenes }, group("g-racing", "Racing", 3, [...layouts[0]!.widgets, logo])],
      games: [{ id: "game-1", name: "Minecraft", group: id, theme: "neon" }],
      game: "game-1",
      themeWithoutGame: "marquee",
      nextNumber: 4,
    };
    await copy.settings.set(overlayLayoutArea, saved);
    const backedUp = copy.settings.get(overlayLayoutArea);
    expect(backedUp).toMatchObject({ group: { id }, groups: [{ id: "default" }, { id: "g-racing" }], game: "game-1" });
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [file] = await backupsIn(folder);

    // Here now: one group, and no game.
    const { game: _game, group: _group, themeWithoutGame: _theme, games: _games, ...fewer } = backedUp;
    await copy.settings.set(overlayLayoutArea, { ...fewer, layouts, defaultLayout, scenes, groups: [backedUp.groups![1]!] });
    const here = copy.settings.get(overlayLayoutArea);
    const chosen = await copy.backups.inspect(file!);
    const { comesBack, files, animations } = await copy.backups.preview(chosen.token);
    const at = comesBack.findIndex((c) => c.count !== null);
    expect(comesBack.slice(at, at + 2)).toEqual([
      { label: "layout groups", count: 2 },
      { label: "game", count: 1 },
    ]);
    expect([files, animations]).toEqual([1, 1]);
    await copy.backups.restore(chosen.token, false);
    copy = (await restart(copy, areas)).copy;
    expect(copy.settings.get(overlayLayoutArea)).toEqual(backedUp);

    await copy.backups.undoRestore();
    copy = (await restart(copy, areas)).copy;
    expect(copy.settings.get(overlayLayoutArea)).toEqual(here);
  });

  it("never takes this PC's areas from a backup, whatever the file holds", async () => {
    const copy = await startCopy();
    const windows = { places: { studio: windowPlace(1) }, compactMode: false, openExtras: [] };
    await copy.settings.set(windowsArea, windows);
    const made = await writeBackupFile({
      folder,
      name: "From elsewhere.showsteward-backup",
      password: null,
      signal: new AbortController().signal,
      source: {
        manifest: { installId: "another", appVersion: "2.0.0", madeAt: new Date(clock.ms).toISOString(), channel: "someone", counts: {} },
        texts: [
          { entry: "settings/windows.json", text: JSON.stringify({ schemaVersion: 2, data: { ...windows, compactMode: true } }) },
          { entry: "settings/backup-schedule.json", text: JSON.stringify({ schemaVersion: 1, data: { on: true, folder: "C:\\Elsewhere" } }) },
          { entry: "settings/updates.json", text: JSON.stringify({ schemaVersion: 1, data: { channel: "beta", checkAutomatically: true } }) },
        ],
        files: [],
      },
    });
    const chosen = await copy.backups.inspectPath(made.path);
    const preview = await copy.backups.preview(chosen.token);
    expect(preview.otherPc).toBe(true);
    expect(preview.otherChannel).toBe("comedymonkey");
    await copy.backups.restore(chosen.token, true);
    const { copy: next } = await restart(copy);
    expect(next.settings.get(windowsArea)).toEqual(windows);
    expect(next.settings.get(updatesArea).channel).toBe("beta");
    // From setup: setup is finished, and the empty schedule gets the folder the file came from, switched off.
    expect(next.settings.get(setupArea).status).toBe("finished");
    expect(next.settings.get(backupScheduleArea)).toMatchObject({ on: false, folder });
    expect(next.backups.afterRestore().restore).toMatchObject({ otherPc: true, fromSetup: true });
    expect(next.notes.at(-1)?.text).toMatch(/\(made on another PC\)$/);
  });

  it("never brings in a certificate this PC doesn't trust, leaves the trusted one out of a backup, and Undo puts it back", async () => {
    const areas = [...ALL, homeAssistantArea, hueArea];
    const pinOf = (c: { cert: string; fingerprint: string }) => ({ pem: c.cert, fingerprint: c.fingerprint });
    const [mine, theirs] = [pinOf(PRETEND_HA_CERTS.home), pinOf(PRETEND_HA_CERTS.renewed)];
    const home = (address: string, certificate: typeof mine | null): HomeAssistantSettings => ({
      address,
      name: "Home",
      version: "2026.12.1",
      auth: { kind: "signed-in", user: "Sam", madeAt: 1 },
      certificate,
    });
    const hue = (address: string, pin: typeof mine): HueSettings => ({
      ...hueArea.defaults,
      bridge: { id: "001788fffe000001", name: "Hue Bridge", address, pairedAt: 1, certPem: pin.pem, fingerprint: pin.fingerprint },
    });
    const HERE = "https://homeassistant.local:8123";
    /** An edited backup: its own certificate at this address, and a Hue bridge of its own. */
    const edited = (name: string, address: string) =>
      writeBackupFile({
        folder,
        name: `${name}.showsteward-backup`,
        password: null,
        signal: new AbortController().signal,
        source: {
          manifest: { installId: "another", appVersion: "2.0.0", madeAt: new Date(clock.ms).toISOString(), channel: "", counts: {} },
          texts: [
            { entry: "settings/home-assistant.json", text: JSON.stringify({ schemaVersion: 1, data: home(address, theirs) }) },
            { entry: "settings/hue.json", text: JSON.stringify({ schemaVersion: 1, data: hue("192.168.1.66", theirs) }) },
          ],
          files: [],
        },
      });
    const restored = async (copy: Copy, file: string): Promise<Copy> => {
      const chosen = await copy.backups.inspectPath(file);
      await copy.backups.restore(chosen.token, false);
      return (await restart(copy, areas)).copy;
    };

    // A new PC, which trusts nothing yet: the address comes back, its certificate has to be shown and trusted.
    let copy = await restored(await startCopy({ areas }), (await edited("New PC", HERE)).path);
    expect(copy.settings.get(homeAssistantArea)).toEqual(home(HERE, null));
    // Its Hue bridge is marked as having come with a backup, so a key left on this PC isn't taken as its own (H9).
    expect(copy.settings.get(hueArea).bridge).toMatchObject({ fingerprint: theirs.fingerprint, fromBackup: true });

    // This PC trusts a certificate: a backup made here leaves it out.
    await copy.settings.set(homeAssistantArea, home(HERE, mine));
    await copy.settings.set(hueArea, hue("192.168.1.40", mine));
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = (await backupsIn(folder)).filter((n) => n.startsWith("ShowSteward backup"));
    const file = await opened(path.join(folder, name!));
    expect(JSON.parse(await file.readText("settings/home-assistant.json"))).toEqual({ schemaVersion: 1, data: home(HERE, null) });
    await file.close();

    // An edited one for the same address: this PC's own certificate stays, and its Hue key stays with its own bridge.
    copy = await restored(copy, (await edited("Same address", HERE)).path);
    expect(copy.settings.get(homeAssistantArea)).toEqual(home(HERE, mine));
    expect(copy.settings.get(hueArea)).toEqual(hue("192.168.1.40", mine));

    // One for another address: nothing is trusted there. Undo puts back what this PC trusted.
    copy = await restored(copy, (await edited("Another address", "https://192.168.1.66:8123")).path);
    expect(copy.settings.get(homeAssistantArea)).toEqual(home("https://192.168.1.66:8123", null));
    await copy.backups.undoRestore();
    copy = (await restart(copy, areas)).copy;
    expect(copy.settings.get(homeAssistantArea)).toEqual(home(HERE, mine));
  });

  it("refuses a file from a newer ShowSteward and a damaged one, and changes nothing", async () => {
    const copy = await startCopy();
    await copy.settings.set(updatesArea, { channel: "beta", checkAutomatically: true });
    const write = (name: string, text: string) =>
      writeBackupFile({
        folder,
        name,
        password: null,
        signal: new AbortController().signal,
        source: {
          manifest: { installId: "x", appVersion: "2.3.0", madeAt: new Date(clock.ms).toISOString(), channel: "", counts: {} },
          texts: [{ entry: "settings/updates.json", text }],
          files: [],
        },
      });
    const newer = await write("Newer.showsteward-backup", JSON.stringify({ schemaVersion: 99, data: {} }));
    let chosen = await copy.backups.inspectPath(newer.path);
    expect(chosen.problem).toBeNull();
    await expect(copy.backups.restore(chosen.token, false)).rejects.toThrow("Update ShowSteward first: this backup was made by 2.3.0.");
    const bad = await write("Bad.showsteward-backup", JSON.stringify({ schemaVersion: 1, data: { channel: "purple" } }));
    chosen = await copy.backups.inspectPath(bad.path);
    await expect(copy.backups.restore(chosen.token, false)).rejects.toThrow(/damaged/);
    expect(existsSync(path.join(data, RESTORE_PENDING_DIR))).toBe(false);
    expect(copy.restarts).toEqual([]);
    expect(copy.settings.get(updatesArea).channel).toBe("beta");

    // Not a backup at all.
    await writeFile(path.join(folder, "Notes.showsteward-backup"), "hello");
    expect((await copy.backups.inspectPath(path.join(folder, "Notes.showsteward-backup"))).problem).toBe("This file isn't a ShowSteward backup.");
  });

  it("puts everything back when putting it in place fails part way", async () => {
    const copy = await startCopy();
    await copy.settings.set(updatesArea, { channel: "beta", checkAutomatically: false });
    await ownAnimation("old.json", '{"n":"old"}');
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = await backupsIn(folder);
    await copy.settings.set(updatesArea, { channel: "stable", checkAutomatically: true });
    await rm(path.join(data, "animations", "old.json"));
    await ownAnimation("now.json", '{"n":"now"}');
    const chosen = await copy.backups.inspect(name!);
    await copy.backups.restore(chosen.token, false);
    await stopCopy(copy);
    const before = await readFile(path.join(data, "settings", "updates.json"), "utf8");

    const applied = await applyPendingRestore({ dataRoot: data, areas: ALL.map((a) => a.name), logger: diagnostics.logger, now: clock.now, failAtMove: 6 });
    expect(applied).toMatchObject({ ok: false, reason: "ShowSteward couldn't put the backup in place, so everything is as it was before." });
    expect(await readFile(path.join(data, "settings", "updates.json"), "utf8")).toBe(before);
    expect(await readdir(path.join(data, "animations"))).toEqual(["now.json"]);
    expect(existsSync(path.join(data, RESTORE_PENDING_DIR))).toBe(false);

    // The next start says so, and Diagnostics too.
    const next = await startCopy({ applied });
    expect(next.notes.at(-1)).toEqual({
      text: "Restore not made: ShowSteward couldn't put the backup in place, so everything is as it was before",
      tone: "err",
    });
    expect(next.backups.health()).toMatchObject({ state: "degraded" });
  });

  it("carries on from a start that was cut off part way through putting it in place", async () => {
    const copy = await startCopy();
    await copy.settings.set(updatesArea, { channel: "beta", checkAutomatically: false });
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = await backupsIn(folder);
    await copy.settings.set(updatesArea, { channel: "stable", checkAutomatically: true });
    const chosen = await copy.backups.inspect(name!);
    await copy.backups.restore(chosen.token, false);
    await stopCopy(copy);
    // The power went after the third move: the journal says what moved.
    const pending = path.join(data, RESTORE_PENDING_DIR);
    await applyPendingRestore({ dataRoot: data, areas: ALL.map((a) => a.name), logger: diagnostics.logger, now: clock.now, failAtMove: 3 }).catch(
      () => undefined,
    );
    expect(existsSync(pending)).toBe(false);
    // A cut-off one is staged again, then the journal is left as a crash would leave it.
    const again = await startCopy();
    await again.backups.restore((await again.backups.inspect(name!)).token, false);
    await stopCopy(again);
    const journal = { moves: [{ from: path.join(data, "settings", "updates.json"), to: path.join(pending, "was", "settings", "updates.json") }], done: false };
    await mkdir(path.join(pending, "was", "settings"), { recursive: true });
    await writeFile(path.join(pending, "journal.json"), JSON.stringify(journal));
    const { rename } = await import("node:fs/promises");
    await rename(journal.moves[0]!.from, journal.moves[0]!.to);
    const applied = await applyRestoreAtStart({ dataRoot: data, areas: ALL, logger: diagnostics.logger, clock });
    expect(applied).toMatchObject({ ok: true });
    const next = await startCopy({ applied });
    expect(next.settings.get(updatesArea).channel).toBe("beta");
  });

  it("keeps the streamer's own file when a rollback couldn't move it back and a start in between made a new one (REL-20)", async () => {
    const copy = await startCopy();
    await copy.settings.set(updatesArea, { channel: "beta", checkAutomatically: false });
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = await backupsIn(folder);
    await copy.backups.restore((await copy.backups.inspect(name!)).token, false);
    await stopCopy(copy);
    // The journal says it was moved aside; it never went back, and ShowSteward opened without it and saved a new one.
    const pending = path.join(data, RESTORE_PENDING_DIR);
    const own = path.join(data, "settings", "updates.json");
    const aside = path.join(pending, "was", "settings", "updates.json");
    await mkdir(path.dirname(aside), { recursive: true });
    await writeFile(aside, "the streamer's own");
    await writeFile(path.join(pending, "journal.json"), JSON.stringify({ moves: [{ from: own, to: aside }], done: false }));

    expect(await applyPendingRestore({ dataRoot: data, areas: ALL.map((a) => a.name), logger: diagnostics.logger, now: clock.now })).toMatchObject({
      ok: true,
    });
    const kept = (await readdir(data)).filter((n) => n.startsWith(RESTORE_KEPT_DIR));
    expect(kept).toHaveLength(1);
    expect(await readFile(path.join(data, kept[0]!, "settings", "updates.json"), "utf8")).toBe("the streamer's own");
  });

  it("never asks a network about a backup's music folders, and doesn't wait for a drive that doesn't answer (REL-14)", async () => {
    const asked: string[] = [];
    const exists = (folder: string): Promise<boolean> => {
      asked.push(folder);
      return folder.startsWith("Z:") ? new Promise(() => undefined) : Promise.resolve(folder === "C:\\Music");
    };
    const time = pretendTime();
    const folders = ["\\\\192.0.2.1\\x", "//nas/music", "Z:\\Old", "Z:\\Older", "C:\\Music", "C:\\Gone"];
    expect(await time.during(lookForFolders(folders, exists))).toEqual({ missing: 1, unchecked: 4 });
    expect(asked.sort()).toEqual(["C:\\Gone", "C:\\Music", "Z:\\Old"]);
  });

  it("says a restore that waited for the stream to end wasn't made when ShowSteward closes first (REL-19)", async () => {
    const copy = await startCopy();
    await schedOn(copy);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = await backupsIn(folder);
    onAir = "live";
    expect(await copy.backups.restore((await copy.backups.inspect(name!)).token, false)).toMatchObject({ state: "waiting" });
    await stopCopy(copy);
    onAir = null;
    expect(copy.notes.at(-1)?.text).toMatch(/^Restore not made: ShowSteward closed before the stream ended/);
    expect(copy.restarts).toEqual([]);
  });

  it("asks for the password of a locked backup every time, and says when it is wrong", async () => {
    const copy = await startCopy();
    await schedOn(copy);
    await copy.backups.setPassword(PASSWORD);
    await copy.backups.runNow();
    await settled(copy);
    const [name] = await backupsIn(folder);
    const chosen = await copy.backups.inspect(name!);
    expect(chosen).toMatchObject({ locked: true, needsPassword: true, problem: null });
    await expect(copy.backups.preview(chosen.token)).rejects.toThrow("Type the backup's password first.");
    expect(await copy.backups.unlock(chosen.token, "not the password")).toEqual({ ok: false, message: "That password doesn't open this backup" });
    expect(await copy.backups.unlock(chosen.token, PASSWORD)).toEqual({ ok: true, message: null });
    expect((await copy.backups.preview(chosen.token)).channel).toBe("comedymonkey");
  });
});

describe("when backups run", () => {
  it("never starts a scheduled run while live: it waits for the end, as a restore does", async () => {
    const copy = await startCopy();
    await schedOn(copy, { when: "daily", time: "23:30" });
    copy.backups.start();
    onAir = "live";
    clock.ms += 20 * 60_000;
    // The daily timer fires at its time: the run is owed, and waits.
    const daily = timers.filter((t) => t.live);
    expect(daily).toHaveLength(1);
    daily[0]!.live = false;
    daily[0]!.run();
    await until(() => copy.settings.get(backupScheduleArea).owedSince !== null);
    await networkAtRest();
    expect(copy.backups.running()).toBe(false);
    expect(await backupsIn(folder)).toEqual([]);
    expect(copy.settings.get(backupScheduleArea).owedSince).not.toBeNull();
    expect(copy.backups.state().waiting).toBe("live");

    // A restore waits too.
    const made = await writeBackupFile({
      folder: path.join(dir),
      name: "Another.showsteward-backup",
      password: null,
      signal: new AbortController().signal,
      source: { manifest: { installId: "x", appVersion: "2.0.0", madeAt: new Date(clock.ms).toISOString(), channel: "", counts: {} }, texts: [], files: [] },
    });
    const chosen = await copy.backups.inspectPath(made.path);
    expect(await copy.backups.restore(chosen.token, false)).toEqual({ state: "waiting", before: null });
    expect(copy.restarts).toEqual([]);

    // The stream ends: the restore goes ahead, and the owed run is made 2 minutes later.
    onAir = null;
    copy.backups.onAirChanged();
    await until(() => copy.restarts.length > 0);
    expect(copy.restarts).toEqual(["restore"]);
    await armed(BACKUP_AFTER_STREAM_MS);
    expect(fire(BACKUP_AFTER_STREAM_MS)).toBe(1);
    await backupsMade(copy, 1);
    expect(copy.settings.get(backupScheduleArea).owedSince).toBeNull();
  });

  it("makes one 2 minutes after each stream, not while a quick restart of the stream is live", async () => {
    const copy = await startCopy();
    await schedOn(copy);
    copy.backups.start();
    copy.backups.streamEnded();
    await until(() => copy.settings.get(backupScheduleArea).owedSince !== null);
    expect(copy.settings.get(backupScheduleArea).owedSince).not.toBeNull();
    onAir = "live";
    await armed(BACKUP_AFTER_STREAM_MS);
    expect(fire(BACKUP_AFTER_STREAM_MS)).toBe(1);
    await networkAtRest();
    expect(copy.backups.running()).toBe(false);
    onAir = null;
    copy.backups.streamEnded();
    await armed(BACKUP_AFTER_STREAM_MS);
    expect(fire(BACKUP_AFTER_STREAM_MS)).toBe(1);
    await settled(copy);
    expect(await backupsIn(folder)).toHaveLength(1);
  });

  it("makes a run owed while closed 2 minutes after the start", async () => {
    let copy = await startCopy();
    await schedOn(copy);
    copy.backups.streamEnded();
    await until(() => copy.settings.get(backupScheduleArea).owedSince !== null);
    await stopCopy(copy);
    // Closed, it makes nothing any more: the run is the next start's to make.
    await networkAtRest();
    expect(timers.filter((t) => t.live)).toEqual([]);
    copy = await startCopy();
    copy.backups.start();
    await armed(BACKUP_CATCH_UP_MS);
    expect(fire(BACKUP_CATCH_UP_MS)).toBe(1);
    await backupsMade(copy, 1);
  });

  it("makes a run cut short by quitting at the next start, and never a half file", async () => {
    let copy = await startCopy();
    await schedOn(copy);
    onAir = "live"; // slow, so the quit lands mid-run
    await copy.backups.runNow();
    expect(copy.backups.running()).toBe(true);
    onAir = null;
    await stopCopy(copy);
    expect(await backupsIn(folder)).toHaveLength(0);
    expect((await readdir(folder)).filter((n) => n.endsWith(".partial"))).toEqual([]);
    copy = await startCopy();
    expect(copy.backups.state().last?.code).not.toBe("stopped");
    copy.backups.start();
    await armed(BACKUP_CATCH_UP_MS);
    expect(fire(BACKUP_CATCH_UP_MS)).toBe(1);
    await backupsMade(copy, 1);
  });

  it("needs attention when switched on and no backup has been made for twice its gap", async () => {
    const copy = await startCopy();
    await schedOn(copy, { when: "daily" });
    expect(copy.backups.state().problem).toBeNull();
    clock.ms += 3 * 24 * 60 * 60_000;
    expect(copy.backups.state().problem).toMatchObject({ attention: true });
  });

  it("Back up now runs while live, slowly", async () => {
    const copy = await startCopy();
    await schedOn(copy);
    onAir = "live";
    await copy.backups.runNow();
    expect(copy.backups.state().running).toMatchObject({ slow: true, by: "now" });
    await settled(copy);
    expect(await backupsIn(folder)).toHaveLength(1);
  });

  it("keeps the newest N it made after a good run, and never touches anything else", async () => {
    const copy = await startCopy();
    await schedOn(copy, { keep: 2 });
    await writeFile(path.join(folder, "Holiday photos.showsteward-backup"), "not ours");
    const made: string[] = [];
    for (let i = 0; i < 3; i++) {
      await copy.backups.runNow();
      await settled(copy);
      made.push(...(await backupsIn(folder)).filter((n) => !made.includes(n) && n.startsWith("ShowSteward")));
      clock.ms += 60_000;
    }
    expect(made).toHaveLength(3);
    // The oldest of ours went; the newest two and the file that isn't ours stay.
    expect(await backupsIn(folder)).toEqual(["Holiday photos.showsteward-backup", made[1], made[2]].sort());
    expect(copy.notes.some((n) => n.text === `Older backup removed: ${made[0]} (keeping the newest 2)`)).toBe(true);

    // One a person changed is never removed, even beyond the number kept.
    await writeFile(path.join(folder, made[1]!), "changed by hand");
    await copy.backups.setSchedule({ keep: 1 });
    clock.ms += 60_000;
    await copy.backups.runNow();
    await settled(copy);
    const left = await backupsIn(folder);
    expect(left).toContain(made[1]);
    expect(left).not.toContain(made[2]);
    expect(left).toContain("Holiday photos.showsteward-backup");
  });

  it("notes a folder it can't reach, writes nowhere else, and says it needs a look after two", async () => {
    const copy = await startCopy();
    await schedOn(copy);
    await rm(folder, { recursive: true });
    expect(await copy.backups.runNow()).toEqual({ started: true, message: null });
    await settled(copy);
    const state = copy.backups.state();
    expect(state.last).toMatchObject({ ok: false, code: "folder-missing" });
    expect(state.problem).toMatchObject({ code: "folder-missing", missed: 1, attention: false });
    expect(copy.notes.at(-1)).toEqual({ text: `Backup not made: ${folder} can't be found`, tone: "warn" });
    expect(copy.toasts).toHaveLength(1);
    expect(copy.backups.health()).toMatchObject({ state: "degraded" });
    // Nothing went anywhere else.
    expect(existsSync(folder)).toBe(false);
    const everywhere = await readdir(dir, { recursive: true });
    expect(everywhere.filter((n) => String(n).endsWith(BACKUP_EXTENSION))).toEqual([]);

    // While live, the toast waits for the end of the stream.
    onAir = "live";
    await copy.backups.runNow();
    await settled(copy);
    expect(copy.toasts).toHaveLength(1);
    expect(copy.backups.state().problem).toMatchObject({ missed: 2, attention: true });
    expect(copy.backups.health().reason).toMatch(/^The last 2 weren't made: /);
    onAir = null;
    copy.backups.onAirChanged();
    expect(copy.toasts).toHaveLength(2);

    // When it works again, the warning goes.
    await mkdir(folder, { recursive: true });
    await copy.backups.runNow();
    await settled(copy);
    expect(copy.backups.state().problem).toBeNull();
    expect(copy.backups.health()).toMatchObject({ state: "ok" });
  });

  it("won't switch on without a folder, or lock without the secure store", async () => {
    const copy = await startCopy();
    await expect(copy.backups.setSchedule({ on: true })).rejects.toThrow("Choose a folder for your backups first.");
    expect(await copy.backups.runNow()).toEqual({ started: false, message: "Choose a folder for your backups first." });
    await copy.backups.setFolder(folder);
    await copy.backups.setPassword(PASSWORD);
    await copy.backups.clearPassword();
    expect(await copy.secrets.get(BACKUP_PASSWORD_SECRET)).toBeNull();
    expect(copy.backups.state().schedule).toMatchObject({ locked: false, passwordStored: false, passwordSetAt: null });
  });
});

describe("a backup somebody else made", () => {
  /** What staging makes of a backup made by hand from these parts. */
  async function staged(o: {
    texts?: { entry: string; text: string }[];
    files?: { entry: string; data: Buffer }[];
    areas?: readonly AreaDefinition<unknown>[];
  }) {
    const areas = o.areas ?? ALL;
    const copy = await startCopy({ areas });
    const files = [];
    for (const [i, f] of (o.files ?? []).entries()) {
      const at = path.join(dir, `part-${i}`);
      await writeFile(at, f.data);
      files.push({ entry: f.entry, path: at, bytes: f.data.length, compress: false });
    }
    const made = await writeBackupFile({
      folder,
      name: "Theirs.showsteward-backup",
      password: null,
      signal: new AbortController().signal,
      source: {
        manifest: { installId: "x", appVersion: "2.0.0", madeAt: new Date(clock.ms).toISOString(), channel: "", counts: {} },
        texts: o.texts ?? [],
        files,
      },
    });
    const file = await opened(made.path);
    try {
      return await stageRestore({
        dataRoot: data,
        source: file,
        areas,
        current: (area) => copy.settings.get(area),
        plan: { undo: false, fromSetup: false, before: null, madeAt: "", channel: "", otherPc: true, signIns: [], folder: null },
        madeBy: "2.0.0",
        now: clock.now,
        logger: diagnostics.logger,
      });
    } finally {
      await file.close();
    }
  }
  const named = (data: Buffer, extension: string): string => `${createHash("sha256").update(data).digest("hex").slice(0, 32)}.${extension}`;

  it("leaves out a file that isn't a picture, video, sound or font of the kind its name says, and says so", async () => {
    const good = png();
    const script = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>');
    const page = Buffer.from("<!doctype html><script>alert(1)</script>");
    const files = [named(good, "png"), named(script, "svg"), named(page, "webm"), named(good, "mp4")].map((id, i) => ({
      entry: `files/${id}`,
      data: [good, script, page, good][i]!,
    }));
    const plan = await staged({ files });
    expect(plan.files).toBe(1);
    expect(await readdir(path.join(data, RESTORE_PENDING_DIR, "files"))).toEqual([named(good, "png")]);
    expect(plan.look).toEqual(["3 of your files were left out: what is in them isn't a picture, video, sound or font ShowSteward can use."]);
  });

  it("refuses a music library with a trigger or a view in it, which would act by itself when the library is used", async () => {
    const library = async (name: string, more: string): Promise<{ entry: string; data: Buffer }[]> => {
      const at = path.join(dir, `${name}.db`);
      const db = new DatabaseSync(at);
      db.exec(`CREATE TABLE favourites (id TEXT); CREATE INDEX f ON favourites (id); ${more}`);
      db.close();
      return [{ entry: "music/library.db", data: await readFile(at) }];
    };
    for (const more of [
      "CREATE TRIGGER t AFTER INSERT ON favourites BEGIN DELETE FROM favourites; END;",
      "CREATE VIEW v AS SELECT id FROM favourites;",
      "CREATE VIRTUAL TABLE w USING fts5(id);",
    ]) {
      await expect(staged({ files: await library(`odd-${more.length}`, more) }), more).rejects.toThrow(/damaged \(the music library: it holds more/);
      expect(existsSync(path.join(data, RESTORE_PENDING_DIR))).toBe(false);
    }
    await staged({ files: await library("plain", "") });
    expect(existsSync(path.join(data, RESTORE_PENDING_DIR, "music", "library.db"))).toBe(true);
  });

  it("holds a music folder on another computer and says where it waits, without asking whether it is there", async () => {
    const source = (id: string, name: string) => ({ id, provider: "local", name, label: "unchecked", note: "" });
    const saved = { sources: [source("local/a", "\\\\192.0.2.1\\music"), source("local/b", dir)], folderLabels: [], starterMusic: true };
    const plan = await staged({
      areas: [...ALL, musicLibraryArea],
      texts: [{ entry: "settings/music-library.json", text: JSON.stringify({ schemaVersion: musicLibraryArea.version, data: saved }) }],
    });
    expect(plan.look).toEqual([
      "1 music folder is on another computer, so it waits for you. If it's yours, press Use this folder in Music, Settings, Sources.",
    ]);
    const arrived = JSON.parse(await readFile(path.join(data, RESTORE_PENDING_DIR, "settings", "music-library.json"), "utf8")) as {
      data: { sources: { id: string; held?: boolean }[] };
    };
    expect(arrived.data.sources.map((s) => [s.id, s.held ?? false])).toEqual([
      ["local/a", true],
      ["local/b", false],
    ]);
  });

  it("is refused before anything is written when there isn't room for what is in it", async () => {
    const id = named(png(), "png");
    await writeFile(path.join(dir, id), png());
    const { path: file } = await writeBackupFile({
      folder,
      name: "Theirs.showsteward-backup",
      password: null,
      signal: new AbortController().signal,
      source: {
        manifest: { installId: "x", appVersion: "2.0.0", madeAt: new Date(clock.ms).toISOString(), channel: "", counts: {} },
        texts: [],
        files: [{ entry: `files/${id}`, path: path.join(dir, id), bytes: 58, compress: false }],
      },
    });
    const copy = await startCopy({ freeBytes: () => Promise.resolve(40) });
    await copy.settings.set(updatesArea, { channel: "beta", checkAutomatically: false });
    const chosen = await copy.backups.inspectPath(file);
    await expect(copy.backups.restore(chosen.token, false)).rejects.toThrow(/^There isn't room to put this backup back: .* 40 bytes is free/);
    expect(existsSync(path.join(data, RESTORE_PENDING_DIR))).toBe(false);
    expect(existsSync(path.join(data, "backups", "whole"))).toBe(false);
  });
});

describe("staging", () => {
  it("checks every media file against its id", async () => {
    const copy = await startCopy();
    const id = `${"ab".repeat(16)}.png`;
    await writeFile(path.join(dir, "wrong.png"), "not the content the id names");
    const made = await writeBackupFile({
      folder,
      name: "Wrong file.showsteward-backup",
      password: null,
      signal: new AbortController().signal,
      source: {
        manifest: { installId: "x", appVersion: "2.0.0", madeAt: new Date(clock.ms).toISOString(), channel: "", counts: {} },
        texts: [],
        files: [{ entry: `files/${id}`, path: path.join(dir, "wrong.png"), bytes: 28, compress: false }],
      },
    });
    const file = await opened(made.path);
    await expect(
      stageRestore({
        dataRoot: data,
        source: file,
        areas: ALL,
        current: (area) => copy.settings.get(area),
        plan: { undo: false, fromSetup: false, before: null, madeAt: "", channel: "", otherPc: false, signIns: [], folder: null },
        madeBy: "2.0.0",
        now: clock.now,
        logger: diagnostics.logger,
      }),
    ).rejects.toThrow(/damaged \(the media file/);
    await file.close();
    expect(existsSync(path.join(data, RESTORE_PENDING_DIR))).toBe(false);
  });
});
