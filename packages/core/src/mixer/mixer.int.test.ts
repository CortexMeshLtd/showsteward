/**
 * The mixer against a fake engine that speaks the real protocol over real sockets (fake-engine.ts) and the fake OBS. The rule it is
 * judged by: the streamer is never silent. Each way to be silent is tried: the engine killed, hung or unable to start, its page or
 * its source in OBS gone, OBS started again, the Core started again after a crash, and ShowSteward closing.
 */
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import {
  MIX_SOURCE_NAME,
  MIX_SYNC_OFFSET_MS,
  MIXER_ENGINE_ENV,
  MIXER_ENGINE_VERSION,
  MUSIC_SOURCE_NAME,
  mixerStateSchema,
  type MixerChannel,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { createMusicObsSource } from "../music-audio/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, makeScene, type FakeInput, type FakeObs } from "../obs/testing.js";
import {
  obsSourcesArea,
  settingsMonitoringMemory,
  settingsMusicSourceMemory,
  settingsMusicVodMemory,
  settingsSceneMemory,
  settingsSourceMemory,
} from "../obs-sources/index.js";
import { silentLogger, systemClock, systemSchedule, type Logger, type Schedule } from "../ports/index.js";
import { freePort, pretendTime, until, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { mixerArea, mixerHereArea } from "./area.js";
import { createEngineLink, MIXER_KEYS_SECRET, type LinkState } from "./engine-link.js";
import { fakeEngines, type FakeEngines } from "./fake-engine.js";
import { createMixer, type MixerTimes } from "./mixer.js";

const FAST: Partial<MixerTimes> = {
  connect: 20_000,
  start: 3_000,
  poll: 15,
  reconnect: 400,
  stop: 500,
  socketGrace: 150,
  pageGrace: 150,
  refresh: 250,
  sayStopped: 500,
  pageWait: 1_200,
  borrow: 250,
  borrowMost: 900,
  send: 5,
  retry: 60,
  hold: 1_500,
};
/** All of it runs on a pretend clock: the mixer, the engine, OBS and its browser. */
let time: PretendTime;
beforeEach(() => {
  time = pretendTime();
});
const soon = (check: () => unknown, within = 5_000): Promise<void> => time.sees(check, 10, within);
/** Moves time for as long as what is asked of it takes. */
const driven = <T extends object>(it: T): T => time.driven(it, 10);

/** Where each test's engine is looked for and started first. */
let PORT = 0;
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0).reverse()) await undo();
  time.restore();
});

/** What outlives a Core: the files, the secrets, the engine and OBS. */
interface World {
  fs: ReturnType<typeof createMemoryFileSystem>;
  secrets: ReturnType<typeof createMemorySecretStore>;
  engines: FakeEngines;
  fake: FakeObs;
  /** OBS loads browser sources. Off: it shows its error page. */
  loads: boolean;
}

function world(): World {
  const fake = createFakeObs();
  // As a streamer has it: one of theirs is muted already.
  fake.inputs.push({ name: "Voice chat", uuid: "11111111-0000-4000-8000-000000000001", kind: "wasapi_process_output_capture", muted: true, active: true });
  const engines = fakeEngines();
  const w: World = { fs: createMemoryFileSystem(), secrets: createMemorySecretStore(), engines, fake, loads: true };
  /** OBS's browser: the mix's page is open while its source is in a scene, and tries again by itself. */
  let opening = false;
  const browser = setInterval(() => {
    const url = fake.inputs.map((i) => i.settings?.url).find((url): url is string => typeof url === "string" && url.includes("/mix?"));
    const engine = engines.now();
    if (!engine) return;
    if (!fake.running || !w.loads || !url) return engine.closePages();
    if (opening || engine.pages() > 0) return;
    opening = true;
    void engine.openPage(url).finally(() => (opening = false));
  }, 10);
  cleanups.push(
    () => engines.end(),
    () => clearInterval(browser),
  );
  return w;
}

/** `obsLast`: the mixer is there before OBS has answered. */
async function core(w: World, o: { times?: Partial<MixerTimes>; platform?: NodeJS.Platform; engineBuild?: () => string | null; obsLast?: boolean } = {}) {
  const written: string[] = [];
  const logger: Logger = {
    debug: (message, data) => void written.push(message, JSON.stringify(data ?? {})),
    info: (message, data) => void written.push(message, JSON.stringify(data ?? {})),
    warn: (message, data) => void written.push(message, JSON.stringify(data ?? {})),
    error: (message, data) => void written.push(message, JSON.stringify(data ?? {})),
    child: () => logger,
  };
  const settings = createSettings({ root: "/s", clock: systemClock, logger, areas: [obsArea, obsSourcesArea, mixerArea, mixerHereArea], fs: w.fs });
  await time.during(settings.open());
  if (settings.get(mixerHereArea).port === null) await time.during(settings.update(mixerHereArea, (value) => ({ ...value, port: PORT })));
  const undrivenObs = createObs({
    settings,
    secrets: createMemorySecretStore(),
    clock: systemClock,
    logger,
    registerSecret: () => undefined,
    socket: w.fake.socket,
    configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
    locations: { platform: "win32", home: "C:\\Users\\streamer" },
    processProbe: null,
    mixed: {
      has: (input) => undriven.isReplaced(input),
      muted: (input) => undriven.replacedMuted(input),
      silentIn: (input, scene) => undriven.replacedSilentIn(input, scene),
      mute: (input, muted) => undriven.muteReplaced(input, muted),
    },
    schedule: (run, ms) => systemSchedule(run, Math.min(ms, 100)),
  });
  const obs = driven(undrivenObs);
  const has = {
    music: false,
    stream: 0.45,
    listen: 0.8,
    gain: 1,
    muted: false,
    alerts: 70,
    effects: 100,
    excluded: false,
    listenDevice: null as unknown,
    followed: [] as { exe: string; name: string }[],
  };
  const game = { id: null as string | null, name: "Default", all: ["game-blocks", "game-kart"] as string[] };
  const gameHeard = new Set<() => void>();
  const pick = (id: string | null, name = "Default"): void => {
    Object.assign(game, { id, name });
    gameHeard.forEach((listener) => listener());
  };
  const heard = new Set<() => void>();
  const tell = (): void => heard.forEach((listener) => listener());
  const sourceHeard = new Set<() => void>();
  const source = createMusicObsSource({
    obs: undrivenObs,
    pageUrl: () => "http://127.0.0.1:8317/music/",
    memory: settingsSourceMemory(settings, logger, "music"),
    scenes: settingsSceneMemory(settings, logger, "music"),
    heardIn: settingsSceneMemory(settings, logger, "music heard"),
    leftOut: settingsSceneMemory(settings, logger, "music left out"),
    source: settingsMusicSourceMemory(settings, logger),
    vod: settingsMusicVodMemory(settings),
    monitoringIsOurs: settingsMonitoringMemory(settings, logger),
    wantMonitoring: () => false,
    pageReady: () => true,
    obsAsked: () => 0,
    onChange: () => sourceHeard.forEach((listener) => listener()),
    clock: systemClock,
    logger,
  });
  source.start();
  const notes: string[] = [];
  /** For what is looked at while it is still being done. */
  const undriven = createMixer({
    engine: { command: "showsteward-mixer.exe" },
    platform: o.platform ?? "win32",
    settings,
    secrets: w.secrets,
    registerSecret: () => undefined,
    obs: undrivenObs,
    mixSource: { memory: settingsSourceMemory(settings, logger, "mix"), scenes: settingsSceneMemory(settings, logger, "mix") },
    music: {
      percent: (output) => Math.round(has[output] * 100),
      setPercent(output, percent) {
        has[output] = percent / 100;
        tell();
      },
      gain01: () => has.stream * has.gain,
      dip01: () => 0.6,
      followed: () => has.followed,
      has: () => has.music,
      setListenDevice: (device) => void (has.listenDevice = device),
      subscribe(listener) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
      source,
      onSource(listener) {
        sourceHeard.add(listener);
        return () => sourceHeard.delete(listener);
      },
      vodExcluded: () => has.excluded,
      endVodExclusion: () => Promise.resolve({ ok: !(has.excluded = false), message: null }),
    },
    alerts: {
      state: () => ({ muted: has.muted, alertVolume: has.alerts, effectVolume: has.effects }),
      set(change) {
        if (change.muted !== undefined) has.muted = change.muted;
        if (change.alertVolume !== undefined) has.alerts = change.alertVolume;
        if (change.effectVolume !== undefined) has.effects = change.effectVolume;
        tell();
        return Promise.resolve();
      },
      subscribe(listener) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
    games: {
      now: () => ({ ...game }),
      subscribe(listener) {
        gameHeard.add(listener);
        return () => gameHeard.delete(listener);
      },
    },
    overlayPort: () => 8317,
    logs: "C:\\logs",
    note: ({ text }) => void notes.push(text),
    spawn: w.engines.spawn,
    spawnRestore: w.engines.spawnRestore,
    ...(o.engineBuild ? { engineBuild: o.engineBuild } : {}),
    times: { ...FAST, ...o.times },
    clock: systemClock,
    schedule: systemSchedule,
    logger,
  });
  const mixer = driven(undriven);
  let alive = true;
  /** The Core's process ends with no goodbye. */
  const crash = (): void => {
    if (!alive) return;
    alive = false;
    for (const engine of w.engines.all) if (!engine.ended) engine.dropControl();
    source.stop();
    obs.stop();
  };
  cleanups.push(async () => {
    if (alive) await mixer.stop();
    crash();
  });
  if (o.obsLast) {
    await mixer.start();
    await time.advance(150);
  }
  await obs.start();
  await soon(() => expect(obs.state().status).toBe("connected"));
  await mixer.start();
  await soon(() => expect(source.state().known).toBe(true));
  const state = () => mixerStateSchema.parse(mixer.state());
  return { mixer, undriven, settings, obs, has, notes, written, source: driven(source), tell, crash, state, game, pick };
}

const theirs = (fake: FakeObs) => Object.fromEntries(fake.inputs.filter((i) => i.kind.startsWith("wasapi")).map((i) => [i.name, i.muted]));
/**
 * What OBS was asked to mute and unmute from `from` on, in order. The mixer can be back a few milliseconds after its engine was ended:
 * a look now and then at what is muted misses it, once in 60 runs.
 */
const askedOf = (fake: FakeObs, from: number): string[] =>
  fake.received.slice(from).flatMap((text) => {
    const { d } = JSON.parse(text) as { d?: { requestType?: string; requestData?: { inputUuid?: string; inputMuted?: boolean } } };
    if (d?.requestType !== "SetInputMute") return [];
    return [`${fake.inputs.find((i) => i.uuid === d.requestData?.inputUuid)?.name} ${d.requestData?.inputMuted ? "muted" : "unmuted"}`];
  });
const HEARD = { "Mic/Aux": false, "Desktop Audio": false, "Voice chat": true };
const MIXED = { "Mic/Aux": true, "Desktop Audio": true, "Voice chat": true };
const scenesWith = (fake: FakeObs, name: string) => fake.scenes.filter((s) => s.items.some((i) => i.sourceName === name && i.enabled)).map((s) => s.name);
const shape = (fake: FakeObs) => JSON.stringify([fake.scenes, fake.inputs]);
const channel = <C extends MixerChannel>(channels: readonly C[], id: string): C => channels.find((c) => c.id === id)!;
/** What the engine that is there was last told of a sound. */
const told = (w: World, id: string) =>
  w.engines
    .now()!
    .set()!
    .channels.find((c) => c.id === id)!;
const mixAddress = (fake: FakeObs) => fake.inputs.find((i) => i.name === MIX_SOURCE_NAME)?.settings?.url as string | undefined;
type Keys = Record<"mix" | "input" | "control", string>;
const keysIn = async (w: World): Promise<Keys> => {
  const { mix, input, control } = JSON.parse((await w.secrets.get(MIXER_KEYS_SECRET))!) as Keys;
  return { mix, input, control };
};

async function begin(o: Parameters<typeof core>[1] = {}) {
  PORT = await freePort();
  const w = world();
  const t = await core(w, o);
  return { w, ...t };
}
async function on(o: Parameters<typeof core>[1] = {}) {
  const t = await begin(o);
  expect(await t.mixer.switch(true)).toEqual({ ok: true, message: null });
  await soon(() => expect(theirs(t.w.fake)).toEqual(MIXED));
  expect(t.state()).toMatchObject({ on: true, running: "running" });
  return t;
}

describe("how loud each sound is, for the pre-show check", () => {
  it("is told before its volume, mute and scene, and only while somebody listens", async () => {
    const t = await on();
    await t.mixer.update({ id: "mic", change: { muted: true, volume: 5 } });
    const heard: number[] = [];
    const off = t.mixer.onInputs((inputs) => heard.push(inputs.mic ?? -1));
    await soon(() => expect(heard.at(-1)).toBe(1));
    expect(t.w.engines.now()!.set()!.levels).toBe(true);
    off();
    await soon(() => expect(t.w.engines.now()!.set()!.levels).toBe(false));
    expect(t.mixer.programsReplaced()).toBe(true);
  });
});

describe("a mix for each game (decision 82)", () => {
  it("the engine gets the game's volumes at once, the music and the alerts theirs, and a muted microphone stays muted", async () => {
    const t = await on();
    const sent = (id: string) =>
      t.w.engines
        .now()!
        .set()!
        .channels.find((c) => c.id === id)!;
    expect(t.state().game).toEqual({ id: null, name: "Default" });
    t.pick("game-blocks", "Blocks");
    await soon(() => expect(t.settings.get(mixerArea).game).toBe("game-blocks"));
    expect(t.state().game).toEqual({ id: "game-blocks", name: "Blocks" });
    expect(sent("game").volume01).toBeCloseTo(0.65);
    await t.mixer.update({ id: "game", change: { volume: 20 } });
    await t.mixer.update({ id: "music", change: { volume: 10 } });
    await t.mixer.update({ id: "alerts", change: { volume: 30 } });
    t.has.effects = 40;
    await t.mixer.update({ id: "mic", change: { muted: true } });
    const brb = t.state().scenes.at(-1)!.uuid;
    await t.mixer.setScene("game", brb, false);

    t.pick(null);
    await soon(() => expect(sent("game").volume01).toBeCloseTo(0.65));
    expect([t.has.stream, t.has.alerts, t.has.effects]).toEqual([0.45, 70, 100]);
    expect(channel(t.state().channels, "game").silentIn).toEqual([]);
    await soon(() => expect(sent("mic").heard).toBe(false));
    expect(channel(t.state().channels, "mic").muted).toBe(true);

    // There and back quicker than anything is saved: it ends where the last pick was, with nothing mixed up.
    t.pick("game-blocks", "Blocks");
    t.pick(null);
    t.pick("game-blocks", "Blocks");
    await soon(() => expect(t.settings.get(mixerArea).game).toBe("game-blocks"));
    await soon(() => expect(sent("game").volume01).toBeCloseTo(0.2));
    expect([t.has.stream, t.has.alerts, t.has.effects]).toEqual([0.1, 30, 40]);
    expect(channel(t.state().channels, "game").silentIn).toEqual([brb]);
  });

  it("says what a game's mix would make of the microphones, and changes nothing by saying it (decision 87)", async () => {
    const t = await on();
    const brb = t.state().scenes.at(-1)!.uuid;
    t.pick("game-blocks", "Blocks");
    await soon(() => expect(t.settings.get(mixerArea).game).toBe("game-blocks"));
    await t.mixer.setScene("mic", brb, false);
    const before = JSON.stringify(t.settings.get(mixerArea));
    expect(t.mixer.inputsFor("game-blocks")).toMatchObject([{ id: "mic", silentIn: [brb] }]);
    expect(t.mixer.inputsFor(null)).toMatchObject([{ id: "mic", silentIn: [] }]);
    expect(JSON.stringify(t.settings.get(mixerArea))).toBe(before);
    expect(t.mixer.sourceUuid()).toBe(t.w.fake.inputs.find((i) => i.name === MIX_SOURCE_NAME)!.uuid);
  });

  it("with the mixer off a game changes nobody's volumes; on again, the mix is that of the game in use", async () => {
    const t = await on();
    t.pick("game-blocks", "Blocks");
    await soon(() => expect(t.settings.get(mixerArea).game).toBe("game-blocks"));
    await t.mixer.update({ id: "music", change: { volume: 10 } });
    expect(await t.mixer.switch(false)).toMatchObject({ ok: true });
    t.pick(null);
    await time.advance(60);
    expect(t.has.stream).toBe(0.1);
    // The streamer moves the player's slider, which is nobody's mix now.
    t.has.stream = 0.9;
    t.tell();
    expect(await t.mixer.switch(true)).toMatchObject({ ok: true });
    expect(t.settings.get(mixerArea).game).toBeNull();
    expect(t.has.stream).toBe(0.45);
    t.pick("game-blocks", "Blocks");
    await soon(() => expect(t.has.stream).toBe(0.1));
  });
});

describe("switching the mixer on and off", () => {
  it("mutes the streamer's own sources only once OBS has the mix, and leaves OBS exactly as it was when it goes off", async () => {
    const t = await begin();
    const { fake, engines } = t.w;
    const before = shape(fake);
    expect(t.state()).toMatchObject({ supported: true, on: false, running: "off", obs: true, replaces: ["Mic/Aux", "Desktop Audio"], missingScenes: [] });
    expect(t.mixer.pageLink("alerts")).toBeNull();

    // OBS is slow to load the page: nothing is muted while it isn't there, and nothing is heard twice.
    t.w.loads = false;
    const pressed = t.undriven.switch(true);
    await soon(() => expect(scenesWith(fake, MIX_SOURCE_NAME)).toHaveLength(3));
    expect(t.state()).toMatchObject({ on: true, running: "starting" });
    await time.advance(80);
    expect(theirs(fake)).toEqual(HEARD);
    expect(
      engines
        .now()!
        .set()!
        .channels.every((c) => !c.heard),
    ).toBe(true);
    t.w.loads = true;
    expect(await time.during(pressed, 10)).toEqual({ ok: true, message: null });

    expect(theirs(fake)).toEqual(MIXED);
    await soon(() =>
      expect(
        engines
          .now()!
          .set()!
          .channels.every((c) => c.heard),
      ).toBe(true),
    );
    expect(scenesWith(fake, MUSIC_SOURCE_NAME)).toEqual(fake.scenes.map((s) => s.name));
    const made = fake.inputs.find((i) => i.name === MIX_SOURCE_NAME)!;
    expect(made).toMatchObject({ kind: "browser_source", muted: false, syncOffsetMs: MIX_SYNC_OFFSET_MS, settings: { reroute_audio: true, shutdown: false } });
    expect(t.state()).toMatchObject({ on: true, setUp: true, running: "running", why: null, replaces: ["Mic/Aux", "Desktop Audio"], missingScenes: [] });
    expect(t.mixer.pageLink("music")).toEqual({ url: expect.stringMatching(/^ws:\/\/127\.0\.0\.1:\d+\/sound\/in\/music\?key=.{43}$/) as string });
    // Written down before it was muted.
    expect(
      t.settings
        .get(mixerArea)
        .mutedInObs.map((m) => m.name)
        .sort(),
    ).toEqual(["Desktop Audio", "Mic/Aux"]);

    expect(await t.mixer.switch(false)).toEqual({ ok: true, message: null });
    expect(shape(fake)).toBe(before);
    expect(engines.now()).toBeNull();
    expect(t.settings.get(mixerArea)).toMatchObject({ on: false, setUp: true, mutedInObs: [] });
    expect(t.state()).toMatchObject({ on: false, running: "off" });
    expect(t.notes).toEqual(["The mixer is on", "The mixer is off, and OBS uses your own sources again"]);
  });

  it("goes on again straight after it went off: OBS keeps a deleted source's name while a scene that isn't showing has it", async () => {
    const t = await on();
    expect((await t.mixer.switch(false)).ok).toBe(true);
    expect(scenesWith(t.w.fake, MIX_SOURCE_NAME)).toEqual([]);
    expect(await t.mixer.switch(true)).toEqual({ ok: true, message: null });
    expect(scenesWith(t.w.fake, MIX_SOURCE_NAME)).toEqual(t.w.fake.scenes.map((s) => s.name));
  });

  it("changes nothing when OBS never loads the page, or the engine can't start", async () => {
    const t = await begin();
    const before = shape(t.w.fake);
    t.w.loads = false;
    expect(await t.mixer.switch(true)).toMatchObject({ ok: false, message: expect.stringContaining("OBS didn't load ShowSteward Mix") as string });
    expect(shape(t.w.fake)).toBe(before);
    t.w.loads = true;
    t.w.engines.fail = 101;
    expect(await t.mixer.switch(true)).toMatchObject({ ok: false, message: expect.stringContaining("couldn't start") as string });
    expect(shape(t.w.fake)).toBe(before);
    expect(t.state()).toMatchObject({ on: false, running: "off" });
    expect(t.w.engines.now()).toBeNull();
  });

  it("keeps how the streamer set the mix in OBS, and their choice of scenes for the music, for the next time", async () => {
    const t = await begin();
    const { fake } = t.w;
    fake.addBrowserSource("Live Scene", MUSIC_SOURCE_NAME, "http://127.0.0.1:8317/music/");
    await soon(() => expect(t.source.state().inObs).toBe(true));
    await t.source.leaveOut("BRB");
    const before = scenesWith(fake, MUSIC_SOURCE_NAME);
    await t.mixer.switch(true);
    // In every scene now, and silent in the one they had kept it out of.
    expect(scenesWith(fake, MUSIC_SOURCE_NAME)).toHaveLength(3);
    const brb = fake.scenes.find((s) => s.name === "BRB")!;
    expect(channel(t.state().channels, "music").silentIn).toEqual([brb.uuid]);
    fake.setVolume(MIX_SOURCE_NAME, -6);
    await t.obs.call("SetInputAudioSyncOffset", { inputName: MIX_SOURCE_NAME, inputAudioSyncOffset: -40 });
    await soon(() => expect(t.settings.get(mixerHereArea).sound).toMatchObject({ offsetMs: -40 }));
    await t.mixer.switch(false);
    expect(scenesWith(fake, MUSIC_SOURCE_NAME)).toEqual(before);
    expect(t.source.state()).toMatchObject({ leftOut: ["BRB"], takenOut: [] });
    await t.mixer.switch(true);
    const made = fake.inputs.find((i) => i.name === MIX_SOURCE_NAME)!;
    expect(made.syncOffsetMs).toBe(-40);
    expect(20 * Math.log10(made.volumeMul!)).toBeCloseTo(-6);
  });

  it("isn't there on a Mac, and says so", async () => {
    const t = await begin({ platform: "darwin" });
    expect(t.state()).toMatchObject({ supported: false, on: false, running: "off", why: "The mixer is for Windows for now." });
    expect(await t.mixer.switch(true)).toEqual({ ok: false, message: "The mixer is for Windows for now." });
    await expect(t.mixer.choices()).rejects.toThrow("The mixer is for Windows for now.");
  });
});

describe("the streamer is never silent", () => {
  it("when the engine is killed: theirs are unmuted, it is started again, and only then are they muted again", async () => {
    const t = await on();
    t.w.loads = false;
    t.w.engines.now()!.kill();
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD), 2_000);
    expect(t.mixer.pageLink("alerts")).toBeNull();
    await soon(() => expect(t.w.engines.now()).not.toBeNull());
    await time.advance(100);
    expect(theirs(t.w.fake)).toEqual(HEARD);
    t.w.loads = true;
    await soon(() => expect(theirs(t.w.fake)).toEqual(MIXED));
    expect(t.state().running).toBe("running");
    // The new one was told everything.
    await soon(() =>
      expect(
        t.w.engines
          .now()!
          .set()!
          .channels.map((c) => c.id),
      ).toEqual(["mic", "game", "alerts", "music"]),
    );
  });

  it("when it keeps stopping: it is said once, theirs stay unmuted, and Start it again works", async () => {
    const t = await on();
    t.w.engines.fail = 101;
    t.w.engines.now()!.kill();
    await soon(() => expect(t.state().running).toBe("stopped"));
    expect(theirs(t.w.fake)).toEqual(HEARD);
    expect(t.w.engines.started).toBe(4);
    expect(t.state()).toMatchObject({ on: true, why: expect.any(String) as string, replaces: [] });
    expect(t.mixer.health().state).toBe("degraded");
    expect(t.notes.filter((n) => n.includes("stopped"))).toHaveLength(1);
    expect((await t.mixer.restart()).ok).toBe(false);
    expect(theirs(t.w.fake)).toEqual(HEARD);
    // Trying and failing is no news for Activity; that it is back is.
    expect(t.notes.filter((n) => n.includes("stopped"))).toHaveLength(1);
    t.w.engines.fail = null;
    expect(await t.mixer.restart()).toEqual({ ok: true, message: null });
    expect(t.notes.slice(-2)).toEqual(["The mixer stopped, so OBS is using your own sources again", "The mixer is running again"]);
    expect(theirs(t.w.fake)).toEqual(MIXED);
    expect(t.state().running).toBe("running");
  });

  it("when its page in OBS goes, within two seconds with the times the app has; and a page that is only reloaded changes nothing", async () => {
    const t = await on({ times: { socketGrace: 800, pageGrace: 1_300, refresh: 3_000, sayStopped: 8_000 } });
    const mutes = (): number => t.w.fake.requests.filter((r) => r === "SetInputMute").length;
    const asked = mutes();
    t.w.engines.now()!.closePages(); // the browser opens it again at once
    await time.advance(300);
    expect(mutes()).toBe(asked);
    t.w.loads = false;
    const from = time.now();
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD), 3_000);
    expect(time.now() - from).toBeLessThan(2_000);
    t.w.loads = true;
    await soon(() => expect(theirs(t.w.fake)).toEqual(MIXED));
  });

  it("when the page stays away: OBS is asked to load it again, and it is said", async () => {
    const t = await on();
    t.w.loads = false;
    // The note, not the state: the state says "stopped" by the clock, a moment before it is told.
    await soon(() => expect(t.notes.at(-1)).toBe("The mixer stopped, so OBS is using your own sources again"));
    expect(t.state().running).toBe("stopped");
    expect(t.w.fake.inputs.find((i) => i.name === MIX_SOURCE_NAME)!.pressed).toEqual(["refreshnocache"]);
    expect(theirs(t.w.fake)).toEqual(HEARD);
    // Back by itself, it has the sound again by itself.
    t.w.loads = true;
    await soon(() => expect(t.notes.slice(-2)).toEqual(["The mixer stopped, so OBS is using your own sources again", "The mixer is running again"]));
    expect(t.state().running).toBe("running");
    expect(theirs(t.w.fake)).toEqual(MIXED);
  });

  it("when the streamer deletes ShowSteward Mix: theirs come back, it isn't made again behind their back, and Start it again does", async () => {
    const t = await on();
    for (const { name } of t.w.fake.scenes) t.w.fake.removeSceneItem(name, MIX_SOURCE_NAME);
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD));
    await soon(() => expect(t.state()).toMatchObject({ running: "stopped", why: expect.stringContaining("isn't in OBS any more") as string }));
    expect(t.w.fake.inputs.some((i) => i.name === MIX_SOURCE_NAME)).toBe(false);
    expect(await t.mixer.restart()).toEqual({ ok: true, message: null });
    expect(theirs(t.w.fake)).toEqual(MIXED);
  });

  it("when the control socket drops: a moment changes nothing, and longer than that unmutes until it is back, with the same engine", async () => {
    const t = await on();
    const engine = t.w.engines.now()!;
    engine.dropControl();
    await time.advance(120);
    expect(theirs(t.w.fake)).toEqual(MIXED);
    engine.dropControl(true);
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD));
    engine.takeControl();
    await soon(() => expect(theirs(t.w.fake)).toEqual(MIXED));
    expect(t.w.engines.now()).toBe(engine);
    expect(t.w.engines.started).toBe(1);
  });

  it("when OBS is started again: theirs, saved muted, are unmuted if the page doesn't come, and it carries on when it does", async () => {
    const t = await on();
    t.w.loads = false;
    t.w.fake.quit();
    await soon(() => expect(t.obs.state().status).not.toBe("connected"));
    expect(t.state()).toMatchObject({ on: true, running: "running", obs: false });
    expect(theirs(t.w.fake)).toEqual(MIXED);
    t.w.fake.launch();
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD));
    t.w.loads = true;
    await soon(() => expect(theirs(t.w.fake)).toEqual(MIXED));
  });

  it("when the Core crashed: the next one takes over the engine that is still mixing, and nothing is unmuted", async () => {
    const t = await on();
    const asked = t.w.fake.requests.filter((r) => r === "SetInputMute").length;
    t.crash();
    const again = await core(t.w);
    await soon(() => expect(again.mixer.carrying()).toBe(true));
    expect(again.state()).toMatchObject({ on: true, running: "running", replaces: ["Mic/Aux", "Desktop Audio"] });
    expect(t.w.engines.started).toBe(1);
    expect(t.w.fake.requests.filter((r) => r === "SetInputMute")).toHaveLength(asked);
    // It knows what it had muted.
    await again.mixer.switch(false);
    expect(theirs(t.w.fake)).toEqual(HEARD);
  });

  it("when the Core and the engine are both gone: the next Core unmutes theirs, and mutes them once the mixer is back", async () => {
    const t = await on();
    t.crash();
    t.w.engines.now()!.kill();
    expect(theirs(t.w.fake)).toEqual(MIXED);
    t.w.loads = false;
    const again = await core(t.w);
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD));
    t.w.loads = true;
    await soon(() => expect(again.mixer.carrying()).toBe(true));
    expect(theirs(t.w.fake)).toEqual(MIXED);
  });

  it("when the copy that starts has no engine at all, or the mixer was switched off with OBS closed", async () => {
    const t = await on();
    t.crash();
    t.w.engines.now()!.kill();
    const mac = await core(t.w, { platform: "darwin" });
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD));
    expect(mac.state().on).toBe(false);

    const u = await on();
    u.w.fake.quit();
    await soon(() => expect(u.state().obs).toBe(false));
    expect(await u.mixer.switch(false)).toMatchObject({ ok: true, message: expect.stringContaining("as soon as OBS is open") as string });
    expect(theirs(u.w.fake)).toEqual(MIXED);
    u.w.fake.launch();
    await soon(() => expect(theirs(u.w.fake)).toEqual(HEARD));
    // And what the mixer had put in OBS goes too.
    await soon(() => expect(scenesWith(u.w.fake, MIX_SOURCE_NAME)).toEqual([]));
  });

  it("when ShowSteward closes, or Windows does: theirs are unmuted first, and then the engine stops; on, for the next time", async () => {
    const t = await on();
    const engine = t.w.engines.now()!;
    /** What was muted in OBS as the engine was told to stop. */
    const atStop: unknown[] = [];
    engine.onCommand = (command) => {
      if (command.kind === "stop") atStop.push(theirs(t.w.fake));
    };
    await t.mixer.stop();
    expect(theirs(t.w.fake)).toEqual(HEARD);
    expect(engine.ended).toBe(true);
    expect(atStop).toEqual([HEARD]);
    expect(t.settings.get(mixerArea)).toMatchObject({ on: true, mutedInObs: [] });

    const u = await on();
    await u.mixer.sessionEnding();
    expect(theirs(u.w.fake)).toEqual(HEARD);
  });

  it("leaves alone what the streamer unmutes by hand, until they switch the mixer on again themselves", async () => {
    const t = await on();
    t.w.fake.setMuted("Desktop Audio", false);
    await soon(() => expect(t.state().replaces).toEqual(["Mic/Aux"]));
    const from = t.w.fake.received.length;
    t.w.engines.now()!.kill();
    await soon(() => expect(askedOf(t.w.fake, from)).toEqual(["Mic/Aux unmuted", "Mic/Aux muted"]));
    await soon(() => expect(theirs(t.w.fake)["Mic/Aux"]).toBe(true));
    expect(theirs(t.w.fake)["Desktop Audio"]).toBe(false);
    await t.mixer.switch(false);
    await t.mixer.switch(true);
    expect(theirs(t.w.fake)).toEqual(MIXED);
  });

  it("in a scene made later", async () => {
    const t = await on();
    t.w.fake.addScene("New one");
    await soon(() => expect(scenesWith(t.w.fake, MIX_SOURCE_NAME)).toContain("New one"));
    await soon(() => expect(scenesWith(t.w.fake, MUSIC_SOURCE_NAME)).toContain("New one"));
    // Taken out of a scene by the streamer: named, and only put back when asked.
    t.w.fake.removeSceneItem("BRB", MIX_SOURCE_NAME);
    await soon(() => expect(t.state().missingScenes).toEqual(["BRB"]));
    expect(await t.mixer.repair()).toEqual({ ok: true, message: "ShowSteward Mix is in all your scenes." });
    expect(t.state().missingScenes).toEqual([]);
  });

  it.each([
    ["back at once", 5_000],
    ["away for longer than their own sources wait", 0],
  ])("in another scene collection, with its own sources muted and given back, the mix's page being %s", async (_, pageGrace) => {
    const t = await on({ times: { pageGrace } });
    const { fake } = t.w;
    const [first, mix] = [fake.inputs, fake.inputs.filter((i) => i.name === MIX_SOURCE_NAME)];
    const others: FakeInput[] = [
      { name: "Desktop Audio", uuid: "22222222-0000-4000-8000-000000000001", kind: "wasapi_output_capture", muted: false, active: true },
      { name: "Studio mic", uuid: "22222222-0000-4000-8000-000000000002", kind: "wasapi_input_capture", muted: false, active: true },
      { name: "Never on", uuid: "22222222-0000-4000-8000-000000000003", kind: "wasapi_input_capture", muted: true, active: true },
    ];
    fake.startCollectionChange();
    fake.inputs = [];
    await soon(() => expect(t.w.engines.now()!.pages()).toBe(0));
    // It has been open with the mixer on before: the mix's source is in it.
    fake.inputs = [...others, ...mix];
    fake.endCollectionChange("Charity", [makeScene("Intro", [MIX_SOURCE_NAME]), makeScene("BRB")]);
    await soon(() => expect(others.map((i) => i.muted)).toEqual([true, true, true]));
    await soon(() => expect([t.state().on, [...t.state().replaces].sort()]).toEqual([true, ["Desktop Audio", "Studio mic"]]));
    await soon(() => expect(scenesWith(fake, MIX_SOURCE_NAME)).toEqual(["Intro", "BRB"]));
    await soon(() => expect(scenesWith(fake, MUSIC_SOURCE_NAME)).toEqual(["Intro", "BRB"]));
    await t.mixer.switch(false);
    // One that was muted before stays so. The first collection's wait until it is open again.
    expect(others.map((i) => i.muted)).toEqual([false, false, true]);
    fake.startCollectionChange();
    await soon(() => expect(fake.changingCollection).toBe(true));
    fake.inputs = first;
    fake.endCollectionChange("Main", [makeScene("Live Scene")]);
    await soon(() => expect(theirs(fake)).toEqual(HEARD));
  });
});

describe("muting the microphone", () => {
  const mic = { inputName: "Mic/Aux" };

  it("by any button for OBS's microphone, or the panic button, mutes it in the mixer, where viewers hear it", async () => {
    const t = await on();
    expect([t.obs.state().mics.map((m) => m.muted), await t.obs.isInputMuted(mic)]).toEqual([[false], false]);
    await t.obs.setInputMuted(mic, true);
    expect(channel(t.state().channels, "mic").muted).toBe(true);
    await soon(() =>
      expect(
        t.w.engines
          .now()!
          .set()!
          .channels.find((c) => c.id === "mic")!.heard,
      ).toBe(false),
    );
    expect([t.obs.state().mics.map((m) => m.muted), await t.obs.isInputMuted(mic)]).toEqual([[true], true]);
    // OBS's own is never touched: unmuted, viewers would hear the streamer twice.
    expect(await t.obs.toggleInputMute(mic)).toBe(false);
    expect([channel(t.state().channels, "mic").muted, theirs(t.w.fake)]).toEqual([false, MIXED]);

    // The computer's sound is every program in the mixer, and only what was muted is unmuted.
    await t.mixer.add({ kind: "app", app: { exe: "discord.exe", name: "Discord" } });
    await t.mixer.update({ id: "game", change: { muted: true } });
    await t.obs.setInputMuted({ inputName: "Desktop Audio" }, true);
    expect(t.state().channels.map((c) => [c.kind, c.muted])).toEqual([
      ["mic", false],
      ["game", true],
      ["alerts", false],
      ["music", false],
      ["app", true],
    ]);
    await t.obs.setInputMuted({ inputName: "Desktop Audio" }, false);
    expect([channel(t.state().channels, "game").muted, t.state().channels.at(-1)!.muted]).toEqual([true, false]);

    await t.mixer.switch(false);
    await t.obs.setInputMuted(mic, true);
    expect([theirs(t.w.fake)["Mic/Aux"], channel(t.state().channels, "mic").muted]).toEqual([true, false]);
  });

  it("on purpose is kept when the engine stops or the mixer goes off, and unmuting it brings OBS's back", async () => {
    const t = await on();
    await t.mixer.update({ id: "mic", change: { muted: true } });
    const from = t.w.fake.received.length;
    t.w.engines.now()!.kill();
    // The microphone is never one of them.
    await soon(() => expect(askedOf(t.w.fake, from)).toEqual(["Desktop Audio unmuted", "Desktop Audio muted"]));
    await soon(() => expect(theirs(t.w.fake)).toEqual(MIXED));

    expect(await t.mixer.switch(false)).toEqual({ ok: true, message: "The mixer is off. Your microphone stays muted in OBS, as you had muted it." });
    expect(theirs(t.w.fake)).toEqual({ ...HEARD, "Mic/Aux": true });
    await t.mixer.update({ id: "mic", change: { muted: false } });
    await soon(() => expect(theirs(t.w.fake)).toEqual(HEARD));
    await soon(() => expect(t.settings.get(mixerArea).mutedInObs).toEqual([]));
  });

  it("ends in the mixer when OBS's own is unmuted while the mixer is off, so switching it on mutes nobody who is talking", async () => {
    const t = await on();
    await t.mixer.update({ id: "mic", change: { muted: true } });
    await t.mixer.switch(false);
    expect(theirs(t.w.fake)["Mic/Aux"]).toBe(true);
    t.w.fake.setMuted("Mic/Aux", false);
    await soon(() => expect(channel(t.state().channels, "mic").muted).toBe(false));
    await soon(() => expect(t.settings.get(mixerArea).mutedInObs).toEqual([]));
    await t.mixer.switch(true);
    expect(theirs(t.w.fake)).toEqual(MIXED);
    await soon(() =>
      expect(
        t.w.engines
          .now()!
          .set()!
          .channels.find((c) => c.id === "mic")!.heard,
      ).toBe(true),
    );

    // Stopped, with the mixer still on: unmuted in OBS, OBS has it, and the mixer that comes back doesn't as well.
    await t.mixer.update({ id: "mic", change: { muted: true } });
    t.w.loads = false;
    await soon(() => expect(theirs(t.w.fake)).toEqual({ ...HEARD, "Mic/Aux": true }));
    t.w.fake.setMuted("Mic/Aux", false);
    t.w.loads = true;
    await soon(() => expect(theirs(t.w.fake)).toEqual({ ...MIXED, "Mic/Aux": false }));
    expect(channel(t.state().channels, "mic").muted).toBe(true);
  });

  it("on purpose is kept by the next Core too, after a crash of both", async () => {
    const t = await on();
    await t.mixer.update({ id: "mic", change: { muted: true } });
    t.w.engines.now()!.kill();
    t.crash();
    t.w.loads = false;
    const next = await core(t.w);
    await soon(() => expect(theirs(t.w.fake)["Desktop Audio"]).toBe(false));
    await time.advance(200);
    expect([theirs(t.w.fake)["Mic/Aux"], channel(next.state().channels, "mic").muted]).toEqual([true, true]);
  });
});

describe("a microphone that viewers aren't to hear", () => {
  it("reaches nobody while the mixer is off: its meter and its recording go on, and no page gets the mix", async () => {
    const t = await on();
    await t.mixer.switch(false);
    const levels: number[] = [];
    await t.mixer.choices();
    const off = t.mixer.onLevels((l) => levels.push(l.levels.mic ?? 0));
    await soon(() => expect(levels.at(-1)).toBeGreaterThan(0));
    const engine = t.w.engines.now()!;
    expect(engine.set()).toMatchObject({ mixing: false, channels: [{ id: "mic", heard: false }] });
    // With the right key, as whoever has read it from OBS would.
    expect(await engine.openPage(`http://127.0.0.1:${engine.port}/mix?key=${(await keysIn(t.w)).mix}`)).toBe(false);
    expect(await t.mixer.sample("mic")).toEqual({ ok: true, message: null });
    expect(engine.set()!.channels[0]!.heard).toBe(false);
    expect(engine.pages()).toBe(0);
    off();
  });

  it("because it is left out of the scene on air, isn't heard when OBS goes away and nobody knows the scene", async () => {
    const t = await on();
    await t.mixer.setScene("mic", t.w.fake.scenes.find((s) => s.name === "Live Scene")!.uuid, false);
    await soon(() => expect(told(t.w, "mic").heard).toBe(false));
    // The OBS panel says so too, and it is live again in a scene it belongs in.
    await soon(() => expect(t.obs.state().mics).toMatchObject([{ name: "Mic/Aux", muted: false, live: false, notInScene: true }]));
    await t.obs.switchScene({ sceneName: "BRB" });
    await soon(() => expect(t.obs.state().mics).toMatchObject([{ live: true }]));
    await t.obs.switchScene({ sceneName: "Live Scene" });
    await soon(() => expect(told(t.w, "mic").heard).toBe(false));
    t.w.fake.quit();
    await soon(() => expect(t.obs.state().status).not.toBe("connected"));
    await t.mixer.update({ id: "game", change: { volume: 31 } });
    await soon(() => expect(told(t.w, "game")).toMatchObject({ volume01: 0.31, heard: true }));
    expect(told(t.w, "mic").heard).toBe(false);
  });

  it("because it is muted in OBS, starts muted in the mixer, which says so", async () => {
    const t = await begin();
    t.w.fake.setMuted("Mic/Aux", true);
    expect(await t.mixer.switch(true)).toEqual({ ok: true, message: expect.stringContaining("muted in the mixer too") as string });
    expect(channel(t.state().channels, "mic").muted).toBe(true);
    await soon(() => expect(told(t.w, "game").heard).toBe(true));
    expect(told(t.w, "mic").heard).toBe(false);
    expect(theirs(t.w.fake)["Mic/Aux"]).toBe(true);
  });

  it("is no reason to cut off one they do hear: a Core that takes the engine over waits for the scene before it tells it anything", async () => {
    const t = await on();
    await t.mixer.setScene("mic", t.w.fake.scenes.find((s) => s.name === "BRB")!.uuid, false);
    await soon(() => expect(told(t.w, "mic").heard).toBe(true));
    const engine = t.w.engines.now()!;
    t.crash();
    const from = engine.commands.length;
    const next = await core(t.w, { obsLast: true });
    await soon(() => expect(next.mixer.carrying()).toBe(true));
    await next.mixer.update({ id: "game", change: { volume: 32 } });
    await soon(() => expect(told(t.w, "game").volume01).toBeCloseTo(0.32));
    expect(t.w.engines.now()).toBe(engine);
    const micSince = engine.commands.slice(from).flatMap((c) => (c.kind === "set" ? c.channels.filter((one) => one.id === "mic").map((one) => one.heard) : []));
    expect(micSince).not.toContain(false);
  });
});

describe("the engine's keys", () => {
  it("are new for each engine, and the mix's address in OBS follows them by itself", async () => {
    const t = await on();
    const first = await keysIn(t.w);
    expect(mixAddress(t.w.fake)).toContain(first.mix);
    t.w.engines.now()!.kill();
    await soon(() => expect(t.w.engines.started).toBe(2));
    await soon(() => expect(theirs(t.w.fake)).toEqual(MIXED));
    const second = await keysIn(t.w);
    for (const name of ["mix", "input", "control"] as const) expect(second[name], name).not.toBe(first[name]);
    await soon(() => expect(mixAddress(t.w.fake)).toContain(second.mix));
    expect(t.mixer.pageLink("alerts")!.url).toContain(second.input);
    const everything = JSON.stringify([t.written, t.state(), t.settings.get(mixerArea), t.settings.get(mixerHereArea)]);
    for (const key of [...Object.values(first), ...Object.values(second)]) expect(everything).not.toContain(key);
  });

  it("are never said to a program that has taken the port, which isn't believed either: the engine starts on the next one", async () => {
    const t = await on();
    await t.mixer.stop();
    t.crash();
    const before = await keysIn(t.w);
    const port = t.settings.get(mixerHereArea).port!;
    const fromCore: string[] = [];
    const fromPage: string[] = [];
    const said: string[] = [];
    const squatter = new WebSocketServer({ host: "127.0.0.1", port });
    squatter.on("connection", (ws, request) => {
      // The page in OBS tries the engine it knew too, until it is given its new address.
      const page = request.url?.startsWith("/sound/mix") === true;
      (page ? fromPage : fromCore).push(String(request.url), JSON.stringify(request.headers));
      ws.on("message", (data) => {
        said.push((data as Buffer).toString("utf8"));
        ws.send(JSON.stringify({ kind: "proof", nonce: "ab".repeat(32), proof: "cd".repeat(32) }));
        ws.send(JSON.stringify({ kind: "hello", version: MIXER_ENGINE_VERSION, pid: 1, build: "" }));
      });
    });
    cleanups.push(() => {
      for (const ws of squatter.clients) ws.terminate();
      squatter.close();
    });
    const again = await core(t.w);
    await soon(() => expect(again.mixer.carrying()).toBe(true));
    expect(again.settings.get(mixerHereArea).port).toBeGreaterThan(port);
    expect(new Set(said.map((text) => (JSON.parse(text) as { kind: string }).kind))).toEqual(new Set(["prove"]));
    const now = await keysIn(t.w);
    for (const key of [...Object.values(before), ...Object.values(now)]) expect(JSON.stringify([fromCore, said])).not.toContain(key);
    // What that page says is the key of the engine that has gone, which opens nothing any more.
    for (const key of Object.values(now)) expect(JSON.stringify(fromPage)).not.toContain(key);
    expect(Object.values(now).filter((key) => Object.values(before).includes(key))).toEqual([]);
  });

  it("of an engine from before an update, which wants them in its address, are used once to stop it and thrown away", async () => {
    PORT = await freePort();
    const w = world();
    const keys: Keys = { mix: "m".repeat(43), input: "i".repeat(43), control: "c".repeat(43) };
    await w.secrets.set(MIXER_KEYS_SECRET, JSON.stringify(keys));
    w.engines.version = 1;
    const old = await w.engines.before(
      {
        [MIXER_ENGINE_ENV.port]: String(PORT),
        [MIXER_ENGINE_ENV.mixKey]: keys.mix,
        [MIXER_ENGINE_ENV.inputKey]: keys.input,
        [MIXER_ENGINE_ENV.controlKey]: keys.control,
      },
      true,
    );
    w.engines.version = MIXER_ENGINE_VERSION;
    const t = await core(w);
    expect(await t.mixer.switch(true)).toEqual({ ok: true, message: null });
    expect([old.ended, old.commands.map((c) => c.kind)]).toEqual([true, ["stop"]]);
    expect(t.settings.get(mixerHereArea).port).toBe(PORT);
    expect(Object.values(await keysIn(w)).some((key) => Object.values(keys).includes(key))).toBe(false);
  });
});

describe("the engine", () => {
  it("after an update the engine that went on mixing from the old file is told to stop, and the new one has the sound", async () => {
    PORT = await freePort();
    const w = world();
    let file = "100-1";
    w.engines.pc.build = file;
    const t = await core(w, { engineBuild: () => file });
    expect(await t.mixer.switch(true)).toMatchObject({ ok: true });
    const first = w.engines.now()!;
    // The Core starts again with nothing changed: the same engine.
    t.crash();
    const same = await core(w, { engineBuild: () => file });
    await soon(() => expect(same.mixer.carrying()).toBe(true));
    expect(w.engines.now()).toBe(first);
    same.crash();
    file = "101-2";
    w.engines.pc.build = file;
    const updated = await core(w, { engineBuild: () => file });
    await soon(() => expect(first.ended).toBe(true));
    await soon(() => expect(updated.mixer.carrying()).toBe(true));
    expect(w.engines.now()).not.toBe(first);
    expect(theirs(w.fake)).toEqual(MIXED);
  });

  it("moves off a port that is taken, tells one of another version to stop, and never writes a key down", async () => {
    PORT = await freePort();
    const w = world();
    const taken = createServer().listen(PORT, "127.0.0.1");
    cleanups.push(() => taken.close());
    const t = await core(w);
    await t.mixer.switch(true);
    // One of the next up, with none of them the app's own.
    expect(t.settings.get(mixerHereArea).port).toBeGreaterThan(PORT);
    const keys = await keysIn(w);
    expect(new Set(Object.values(keys)).size).toBe(3);
    const everything = JSON.stringify([t.written, t.state(), t.settings.get(mixerArea), t.settings.get(mixerHereArea), t.mixer.health()]);
    for (const key of Object.values(keys)) expect(everything).not.toContain(key);

    await t.mixer.stop();
    t.crash();
    const port = t.settings.get(mixerHereArea).port!;
    w.engines.version = 0;
    const old = await w.engines
      .before({
        [MIXER_ENGINE_ENV.port]: String(port),
        [MIXER_ENGINE_ENV.mixKey]: keys.mix,
        [MIXER_ENGINE_ENV.inputKey]: keys.input,
        [MIXER_ENGINE_ENV.controlKey]: keys.control,
      })
      .catch(() => null);
    w.engines.version = MIXER_ENGINE_VERSION;
    const again = await core(w);
    await soon(() => expect(again.mixer.carrying()).toBe(true));
    expect(old!.ended).toBe(true);
    expect(old!.commands.map((c) => c.kind)).toEqual(["stop"]);
  });

  it("is started for a question while the mixer is off, with no programs and no microphone, and goes a while after", async () => {
    const t = await begin();
    const before = shape(t.w.fake);
    const found = await t.mixer.choices();
    expect(found.apps.map((a) => a.exe)).toEqual(["javaw.exe", "spotify.exe"]); // never OBS
    expect(found.outputs).toHaveLength(1);
    expect(t.w.engines.now()!.set()!.channels).toEqual([]);
    // "Record 5 seconds and listen", Play again, and Preview mix, which needs the mix.
    expect(await t.mixer.sample("again")).toEqual({ ok: false, message: "Record yourself first." });
    expect(await t.mixer.sample("mix")).toEqual({ ok: false, message: "Switch the mixer on first." });
    expect(await t.mixer.sample("mic")).toEqual({ ok: true, message: null });
    expect(t.state()).toMatchObject({ on: false, running: "off", sample: { doing: "recording-mic", kept: false } });
    await soon(() => expect(t.state().sample).toEqual({ doing: "playing-mic", kept: true }));
    await soon(() => expect(t.state().sample).toEqual({ doing: null, kept: true }));
    await soon(() => expect(t.w.engines.now()!.set()!.channels).toEqual([])); // the microphone is let go of
    expect(await t.mixer.sample("again")).toEqual({ ok: true, message: null });
    expect(t.state().sample.doing).toBe("playing-mic");
    await t.mixer.sample("stop");
    await soon(() => expect(t.state().sample).toEqual({ doing: null, kept: true }));
    // The first set-up's meter: the microphone alone, played to nobody, for as long as it is on screen.
    const levels: unknown[] = [];
    await t.mixer.choices();
    const off = t.mixer.onLevels((l) => levels.push(l));
    await soon(() => expect(levels.length).toBeGreaterThan(1));
    expect(t.w.engines.now()!.set()).toMatchObject({ mixing: false, channels: [{ id: "mic", ears01: 0, heard: false }] });
    await time.advance(350);
    expect(t.w.engines.now()).not.toBeNull();
    off();
    await soon(() => expect(t.w.engines.now()).toBeNull());
    await soon(() => expect(t.state().sample).toEqual({ doing: null, kept: false })); // the app hears of it a moment later
    expect(shape(t.w.fake)).toBe(before);
  });
});

describe("the engine as a program of its own", () => {
  it("is started with its keys in its environment, says hello, stops when told, and puts Windows' sliders back until its input closes", async () => {
    const node = {
      command: process.execPath,
      args: ["--conditions=@showsteward/source", "--import", "tsx", fileURLToPath(new URL("./fake-engine-main.ts", import.meta.url))],
    };
    const LOOK_AGAIN = 1;
    const atOnce: Schedule = (run, ms) => {
      const soonest = ms === LOOK_AGAIN ? setImmediate(run) : undefined;
      return () => clearImmediate(soonest);
    };
    let port: number | null = await freePort();
    const states: LinkState[] = [];
    const secrets = createMemorySecretStore();
    const link = createEngineLink({
      command: node,
      secrets,
      registerSecret: () => undefined,
      port: { get: () => port, set: (next) => void (port = next) },
      notPort: () => null,
      logs: "",
      onMessage: () => undefined,
      onState: (state) => void states.push(state),
      // It looks again at once until the program is there, and never gives one up: how long Node takes to start is no part of this.
      times: { poll: LOOK_AGAIN },
      clock: { ...systemClock, now: () => new Date(0) },
      schedule: atOnce,
      logger: silentLogger,
    });
    expect(await link.up()).toBeNull();
    expect(link.state()).toBe("up");
    await link.stop();
    // It has gone: nothing listens there.
    await until(() => expect(fetch(`http://127.0.0.1:${port}/mix`)).rejects.toThrow());
    expect(states).toEqual(["starting", "up", "off"]);
    // Its pretend PC has no program open, so it waits, and is ended before an engine starts.
    link.restore({ "javaw.exe": 0.5 }, () => undefined);
    expect(await link.up()).toBeNull();
    await link.stop();
  });
});

describe("what the streamer sets", () => {
  it("reaches the engine at once: volumes, scenes, voices, and the rest without the others' programs", async () => {
    const t = await on();
    const set = () => t.w.engines.now()!.set()!;
    const of = (id: string) => set().channels.find((c) => c.id === id)!;
    await t.mixer.update({ id: "game", change: { volume: 50, apps: [{ exe: "javaw.exe", name: "Minecraft" }] } });
    const { id: rest } = await t.mixer.add({ kind: "rest" });
    const { id: app } = await t.mixer.add({ kind: "app", app: { exe: "discord.exe", name: "Discord" } });
    await soon(() => expect(of(rest).apps).toEqual(["javaw.exe", "discord.exe"]));
    expect(of("game")).toMatchObject({ volume01: 0.5, duck01: 0.35, heard: true });
    expect(of("mic")).toMatchObject({ even01: 0.5, duck01: 0, voice: { richness: 20, noise: true, breaths: true } });
    expect(set()).toMatchObject({
      overlayPort: 8317,
      splitMusic: true,
      dipMusic01: 0.6,
      never: expect.arrayContaining(["obs64.exe"]) as string[],
      levels: false,
    });

    // BRB: the microphone isn't heard there.
    const brb = t.w.fake.scenes.find((s) => s.name === "BRB")!;
    await t.mixer.setScene("mic", brb.uuid, false);
    t.w.fake.switchScene("BRB");
    await soon(() => expect(of("mic").heard).toBe(false));
    expect(of("game").heard).toBe(true);
    t.w.fake.switchScene("Live Scene");
    await soon(() => expect(of("mic").heard).toBe(true));

    // Taken out, and Undo.
    const removed = await t.mixer.remove(app);
    expect(removed.at).toBe(5);
    expect(await t.mixer.restore(removed)).toEqual({ id: app });
    expect(t.state().channels.at(-1)).toMatchObject({ id: app, name: "Discord" });
  });

  it("is one value with the player's Stream and Listen volumes, and with the Alert sounds volume and mute", async () => {
    const t = await on();
    const music = () => channel(t.state().channels, "music");
    const sent = () =>
      t.w.engines
        .now()!
        .set()!
        .channels.find((c) => c.id === "music")!;
    expect(music()).toMatchObject({ volume: 45, muted: false, ears: { volume: 80, muted: false } });
    expect(channel(t.state().channels, "alerts")).toMatchObject({ volume: 70, muted: false });
    // As loud as its own page would play it: the engine squares a volume.
    await soon(() => expect(sent().volume01 ** 2).toBeCloseTo(0.45, 3));
    expect(
      t.w.engines
        .now()!
        .set()!
        .channels.find((c) => c.id === "alerts")!.volume01,
    ).toBe(1);
    // A rule lowers the music, or the stream's end fades it.
    t.has.gain = 0.5;
    t.tell();
    await soon(() => expect(sent().volume01 ** 2).toBeCloseTo(0.225, 3));
    expect(music().volume).toBe(45);

    expect(await t.mixer.update({ id: "music", change: { muted: true } })).toMatchObject({ volume: 45, muted: true });
    expect(t.has.stream).toBe(0);
    expect(await t.mixer.update({ id: "music", change: { muted: false } })).toMatchObject({ volume: 45, muted: false });
    await t.mixer.update({ id: "music", change: { ears: { volume: 30, muted: false } } });
    expect(t.has).toMatchObject({ stream: 0.45, listen: 0.3 });
    // Moved in the player.
    t.has.stream = 0.2;
    t.tell();
    expect(music().volume).toBe(20);
    await t.mixer.update({ id: "alerts", change: { volume: 25, muted: true } });
    expect(t.has).toMatchObject({ alerts: 25, muted: true });
  });

  it("refuses what a sound doesn't have, one that has gone, and a program in two sounds", async () => {
    const t = await begin();
    const refused = async (run: () => Promise<unknown>, words: string) =>
      expect(run()).rejects.toMatchObject({ code: "bad_request", message: expect.stringContaining(words) as string });
    await refused(() => t.mixer.update({ id: "gone", change: { volume: 1 } }), "isn't in the mixer any more");
    await refused(() => t.mixer.update({ id: "music", change: { voice: { preset: "clear", noise: true, breaths: true, fine: null } } }), "voice");
    await refused(() => t.mixer.update({ id: "mic", change: { duck: 20 } }), "Lower it while I talk");
    await refused(() => t.mixer.update({ id: "mic", change: { name: "Me" } }), "name");
    await refused(() => t.mixer.update({ id: "alerts", change: { apps: [] } }), "programs");
    await refused(() => t.mixer.remove("game"), "always in the mixer");
    await t.mixer.update({ id: "music", change: { apps: [{ exe: "spotify.exe", name: "Spotify" }] } });
    await refused(() => t.mixer.add({ kind: "app", app: { exe: "spotify.exe", name: "Spotify" } }), 'is in "Music" already');
    await refused(() => t.mixer.add({ kind: "app", app: { exe: "obs64.exe", name: "OBS" } }), "can't be a sound");
    expect(channel(t.state().channels, "music").status.from).toBe("ShowSteward, Spotify");
  });

  it("hears the apps followed on Music's Sources page as music, but not one that has a sound of its own", async () => {
    const t = await on();
    const music = () => channel(t.state().channels, "music");
    const heard = () =>
      t.w.engines
        .now()!
        .set()!
        .channels.find((c) => c.id === "music")!.apps;
    t.has.followed = [
      { exe: "spotify.exe", name: "Spotify" },
      { exe: "obs64.exe", name: "OBS" },
    ];
    t.tell();
    await soon(() => expect(heard()).toEqual(["spotify.exe"]));
    expect(music()).toMatchObject({ apps: [], status: { followed: [{ exe: "spotify.exe", name: "Spotify" }], from: "ShowSteward, Spotify" } });
    // Taken as a sound of its own, it isn't heard twice.
    await t.mixer.add({ kind: "app", app: { exe: "spotify.exe", name: "Spotify" } });
    await soon(() => expect(heard()).toEqual([]));
    expect(music().status.followed).toBeUndefined();
    t.has.followed = [{ exe: "applemusic.exe", name: "Apple Music" }];
    t.tell();
    await soon(() => expect(heard()).toEqual(["applemusic.exe"]));
    t.has.followed = [];
    t.tell();
    await soon(() => expect(heard()).toEqual([]));
  });

  it("splits the music for keeping it out of VODs, and ends that when it is no longer split", async () => {
    const t = await on();
    t.has.excluded = true;
    expect(await t.mixer.setSplit(false)).toEqual({ ok: true, message: null });
    expect(t.has.excluded).toBe(false);
    await soon(() => expect(t.w.engines.now()!.set()!.splitMusic).toBe(false));
    await t.mixer.needsSplit();
    expect(t.state().splitMusic).toBe(true);
  });
});

describe("the headphones", () => {
  const game = { exe: "javaw.exe", name: "Minecraft" };
  it("take a new game's slider as Windows has it, follow it when it is moved there, and move it from here", async () => {
    const t = await on();
    const { pc } = t.w.engines;
    const ears = () => channel(t.state().channels, "game").ears;
    pc.open.set("javaw.exe", 0.6);
    await t.mixer.update({ id: "game", change: { apps: [game] } });
    await soon(() => expect(ears()).toEqual({ volume: 60, muted: false }));
    expect(pc.open.get("javaw.exe")).toBeCloseTo(0.6, 2);
    // From the mixer: Windows' slider goes there, and its echo is no news.
    await t.mixer.update({ id: "game", change: { ears: { volume: 30, muted: false } } });
    await soon(() => expect(pc.open.get("javaw.exe")).toBeCloseTo(0.3, 2));
    await time.advance(700);
    expect(ears()).toEqual({ volume: 30, muted: false });
    // From Windows.
    t.w.engines.now()!.moveSlider("javaw.exe", 0.9);
    await soon(() => expect(ears()).toEqual({ volume: 90, muted: false }));
    await t.mixer.update({ id: "game", change: { ears: { volume: 90, muted: true } } });
    await soon(() => expect(pc.open.get("javaw.exe")).toBe(0));
    await time.advance(700);
    expect(ears()).toEqual({ volume: 90, muted: true });
    expect(await t.mixer.setHeadphones({ id: "{out-1}", name: "Headphones (Arctis Nova)" })).toEqual({ ok: true, message: null });
    expect(t.has.listenDevice).toEqual({ id: "{out-1}", name: "Headphones (Arctis Nova)" });
    expect(t.state()).toMatchObject({ headphones: { name: "Headphones (Arctis Nova)" }, headphonesMissing: false });
  });

  it("put Windows' sliders back when the mixer goes off, also of a game that isn't open then, and have them again when it is on", async () => {
    const t = await on();
    const { engines } = t.w;
    const { pc } = engines;
    pc.open.set("javaw.exe", 1);
    await t.mixer.update({ id: "game", change: { apps: [game] } });
    await soon(() => expect(t.settings.get(mixerHereArea).earsKnown).toContain("javaw.exe"));
    await t.mixer.update({ id: "game", change: { ears: { volume: 40, muted: false } } });
    await soon(() => expect(t.settings.get(mixerArea).earsBefore["javaw.exe"]).toBeGreaterThan(0.99));
    // Closed while it was quiet: Windows would open it quiet again.
    pc.open.delete("javaw.exe");
    engines.now()!.tell();
    await t.mixer.switch(false);
    await soon(() => expect(engines.restoring).toBe(true));
    pc.open.set("javaw.exe", 0.4);
    await soon(() => expect(t.settings.get(mixerArea).earsBefore).toEqual({}));
    expect(pc.open.get("javaw.exe")).toBeGreaterThan(0.99);
    expect(engines.restoring).toBe(false);

    // On again: what the streamer had set for their headphones, not what Windows was put back to.
    await t.mixer.switch(true);
    await soon(() => expect(pc.open.get("javaw.exe")).toBeCloseTo(0.4, 1));
    await time.advance(600);
    expect(channel(t.state().channels, "game").ears).toEqual({ volume: 40, muted: false });
    // Off with it open: the engine does it, and one waiting is ended before the engine starts again.
    pc.open.delete("javaw.exe");
    await t.mixer.switch(false);
    await soon(() => expect(engines.restoring).toBe(true));
    expect((await t.mixer.switch(true)).ok).toBe(true); // fakeEngines throws when the two run together
    expect(engines.restoring).toBe(false);
  });

  it("send a program that joins the music to its Listen volume, and never the other way round at first", async () => {
    const t = await on();
    t.w.engines.pc.open.set("spotify.exe", 1);
    await t.mixer.update({ id: "music", change: { apps: [{ exe: "spotify.exe", name: "Spotify" }] } });
    await soon(() => expect(t.w.engines.pc.open.get("spotify.exe")).toBeCloseTo(0.8, 2));
    expect(t.has.listen).toBe(0.8);
    await time.advance(600);
    t.w.engines.now()!.moveSlider("spotify.exe", 0.5);
    await soon(() => expect(t.has.listen).toBe(0.5));
  });
});
