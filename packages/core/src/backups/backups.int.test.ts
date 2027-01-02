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
import { BACKUP_EXTENSION, type BackupsState } from "@showsteward/protocol";
import { overlayArea, updatesArea, windowsArea } from "../app/index.js";

import { assetsArea } from "../assets/index.js";
import { assistantsArea } from "../assistants/index.js";
import { createDiagnostics, type Diagnostics } from "../diagnostics/index.js";
import { homeAssistantArea, type HomeAssistantSettings } from "../home-assistant/index.js";
import { PRETEND_HA_CERTS } from "../home-assistant/testing.js";
import { hueArea, type HueSettings } from "../hue/index.js";
import { modViewArea } from "../modview/index.js";
import { realTime, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createSettings, type AreaDefinition, type Settings } from "../settings/index.js";
import { setupArea } from "../setup/index.js";
import { BACKUP_PASSWORD_SECRET, backupScheduleArea } from "./area.js";
import { openBackup, writeBackupFile, type OpenedBackup } from "./engine.js";
import { applyPendingRestore, RESTORE_KEPT_DIR, RESTORE_PENDING_DIR, stageRestore, type ApplyResult } from "./restore.js";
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
/** OBS says frames are being dropped. */
let dropping = false;
let timers: { run: () => void; ms: number; live: boolean }[] = [];
const schedule = (run: () => void, ms: number): (() => void) => {
  const timer = { run, ms, live: true };
  timers.push(timer);
  return () => void (timer.live = false);
};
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
    droppingFrames: () => dropping,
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
  dropping = false;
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

describe("a restore", () => {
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
