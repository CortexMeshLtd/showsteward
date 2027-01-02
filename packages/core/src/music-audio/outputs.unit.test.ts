/** S-M13 over the fake OBS: the music source in its scenes, monitoring, the test tone, and when the Listen player runs. */
import { MUSIC_SETTINGS_DEFAULTS, type MusicSettingsView } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { MusicState, PlaybackClientKind } from "../music/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import {
  obsSourcesArea,
  settingsMonitoringMemory,
  settingsMusicSourceMemory,
  settingsMusicVodMemory,
  settingsSceneMemory,
  settingsSourceMemory,
} from "../obs-sources/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createMusicObsSource } from "./obs-source.js";
import { createMusicOutputs, LISTEN_STAYS_MS } from "./outputs.js";

const PAGE = "http://127.0.0.1:7420/music/";

async function setup() {
  const time = createFakeTime();
  const fake = createFakeObs();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [obsArea, obsSourcesArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  const obs = createObs({
    settings,
    secrets: createMemorySecretStore(),
    clock: time.clock,
    logger: silentLogger,
    registerSecret: () => undefined,
    socket: fake.socket,
    configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
    locations: { platform: "win32", home: "C:\\Users\\streamer" },
    processProbe: null,
    schedule: time.schedule,
  });
  const world = {
    url: PAGE,
    settings: { ...MUSIC_SETTINGS_DEFAULTS },
    status: "stopped",
    pages: new Set<PlaybackClientKind>(),
    /** OBS asks for no page at all, whatever it is told. */
    browserStopped: false,
    windowProcess: true,
    started: 0,
    listen: [] as (string | null)[],
  };
  const playerListeners = new Set<(state: MusicState) => void>();
  const state = (): MusicState => ({ nowPlaying: { status: world.status } }) as MusicState;
  const source = createMusicObsSource({
    obs,
    pageUrl: () => world.url,
    memory: settingsSourceMemory(settings, silentLogger, "music"),
    scenes: settingsSceneMemory(settings, silentLogger, "music"),
    heardIn: settingsSceneMemory(settings, silentLogger, "music heard"),
    leftOut: settingsSceneMemory(settings, silentLogger, "music left out"),
    source: settingsMusicSourceMemory(settings, silentLogger),
    vod: settingsMusicVodMemory(settings),
    monitoringIsOurs: settingsMonitoringMemory(settings, silentLogger),
    wantMonitoring: () => world.settings.listenBy === "obs",
    pageReady: () => world.pages.has("stream"),
    // OBS asks for the page each time it is told to load it, unless its own browser has stopped.
    obsAsked: () => (world.browserStopped ? 0 : fake.requests.filter((r) => r === "PressInputPropertiesButton").length),
    replaced: () => false,
    onChange: () => outputs.changed(),
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
  });
  const outputs = createMusicOutputs({
    source,
    obs,
    channel: {
      connected: (kind) => world.pages.has(kind),
      tone: () => Promise.resolve("away"),
      setOutput: () => undefined,
      output: () => null,
    },
    player: {
      state,
      subscribe(listener) {
        const changed = (): void => listener(state(), "now");
        playerListeners.add(changed);
        return () => playerListeners.delete(changed);
      },
      pause: () => undefined,
      play: () => Promise.resolve(),
    },
    settings: () => world.settings,
    pageUrl: () => world.url,
    listenKey: "the-key",
    windowProcess: () => world.windowProcess,
    startWindowProcess: () => void world.started++,
    publish: () => undefined,
    publishListen: (page) => void world.listen.push(page),
    logger: silentLogger,
    schedule: time.schedule,
  });
  await obs.start();
  await time.settle();
  outputs.start();
  source.start();
  await time.advance(1_000);
  const set = (change: Partial<MusicSettingsView>): void => {
    world.settings = { ...world.settings, ...change };
    outputs.settingsChanged();
  };
  const status = (next: string): void => {
    world.status = next;
    for (const listener of playerListeners) listener(state());
  };
  const page = (kind: PlaybackClientKind): void => {
    world.pages.add(kind);
    outputs.changed();
  };
  const ours = () => fake.inputs.find((i) => i.kind === "browser_source")!;
  return { time, fake, source, outputs, world, set, status, page, ours, settings };
}

describe("ShowSteward Music in OBS", () => {
  it("keeps out of a scene I said it is not for, until I ask for every scene", async () => {
    const { time, fake, outputs } = await setup();
    await outputs.repair(["Live Scene"]);
    fake.addScene("Raid");
    await time.advance(1_000);
    expect(outputs.routing().newScenes).toEqual(["Raid"]);
    await outputs.leaveOut("Raid");
    fake.addScene("Another");
    await time.advance(1_000);
    expect(outputs.routing()).toMatchObject({ newScenes: ["Another"], leftOut: ["Raid"] });
    await outputs.repair("all");
    expect(fake.scenes.filter((s) => s.items.some((i) => i.sourceName === "ShowSteward Music")).map((s) => s.name)).toContain("Raid");
  });

  it("goes back where it was heard once it has gone from OBS, with the scenes made since, and not where it was hidden", async () => {
    const { time, fake, outputs, source, page, settings } = await setup();
    const scenesWithIt = () => fake.scenes.filter((s) => s.items.some((i) => i.sourceName === "ShowSteward Music")).map((s) => s.name);
    const gone = async (): Promise<void> => {
      fake.inputs = fake.inputs.filter((i) => i.name !== "ShowSteward Music");
      for (const scene of fake.scenes) scene.items = scene.items.filter((i) => i.sourceName !== "ShowSteward Music");
      source.recheck();
      await time.advance(1_000);
    };
    page("stream");
    await outputs.repair(["Live Scene", "BRB"]);
    fake.setItemShown("BRB", "ShowSteward Music", false);
    await time.advance(5_000);
    expect(outputs.routing().missingScenes).toContain("BRB");
    await gone();
    fake.addScene("Raid");
    await time.advance(1_000);
    await outputs.repair("before");
    expect(scenesWithIt().sort()).toEqual(["Live Scene", "Raid"]);
    // From a ShowSteward that did not remember it yet: every scene.
    await gone();
    await settings.update(obsSourcesArea, ({ musicHeardIn: _, ...older }) => older);
    await outputs.repair("before");
    expect(scenesWithIt()).toHaveLength(4);
  });

  it("reads Twitch's VOD track from OBS's settings", async () => {
    const { time, fake, outputs, source } = await setup();
    await outputs.repair("all");
    expect(outputs.routing()).toMatchObject({ tracks: [true, true, true, true, true, true], vodTrack: "off" });
    fake.profileParameters = { "Output/Mode": "Advanced", "AdvOut/VodTrackEnabled": "true", "AdvOut/VodTrackIndex": "3" };
    source.recheck();
    await time.advance(1_000);
    expect(outputs.routing().vodTrack).toBe(3);
    // OBS sends none when it is the stream's own track, nor in Simple mode without Custom Encoder Settings.
    for (const [parameters, track] of [
      [{ "Output/Mode": "Advanced", "AdvOut/VodTrackEnabled": "true", "AdvOut/VodTrackIndex": "3", "AdvOut/TrackIndex": "3" }, "off"],
      [{ "Output/Mode": "Simple", "SimpleOutput/VodTrackEnabled": "true" }, "off"],
      [{ "Output/Mode": "Simple", "SimpleOutput/VodTrackEnabled": "true", "SimpleOutput/UseAdvanced": "true" }, 2],
    ] as const) {
      fake.profileParameters = { ...parameters };
      source.recheck();
      await time.advance(1_000);
      expect(outputs.routing().vodTrack).toBe(track);
    }
  });

  it("excludes music from VODs with one press in Simple and Advanced mode, and puts OBS back as it was", async () => {
    for (const [before, after, track] of [
      [{}, { "SimpleOutput/UseAdvanced": "true", "SimpleOutput/VodTrackEnabled": "true" }, 2],
      [
        { "SimpleOutput/UseAdvanced": "true", "SimpleOutput/VodTrackEnabled": "false" },
        { "SimpleOutput/UseAdvanced": "true", "SimpleOutput/VodTrackEnabled": "true" },
        2,
      ],
      [
        { "Output/Mode": "Advanced", "AdvOut/VodTrackIndex": "4" },
        { "Output/Mode": "Advanced", "AdvOut/VodTrackIndex": "4", "AdvOut/VodTrackEnabled": "true" },
        4,
      ],
    ] as const) {
      const { fake, outputs, ours, settings } = await setup();
      fake.profileParameters = { ...before };
      await outputs.repair("all");
      expect(outputs.routing().vod).toEqual({ on: false, state: "off", others: [] });
      expect(await outputs.excludeFromVods(true)).toEqual({ ok: true, message: "Music is kept out of your VODs." });
      expect(fake.profileParameters).toEqual(after);
      expect(ours().audioTracks).toEqual([1, 2, 3, 4, 5, 6].map((n) => n !== track));
      expect(outputs.routing()).toMatchObject({ vodTrack: track, vod: { on: true, state: "working" } });
      // The stream key is in what OBS answers, and stays there.
      expect(JSON.stringify([settings.get(obsSourcesArea), outputs.routing()])).not.toContain("stream_key");

      expect(await outputs.excludeFromVods(false)).toEqual({ ok: true, message: "Music is no longer kept out of your VODs." });
      expect(fake.profileParameters).toEqual(before);
      expect(ours().audioTracks).toEqual([true, true, true, true, true, true]);
      expect(outputs.routing().vod).toEqual({ on: false, state: "off", others: [] });
    }
  });

  it("is pointed at its page again after the port moved, and loaded again once when OBS never loaded it", async () => {
    const { time, fake, outputs, source, world, ours } = await setup();
    await outputs.repair("all");
    world.url = "http://127.0.0.1:7421/music/";
    source.recheck();
    await time.advance(1_000);
    expect(ours().settings).toMatchObject({ url: world.url, width: 32 });
    await time.advance(60_000);
    expect(fake.requests.filter((r) => r === "PressInputPropertiesButton")).toHaveLength(1);
    expect(outputs.routing().problem).toBe('"ShowSteward Music" is in OBS, but OBS has not loaded it. Press Repair.');
    world.browserStopped = true;
    fake.quit();
    await time.advance(4_000);
    fake.launch();
    await time.advance(90_000);
    expect(outputs.routing().problem).toBe('"ShowSteward Music" is in OBS, but OBS has stopped loading web pages. Close OBS and open it again.');
  });

  it("puts back a switch the music can't do without", async () => {
    const first = await setup();
    await first.outputs.repair("all");
    first.ours().settings = { ...first.ours().settings, reroute_audio: false };
    first.source.recheck();
    await first.time.settle();
    expect(first.outputs.routing().problem).toBe('"ShowSteward Music" in OBS needs putting right. Press Repair.');
    await first.outputs.repair("all");
    expect(first.ours().settings).toMatchObject({ reroute_audio: true });
  });
});

describe("hearing the music", () => {
  it("has the Listen player open while music plays and a while after, and starts the window process when there is none", async () => {
    const { time, world, status, set, page } = await setup();
    expect(world.listen).toEqual([]);
    world.windowProcess = false;
    status("playing");
    expect(world.listen).toEqual([`${PAGE}?listen=the-key`]);
    expect(world.started).toBe(1);
    page("listen");
    status("paused");
    await time.advance(LISTEN_STAYS_MS - 1_000);
    expect(world.listen).toHaveLength(1);
    await time.advance(2_000);
    expect(world.listen.at(-1)).toBeNull();
    status("playing");
    expect(world.listen.at(-1)).toContain("listen=");
    set({ listenBy: "obs" });
    expect(world.listen.at(-1)).toBeNull();
    expect(world.started).toBe(1);
  });
});
