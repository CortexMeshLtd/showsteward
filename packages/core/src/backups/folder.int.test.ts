import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { backupPlacesFrom, findNewest, folderNote, freeBytes, isNetworkPath, usualPlaces } from "./folder.js";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});
const temp = async (): Promise<string> => (dir = await mkdtemp(path.join(tmpdir(), "ss-folder-")));

describe("where the backup folder is", () => {
  it("tells missing, cloud (OneDrive, Dropbox, Google Drive), same disk and network apart", async () => {
    const root = await temp();
    const home = path.join(root, "home");
    const data = path.join(root, "data");
    const oneDrive = path.join(home, "OneDrive - Contoso");
    const dropbox = path.join(root, "Dropbox (Personal)");
    const appData = path.join(root, "AppData");
    for (const d of [home, data, path.join(oneDrive, "ShowSteward backups"), path.join(dropbox, "ShowSteward backups"), path.join(appData, "Dropbox")])
      await mkdir(d, { recursive: true });
    await writeFile(path.join(appData, "Dropbox", "info.json"), JSON.stringify({ personal: { path: dropbox, host: 1 } }));
    const google = path.join(root, "My Drive", "ShowSteward backups");
    await mkdir(google, { recursive: true });
    const env = { OneDriveCommercial: oneDrive, APPDATA: appData };
    const o = { dataRoot: data, env, home };

    expect(await folderNote(path.join(root, "unplugged"), o)).toEqual({ kind: "missing", service: null, freeBytes: null });
    const od = await folderNote(path.join(oneDrive, "ShowSteward backups"), o);
    expect(od).toMatchObject({ kind: "cloud", service: "OneDrive" });
    expect(od.freeBytes).toBeGreaterThan(0);
    expect(await folderNote(path.join(dropbox, "ShowSteward backups"), o)).toMatchObject({ kind: "cloud", service: "Dropbox" });
    expect(await folderNote(google, o)).toMatchObject({ kind: "cloud", service: "Google Drive" });
    // A folder whose name only starts like OneDrive's is not inside it.
    await mkdir(`${oneDrive}2`);
    expect(await folderNote(`${oneDrive}2`, o)).toMatchObject({ kind: "same-disk" });
    // Same disk as ShowSteward's data: a dead disk loses both.
    expect(await folderNote(home, o)).toMatchObject({ kind: "same-disk", service: null });
    // Without OneDrive in the environment, the same folder is just a folder.
    expect(await folderNote(path.join(oneDrive, "ShowSteward backups"), { ...o, env: {} })).toMatchObject({ kind: "same-disk" });
  });

  // On Windows a data folder on another drive letter makes the folder "another disk"; elsewhere every root is "/".
  it.runIf(process.platform === "win32")("asks what kind of drive another disk is, and says when it couldn't tell", async () => {
    const root = await temp();
    const asked: string[] = [];
    const o = (kind: "removable" | "network" | "local" | "unknown") => ({
      dataRoot: "Q:\\Not here\\ShowSteward",
      env: {},
      home: root,
      drive: (folder: string): Promise<typeof kind> => {
        asked.push(folder);
        return Promise.resolve(kind);
      },
    });
    for (const kind of ["removable", "network", "local", "unknown"] as const) expect(await folderNote(root, o(kind))).toMatchObject({ kind, service: null });
    expect(asked).toEqual([root, root, root, root]);
    // A folder that isn't there never asks.
    expect(await folderNote(path.join(root, "unplugged"), o("local"))).toMatchObject({ kind: "missing" });
    expect(asked).toHaveLength(4);
  });

  it("says a network share is one by its shape", () => {
    expect(isNetworkPath("\\\\nas\\streams\\ShowSteward backups")).toBe(true);
    expect(isNetworkPath("//nas/streams")).toBe(true);
    expect(isNetworkPath("E:\\ShowSteward backups")).toBe(false);
    expect(isNetworkPath("/home/me/backups")).toBe(false);
  });

  it("reads free room, or null when it can't", async () => {
    const root = await temp();
    expect(await freeBytes(root)).toBeGreaterThan(0);
    expect(await freeBytes(path.join(root, "nope", "nope"))).toBeNull();
  });
});

describe("finding backups on a new PC", () => {
  it("looks in Documents, OneDrive, Dropbox and Google Drive for ShowSteward backups, without duplicates", async () => {
    const root = await temp();
    const home = path.join(root, "home");
    const appData = path.join(root, "AppData");
    await mkdir(path.join(appData, "Dropbox"), { recursive: true });
    await writeFile(path.join(appData, "Dropbox", "info.json"), JSON.stringify({ business: { path: path.join(root, "Dropbox (Work)") } }));
    const places = usualPlaces({ env: { OneDrive: path.join(home, "OneDrive"), OneDriveConsumer: path.join(home, "OneDrive"), APPDATA: appData }, home });
    expect(places).toContain(path.join(home, "Documents", "ShowSteward backups"));
    expect(places).toContain(path.join(home, "OneDrive", "ShowSteward backups"));
    expect(places).toContain(path.join(home, "OneDrive", "Documents", "ShowSteward backups"));
    expect(places).toContain(path.join(root, "Dropbox (Work)", "ShowSteward backups"));
    expect(places).toContain(path.join(home, "Dropbox", "ShowSteward backups"));
    expect(places.some((p) => p.includes("My Drive"))).toBe(true);
    expect(new Set(places).size).toBe(places.length);
  });

  it("finds the newest by the time in its name, from names and sizes only", async () => {
    const root = await temp();
    const a = path.join(root, "Documents", "ShowSteward backups");
    const b = path.join(root, "OneDrive", "ShowSteward backups");
    await mkdir(a, { recursive: true });
    await mkdir(b, { recursive: true });
    await writeFile(path.join(a, "ShowSteward backup comedymonkey 2026-12-20 04-00.showsteward-backup"), "12345");
    await writeFile(path.join(b, "ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup"), "1234567");
    // Newer by its modified time, but named older: the name wins. A .partial and other files are not backups.
    const renamedOld = path.join(a, "ShowSteward backup 2026-12-01 04-00.showsteward-backup");
    await writeFile(renamedOld, "1");
    await utimes(renamedOld, new Date(2027, 0, 1), new Date(2027, 0, 1));
    await writeFile(path.join(b, "ShowSteward backup comedymonkey 2026-12-23 04-00.showsteward-backup.partial"), "x");
    await writeFile(path.join(b, "notes.txt"), "x");
    await mkdir(path.join(b, "folder.showsteward-backup"));
    expect(await findNewest([a, b, path.join(root, "not-there")])).toEqual({
      path: path.join(b, "ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup"),
      name: "ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup",
      at: new Date(2026, 11, 22, 23, 14).toISOString(),
      bytes: 7,
    });
    // A backup someone renamed: its modified time.
    const odd = path.join(root, "odd");
    await mkdir(odd);
    await writeFile(path.join(odd, "my backup.showsteward-backup"), "abc");
    await utimes(path.join(odd, "my backup.showsteward-backup"), new Date(2026, 5, 1), new Date(2026, 5, 1));
    expect(await findNewest([odd])).toMatchObject({ name: "my backup.showsteward-backup", at: new Date(2026, 5, 1).toISOString(), bytes: 3 });
    expect(await findNewest([path.join(root, "nothing")])).toBeNull();
  });
});

describe("where a test run may look (SHOWSTEWARD_BACKUP_HOME)", () => {
  const tmp = path.join(path.parse(tmpdir()).root, "tmp-root");
  const o = { home: path.join(path.parse(tmpdir()).root, "Users", "owner"), temporary: tmp };
  const test = { SHOWSTEWARD_DATA_DIR: path.join(tmp, "plan", "data"), SHOWSTEWARD_SECRET_STORE: "memory" };

  it("looks in the streamer's own folders in an installed copy", () => {
    const env = { OneDrive: "C:\\Users\\owner\\OneDrive" };
    expect(backupPlacesFrom(env, o)).toEqual({ env, home: o.home, systemDrives: true });
  });

  it("looks nowhere in a test run, and never at system drives such as G:\\My Drive", () => {
    expect(backupPlacesFrom(test, o)).toBeNull();
    expect(backupPlacesFrom({ SHOWSTEWARD_SECRET_STORE: "memory" }, o)).toBeNull();
    expect(backupPlacesFrom({ VITEST: "true" }, o)).toBeNull();
    expect(backupPlacesFrom({ PLAYWRIGHT_TEST: "1" }, o)).toBeNull();
    const sandbox = path.join(tmp, "plan", "home");
    const places = backupPlacesFrom({ ...test, SHOWSTEWARD_BACKUP_HOME: sandbox, OneDrive: o.home }, o);
    expect(places).toEqual({ env: {}, home: sandbox, systemDrives: false });
    expect(usualPlaces(places!).every((p) => p.startsWith(sandbox))).toBe(true);
  });

  it("takes SHOWSTEWARD_BACKUP_HOME only in the temporary folder, with a data folder there and secrets in memory", () => {
    const sandbox = path.join(tmp, "plan", "home");
    expect(backupPlacesFrom({ ...test, SHOWSTEWARD_BACKUP_HOME: o.home }, o)).toBeNull();
    expect(backupPlacesFrom({ SHOWSTEWARD_BACKUP_HOME: sandbox, SHOWSTEWARD_SECRET_STORE: "memory" }, o)).toBeNull();
    expect(backupPlacesFrom({ SHOWSTEWARD_BACKUP_HOME: sandbox, SHOWSTEWARD_DATA_DIR: test.SHOWSTEWARD_DATA_DIR }, o)).toBeNull();
    expect(backupPlacesFrom({ ...test, SHOWSTEWARD_BACKUP_HOME: "plan/home" }, o)).toBeNull();
  });
});
