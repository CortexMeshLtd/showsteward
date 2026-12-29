/** The App pages' methods on a real disk: backups, restore, profile files and the support bundle. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXPORT_PARTS, exportPartAreas, restoreResultSchema, settingsRestoreParamsSchema } from "@showsteward/protocol";
import { coreAreas, overlayArea, updatesArea } from "../app/index.js";
import type { PreparedImport } from "../assets/index.js";
import { chatFiltersArea } from "../chat-filters/index.js";
import { silentLogger } from "../ports/index.js";
import { createProfiles, profilesArea } from "../profiles/index.js";
import { ownRolesArea } from "../regulars/index.js";
import { createDiagnostics, type Diagnostics } from "../diagnostics/index.js";
import { ruleStatsArea, rulesArea } from "../engine/index.js";
import { showsArea } from "../shows/index.js";
import { createSettings, defineArea, type Settings } from "../settings/index.js";
import { openZipFile, writeZipFile } from "../zip/index.js";
import { BUNDLE_LEFT_OUT } from "./bundle-settings.js";
import { BUNDLE_ENTRIES, createAppPagesHandlers, type AppPagesDeps } from "./index.js";

let dir: string;
let settings: Settings;
let diagnostics: Diagnostics;
const clock = { ms: Date.UTC(2026, 11, 17, 10), now: () => new Date(clock.ms) };

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-app-pages-"));
  clock.ms = Date.UTC(2026, 11, 17, 10);
  diagnostics = createDiagnostics({ logDir: path.join(dir, "logs"), clock, app: { version: "0.0.0-test" }, systemInfo: () => ({ platform: "test" }) });
  settings = createSettings({ root: path.join(dir, "settings"), clock, logger: diagnostics.logger, areas: [updatesArea, overlayArea] });
  await settings.open();
});
afterEach(async () => {
  await diagnostics.close();
  await rm(dir, { recursive: true, force: true });
});

const handlersFor = (more: Partial<AppPagesDeps> = {}) =>
  createAppPagesHandlers({
    settings,
    diagnostics,
    health: () => ({ overall: "ok", checks: [{ name: "logs", state: "ok", reason: "Writing log files." }], checkedAt: clock.ms }),
    clock,
    logger: diagnostics.logger,
    ...more,
  });

const SOUND = `${"ab".repeat(16)}.ogg`;
/** The same sound once ShowSteward has opened and saved it again: another content, so another id. */
const SAVED_AGAIN = `${"cd".repeat(16)}.ogg`;

interface Mine {
  docs: Map<string, unknown>;
  imported: { name?: string; bytes: number; resave?: boolean }[];
  /** The sound is in the media library here already. */
  hasSound?: boolean;
  removed?: string[];
  /** Saving it again waits for the stream to end. */
  live?: boolean;
}

/** One animation of the streamer's own that plays one sound file of theirs. */
function mine(store: Mine): Pick<AppPagesDeps, "library" | "assets" | "tempDir"> {
  return {
    tempDir: dir,
    library: {
      list: () => ({ animations: [...store.docs.keys()].map((id) => ({ id, builtIn: false })), sets: [], limits: { maxMine: 200 } }) as never,
      get: (id) => store.docs.get(id) as never,
      has: (id) => store.docs.has(id),
      save: (doc) => {
        store.docs.set((doc as { id: string }).id, doc);
        return Promise.resolve({} as never);
      },
    },
    assets: {
      list: () => Promise.resolve({ assets: [{ id: SOUND, name: "Chime", bytes: 5, streamSafety: "stream-safe" }] } as never),
      resolve: () => Promise.resolve(store.hasSound ? { root: dir, file: path.join(dir, "media", SOUND), contentType: "audio/ogg", immutable: true } : null),
      prepare: async (input) => {
        const bytes = (await readFile(input.path)).length;
        const finish: PreparedImport["finish"] = (options) => {
          if (store.live) {
            options?.onHold?.(true);
            if (options?.signal?.aborted) return Promise.resolve({ added: false, reason: "Cancelled. Nothing was added." });
          }
          store.imported.push({ name: input.name, bytes, resave: input.resave });
          return Promise.resolve({ added: true, asset: { id: SAVED_AGAIN } as never, duplicate: false, warnings: [] });
        };
        return { ready: { bytes, kind: "sound", conversion: null, finish, discard: () => Promise.resolve() } };
      },
      remove: (id) => {
        (store.removed ??= []).push(id);
        return Promise.resolve({ removed: true });
      },
    },
  };
}

describe("App pages on disk", () => {
  it("lists the backups a change made, previews and restores one, and says when a restart is needed", async () => {
    const h = handlersFor();
    await settings.set(updatesArea, { channel: "stable", checkAutomatically: true });
    await settings.set(overlayArea, { port: 8317 });
    clock.ms += 2 * 60 * 60_000;
    await settings.set(updatesArea, { channel: "beta", checkAutomatically: false }); // the stable file is backed up first
    await settings.set(overlayArea, { port: 9000 });

    const { backups } = await h["settings.backups"]({});
    expect(backups.map((b) => [b.label, b.reason, b.restart])).toEqual(
      expect.arrayContaining([
        ["Updates", "rolling", false],
        ["Overlay address", "rolling", true],
      ]),
    );
    const updates = backups.find((b) => b.area === "updates")!;
    const preview = await h["settings.previewRestore"]({ names: [updates.name] });
    expect(preview.restart).toBe(false);
    expect(preview.changes.map((c) => c.kind)).toEqual(["back", "kept"]);

    const done = await h["settings.restoreBackup"]({ names: [updates.name] });
    expect(done).toMatchObject({ restored: ["Updates"], restart: false });
    expect(settings.get(updatesArea)).toEqual({ channel: "stable", checkAutomatically: true });
    expect((await h["settings.previewRestore"]({ names: [updates.name] })).changes[0]?.kind).toBe("same");

    const overlay = backups.find((b) => b.area === "overlay")!;
    expect((await h["settings.restoreBackup"]({ names: [overlay.name] })).restart).toBe(true);
    expect(settings.get(overlayArea)).toEqual({ port: 8317 });
    expect((await h["settings.backupNow"]({})).made).toBe(2);
    // X-14: the newest backup of each part that matches the settings now is "current".
    const listed = (await h["settings.backups"]({})).backups;
    expect(listed.find((b) => b.area === "overlay")).toMatchObject({ current: true, summary: [] });
  });

  it("exports the ticked parts, with your own animations and the files they use in a zip, and imports only what the file holds", async () => {
    const store: Mine = { docs: new Map([["mine-1", { id: "mine-1", layers: [{ sound: SOUND }] }]]), imported: [], hasSound: true };
    await mkdir(path.join(dir, "media"), { recursive: true });
    await writeFile(path.join(dir, "media", SOUND), "OggS!");
    const h = handlersFor(mine(store));
    await settings.set(updatesArea, { channel: "beta", checkAutomatically: true });

    // "app" alone: a plain profile file, with only its areas.
    const plain = (await h["settings.exportProfile"]({ path: path.join(dir, "app-only"), parts: ["app"] })).path;
    expect(JSON.parse(await readFile(plain, "utf8"))).toMatchObject({ format: "showsteward-profile", areas: { updates: { data: { channel: "beta" } } } });
    expect(await h["settings.exportPlan"]({ parts: ["overlays"], files: true })).toMatchObject({ animations: 1, files: 1, filesBytes: 5 });

    // Overlays with files: a zip with the profile, the animation and the sound.
    const zipped = (await h["settings.exportProfile"]({ path: path.join(dir, "with-files"), parts: ["overlays"], files: true })).path;
    const zip = await openZipFile(zipped, { maxFileBytes: 1e8, maxEntryBytes: () => 1e8 });
    expect([...zip.entries.keys()]).toEqual(["profile.json", "animations/1.json", "folders.json", "files.json", `files/${SOUND}`]);
    await zip.close();
    expect(await h["settings.inspectProfile"]({ path: zipped })).toMatchObject({ areas: [], animations: 1, files: 1, filesBytes: 5 });

    // On a PC without them: the animation and the file are added; one already there is kept as it is.
    store.docs.clear();
    store.hasSound = false;
    const done = await h["settings.importProfile"]({ path: zipped, viewers: true });
    expect(done).toMatchObject({ imported: [], animations: 1, files: 1, filesRefused: [] });
    // Opened and saved again, as a file from anybody else is; what uses it then names it as it is here.
    expect(store.imported).toEqual([{ name: "Chime", bytes: 5, resave: true }]);
    expect(store.docs.get("mine-1")).toEqual({ id: "mine-1", layers: [{ sound: SAVED_AGAIN }] });
    store.hasSound = true;
    expect((await h["settings.importProfile"]({ path: zipped, viewers: true })).animations).toBe(0);
    // One that is here already is used as it is.
    expect(store.imported).toHaveLength(1);
    await expect(h["settings.exportProfile"]({ path: path.join(dir, "nothing"), parts: [] })).rejects.toMatchObject({ code: "bad_request" });
  });

  it("leaves nothing of a set-up file behind when there is no room, a video has to wait for the stream, or its settings are refused", async () => {
    const store: Mine = { docs: new Map(), imported: [] };
    const ports = mine(store);
    await settings.set(updatesArea, { channel: "beta", checkAutomatically: true });
    const file = path.join(dir, "setup.showsteward-profile");
    await writeZipFile(
      file,
      (function* () {
        yield { name: "profile.json", data: JSON.stringify(settings.exportProfile(["updates"])), deflate: true };
        yield { name: "files.json", data: JSON.stringify([{ id: SOUND, name: "Chime", streamSafety: "unchecked" }]), deflate: true };
        yield { name: `files/${SOUND}`, data: "OggS!", deflate: false };
      })(),
      new Date(),
    );
    await settings.set(updatesArea, { channel: "stable", checkAutomatically: true });
    const bring = (more: Partial<AppPagesDeps>) => handlersFor({ ...ports, ...more })["settings.importProfile"]({ path: file, viewers: true });
    const refused = (words: RegExp) => ({ code: "bad_request", message: expect.stringMatching(words) as string });

    await expect(bring({ freeBytes: () => Promise.resolve(10) })).rejects.toMatchObject(refused(/^There isn't room for the files in it: .* 10 bytes is free/));
    store.live = true;
    await expect(bring({})).rejects.toMatchObject(refused(/Import it after your stream/));
    expect(store.imported).toEqual([]);
    store.live = false;
    const stuck: Settings = { ...settings, importProfile: () => Promise.reject(new Error("Could not back up first; nothing was changed.")) };
    await expect(bring({ settings: stuck })).rejects.toThrow("nothing was changed");
    expect(store.removed).toEqual([SAVED_AGAIN]);
    expect(settings.get(updatesArea).channel).toBe("stable");
  });

  it("refuses a small set-up file that unpacks to a huge one, before reading any of it", async () => {
    const store: Mine = { docs: new Map(), imported: [] };
    const file = path.join(dir, "bomb.showsteward-profile");
    const zeros = Buffer.alloc(50 * 1024 * 1024);
    await writeZipFile(
      file,
      (function* () {
        yield { name: "profile.json", data: JSON.stringify(settings.exportProfile(["updates"])), deflate: true };
        for (let i = 0; i < 6; i++) yield { name: `files/${String(i).repeat(32)}.webm`, data: zeros, deflate: true };
      })(),
      new Date(),
    );
    const h = handlersFor(mine(store));
    const refused = { code: "bad_request", message: "That file can't be used. It unpacks to far more than a file of its size should." };
    await expect(h["settings.inspectProfile"]({ path: file })).rejects.toMatchObject(refused);
    await expect(h["settings.importProfile"]({ path: file, viewers: true })).rejects.toMatchObject(refused);
  });

  it("changes nothing when any part of the set-up file is damaged, and names a file it couldn't add after that (CORE-20)", async () => {
    const ports = mine({ docs: new Map(), imported: [] });
    const h = handlersFor(ports);
    await settings.set(updatesArea, { channel: "beta", checkAutomatically: true });
    const profile = JSON.stringify(settings.exportProfile(["updates"]));
    await settings.set(updatesArea, { channel: "stable", checkAutomatically: true });
    const file = path.join(dir, "setup.showsteward-profile");
    const zip = (animation: string) =>
      function* (): Generator<{ name: string; data: string; deflate: boolean }> {
        yield { name: "profile.json", data: profile, deflate: true };
        yield { name: "animations/1.json", data: animation, deflate: true };
        yield { name: "files.json", data: JSON.stringify([{ id: SOUND, name: "Chime", streamSafety: "unknown" }]), deflate: true };
        yield { name: `files/${SOUND}`, data: "OggS!", deflate: false };
      };
    await writeZipFile(file, zip("{ cut sho")(), new Date());
    await expect(h["settings.importProfile"]({ path: file, viewers: true })).rejects.toMatchObject({
      code: "bad_request",
      message: "That file can't be used. It is damaged.",
    });
    expect(settings.get(updatesArea).channel).toBe("stable");

    // Whole, but the disk refuses the sound: the settings are in, and the answer says what isn't.
    await writeZipFile(file, zip("{}")(), new Date());
    const full = handlersFor({ ...ports, assets: { ...ports.assets!, prepare: () => Promise.reject(new Error("ENOSPC")) } });
    const done = await full["settings.importProfile"]({ path: file, viewers: true });
    expect(done).toMatchObject({ imported: ["Updates"], files: 0, filesRefused: [expect.stringMatching(/^Chime: ShowSteward could not save it/)] });
    expect(settings.get(updatesArea).channel).toBe("beta");
  });

  it("exports a profile, checks it, and imports it back with each part backed up first", async () => {
    const h = handlersFor();
    await settings.set(updatesArea, { channel: "beta", checkAutomatically: true });
    const { path: file } = await h["settings.exportProfile"]({ path: path.join(dir, "out", "Main") });
    expect(file).toBe(path.join(dir, "out", "Main.showsteward-profile"));
    expect(await h["settings.inspectProfile"]({ path: file })).toMatchObject({ areas: ["Updates", "Overlay address"], unknown: 0 });

    await settings.set(updatesArea, { channel: "stable", checkAutomatically: false });
    const imported = await h["settings.importProfile"]({ path: file, viewers: true });
    expect(imported).toEqual({
      imported: ["Updates", "Overlay address"],
      skipped: 0,
      restart: false,
      animations: 0,
      files: 0,
      filesRefused: [],
      profile: null,
    });
    expect(settings.get(updatesArea)).toEqual({ channel: "beta", checkAutomatically: true });
    expect((await h["settings.backups"]({})).backups.some((b) => b.reason === "pre-import")).toBe(true);
    await expect(h["settings.inspectProfile"]({ path: path.join(dir, "nothing.showsteward-profile") })).rejects.toMatchObject({ code: "bad_request" });
  });

  it("puts back every part a set-up file replaced, also one never changed before it came (FIXC3-1)", async () => {
    settings = createSettings({ root: path.join(dir, "all"), clock, logger: diagnostics.logger, areas: coreAreas });
    await settings.open();
    const h = handlersFor();
    const exported = EXPORT_PARTS.flatMap((part) => exportPartAreas(part, settings.areaNames()));
    const held = (): unknown => settings.exportProfile(exported).areas;
    const mine = { ...settings.get(chatFiltersArea), links: { ...settings.get(chatFiltersArea).links, on: true, sites: ["example.com"] } };
    await settings.set(chatFiltersArea, mine);
    const before = held();

    const file = path.join(dir, "friend.showsteward-profile");
    const friend = createSettings({ root: path.join(dir, "friend"), clock, logger: diagnostics.logger, areas: coreAreas });
    await friend.open();
    await friend.set(updatesArea, { channel: "beta", checkAutomatically: false });
    await writeFile(file, JSON.stringify(friend.exportProfile()));
    clock.ms += 60_000;
    await h["settings.importProfile"]({ path: file, viewers: true });
    expect(settings.get(chatFiltersArea).links).toMatchObject({ on: false, sites: null });
    expect(settings.get(updatesArea).channel).toBe("beta");

    const { backups } = await h["settings.backups"]({});
    const taken = backups.filter((b) => b.reason === "pre-import");
    expect(taken.map((b) => b.area).sort()).toEqual([...exported].sort());
    clock.ms += 60_000;
    const done = restoreResultSchema.parse(await h["settings.restoreBackup"](settingsRestoreParamsSchema.parse({ names: taken.map((b) => b.name) })));
    expect(done.restored).toHaveLength(exported.length);
    expect(held()).toEqual(before);
  });

  it("brings in quotes and viewer points only when asked to, and an older set-up file's counts without who ran what", async () => {
    const area = (name: string) => defineArea<Record<string, unknown>>({ name, version: 1, defaults: {}, parse: (d) => d as Record<string, unknown> });
    const [quotes, points, rules] = ["quotes", "viewer-points", "rules"].map(area);
    const stats = ruleStatsArea;
    settings = createSettings({ root: path.join(dir, "viewers"), clock, logger: diagnostics.logger, areas: [quotes!, points!, stats, rules!] });
    await settings.open();
    const h = handlersFor();
    const all = [quotes!, points!, rules!];
    for (const a of all) await settings.set(a, { from: "a friend" });
    const used = { hug: { runs: 1_204, lastRunAt: 5, lastBy: "mossy_owl" } };
    await settings.set(stats, stats.parse({ rules: used }));
    const held = async (file: string) => Object.keys((JSON.parse(await readFile(file, "utf8")) as { areas: object }).areas);
    const mineOnly = (await h["settings.exportProfile"]({ path: path.join(dir, "mine"), parts: ["rules", "overlays", "app"] })).path;
    expect((await held(mineOnly)).sort()).toEqual(["rule-stats", "rules"]);
    expect(await readFile(mineOnly, "utf8")).not.toContain("mossy_owl");
    const file = (await h["settings.exportProfile"]({ path: path.join(dir, "all") })).path;
    expect((await held(file)).sort()).toEqual(["quotes", "rule-stats", "rules", "viewer-points"]);

    const older = path.join(dir, "older.showsteward-profile");
    const profile = settings.exportProfile();
    await writeFile(older, JSON.stringify({ ...profile, areas: { ...profile.areas, "rule-stats": { schemaVersion: stats.version, data: { rules: used } } } }));
    for (const a of all) await settings.set(a, { from: "me" });
    await settings.set(stats, stats.parse({ rules: {} }));
    const brought = ["How often each command and rule ran", "Alerts, commands, timers and rules"];
    expect(await h["settings.inspectProfile"]({ path: older })).toMatchObject({ areas: brought, viewers: ["Quotes", "Viewer points"], unknown: 0 });
    expect(await h["settings.importProfile"]({ path: older, viewers: false })).toMatchObject({ skipped: 0, imported: brought });
    expect(all.map((a) => settings.get(a).from)).toEqual(["me", "me", "a friend"]);
    expect(settings.get(stats).rules.hug).toMatchObject({ runs: 1_204, lastBy: null });
    await h["settings.importProfile"]({ path: older, viewers: true });
    expect(all.map((a) => settings.get(a).from)).toEqual(["a friend", "a friend", "a friend"]);
  });

  it("with profiles (S-02): exports one not in use, and a set-up file comes in as a new profile after a backup", async () => {
    const counters = defineArea<Record<string, unknown>>({ name: "counters", version: 1, defaults: {}, parse: (d) => d as Record<string, unknown> });
    settings = createSettings({ root: path.join(dir, "profiles"), clock, logger: diagnostics.logger, areas: [counters, updatesArea, profilesArea] });
    await settings.open();
    const profiles = createProfiles({
      settings,
      clock,
      logger: silentLogger,
      running: {
        live: () => false,
        rehearsing: () => false,
        show: () => null,
        giveaway: () => null,
        heist: () => false,
        backup: () => false,
        importing: () => false,
      },
      flush: () => Promise.resolve(),
      stops: { show: () => undefined, giveaway: () => Promise.resolve(), heist: () => Promise.resolve(), backup: () => Promise.resolve() },
    });
    await profiles.start();
    const h = handlersFor({ profiles });
    await settings.set(counters, { deaths: 3 });
    await settings.set(updatesArea, { channel: "beta", checkAutomatically: true });
    await profiles.create("Charity weekend");
    await settings.set(counters, { raised: 500 });

    // Main is not in use: its own set-up goes in the file, with the settings every profile shares.
    const main = (await h["settings.exportProfile"]({ path: path.join(dir, "Main"), profile: "main" })).path;
    const written = JSON.parse(await readFile(main, "utf8")) as { areas: Record<string, { data: unknown }> };
    expect(written.areas.counters?.data).toEqual({ deaths: 3 });
    expect(written.areas.updates?.data).toMatchObject({ channel: "beta" });
    expect(written.areas.profiles).toBeUndefined();
    await expect(h["settings.exportProfile"]({ path: path.join(dir, "Gone"), profile: "gone" })).rejects.toMatchObject({ code: "bad_request" });

    const file = path.join(dir, "Friday-night.showsteward-profile");
    const friend = createSettings({ root: path.join(dir, "friend"), clock, logger: diagnostics.logger, areas: [counters, updatesArea] });
    await friend.open();
    await friend.set(counters, { friday: 1 });
    await friend.set(updatesArea, { channel: "stable", checkAutomatically: false });
    await writeFile(file, JSON.stringify(friend.exportProfile()));
    const inspected = await h["settings.inspectProfile"]({ path: file });
    expect(inspected).toMatchObject({ profileName: "Friday night", shared: ["Updates"], viewers: [] });
    expect(inspected.areas).toHaveLength(1);

    clock.ms += 60_000;
    const done = await h["settings.importProfile"]({ path: file, viewers: false });
    expect(done.profile).toMatchObject({ name: "Friday night" });
    // The one in use and the shared settings are left as they are; the new one holds the file's set-up.
    expect(settings.get(counters)).toEqual({ raised: 500 });
    expect(settings.get(updatesArea).channel).toBe("beta");
    expect(settings.get(profilesArea).stored[done.profile!.id]?.counters?.data).toEqual({ friday: 1 });
    expect(profiles.state().inUse).not.toBe(done.profile!.id);
    expect((await h["settings.backups"]({})).backups.some((b) => b.reason === "pre-import")).toBe(true);

    // Ticked, the shared parts come in too, replacing yours; a second one gets a name of its own.
    expect((await h["settings.inspectProfile"]({ path: file })).profileName).toBe("Friday night 2");
    const again = await h["settings.importProfile"]({ path: file, viewers: false, shared: true });
    expect(again.profile).toMatchObject({ name: "Friday night 2" });
    expect(settings.get(updatesArea).channel).toBe("stable");
    profiles.stop();
  });

  /** The real profiles and roles, and a friend's set-up file whose command two roles may use. */
  async function withFriend() {
    const rules = defineArea<Record<string, unknown>>({ name: "rules", version: 1, defaults: {}, parse: (d) => d as Record<string, unknown> });
    settings = createSettings({ root: path.join(dir, "roles"), clock, logger: diagnostics.logger, areas: [rules, updatesArea, ownRolesArea, profilesArea] });
    await settings.open();
    const profiles = createProfiles({
      settings,
      clock,
      logger: silentLogger,
      running: {
        live: () => false,
        rehearsing: () => false,
        show: () => null,
        giveaway: () => null,
        heist: () => false,
        backup: () => false,
        importing: () => false,
      },
      flush: () => Promise.resolve(),
      stops: { show: () => undefined, giveaway: () => Promise.resolve(), heist: () => Promise.resolve(), backup: () => Promise.resolve() },
    });
    await profiles.start();
    await settings.set(updatesArea, { channel: "beta", checkAutomatically: true });
    const file = path.join(dir, "Friday-night.showsteward-profile");
    const friend = createSettings({ root: path.join(dir, "friend"), clock, logger: diagnostics.logger, areas: [rules, updatesArea, ownRolesArea] });
    await friend.open();
    await friend.set(rules, {
      rules: [{ id: "r1", kind: "command", conditions: [{ kind: "role", anyOf: ["broadcaster"], ownRoles: ["r-theirs", "r-both"] }] }],
    });
    await friend.set(updatesArea, { channel: "stable", checkAutomatically: false });
    await friend.set(ownRolesArea, {
      roles: [
        { id: "r-theirs", name: "Crew", colour: "blue" },
        { id: "r-both", name: "Old name", colour: "blue" },
        { id: "r-unused", name: "Nobody uses this", colour: "grey" },
      ],
    } as never);
    await writeFile(file, JSON.stringify(friend.exportProfile()));
    return { profiles, file, rules };
  }

  it("a set-up from a file brings the roles its commands pick, with a name of their own, and leaves the roles here as they are", async () => {
    const { profiles, file } = await withFriend();
    const mine = [
      { id: "r-mine", name: "crew", colour: "grey" },
      { id: "r-both", name: "Helpers", colour: "grey" },
    ];
    await settings.set(ownRolesArea, { roles: mine } as never);
    const h = handlersFor({ profiles });
    // Said in the question, by the name it will have: "crew" here is another role, whose people must not be let through.
    expect((await h["settings.inspectProfile"]({ path: file })).roles).toEqual(["Crew 2"]);
    const done = await h["settings.importProfile"]({ path: file, viewers: false });
    expect(done.profile).toMatchObject({ name: "Friday night" });
    expect(settings.get(ownRolesArea).roles).toEqual([...mine, { id: "r-theirs", name: "Crew 2", colour: "blue" }]);
    // The other shared parts still wait for their tick.
    expect(settings.get(updatesArea).channel).toBe("beta");
    profiles.stop();
  });

  it("an import that is refused leaves nothing behind: not the shared parts, and not the new profile", async () => {
    const { profiles, file } = await withFriend();
    // The profile can't be added: the shared parts, though ticked, are as they were.
    const noRoom = handlersFor({ profiles: { ...profiles, add: () => Promise.reject(new Error("It could not be saved.")) } });
    await expect(noRoom["settings.importProfile"]({ path: file, viewers: false, shared: true })).rejects.toThrow("could not be saved");
    expect(settings.get(updatesArea).channel).toBe("beta");
    expect(settings.get(ownRolesArea).roles).toEqual([]);

    // The shared parts can't come in: the profile added for them goes again.
    const stuck: Settings = { ...settings, importProfile: () => Promise.reject(new Error("Could not back up first; nothing was changed.")) };
    const h = handlersFor({ settings: stuck, profiles });
    await expect(h["settings.importProfile"]({ path: file, viewers: false, shared: true })).rejects.toThrow("nothing was changed");
    expect(profiles.state().profiles.map((p) => p.name)).toEqual(["Main"]);
    expect(settings.get(profilesArea).stored).toEqual({});
    profiles.stop();
  });

  it("leaves viewers out of a support bundle's settings: their points and names, and who last used a rule or counter", async () => {
    const area = (name: string) => defineArea<Record<string, unknown>>({ name, version: 1, defaults: {}, parse: (d) => d as Record<string, unknown> });
    const areas = [...BUNDLE_LEFT_OUT, "giveaways", "rule-stats", "counters"].map(area);
    settings = createSettings({ root: path.join(dir, "viewers"), clock, logger: diagnostics.logger, areas });
    await settings.open();
    for (const a of areas) await settings.set(a, { who: "mossy_owl" });
    await settings.set(areas.at(-2)!, { rules: { hype: { runs: 3, lastBy: "mossy_owl" } } });
    await settings.set(areas.at(-1)!, { counters: [{ name: "Deaths", value: 4, last: { kind: "add", by: "mossy_owl", via: "chat" } }] });
    await settings.set(areas.at(-3)!, { saved: [], settings: { modCommands: true, neverEnter: ["mossy_owl", "their_friend"] } });
    const target = path.join(dir, "bundle.zip");
    expect(await handlersFor()["diagnostics.saveBundle"]({ path: target })).toMatchObject({ saved: true });
    const zip = await openZipFile(target, { maxFileBytes: 1e8, maxEntryBytes: () => 1e8 });
    const text = (await zip.read(BUNDLE_ENTRIES.bundle)).toString("utf8");
    await zip.close();
    expect(text).not.toContain("mossy_owl");
    expect(text).not.toContain("their_friend");
    // The rest of those settings is still there to read.
    expect((JSON.parse(text) as { settings: unknown }).settings).toMatchObject({
      giveaways: { data: { settings: { modCommands: true, neverEnter: ["(a viewer)", "(a viewer)"] } } },
      "rule-stats": { data: { rules: { hype: { runs: 3, lastBy: "(a viewer)" } } } },
      counters: { data: { counters: [{ name: "Deaths", value: 4, last: { by: "(a viewer)", via: "chat" } }] } },
    });
  });

  it("a web request's webhook key and header values stay out of a support bundle and a set-up file, and one from a file is held (WEB5-1, WEB5-4)", async () => {
    settings = createSettings({ root: path.join(dir, "web"), clock, logger: diagnostics.logger, areas: [rulesArea, showsArea] });
    await settings.open();
    const hook = `https://discord.com/api/webhooks/123456789012345678/${"aB3-".repeat(16)}`;
    const web = {
      type: "action",
      action: "web.request",
      params: {
        method: "POST",
        url: hook,
        headers: [
          { name: "Content-Type", value: "application/json", secretRef: null, hint: null },
          { name: "X-Api-Key", value: "plain-key-never-locked", secretRef: null, hint: null },
        ],
        body: '{"content": "{user} followed", "token": "body-secret-777"}',
        timeoutSeconds: 10,
      },
    };
    const t = clock.ms;
    await settings.set(rulesArea, {
      rules: [
        {
          id: "r1",
          name: "Post follows",
          kind: "custom",
          enabled: true,
          triggers: [{ event: "twitch.follow" }],
          conditions: [],
          actions: web,
          meta: { createdAt: t, updatedAt: t },
        } as never,
      ],
    });
    await settings.set(showsArea, {
      shows: [
        {
          id: "sh-abcdef",
          name: "Friday",
          goLive: false,
          endStream: false,
          parts: [{ id: "pt-abcdef", name: "Start", minutes: null, movesOn: false, things: [{ id: "th-abcdef", action: web as never }] }],
        },
      ],
      picked: null,
    });
    const target = path.join(dir, "bundle.zip");
    expect(await handlersFor()["diagnostics.saveBundle"]({ path: target })).toMatchObject({ saved: true });
    const zip = await openZipFile(target, { maxFileBytes: 1e8, maxEntryBytes: () => 1e8 });
    const text = (await zip.read(BUNDLE_ENTRIES.bundle)).toString("utf8");
    await zip.close();
    for (const secret of ["webhooks/1234", "aB3-aB3-", "plain-key-never-locked", "body-secret-777"]) expect(text, secret).not.toContain(secret);
    expect(text).toContain("https://discord.com/…");

    // A set-up file: the step keeps its address but not its key, its unlocked key header becomes one to type again, and it is held.
    const profile = settings.exportProfile(["rules", "shows"]);
    const travelled = JSON.stringify(profile);
    for (const secret of ["aB3-aB3-", "plain-key-never-locked"]) expect(travelled, secret).not.toContain(secret);
    expect(travelled).toContain("https://discord.com/api/webhooks/123456789012345678/(key-left-out)");
    expect(travelled).toContain('"secretRef":"left-out-of-the-file"');
    expect(travelled.match(/"needsLook":true/g)).toHaveLength(2);
    // The question before an import says what its steps do, and that they wait.
    const asked = path.join(dir, "asked.showsteward-profile");
    await writeFile(asked, JSON.stringify(profile));
    expect(await handlersFor()["settings.inspectProfile"]({ path: asked })).toMatchObject({
      does: [expect.stringMatching(/^Send a web request to /i)],
      doesMore: 0,
      waiting: 2,
    });
    // Brought in on another PC (or a file made by hand): held, whatever the file said.
    const handMade = JSON.stringify(profile).replace(/"needsLook":true/g, '"needsLook":false');
    const other = createSettings({ root: path.join(dir, "other-pc"), clock, logger: diagnostics.logger, areas: [rulesArea, showsArea] });
    await other.open();
    await other.importProfile(handMade);
    const rule = other.get(rulesArea).rules[0]!;
    expect((rule.actions as { params: Record<string, unknown> }).params.needsLook).toBe(true);
    expect((other.get(showsArea).shows[0]!.parts[0]!.things[0]!.action as { params: Record<string, unknown> }).params.needsLook).toBe(true);
  });

  it("saves a support bundle where asked, with secrets removed, and the recent log shows warnings first", async () => {
    const h = handlersFor();
    diagnostics.registerSecret("fake-secret-value-123");
    diagnostics.logger.info("signed in with fake-secret-value-123");
    diagnostics.logger.warn("OBS did not answer");
    // An error the window process logged (window/faults.ts), with a secret only the Core knows: it is taken out too.
    await mkdir(path.join(dir, "logs"), { recursive: true });
    const windowError = { time: "2026-12-17T09:59:00.000Z", level: "error", scope: "window", message: "Window process uncaught exception; carrying on" };
    await writeFile(
      path.join(dir, "logs", "window.log"),
      `${JSON.stringify({ ...windowError, fields: { error: { message: "fake-secret-value-123 went" } } })}\n`,
    );
    const target = path.join(dir, "Desktop", "bundle.zip");
    const saved = await h["diagnostics.saveBundle"]({ path: target });
    expect(saved).toMatchObject({ saved: true, path: target, error: null });
    expect(saved.logEntries).toBeGreaterThanOrEqual(2);
    // A zip with the bundle and the recent log, both redacted.
    const zip = await openZipFile(target, { maxFileBytes: 1e8, maxEntryBytes: () => 1e8 });
    expect([...zip.entries.keys()]).toEqual([BUNDLE_ENTRIES.bundle, BUNDLE_ENTRIES.log]);
    const text = (await zip.read(BUNDLE_ENTRIES.bundle)).toString("utf8");
    const logText = (await zip.read(BUNDLE_ENTRIES.log)).toString("utf8");
    await zip.close();
    expect(text).toContain("OBS did not answer");
    expect(logText).toMatch(/WARN .*OBS did not answer/);
    // The windows' errors come after the Core's log, under their own heading.
    expect(logText).toMatch(
      /OBS did not answer[^]*\r\n\r\nErrors in ShowSteward's windows \(logs\/window\.log\)\r\n2026-12-17T09:59:00\.000Z {2}ERROR {2}window {2}Window process uncaught exception; carrying on/,
    );
    expect((JSON.parse(text) as { windowLogs: unknown[] }).windowLogs).toHaveLength(1);
    for (const t of [text, logText]) expect(t).not.toContain("fake-secret-value-123");
    expect(JSON.parse(text)).toHaveProperty("settings.updates");

    const warnings = (await h["diagnostics.recentLog"]({ view: "warnings" })).lines;
    expect(warnings.map((l) => l.message)).toEqual(["OBS did not answer"]);
    const everything = (await h["diagnostics.recentLog"]({ view: "everything" })).lines;
    expect(everything[0]?.message).toBe("Support bundle created"); // newest first
    expect(everything.some((l) => l.message.includes("fake-secret-value-123"))).toBe(false);
    expect((await h["diagnostics.getHealth"]({})).checks).toHaveLength(1);
  });
});
