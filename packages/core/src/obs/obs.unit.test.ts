import { describe, expect, it } from "vitest";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import type { Logger } from "../ports/index.js";
import { OBS_PASSWORD_SECRET, obsArea } from "./area.js";
import type { ObsConfigFiles, ObsLocations } from "./discovery.js";
import { createFakeObs, createFakeTime, makeScene } from "./fake-obs.js";
import { COLLECTION_CHANGE_LIMIT_MS, createObs, POLL_MS, type Obs, type ObsState } from "./obs.js";
import type { ObsProcessInfo } from "./process-probe.js";
import { authenticationString } from "./protocol.js";

const HOME = "C:\\Users\\streamer";
const LOCATIONS: ObsLocations = { platform: "win32", home: HOME, appData: `${HOME}\\AppData\\Roaming`, localAppData: `${HOME}\\AppData\\Local` };
const CONFIG = `${HOME}\\AppData\\Roaming\\obs-studio\\plugin_config\\obs-websocket\\config.json`;
const PASSWORD = "hunter2-obs-password";

/** OBS's config.json as OBS writes it. */
const obsConfig = (c: { enabled?: boolean; port?: number; password?: string | null }): string =>
  JSON.stringify({
    alerts_enabled: false,
    auth_required: c.password !== null && c.password !== undefined,
    first_load: false,
    server_enabled: c.enabled ?? true,
    server_password: c.password ?? "",
    server_port: c.port ?? 4455,
  });

/** Records everything logged, fields included, unredacted, to prove the password is never handed to the logger. */
function recordingLogger(lines: string[]): Logger {
  const write = (level: string) => (message: string, fields?: Record<string, unknown>) =>
    void lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: write("debug"), info: write("info"), warn: write("warn"), error: write("error"), child: () => logger };
  return logger;
}

function setup(options: { config?: string | null; probe?: ObsProcessInfo | null } = {}) {
  const time = createFakeTime();
  const obs = createFakeObs();
  const files = new Map<string, string>();
  if (options.config !== null) files.set(CONFIG, options.config ?? obsConfig({}));
  const configFiles: ObsConfigFiles = { readText: (f) => Promise.resolve(files.get(f) ?? null), listDir: () => Promise.resolve([]) };
  const settingsFs: MemoryFileSystem = createMemoryFileSystem();
  const secrets = createMemorySecretStore();
  const logs: string[] = [];
  const registered: string[] = [];
  const logger = recordingLogger(logs);
  const mixed = { inputs: new Set<string>(), muted: false, silentIn: [] as string[] };
  /** When each connection was tried. */
  const tries: number[] = [];
  let probe: ObsProcessInfo | null = options.probe === undefined ? null : options.probe;

  async function boot(): Promise<{ module: Obs; seen: ObsState[] }> {
    const settings = createSettings({ root: "/data/settings", clock: time.clock, logger, areas: [obsArea], fs: settingsFs });
    await settings.open();
    const module = createObs({
      settings,
      secrets,
      clock: time.clock,
      logger,
      registerSecret: (value) => registered.push(value),
      socket: (url, handlers) => {
        tries.push(time.clock.now().getTime());
        return obs.socket(url, handlers);
      },
      configFiles,
      locations: LOCATIONS,
      processProbe: options.probe === undefined ? null : () => Promise.resolve(probe),
      mixed: {
        has: (input) => mixed.inputs.has(input),
        muted: () => mixed.muted,
        silentIn: (_, scene) => mixed.silentIn.includes(scene),
        mute: (_, muted) => Promise.resolve(void (mixed.muted = muted)),
      },
      schedule: time.schedule,
    });
    const seen: ObsState[] = [];
    module.subscribe((s) => seen.push(s));
    await module.start();
    await time.settle();
    return { module, seen };
  }

  return {
    time,
    obs,
    tries,
    mixed,
    files,
    secrets,
    settingsFs,
    logs,
    registered,
    boot,
    setProbe: (next: ObsProcessInfo | null) => void (probe = next),
  };
}

const sceneNames = (m: Obs): string[] => m.state().scenes.map((s) => s.name);

describe("obs: connecting with nothing typed", () => {
  it("answers OBS's password challenge with the password from OBS's settings, which never reaches logs, state or settings", async () => {
    const { boot, obs, logs, registered, settingsFs } = setup({ config: obsConfig({ password: PASSWORD, port: 4466 }) });
    obs.password = PASSWORD;
    obs.port = 4466;
    const { module, seen } = await boot();
    expect(module.state()).toMatchObject({ status: "connected", connection: { port: 4466, passwordSource: "obs" } });
    expect(registered).toContain(PASSWORD);

    const identify = JSON.parse(obs.received[0]!) as { op: number; d: { authentication: string } };
    expect(identify.op).toBe(1);
    expect(identify.d.authentication).toMatch(/^[A-Za-z0-9+/]{43}=$/); // a SHA-256 in base64, not the password
    // Worked out apart from the app, from obs-websocket's description of it.
    expect(authenticationString("pw", "abc", "xyz")).toBe("kPPB6ygZX6j/LzSwyKFzE55IjFZGAp9BC44WmPEBU1Y=");
    await module.switchScene({ sceneName: "BRB" });
    for (const text of [
      logs.join("\n"),
      JSON.stringify(seen),
      JSON.stringify(module.state()),
      obs.received.join("\n"),
      [...settingsFs.files.values()].join("\n"),
    ]) {
      expect(text).not.toContain(PASSWORD);
    }
  });
});

describe("obs: each failure has a plain diagnosis and a fix", () => {
  it("a portable OBS's password is found beside the running program", async () => {
    const root = "D:\\Portable OBS";
    const { boot, obs, files } = setup({
      config: null,
      probe: { running: true, programs: [{ exe: `${root}\\bin\\64bit\\obs64.exe`, args: ["--portable"] }] },
    });
    files.set(`${root}\\config\\obs-studio\\plugin_config\\obs-websocket\\config.json`, obsConfig({ password: PASSWORD }));
    obs.password = PASSWORD;
    const { module } = await boot();
    expect(module.state()).toMatchObject({ status: "connected", connection: { install: "portable", passwordSource: "obs" } });
  });

  it("password needed and not found, then fixed by typing it (kept in the secret store only)", async () => {
    const { boot, obs, secrets, settingsFs } = setup({ config: null });
    obs.password = PASSWORD;
    const { module } = await boot();
    expect(module.state()).toMatchObject({
      status: "waiting",
      problem: { code: "password-needed" },
      connection: { settingsFound: false, passwordSource: "none" },
    });

    await module.configure({ password: PASSWORD });
    expect(module.state()).toMatchObject({ status: "connected", connection: { passwordSource: "typed" } });
    expect(await secrets.get(OBS_PASSWORD_SECRET)).toBe(PASSWORD);
    expect([...settingsFs.files.values()].join("\n")).not.toContain(PASSWORD);
  });

  it("a portable OBS that I close and open again is found again within seconds, however long it was closed", async () => {
    const root = "D:\\Portable OBS";
    const programs = [{ exe: `${root}\\bin\\64bit\\obs64.exe`, args: ["--portable"] }];
    const { boot, obs, files, time, setProbe } = setup({ config: null, probe: { running: true, programs } });
    files.set(`${root}\\config\\obs-studio\\plugin_config\\obs-websocket\\config.json`, obsConfig({ password: PASSWORD }));
    obs.password = PASSWORD;
    const { module } = await boot();
    obs.quit();
    setProbe({ running: false, programs: [] });
    await time.advance(10 * 60_000 + 20_000);
    expect(module.state().problem?.code).toBe("not-running");
    obs.running = true;
    setProbe({ running: true, programs });
    await time.advance(15_000);
    expect(module.state()).toMatchObject({ status: "connected", connection: { install: "portable" } });
  });

  it("an OBS that is not portable is connected to by its own settings, not by those left over from when it was", async () => {
    const root = "D:\\OBS";
    const { boot, obs, files, time } = setup({
      config: obsConfig({ password: PASSWORD }),
      probe: { running: true, programs: [{ exe: `${root}\\bin\\64bit\\obs64.exe`, args: [] }] },
    });
    files.set(`${root}\\config\\obs-studio\\plugin_config\\obs-websocket\\config.json`, obsConfig({ password: "from-years-ago", enabled: false }));
    obs.password = PASSWORD;
    obs.running = false;
    const { module } = await boot(); // Refused, so the program is looked at.
    expect(module.state().problem?.code).toBe("server-off");
    obs.running = true;
    module.retryNow();
    await time.settle();
    expect(module.state()).toMatchObject({ status: "connected", connection: { install: "standard" } });
  });
});

describe("obs: reconnecting", () => {
  it("remembers from one start to the next that an OBS was found here, with the settings an older ShowSteward wrote too", async () => {
    const { boot, obs, time, settingsFs } = setup();
    settingsFs.files.set("/data/settings/obs.json", JSON.stringify({ schemaVersion: 1, data: { enabled: true, port: 4455 } }));
    obs.quit();
    const first = await boot();
    expect(first.module.state()).toMatchObject({ status: "waiting", foundBefore: false });
    obs.launch();
    await time.advance(10_000);
    expect(first.module.state()).toMatchObject({ status: "connected", foundBefore: true, connection: { port: 4455 } });
    first.module.stop();
    obs.quit();
    await time.settle();
    const again = (await boot()).module;
    expect(again.state()).toMatchObject({ status: "waiting", foundBefore: true });
  });
});

describe("obs: control", () => {
  it("sees a stream start that OBS tells of while its last answer about the stream is on its way", async () => {
    const { boot, obs, time } = setup();
    const { module } = await boot();
    obs.received.length = 0;
    obs.setRecording(true);
    while (!obs.received.some((text) => text.includes("GetStreamStatus"))) await Promise.resolve();
    obs.setStreaming(true);
    await time.settle();
    expect(module.state().readings).toMatchObject({ recording: true, streaming: true });
  });
});

describe("obs: changing the scene collection", () => {
  it("is over when a change starts and ends in one go", async () => {
    const { boot, obs, time } = setup();
    const { module } = await boot();
    obs.startCollectionChange();
    obs.endCollectionChange("Charity", [makeScene("Intro"), makeScene("BRB")]);
    await time.settle();
    expect(obs.changingCollection).toBe(false);
    expect(module.state()).toMatchObject({ sceneCollection: "Charity", currentScene: { name: "Intro" } });
    await module.switchScene({ sceneName: "BRB" });
    await time.settle();
    expect(module.state().currentScene).toMatchObject({ name: "BRB" });
  });

  it("asks OBS again after a while when it never says the change has ended, and when it only says it is not ready", async () => {
    const { boot, obs, time } = setup();
    const { module } = await boot();
    obs.startCollectionChange();
    await time.settle();
    obs.endCollectionChange("Charity", [makeScene("Intro")], true);
    await time.advance(COLLECTION_CHANGE_LIMIT_MS - 1_000);
    expect(sceneNames(module)).toHaveLength(3);
    await time.advance(2_000);
    expect(module.state()).toMatchObject({ sceneCollection: "Charity", currentScene: { name: "Intro" } });

    // Connected while the change was already on: only OBS's "not ready" says so.
    const ended: string[] = [];
    module.onEvent((type) => ended.push(type));
    const readings = module.state().readings;
    obs.refuseNotReady(true);
    await time.advance(POLL_MS);
    expect(module.state().readings).toEqual(readings); // not "no longer streaming"
    obs.scenes = [makeScene("Finale")];
    obs.programSceneUuid = obs.scenes[0]!.uuid;
    obs.refuseNotReady(false);
    await time.advance(POLL_MS);
    expect(sceneNames(module)).toEqual(["Finale"]);
    expect(ended).toEqual(["CurrentSceneCollectionChanged"]);
  });
});
