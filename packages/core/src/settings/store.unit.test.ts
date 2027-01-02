import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import {
  createMemoryFileSystem,
  createSettings,
  defineArea,
  findCredentialKeys,
  SettingsError,
  type AreaDefinition,
  type MemoryFileSystem,
  type Settings,
} from "./index.js";
import { backupName, KEEP_RECENT, LATEST_AFTER_MS } from "./backups.js";

const ROOT = join("/", "fake", "settings");
const at = (name: string): string => join(ROOT, name);
const inBackups = (name: string): string => join(ROOT, "backups", name);

/** v3 app area: v1 {vol: 0-100} -> v2 {volume: 0-1} -> v3 {volume, theme}. */
interface AppV3 {
  volume: number;
  theme: string;
}
const appArea: AreaDefinition<AppV3> = defineArea<AppV3>({
  name: "app",
  version: 3,
  defaults: { volume: 0.5, theme: "dark" },
  parse(data) {
    const d = data as Partial<AppV3>;
    if (typeof d.volume !== "number" || typeof d.theme !== "string") throw new Error("bad app settings");
    return { volume: d.volume, theme: d.theme };
  },
  // Deliberately out of order: the chain is followed by `from`, not by position.
  migrations: [
    { from: 2, migrate: (d) => ({ ...(d as object), theme: "dark" }) },
    { from: 1, migrate: (d) => ({ volume: (d as { vol: number }).vol / 100 }) },
  ],
});

interface Channel {
  channel: string;
  hasToken?: boolean;
  accessToken?: string;
}
const channelArea = defineArea<Channel>({
  name: "channel",
  version: 1,
  defaults: { channel: "" },
  parse: (data) => data as Channel,
});

const doc = (schemaVersion: number, data: unknown): string => JSON.stringify({ schemaVersion, data });

function setup(files: Record<string, string> = {}, startMs = Date.UTC(2026, 11, 17, 10)) {
  const fs: MemoryFileSystem = createMemoryFileSystem(files);
  const clock = { ms: startMs, now: () => new Date(clock.ms) };
  const settings = createSettings({ root: ROOT, clock, logger: silentLogger, areas: [appArea, channelArea], fs });
  return { fs, clock, settings };
}

const readDoc = (fs: MemoryFileSystem, path: string): unknown => JSON.parse(fs.files.get(path) ?? "null");
const backupFiles = (fs: MemoryFileSystem): string[] =>
  [...fs.files.keys()].filter((p) => p.startsWith(join(ROOT, "backups"))).map((p) => p.slice(join(ROOT, "backups").length + 1));

describe("settings: loading", () => {
  it("runs migrations in order, backs up the pre-migration file, and saves the new version", async () => {
    const original = doc(1, { vol: 80 });
    const { fs, settings } = setup({ [at("app.json")]: original });
    await settings.open();

    expect(settings.get(appArea)).toEqual({ volume: 0.8, theme: "dark" });
    expect(settings.status(appArea)).toMatchObject({ state: "migrated", fromVersion: 1 });
    expect(readDoc(fs, at("app.json"))).toEqual({ schemaVersion: 3, data: { volume: 0.8, theme: "dark" } });
    const [backup] = backupFiles(fs);
    expect(backup).toMatch(/^app\.\d{8}T\d{9}Z\.pre-migration-v1\.json$/);
    expect(fs.files.get(inBackups(backup!))).toBe(original);
    // A missing file is just defaults.
    expect(settings.get(channelArea)).toEqual({ channel: "" });
    expect(settings.status("channel")).toEqual({ state: "defaults" });
  });

  it("refuses to overwrite a file from a newer version and reports it", async () => {
    const newer = doc(9, { volume: 1, theme: "neon", future: true });
    const { fs, settings } = setup({ [at("app.json")]: newer });
    await settings.open();

    expect(settings.status(appArea)).toEqual({ state: "too-new", fileVersion: 9, knownVersion: 3 });
    expect(settings.get(appArea)).toEqual(appArea.defaults);
    await expect(settings.set(appArea, { volume: 0.1, theme: "x" })).rejects.toMatchObject({ code: "read-only" });
    await settings.flush();
    expect(fs.files.get(at("app.json"))).toBe(newer);
    // Export carries the newer document unchanged, so it survives a round trip through this version.
    expect(settings.exportProfile().areas.app).toEqual(JSON.parse(newer));
  });

  it("restores a corrupt file from the newest good backup, keeps the bad file aside, and cleans stray temp files", async () => {
    const { fs, settings } = setup({
      [at("app.json")]: '{"schemaVersion": 3, "data": {"volu',
      [at("app.json.123-abcd.tmp")]: "half",
      [inBackups(backupName("app", "20261215T100000000Z", "rolling"))]: doc(3, { volume: 0.2, theme: "old" }),
      [inBackups(backupName("app", "20261216T100000000Z", "rolling"))]: doc(1, { vol: 30 }), // good, older schema
      [inBackups(backupName("app", "20261217T090000000Z", "rolling"))]: "not json", // newest, bad
    });
    await settings.open();

    expect(settings.get(appArea)).toEqual({ volume: 0.3, theme: "dark" });
    const status = settings.status(appArea);
    expect(status).toMatchObject({ state: "restored", reason: "invalid-json", backup: "app.20261216T100000000Z.rolling.json" });
    const aside = (status as { movedAsideAs: string }).movedAsideAs;
    expect(fs.files.get(at(aside))).toBe('{"schemaVersion": 3, "data": {"volu');
    expect(readDoc(fs, at("app.json"))).toEqual({ schemaVersion: 3, data: { volume: 0.3, theme: "dark" } });
    expect(fs.files.has(at("app.json.123-abcd.tmp"))).toBe(false);
  });

  it("falls back to defaults when a corrupt file has no usable backup, without throwing", async () => {
    const { settings } = setup({ [at("app.json")]: doc(3, { volume: "loud" }) });
    await settings.open();
    expect(settings.get(appArea)).toEqual(appArea.defaults);
    expect(settings.status(appArea)).toMatchObject({ state: "reset", reason: "invalid-data" });
  });
});

describe("settings: writing", () => {
  it("coalesces rapid sets into few writes, ending with the last value, and notifies every change", async () => {
    const { fs, settings } = setup();
    await settings.open();
    let writes = 0;
    const write = fs.writeAtomic.bind(fs);
    fs.writeAtomic = (p, t) => {
      if (p === at("app.json")) writes++;
      return write(p, t);
    };
    const seen: number[] = [];
    const stop = settings.subscribe(appArea, (v) => seen.push(v.volume));

    const pending = Array.from({ length: 50 }, (_, i) => settings.update(appArea, (v) => ({ ...v, volume: i / 100 })));
    await Promise.all(pending);

    expect(writes).toBeLessThanOrEqual(2);
    expect(readDoc(fs, at("app.json"))).toEqual({ schemaVersion: 3, data: { volume: 0.49, theme: "dark" } });
    expect(seen).toHaveLength(50);
    stop();
    await settings.set(appArea, { volume: 1, theme: "dark" });
    expect(seen).toHaveLength(50);
  });

  it("guards against credentials in settings: rejects them, and only flags non-empty strings under credential-like keys", async () => {
    const { fs, settings } = setup();
    await settings.open();

    const err = await settings.set(channelArea, { channel: "me", accessToken: "abc123" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SettingsError);
    expect(err).toMatchObject({ code: "credential-in-settings", details: ["accessToken"] });
    expect((err as Error).message).not.toContain("abc123");
    expect(settings.get(channelArea)).toEqual({ channel: "" });
    expect(fs.files.has(at("channel.json"))).toBe(false);

    await settings.set(channelArea, { channel: "me", hasToken: true, accessToken: "" });
    expect(
      findCredentialKeys(
        {
          tokenCount: 3,
          showPassword: true,
          obs: { password: "x", host: "localhost" },
          kofi: [{ verification_token: "y" }],
          apiKey: "z",
          allowedSecret: "ok",
        },
        ["allowedSecret"],
      ),
    ).toEqual(["obs.password", "kofi[0].verification_token", "apiKey"]);
  });
});

describe("settings: a copy of what was saved last, for a damaged file", () => {
  const DAMAGED = '{"schemaVersion": 3, "da';
  const HALF_A_MINUTE = 30_000;
  /** Settings whose waits are run by moving the clock. */
  function timed(files: Record<string, string> = {}, areas: readonly AreaDefinition<unknown>[] = [appArea, channelArea]) {
    const fs = createMemoryFileSystem(files);
    const clock = { ms: Date.UTC(2026, 11, 17, 10), now: () => new Date(clock.ms) };
    let waiting: { run: () => void; at: number }[] = [];
    const start = async (): Promise<Settings> => {
      waiting = [];
      const settings = createSettings({
        root: ROOT,
        clock,
        logger: silentLogger,
        areas,
        fs,
        schedule: (run, ms) => {
          const item = { run, at: clock.ms + ms };
          waiting.push(item);
          return () => void (waiting = waiting.filter((x) => x !== item));
        },
      });
      await settings.open();
      return settings;
    };
    const pass = async (ms: number): Promise<void> => {
      clock.ms += ms;
      const due = waiting.filter((x) => x.at <= clock.ms);
      waiting = waiting.filter((x) => !due.includes(x));
      for (const { run } of due) run();
      for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    };
    return { fs, start, pass, damage: (area: string) => fs.files.set(at(`${area}.json`), DAMAGED) };
  }
  const copies = (fs: MemoryFileSystem, area: string): string[] => backupFiles(fs).filter((n) => n.startsWith(`${area}.`));

  it("brings back every change but those of the last half minute, however new the area is", async () => {
    const { fs, start, pass, damage } = timed();
    const settings = await start();
    // All within the hour in which no other backup is taken.
    for (const volume of [0.1, 0.2, 0.3]) {
      await settings.set(appArea, { volume, theme: "mine" });
      await pass(HALF_A_MINUTE);
    }
    await settings.set(channelArea, { channel: "the only change there ever was" });
    await pass(HALF_A_MINUTE);
    damage("app");
    damage("channel");
    const again = await start();
    expect(again.get(appArea)).toEqual({ volume: 0.3, theme: "mine" });
    expect(again.get(channelArea)).toEqual({ channel: "the only change there ever was" });
    expect(again.status(appArea)).toMatchObject({ state: "restored" });
    // The bad file is still kept aside.
    expect([...fs.files.values()].filter((text) => text === DAMAGED)).toHaveLength(2);
  });

  it("writes one copy however many changes there were, and none when nothing changed", async () => {
    const { fs, start, pass } = timed();
    const write = fs.writeAtomic.bind(fs);
    let written = 0;
    fs.writeAtomic = (path, text) => {
      if (path.includes("latest")) written++;
      return write(path, text);
    };
    const settings = await start();
    for (let i = 0; i < 25; i++) await settings.set(appArea, { volume: i / 100, theme: "x" });
    await pass(HALF_A_MINUTE);
    expect(written).toBe(1);
    await settings.set(appArea, { volume: 0.24, theme: "x" });
    await pass(HALF_A_MINUTE);
    await start();
    await pass(HALF_A_MINUTE);
    expect(written).toBe(1);
  });

  it("is made as ShowSteward closes too, and once for settings saved by a ShowSteward that made none", async () => {
    const { start, pass, damage } = timed({ [at("app.json")]: doc(3, { volume: 0.7, theme: "before" }) });
    await start();
    await pass(HALF_A_MINUTE);
    damage("app");
    const second = await start();
    expect(second.get(appArea)).toEqual({ volume: 0.7, theme: "before" });
    await second.set(appArea, { volume: 0.8, theme: "last" });
    await second.flush();
    damage("app");
    expect((await start()).get(appArea)).toEqual({ volume: 0.8, theme: "last" });
  });

  it("is none of the backups the streamer sees, and takes the place of none of them", async () => {
    const { fs, start, pass } = timed();
    const settings = await start();
    for (let i = 0; i < 60; i++) {
      await settings.set(appArea, { volume: i / 100, theme: "x" });
      await pass(60 * 60_000);
    }
    const listed = (await settings.listBackups()).map((b) => b.name);
    expect(new Set(listed.map((name) => name.split(".")[2]))).toEqual(new Set(["rolling"]));
    // What was there before each change, an hour apart.
    expect(readDoc(fs, inBackups(listed[0]!))).toMatchObject({ data: { volume: 0.58 } });
    expect(listed.length).toBeGreaterThanOrEqual(KEEP_RECENT);
    expect(copies(fs, "app").filter((name) => !listed.includes(name))).toHaveLength(1);
  });

  it("is damaged as well: the newest good backup is used, and a good copy is made again", async () => {
    const { fs, start, pass, damage } = timed();
    const settings = await start();
    await settings.set(appArea, { volume: 0.1, theme: "older" });
    await settings.set(appArea, { volume: 0.2, theme: "newer" });
    await pass(HALF_A_MINUTE);
    for (const name of copies(fs, "app")) if (name.includes("latest")) fs.files.set(inBackups(name), DAMAGED);
    damage("app");
    expect((await start()).get(appArea)).toEqual({ volume: 0.1, theme: "older" });
    await pass(HALF_A_MINUTE);
    damage("app");
    for (const name of copies(fs, "app")) if (name.includes("rolling")) fs.files.delete(inBackups(name));
    expect((await start()).get(appArea)).toEqual({ volume: 0.1, theme: "older" });
  });

  it("holds nothing that was to be forgotten, also when it was being written", async () => {
    const { fs, start, pass } = timed();
    const settings = await start();
    const write = fs.writeAtomic.bind(fs);
    let letGo = (): void => undefined;
    fs.writeAtomic = async (path, text) => {
      if (path.includes("latest")) await new Promise<void>((resolve) => (letGo = resolve));
      return write(path, text);
    };
    await settings.set(channelArea, { channel: "zoe" });
    await pass(HALF_A_MINUTE);
    const forgetting = settings.setAndForget(channelArea, { channel: "" });
    await pass(0);
    letGo();
    await forgetting;
    expect([...fs.files.values()].filter((text) => text.includes("zoe"))).toEqual([]);
  });

  it("a list of people has its one backup again within 10 minutes, and never a second", async () => {
    const list = defineArea<{ ids: string[] }>({
      name: "people",
      version: 1,
      oneBackup: true,
      defaults: { ids: [] },
      parse: (data) => data as { ids: string[] },
    });
    const { fs, start, pass, damage } = timed({}, [list]);
    const settings = await start();
    await settings.set(list, { ids: ["ann"] });
    await settings.set(list, { ids: ["ann", "bob"] });
    await pass(10 * 60_000);
    expect(copies(fs, "people")).toHaveLength(1);
    damage("people");
    expect((await start()).get(list)).toEqual({ ids: ["ann", "bob"] });
  });
});

describe("settings: profile export and import", () => {
  it("keeps what is running as it is when a file or a backup takes an area's place (FIXC3-1)", async () => {
    interface Show {
      name: string;
      running: boolean;
    }
    const show = defineArea<Show>({
      name: "show",
      version: 1,
      defaults: { name: "", running: false },
      parse: (data) => data as Show,
      keepRunning: (next, now) => ({ ...next, running: now.running }),
    });
    const { fs, clock } = setup();
    const settings = createSettings({ root: ROOT, clock, logger: silentLogger, areas: [show], fs });
    await settings.open();
    await settings.set(show, { name: "Monday", running: true });
    const [monday] = await settings.backupNow();
    const text = JSON.stringify(settings.exportProfile());
    await settings.set(show, { name: "Tuesday", running: false });
    await settings.importProfile(text);
    expect(settings.get(show)).toEqual({ name: "Monday", running: false });
    await settings.set(show, { name: "Tuesday", running: false });
    await settings.restoreBackups([monday!]);
    expect(settings.get(show)).toEqual({ name: "Monday", running: false });
    expect(readDoc(fs, at("show.json"))).toEqual({ schemaVersion: 1, data: { name: "Monday", running: false } });
  });

  it("never brings in the parts that stay on one PC, whatever a file says", async () => {
    const assistants = defineArea<{ enabled: boolean }>({
      name: "assistants",
      version: 1,
      defaults: { enabled: false },
      parse: (data) => data as { enabled: boolean },
    });
    const { fs, clock } = setup();
    const settings = createSettings({ root: ROOT, clock, logger: silentLogger, areas: [appArea, assistants], fs });
    await settings.open();
    const text = JSON.stringify({
      format: "showsteward-profile",
      formatVersion: 1,
      exportedAt: "",
      // Skipped before it is looked at: from a newer version, it must not stop the rest either.
      areas: { app: { schemaVersion: 3, data: { volume: 0.4, theme: "x" } }, assistants: { schemaVersion: 9, data: { enabled: true } } },
    });
    expect(settings.inspectProfile(text)).toMatchObject({ areas: ["app"], unknown: ["assistants"] });
    expect(await settings.importProfile(text)).toEqual({ imported: ["app"], skipped: ["assistants"] });
    expect(settings.get(assistants)).toEqual({ enabled: false });
  });

  it("validates imports all-or-nothing: marker, size, versions, data; migrates older areas and skips unknown ones", async () => {
    const { fs, settings } = createSettingsWithLimit(2_000);
    await settings.open();
    await settings.set(channelArea, { channel: "before" });
    const profile = (areas: Record<string, unknown>, extra: object = {}): string =>
      JSON.stringify({ format: "showsteward-profile", formatVersion: 1, exportedAt: "", areas, ...extra });

    const rejects = async (text: string, code: string): Promise<void> => {
      await expect(settings.importProfile(text)).rejects.toMatchObject({ code });
    };
    await rejects(JSON.stringify({ format: "something-else", formatVersion: 1, areas: {} }), "profile-invalid");
    await rejects(profile({}, { formatVersion: 2 }), "profile-too-new");
    await rejects(profile({ channel: { schemaVersion: 1, data: { channel: "x".repeat(3_000) } } }), "profile-too-large");
    await rejects(profile({ channel: { schemaVersion: 1, data: { channel: "after" } }, app: { schemaVersion: 4, data: {} } }), "profile-too-new");
    await rejects(profile({ channel: { schemaVersion: 1, data: { channel: "after" } }, app: { schemaVersion: 3, data: { volume: "x" } } }), "profile-invalid");
    await rejects(profile({ channel: { schemaVersion: 1, data: { channel: "after", refreshToken: "r" } } }), "credential-in-settings");
    expect(settings.get(channelArea)).toEqual({ channel: "before" });

    const ok = await settings.importProfile(profile({ app: { schemaVersion: 1, data: { vol: 25 } }, plugins: { schemaVersion: 1, data: {} } }));
    expect(ok).toEqual({ imported: ["app"], skipped: ["plugins"] });
    expect(settings.get(appArea)).toEqual({ volume: 0.25, theme: "dark" });
    expect(readDoc(fs, at("app.json"))).toMatchObject({ schemaVersion: 3 });
  });
});

function createSettingsWithLimit(maxProfileBytes: number) {
  const fs = createMemoryFileSystem();
  const clock = { now: () => new Date(Date.UTC(2026, 11, 17)) };
  return { fs, settings: createSettings({ root: ROOT, clock, logger: silentLogger, areas: [appArea, channelArea], fs, maxProfileBytes }) };
}

describe("settings: backups and restore (X-14)", () => {
  it("lists backups newest first, restores one after backing up what is there, and the restore can be undone", async () => {
    const { fs, clock, settings } = setup({
      [at("app.json")]: doc(3, { volume: 0.9, theme: "now" }),
      [inBackups(backupName("app", "20261215T100000000Z", "rolling"))]: doc(1, { vol: 20 }), // older schema: migrated on the way back
      [inBackups(backupName("channel", "20261216T100000000Z", "pre-import"))]: doc(1, { channel: "then" }),
      [inBackups(backupName("plugins", "20261216T100000000Z", "rolling"))]: doc(1, {}), // an area this version does not know
    });
    await settings.open();
    const seen: number[] = [];
    settings.subscribe(appArea, (v) => seen.push(v.volume));

    expect((await settings.listBackups()).map((b) => `${b.area}:${b.reason}`)).toEqual(["channel:pre-import", "app:rolling"]);
    expect(await settings.readBackup("app.20261215T100000000Z.rolling.json")).toEqual({ area: "app", value: { volume: 0.2, theme: "dark" } });

    clock.ms += 60_000;
    const done = await settings.restoreBackups(["app.20261215T100000000Z.rolling.json"]);
    expect(done.restored).toEqual(["app"]);
    expect(done.backups).toEqual([expect.stringMatching(/^app\.\d{8}T\d{9}Z\.pre-restore\.json$/)]);
    expect(settings.get(appArea)).toEqual({ volume: 0.2, theme: "dark" });
    expect(seen).toEqual([0.2]);
    expect(readDoc(fs, at("app.json"))).toEqual({ schemaVersion: 3, data: { volume: 0.2, theme: "dark" } });
    // The pre-restore backup holds what was there, so restoring it undoes the restore.
    clock.ms += 60_000;
    await settings.restoreBackups(done.backups);
    expect(settings.get(appArea)).toEqual({ volume: 0.9, theme: "now" });
  });

  it("refuses a damaged, missing, unknown or doubled backup and changes nothing", async () => {
    const { fs, settings } = setup({
      [at("app.json")]: doc(3, { volume: 0.9, theme: "now" }),
      [inBackups(backupName("app", "20261215T100000000Z", "rolling"))]: "not json",
      [inBackups(backupName("app", "20261216T100000000Z", "rolling"))]: doc(9, { volume: 1, theme: "future" }),
      [inBackups(backupName("app", "20261216T110000000Z", "rolling"))]: doc(3, { volume: 0.1, theme: "a" }),
      [inBackups(backupName("app", "20261216T120000000Z", "manual"))]: doc(3, { volume: 0.3, theme: "b" }),
    });
    await settings.open();
    const before = backupFiles(fs).length;
    const refused = async (names: string[], text: RegExp): Promise<void> => {
      const err = await settings.restoreBackups(names).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SettingsError);
      expect((err as SettingsError).code).toBe("backup-invalid");
      expect((err as Error).message).toMatch(text);
    };
    await refused(["app.20261215T100000000Z.rolling.json"], /damaged/);
    await refused(["app.20261216T100000000Z.rolling.json"], /newer ShowSteward/);
    await refused(["app.20261214T100000000Z.rolling.json"], /no longer there/);
    await refused(["../app.json"], /not one ShowSteward can use/);
    await refused(["app.20261216T110000000Z.rolling.json", "app.20261216T120000000Z.manual.json"], /one backup for each/);
    expect(settings.get(appArea)).toEqual({ volume: 0.9, theme: "now" });
    expect(backupFiles(fs)).toHaveLength(before);
  });

  it("replaceAreas (S-02 switching profile): all or nothing, a backup of each first, then `before`, then the new values", async () => {
    const { fs, settings } = setup({ [at("app.json")]: doc(3, { volume: 0.9, theme: "now" }) });
    await settings.open();
    const heard: string[] = [];
    settings.onReplaced((areas) => heard.push(...areas));

    // A damaged document changes nothing, and `before` never runs.
    let ran = 0;
    const before = (): Promise<void> => {
      ran++;
      return Promise.resolve();
    };
    await expect(settings.replaceAreas({ app: { schemaVersion: 3, data: { volume: "loud" } } }, { reason: "pre-switch", before })).rejects.toMatchObject({
      code: "profile-invalid",
    });
    expect(ran).toBe(0);
    // `before` throwing (the undo record not written) changes nothing either.
    const failing = (): Promise<void> => Promise.reject(new Error("no undo record"));
    await expect(settings.replaceAreas({ app: { schemaVersion: 2, data: { volume: 0.1 } } }, { reason: "pre-switch", before: failing })).rejects.toThrow(
      "no undo record",
    );
    expect(settings.get(appArea)).toEqual({ volume: 0.9, theme: "now" });

    // An older document is brought to this version first.
    expect(await settings.replaceAreas({ app: { schemaVersion: 2, data: { volume: 0.1 } } }, { reason: "pre-switch", before })).toEqual(["app"]);
    expect(ran).toBe(1);
    expect(settings.get(appArea)).toEqual({ volume: 0.1, theme: "dark" });
    expect(heard).toEqual(["app"]);
    expect(backupFiles(fs).filter((n) => n.endsWith(".pre-switch.json")).length).toBeGreaterThanOrEqual(1);
    expect(readDoc(fs, at("app.json"))).toEqual({ schemaVersion: 3, data: { volume: 0.1, theme: "dark" } });
  });
});

describe("settings: the four ways whole areas are replaced (DUP-03)", () => {
  const app = doc(3, { volume: 0.9, theme: "mine" });
  const channel = doc(1, { channel: "mine" });
  const next = { app: { schemaVersion: 3, data: { volume: 0.1, theme: "new" } }, channel: { schemaVersion: 1, data: { channel: "new" } } };
  const stored = ["app.20261215T100000000Z.rolling.json", "channel.20261215T100000000Z.rolling.json"];
  const ways: [string, (s: Settings) => Promise<unknown>, string, Record<string, unknown>][] = [
    [
      "an import",
      (s) => s.importProfile(JSON.stringify({ format: "showsteward-profile", formatVersion: 1, exportedAt: "", areas: next })),
      "pre-import",
      { app: next.app.data, channel: next.channel.data },
    ],
    ["a restore", (s) => s.restoreBackups(stored), "pre-restore", { app: next.app.data, channel: next.channel.data }],
    ["a profile", (s) => s.replaceAreas(next, { reason: "pre-switch" }), "pre-switch", { app: next.app.data, channel: next.channel.data }],
    ["Start fresh", (s) => s.resetToDefaults(["app", "channel"]), "pre-reset", { app: appArea.defaults, channel: channelArea.defaults }],
  ];

  function world() {
    const files = {
      [at("app.json")]: app,
      [at("channel.json")]: channel,
      [inBackups(stored[0]!)]: doc(3, next.app.data),
      [inBackups(stored[1]!)]: doc(1, next.channel.data),
    };
    const fs = createMemoryFileSystem(files);
    /** Files written, in order; `onBackup` runs before each backup is. */
    const written: string[] = [];
    const hook = { onBackup: (_file: string): void => undefined };
    const settings = createSettings({
      root: ROOT,
      clock: { now: () => new Date(Date.UTC(2026, 11, 17, 10)) },
      logger: silentLogger,
      areas: [appArea, channelArea],
      fs: {
        ...fs,
        async writeAtomic(path, text) {
          if (path.startsWith(join(ROOT, "backups"))) hook.onBackup(basename(path));
          written.push(basename(path));
          await fs.writeAtomic(path, text);
        },
      },
    });
    return { fs, settings, written, hook };
  }

  for (const [name, replace, reason, after] of ways) {
    it(`${name}: every backup is written before anything is swapped, and one that fails leaves it all as it was`, async () => {
      const { fs, settings, written, hook } = world();
      await settings.open();
      const heard: string[] = [];
      settings.subscribe(appArea, () => heard.push("app"));
      settings.subscribe(channelArea, () => heard.push("channel"));
      settings.onReplaced((areas) => heard.push(`replaced ${areas.join(" ")}`));

      // The second area's backup fails: the first is not swapped either, in memory or on the disk.
      hook.onBackup = (file) => {
        if (file.startsWith("channel.")) throw new Error("the disk is full");
      };
      const failure = await replace(settings).catch((err: unknown) => err as { code?: string; message?: string });
      expect(failure).toMatchObject({ code: "write-failed" });
      expect((failure as { message?: string }).message).toContain("nothing was changed");
      expect([settings.get(appArea), settings.get(channelArea), heard]).toEqual([{ volume: 0.9, theme: "mine" }, { channel: "mine" }, []]);
      expect([fs.files.get(at("app.json")), fs.files.get(at("channel.json"))]).toEqual([app, channel]);

      // Now it works, and one area changes after its own backup, while the other's is made: what was really replaced is backed up too.
      written.length = 0;
      hook.onBackup = (file) => {
        if (!file.startsWith("channel.")) return;
        hook.onBackup = () => undefined;
        void settings.set(appArea, { volume: 0.4, theme: "late" });
      };
      await replace(settings);
      expect({ app: settings.get(appArea), channel: settings.get(channelArea) }).toEqual(after);
      expect([readDoc(fs, at("app.json")), readDoc(fs, at("channel.json"))]).toMatchObject([{ data: after.app }, { data: after.channel }]);
      expect(heard).toEqual(["app", "app", "channel", "replaced app channel"]);
      const made = backupFiles(fs).filter((f) => f.includes(`.${reason}`));
      const held = made.map((f) => (readDoc(fs, inBackups(f)) as { data: unknown }).data);
      expect(held).toEqual(expect.arrayContaining([{ volume: 0.9, theme: "mine" }, { volume: 0.4, theme: "late" }, { channel: "mine" }]));
      // Both backups come before either file is written over with the new values.
      const lastFirstBackup = written.findIndex((f) => f.startsWith("channel.") && f.includes(reason));
      expect(lastFirstBackup).toBeGreaterThan(-1);
      expect(written.indexOf("channel.json")).toBeGreaterThan(lastFirstBackup);
    });
  }
});

describe("settings: a file that can't be read or saved (CORE-2, CORE-7)", () => {
  const busy = (): Error => Object.assign(new Error("EBUSY"), { code: "EBUSY" });

  /** Settings whose disk can be told to fail, and whose waits are run by hand. */
  function faulty(files: Record<string, string>) {
    const fs = createMemoryFileSystem(files);
    const fail = { read: false, rename: false, write: false };
    const waiting: { run: () => void; ms: number }[] = [];
    const main = (path: string): boolean => path === at("app.json");
    const settings = createSettings({
      root: ROOT,
      clock: { now: () => new Date(Date.UTC(2026, 11, 17, 10)) },
      logger: silentLogger,
      areas: [appArea, channelArea],
      fs: {
        ...fs,
        readText: (path) => (fail.read && main(path) ? Promise.reject(busy()) : fs.readText(path)),
        rename: (from, to) => (fail.rename ? Promise.reject(busy()) : fs.rename(from, to)),
        writeAtomic: (path, text) => (fail.write && main(path) ? Promise.reject(busy()) : fs.writeAtomic(path, text)),
      },
      schedule: (run, ms) => {
        // The copy of what was saved last has tests of its own.
        if (ms === LATEST_AFTER_MS) return () => undefined;
        const item = { run, ms };
        waiting.push(item);
        return () => void (waiting.includes(item) && waiting.splice(waiting.indexOf(item), 1));
      },
    });
    /** Runs the next wait, and lets what it started finish. */
    const tick = async (): Promise<number | undefined> => {
      const next = waiting.shift();
      next?.run();
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      return next?.ms;
    };
    return { fs, fail, settings, tick, waiting };
  }
  const good = doc(3, { volume: 0.9, theme: "mine" });
  const old = doc(3, { volume: 0.2, theme: "old" });
  const backup = "app.20261216T100000000Z.rolling.json";

  it("a locked file is left as it is: the area runs on its backup, can't be changed, and comes back when the lock goes", async () => {
    const { fs, fail, settings, tick, waiting } = faulty({ [at("app.json")]: good, [inBackups(backup)]: old });
    fail.read = true;
    await settings.open();
    expect(settings.status(appArea)).toEqual({ state: "unreadable", backup });
    expect(settings.get(appArea)).toEqual({ volume: 0.2, theme: "old" });
    await expect(settings.set(appArea, { volume: 0.1, theme: "x" })).rejects.toMatchObject({ code: "unreadable" });
    await expect(settings.resetToDefaults(["app"])).rejects.toMatchObject({ code: "unreadable" });
    await expect(settings.restoreBackups([backup])).rejects.toMatchObject({ code: "unreadable" });
    await settings.flush();
    expect(fs.files.get(at("app.json"))).toBe(good);
    expect([...fs.files.keys()].filter((p) => p.includes("corrupt"))).toEqual([]);

    await tick(); // Still locked: tried again later.
    expect(settings.status(appArea).state).toBe("unreadable");
    const heard: unknown[] = [];
    const replaced: string[][] = [];
    settings.subscribe(appArea, (v) => heard.push(v));
    settings.onReplaced((areas) => replaced.push([...areas]));
    fail.read = false;
    await tick();
    expect(settings.status(appArea)).toEqual({ state: "loaded" });
    expect(heard).toEqual([{ volume: 0.9, theme: "mine" }]);
    expect(replaced).toEqual([["app"]]);
    expect(waiting).toEqual([]);
    await settings.set(appArea, { volume: 0.1, theme: "x" });
    expect(readDoc(fs, at("app.json"))).toMatchObject({ data: { volume: 0.1, theme: "x" } });
  });

  it("a damaged file that can't be moved aside is not written over", async () => {
    const { fs, fail, settings, tick } = faulty({ [at("app.json")]: "{ damaged", [inBackups(backup)]: old });
    fail.rename = true;
    await settings.open();
    expect(settings.status(appArea)).toEqual({ state: "unreadable", backup });
    await expect(settings.set(appArea, { volume: 0.1, theme: "x" })).rejects.toMatchObject({ code: "unreadable" });
    expect(fs.files.get(at("app.json"))).toBe("{ damaged");
    fail.rename = false;
    await tick();
    expect(settings.status(appArea)).toMatchObject({ state: "restored", backup });
    expect([...fs.files.values()]).toContain("{ damaged");
  });

  it("a save that failed is tried again by itself, later each time, and once more at flush", async () => {
    const { fs, fail, settings, tick } = faulty({ [at("app.json")]: good });
    await settings.open();
    fail.write = true;
    await expect(settings.set(appArea, { volume: 0.1, theme: "x" })).rejects.toMatchObject({ code: "write-failed" });
    expect(settings.unsavedAreas()).toEqual(["app"]);
    expect([await tick(), await tick()]).toEqual([5_000, 15_000]);
    fail.write = false;
    expect(await tick()).toBe(60_000);
    expect(settings.unsavedAreas()).toEqual([]);
    expect(readDoc(fs, at("app.json"))).toMatchObject({ data: { theme: "x" } });

    fail.write = true;
    await expect(settings.set(appArea, { volume: 0.1, theme: "last" })).rejects.toMatchObject({ code: "write-failed" });
    fail.write = false;
    await settings.flush();
    expect(readDoc(fs, at("app.json"))).toMatchObject({ data: { theme: "last" } });
  });
});

describe("settings: an area with one backup (a list of people)", () => {
  const listArea = defineArea<{ ids: string[] }>({
    name: "seen-chatters",
    version: 1,
    oneBackup: true,
    defaults: { ids: [] },
    parse: (data) => data as { ids: string[] },
  });
  const HOUR = 60 * 60_000;
  const list = (ids: string[]): string => `${JSON.stringify({ schemaVersion: 1, data: { ids } }, null, 2)}\n`;
  function people(files: Record<string, string> = {}) {
    const { fs, clock } = setup(files);
    const settings = createSettings({ root: ROOT, clock, logger: silentLogger, areas: [listArea, appArea], fs, schedule: () => () => undefined });
    const copies = (): string[] => backupFiles(fs).filter((n) => n.startsWith("seen-chatters."));
    return { fs, clock, settings, copies };
  }
  const old = (stamp: string): string => inBackups(backupName("seen-chatters", stamp, "rolling"));

  it("clears the older copies kept before, the first time, and leaves other areas' alone", async () => {
    const { fs, settings, copies } = people({
      [at("seen-chatters.json")]: list(["now"]),
      [old("20261101T100000000Z")]: list(["gone-1"]),
      [old("20261201T100000000Z")]: list(["gone-2"]),
      [inBackups(backupName("app", "20261101T100000000Z", "rolling"))]: doc(3, { volume: 0.1, theme: "a" }),
      [inBackups(backupName("app", "20261102T100000000Z", "rolling"))]: doc(3, { volume: 0.2, theme: "a" }),
    });
    await settings.open();
    expect(copies()).toHaveLength(1);
    expect(fs.files.get(inBackups(copies()[0]!))).toBe(list(["now"]));
    expect(backupFiles(fs).filter((n) => n.startsWith("app."))).toHaveLength(2);
  });

  it("keeps one, of what was saved and not of what it replaced, and a damaged file comes back from it", async () => {
    const { fs, clock, settings, copies } = people();
    await settings.open();
    await settings.set(listArea, { ids: ["ann"] });
    for (const id of ["bob", "cat", "dan"]) {
      clock.ms += 2 * HOUR;
      await settings.set(listArea, { ids: [id] });
      expect(copies()).toHaveLength(1);
      expect(fs.files.get(inBackups(copies()[0]!))).toBe(list([id]));
    }
    fs.files.set(at("seen-chatters.json"), "{ cut sho");
    const again = createSettings({ root: ROOT, clock, logger: silentLogger, areas: [listArea], fs });
    await again.open();
    expect(again.get(listArea)).toEqual({ ids: ["dan"] });
  });

  it("setAndForget leaves nothing of what was there: no backup and no damaged copy, also when a save is under way", async () => {
    const { fs, clock, settings, copies } = people({
      [at("seen-chatters.json")]: list(["ann"]),
      [at("seen-chatters.corrupt-20261101T100000000Z.json")]: '{"data":{"ids":["ann"',
    });
    await settings.open();
    await settings.set(listArea, { ids: ["ann", "bob"] });
    clock.ms += 2 * HOUR;
    const saving = settings.set(listArea, { ids: ["ann", "bob", "cat"] });
    await settings.setAndForget(listArea, { ids: [] });
    await saving;
    expect([...fs.files.keys()].filter((p) => p.includes("seen-chatters"))).toEqual([at("seen-chatters.json")]);
    expect(fs.files.get(at("seen-chatters.json"))).toBe(list([]));
    // It carries on as before from there.
    await settings.set(listArea, { ids: ["eve"] });
    expect(copies()).toHaveLength(1);
  });

  it("a backup that can't be deleted is not called forgotten, and is tried again", async () => {
    const { fs, settings, copies } = people({ [at("seen-chatters.json")]: list(["ann"]) });
    await settings.open();
    const remove = fs.remove.bind(fs);
    fs.remove = () => Promise.reject(Object.assign(new Error("locked"), { code: "EBUSY" }));
    await expect(settings.setAndForget(listArea, { ids: [] })).rejects.toMatchObject({ code: "write-failed" });
    expect(settings.unsavedAreas()).toEqual(["seen-chatters"]);
    fs.remove = remove;
    await settings.flush();
    // The one there is now has what is left.
    expect(copies().map((name) => fs.files.get(inBackups(name)))).toEqual([list([])]);
    expect(settings.unsavedAreas()).toEqual([]);
  });
});
