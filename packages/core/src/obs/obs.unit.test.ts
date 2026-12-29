import { describe, expect, it } from "vitest";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import type { Logger } from "../ports/index.js";
import { OBS_PASSWORD_SECRET, obsArea } from "./area.js";
import { OBS_32_WARNING } from "./diagnosis.js";
import type { ObsConfigFiles, ObsLocations } from "./discovery.js";
import { createFakeObs, createFakeTime, makeScene, type FakeObs } from "./fake-obs.js";
import { COLLECTION_CHANGE_LIMIT_MS, createObs, ObsError, POLL_MS, type Obs, type ObsState } from "./obs.js";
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
  it("finds OBS's settings, connects without a password, and shows the scenes in OBS's order", async () => {
    const { boot, obs } = setup();
    const { module } = await boot();
    const state = module.state();
    expect(state).toMatchObject({
      status: "connected",
      problem: null,
      versionWarning: null,
      version: { obs: "33.0.3", webSocket: "5.7.6", rpc: 1 },
      connection: { port: 4455, passwordSource: "none", settingsFound: true, install: "standard" },
      currentScene: { name: "Live Scene" },
      sceneCollection: "Main",
    });
    expect(sceneNames(module)).toEqual(["Starting Soon", "Live Scene", "BRB"]);
    expect(state.mics).toEqual([{ name: "Mic/Aux", uuid: obs.inputs[0]!.uuid, muted: false, live: true }]);
    expect(module.health()).toEqual({ state: "ok", reason: "Connected to OBS 33.0.3." });
    expect(obs.received[0]).not.toContain("authentication");
  });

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
  it("wrong password, then right after OBS's settings change", async () => {
    const { boot, obs, files, time } = setup({ config: obsConfig({ password: "old-password" }) });
    obs.password = PASSWORD;
    const { module } = await boot();
    expect(module.state()).toMatchObject({ status: "waiting", problem: { code: "wrong-password" }, connection: { passwordSource: "obs" } });
    expect(module.state().problem!.fix).toContain("Show Connect Info");
    expect(module.health().state).toBe("degraded");

    files.set(CONFIG, obsConfig({ password: PASSWORD })); // the streamer set a new password in OBS
    await time.advance(2_000);
    expect(module.state().status).toBe("connected");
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

  it("server off, OBS closed, closed or off, port taken, too old, and OBS 32", async () => {
    const closed = (s: FakeObs): void => void (s.running = false);
    const cases: { name: string; prepare: (obs: FakeObs) => void; probe?: ObsProcessInfo | null; config?: string; problem: string }[] = [
      { name: "server off in OBS's settings", config: obsConfig({ enabled: false }), prepare: closed, problem: "server-off" },
      { name: "OBS not running", probe: { running: false, programs: [] }, prepare: closed, problem: "not-running" },
      { name: "OBS running, server not answering", probe: { running: true, programs: [] }, prepare: closed, problem: "server-off" },
      { name: "cannot tell which", prepare: closed, problem: "not-reachable" },
      { name: "another program on the port", prepare: (obs) => void (obs.portHeldBy = "other"), problem: "port-in-use" },
      { name: "OBS 31", prepare: (obs) => void (obs.obsVersion = "31.1.2"), problem: "too-old" },
    ];
    for (const c of cases) {
      const s = setup({ probe: c.probe, config: c.config });
      c.prepare(s.obs);
      const { module } = await s.boot();
      const state = module.state();
      expect(state.status, c.name).toBe("waiting");
      expect(state.problem?.code, c.name).toBe(c.problem);
      expect(state.problem?.message.length, c.name).toBeGreaterThan(10);
      expect(state.problem?.fix.length, c.name).toBeGreaterThan(10);
      expect(`${state.problem?.message} ${state.problem?.fix}`, c.name).not.toMatch(/\u2014/);
      expect(s.obs.connected, c.name).toBe(false);
      // OBS closed is no fault (decision 62): "off", closed; the Core makes it a warning while live (app/health.ts).
      expect(module.health().state, c.name).toBe(c.problem === "not-running" ? "off" : "degraded");
      if (c.problem === "not-running") expect(module.health().off, c.name).toBe("closed");
    }

    const old = setup();
    old.obs.obsVersion = "31.1.2";
    const { module: tooOld } = await old.boot();
    expect(tooOld.state()).toMatchObject({
      problem: { message: "Your OBS is too old.", fix: expect.stringContaining("You have OBS 31.1.2. ShowSteward needs OBS 32 or later") as string },
      version: { obs: "31.1.2" },
    });

    const s32 = setup();
    s32.obs.obsVersion = "32.0.4";
    const { module: on32 } = await s32.boot();
    expect(on32.state()).toMatchObject({ status: "connected", versionWarning: OBS_32_WARNING });
    expect(on32.health()).toEqual({ state: "ok", reason: `Connected to OBS 32.0.4. ${OBS_32_WARNING}` });
  });
});

describe("obs: reconnecting", () => {
  it("notices OBS closing, says so on every action, backs off, and reconnects when OBS starts again", async () => {
    const { boot, obs, time, tries } = setup({ probe: { running: false, programs: [] } });
    const { module } = await boot();
    expect(module.state().status).toBe("connected");

    tries.length = 0;
    const closed = time.clock.now().getTime();
    obs.quit();
    await time.settle();
    expect(module.state()).toMatchObject({ status: "connecting", scenes: [], currentScene: null, readings: null });

    await time.advance(1_000); // first retry: refused
    expect(module.state()).toMatchObject({ status: "waiting", problem: { code: "not-running", message: "OBS is not open." } });

    await time.advance(48_000);
    expect(tries.map((at, i) => at - (tries[i - 1] ?? closed))).toEqual([1_000, 1_000, 2_000, 5_000, 10_000, 15_000, 15_000]);

    await expect(module.switchScene({ sceneName: "BRB" })).rejects.toEqual(
      new ObsError("not-connected", `ShowSteward could not switch the scene. ${module.state().problem!.message}`),
    );
    await expect(module.setInputMuted({ inputName: "Mic/Aux" }, true)).rejects.toMatchObject({ code: "not-connected" });

    obs.launch();
    await time.advance(15_000);
    expect(module.state()).toMatchObject({ status: "connected", problem: null, currentScene: { name: "Live Scene" } });
    expect(sceneNames(module)).toEqual(["Starting Soon", "Live Scene", "BRB"]);
  });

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
    expect((await boot()).module.state()).toMatchObject({ status: "waiting", foundBefore: true });
  });

  it("does not reconnect by itself after OBS removes ShowSteward, and stops cleanly", async () => {
    const { boot, obs, time } = setup();
    const { module } = await boot();
    const attempts = obs.connectionAttempts;
    obs.kick();
    await time.advance(60_000);
    expect(obs.connectionAttempts).toBe(attempts);
    expect(module.state()).toMatchObject({ status: "waiting", nextAttemptAt: null });
    module.retryNow();
    await time.settle();
    expect(module.state().status).toBe("connected");

    module.stop();
    await time.settle();
    expect(obs.connected).toBe(false);
    expect(module.state().status).toBe("off");
  });
});

describe("obs: control", () => {
  it("keeps the scene list in step with OBS and switches scenes for every surface", async () => {
    const { boot, obs, time } = setup();
    const { module, seen } = await boot();
    const other: ObsState[] = [];
    module.subscribe((s) => other.push(s));

    obs.addScene("Ending");
    await time.settle();
    expect(sceneNames(module)).toEqual(["Starting Soon", "Live Scene", "BRB", "Ending"]);
    obs.renameScene("BRB", "Be Right Back");
    obs.removeScene("Starting Soon");
    await time.settle();
    expect(sceneNames(module)).toEqual(["Live Scene", "Be Right Back", "Ending"]);

    obs.switchScene("Ending"); // switched in OBS itself
    await time.settle();
    expect(module.state().currentScene?.name).toBe("Ending");

    const brb = module.state().scenes.find((s) => s.name === "Be Right Back")!;
    await module.switchScene({ sceneUuid: brb.uuid });
    await time.settle();
    expect(obs.programSceneUuid).toBe(brb.uuid);
    expect(seen.at(-1)?.currentScene).toEqual(brb);
    expect(other.at(-1)?.currentScene).toEqual(brb);

    await expect(module.switchScene({ sceneName: "Nope" })).rejects.toMatchObject({
      code: "not-found",
      message: 'ShowSteward could not switch the scene. OBS has no scene called "Nope".',
    });
  });

  it("shows and hides sources and mutes inputs, with the mic warning following OBS", async () => {
    const { boot, obs, time, mixed } = setup();
    const { module } = await boot();
    const live = obs.scenes[1]!;

    await module.setSourceVisible({ sceneName: "Live Scene", sourceName: "Chat Box" }, false);
    expect(live.items.find((i) => i.sourceName === "Chat Box")!.enabled).toBe(false);
    expect((await module.getSceneItems({ sceneName: "Live Scene" })).map((i) => [i.sourceName, i.enabled])).toEqual([
      ["Webcam", true],
      ["Game Capture", true],
      ["Chat Box", false],
    ]);
    await expect(module.setSourceVisible({ sceneName: "Live Scene", sourceName: "Ghost" }, true)).rejects.toMatchObject({ code: "not-found" });

    obs.stream.outputActive = true;
    await module.setInputMuted({ inputName: "Mic/Aux" }, true);
    await time.advance(POLL_MS);
    expect(module.state().mics[0]?.muted).toBe(true);
    expect(module.state().warnings.map((w) => w.code)).toEqual(["mic-muted"]);
    expect(module.health()).toMatchObject({ state: "degraded", reason: 'Your microphone "Mic/Aux" is muted in OBS while you are live.' });

    // Muted because the mixer has its sound (decision 81): viewers hear it, so there is nothing to warn about.
    mixed.inputs = new Set(["Mic/Aux", module.state().mics[0]!.uuid]);
    module.mixedChanged();
    expect(module.state()).toMatchObject({ warnings: [], mics: [{ muted: false }] });
    expect(await module.isInputMuted({ inputName: "Mic/Aux" })).toBe(false);
    // Every way to mute it mutes it there, and OBS's own stays as it is: unmuted, viewers would hear it twice.
    await module.setInputMuted({ inputName: "Mic/Aux" }, true);
    module.mixedChanged();
    expect([mixed.muted, await module.isInputMuted({ inputUuid: module.state().mics[0]!.uuid })]).toEqual([true, true]);
    expect(module.state()).toMatchObject({ warnings: [{ code: "mic-muted" }], mics: [{ muted: true }] });
    // Kept out of the scene on air there: nobody hears it, muted or not, and that is as the streamer set it.
    mixed.silentIn = [module.state().currentScene!.uuid];
    module.mixedChanged();
    expect(module.state()).toMatchObject({ warnings: [], mics: [{ muted: true, live: false, notInScene: true }] });
    mixed.silentIn = [];
    module.mixedChanged();
    expect(module.state()).toMatchObject({ warnings: [{ code: "mic-muted" }], mics: [{ live: true }] });
    expect(module.state().mics[0]).not.toHaveProperty("notInScene");
    expect(await module.toggleInputMute({ inputName: "Mic/Aux" })).toBe(false);
    expect([mixed.muted, obs.inputs.find((i) => i.name === "Mic/Aux")!.muted]).toEqual([false, true]);
    mixed.inputs.clear();
    await time.advance(POLL_MS);
    expect(module.state().warnings).toHaveLength(1);

    expect(await module.toggleInputMute({ inputName: "Mic/Aux" })).toBe(false);
    await time.settle();
    expect(module.state().warnings).toEqual([]);
    expect(module.health().state).toBe("ok");
  });
});

describe("obs: changing the scene collection", () => {
  it("sends OBS nothing until the change has ended, refuses a press with a plain reason, and then reads everything once", async () => {
    const { boot, obs, time } = setup();
    const { module, seen } = await boot();
    const heard: string[] = [];
    module.onEvent((type) => heard.push(type));
    const stopMeters = module.watchMeters(() => undefined);
    await time.settle();

    const before = { frames: obs.received.length, states: seen.length };
    obs.startCollectionChange();
    await time.advance(10 * POLL_MS);
    stopMeters();
    const busy = "OBS is changing its scene collection or still starting. Try again in a moment.";
    await expect(module.switchScene({ sceneName: "BRB" })).rejects.toEqual(new ObsError("busy", `ShowSteward could not switch the scene. ${busy}`));
    await expect(module.call("GetSceneList")).rejects.toMatchObject({ code: "busy" });
    await time.settle();
    expect(obs.received.slice(before.frames)).toEqual([]);
    expect(seen.length).toBe(before.states); // no half-empty list of scenes
    expect(heard).toEqual([]);

    const asked = obs.requests.length;
    obs.endCollectionChange("Charity", [makeScene("Intro"), makeScene("BRB")]);
    await time.settle();
    expect(heard).toEqual(["CurrentSceneCollectionChanged", "CurrentProgramSceneChanged"]);
    expect(module.state()).toMatchObject({ sceneCollection: "Charity", currentScene: { name: "Intro" } });
    expect(sceneNames(module)).toEqual(["Intro", "BRB"]);
    const reads = obs.requests.slice(asked);
    for (const type of ["GetSceneList", "GetInputList", "GetSceneCollectionList", "GetStats"]) expect(reads.filter((r) => r === type)).toEqual([type]);
    // The meters were let go meanwhile: OBS hears of it now.
    expect(obs.received.slice(before.frames).filter((text) => (JSON.parse(text) as { op: number }).op === 3)).toHaveLength(1);
    await module.switchScene({ sceneName: "BRB" });
  });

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

  it("starts afresh when OBS closes in the middle of a change", async () => {
    const { boot, obs, time } = setup();
    const { module } = await boot();
    obs.startCollectionChange();
    await time.settle();
    obs.quit();
    await time.settle();
    expect(module.state().status).not.toBe("connected");
    obs.endCollectionChange("Main", [makeScene("Intro")]);
    obs.launch();
    await time.advance(2_000);
    expect(sceneNames(module)).toEqual(["Intro"]);
  });
});
