/** S-M13 over the fake OBS: the music source in its scenes, monitoring, the test tone, and when the Listen player runs. */
import { MUSIC_SETTINGS_DEFAULTS, type MusicRouting, type MusicSettingsView } from "@showsteward/protocol";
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
import type { ListenOutput } from "./channel.js";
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
    output: null as ListenOutput | null,
    /** Runs while a tone plays: OBS's meters move, or they do not. */
    duringTone: (): void => undefined,
    tones: [] as PlaybackClientKind[],
    windowProcess: true,
    started: 0,
    /** Requests OBS refuses. */
    refused: [] as string[],
    /** Muted by the mixer, by UUID. */
    replaced: [] as string[],
    /** What a tone asked of the player. */
    told: [] as string[],
    listen: [] as (string | null)[],
    routing: [] as MusicRouting[],
  };
  const playerListeners = new Set<(state: MusicState) => void>();
  const state = (): MusicState => ({ nowPlaying: { status: world.status } }) as MusicState;
  const source = createMusicObsSource({
    obs: {
      ...obs,
      call: (type, ...rest) => (world.refused.includes(type) ? Promise.reject(new Error("OBS refused it")) : obs.call(type, ...rest)),
    },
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
    replaced: (uuid) => world.replaced.includes(uuid),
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
      async tone(kind) {
        if (!world.pages.has(kind)) return "away";
        world.tones.push(kind);
        await time.settle(); // OBS's meters are asked for over the connection
        world.duringTone();
        await time.settle();
        return "played";
      },
      setOutput: () => undefined,
      output: () => world.output,
    },
    player: {
      state,
      subscribe(listener) {
        const told = (): void => listener(state(), "now");
        playerListeners.add(told);
        return () => playerListeners.delete(told);
      },
      pause: () => void world.told.push("pause"),
      play: () => Promise.resolve(void world.told.push("play")),
    },
    settings: () => world.settings,
    pageUrl: () => world.url,
    listenKey: "the-key",
    windowProcess: () => world.windowProcess,
    startWindowProcess: () => void world.started++,
    publish: (routing) => void world.routing.push(routing),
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
  const hasMusic = (scene: string): boolean => fake.scenes.find((s) => s.name === scene)!.items.some((i) => i.sourceUuid === ours().uuid);
  /** Requests that change OBS, sent while `run` ran. */
  const changes = async (run: () => Promise<unknown>): Promise<string[]> => {
    const from = fake.requests.length;
    await run();
    return fake.requests.slice(from).filter((r) => /^(Create|Set|Remove)/.test(r));
  };
  return { time, fake, source, outputs, world, set, status, page, ours, hasMusic, changes, settings };
}

describe("ShowSteward Music in OBS", () => {
  it("is made only when asked for, in every scene: small, at the bottom, locked, with its sound through OBS", async () => {
    const { fake, outputs, ours, page, changes } = await setup();
    expect(outputs.routing()).toMatchObject({ source: "missing", scenes: [], missingScenes: ["Starting Soon", "Live Scene", "BRB"], problem: null });
    expect(fake.requests.filter((r) => r.startsWith("Create"))).toEqual([]);

    expect(await outputs.repair("all")).toEqual({ ok: true, message: '"ShowSteward Music" is in all 3 of your scenes.' });
    expect(ours()).toMatchObject({
      name: "ShowSteward Music",
      settings: { url: PAGE, width: 32, height: 32, reroute_audio: true, shutdown: false, restart_when_active: false },
    });
    for (const scene of fake.scenes) expect(scene.items[0]).toMatchObject({ sourceUuid: ours().uuid, locked: true });
    expect(outputs.routing()).toMatchObject({ source: "in-obs", scenes: ["Starting Soon", "Live Scene", "BRB"], missingScenes: [] });
    page("stream");
    expect(outputs.routing().source).toBe("connected");
    // Pressed again: nothing to do.
    expect(await changes(() => outputs.repair("all"))).toEqual([]);
  });

  it("asks about a scene made later instead of adding it, is known after a rename, and names a scene it was taken out of", async () => {
    const { time, fake, outputs, page, hasMusic, changes } = await setup();
    await outputs.repair("all");
    page("stream");
    // Decision record 3: a new scene is offered the music, never given it by itself.
    expect(
      await changes(async () => {
        fake.addScene("Just chatting");
        await time.advance(1_000);
      }),
    ).toEqual([]);
    expect(hasMusic("Just chatting")).toBe(false);
    expect(outputs.routing()).toMatchObject({ newScenes: ["Just chatting"], takenOut: [], missingScenes: ["Just chatting"] });
    expect(await outputs.repair(["Just chatting"])).toEqual({ ok: true, message: '"ShowSteward Music" is in the scene "Just chatting".' });
    expect(outputs.routing().newScenes).toEqual([]);

    fake.renameInput("ShowSteward Music", "Tunes");
    fake.removeSceneItem("BRB", "Tunes");
    await time.advance(1_000);
    expect(hasMusic("BRB")).toBe(false);
    // X-05: gone from a scene it was heard in, named until it is put back or left out.
    expect(outputs.routing()).toMatchObject({ source: "connected", missingScenes: ["BRB"], takenOut: ["BRB"], newScenes: [] });
    expect(await outputs.repair(["BRB"])).toEqual({ ok: true, message: '"Tunes" is in the scene "BRB".' });
    expect(outputs.routing()).toMatchObject({ missingScenes: [], takenOut: [] });
  });

  it("forgets a scene the music is not for, asks again about none of them, and adds it there again only when asked", async () => {
    const { time, fake, outputs, hasMusic, changes } = await setup();
    await outputs.repair(["Live Scene", "BRB"]);
    fake.addScene("Raid");
    fake.removeSceneItem("BRB", "ShowSteward Music");
    await time.advance(1_000);
    expect(outputs.routing()).toMatchObject({ newScenes: ["Raid"], takenOut: ["BRB"] });
    expect(await changes(() => outputs.leaveOut("Raid"))).toEqual([]);
    expect(await outputs.leaveOut("BRB")).toMatchObject({ ok: true });
    expect(outputs.routing()).toMatchObject({ newScenes: [], takenOut: [], leftOut: ["BRB", "Raid"] });
    // A later look leaves them alone.
    fake.addScene("Another");
    await time.advance(1_000);
    expect(outputs.routing()).toMatchObject({ newScenes: ["Another"], takenOut: [], leftOut: ["BRB", "Raid"] });
    expect((await outputs.leaveOut("Nowhere")).ok).toBe(false);
    // "Every scene" takes in the ones left out.
    expect((await outputs.repair("all")).ok).toBe(true);
    expect(["Starting Soon", "Live Scene", "BRB", "Raid", "Another"].map(hasMusic)).toEqual([true, true, true, true, true]);
    expect(outputs.routing()).toMatchObject({ newScenes: [], takenOut: [], leftOut: [] });
  });

  it("is removed from OBS when asked, isn't a fault after, and comes back with its slider and tracks as they were", async () => {
    const { time, fake, outputs, ours, hasMusic } = await setup();
    await outputs.repair(["Live Scene", "BRB"]);
    // Changed in OBS just before it went: kept from OBS's events, with no check in between.
    fake.setVolume("ShowSteward Music", -12);
    fake.setAudioTracks("ShowSteward Music", [true, false, true, true, true, true]);
    await time.settle();
    expect(outputs.routing().volumeDb).toBeCloseTo(-12, 5);

    expect(await outputs.remove()).toEqual({ ok: true, message: '"ShowSteward Music" was removed from OBS.' });
    expect(fake.inputs.some((i) => i.name === "ShowSteward Music")).toBe(false);
    expect(outputs.routing()).toMatchObject({ source: "missing", removed: true, takenOut: [] });
    expect((await outputs.remove()).ok).toBe(true);

    expect(await outputs.repair("before")).toEqual({ ok: true, message: '"ShowSteward Music" is in 2 scenes.' });
    expect([hasMusic("Live Scene"), hasMusic("BRB")]).toEqual([true, true]);
    expect(20 * Math.log10(ours().volumeMul!)).toBeCloseTo(-12, 5);
    expect(ours().audioTracks).toEqual([true, false, true, true, true, true]);
    expect(outputs.routing()).toMatchObject({ source: "in-obs", removed: false });
  });

  it("sets the tracks it goes to, read back from OBS, and reads Twitch's VOD track from OBS's settings", async () => {
    const { time, fake, outputs, source, ours } = await setup();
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

    expect(await outputs.setTracks([true, false, true, true, true, true])).toEqual({ ok: true, message: "The music goes to Tracks 1, 3, 4, 5 and 6 in OBS." });
    expect(ours().audioTracks).toEqual([true, false, true, true, true, true]);
    expect(outputs.routing().tracks).toEqual([true, false, true, true, true, true]);
    // Changed in OBS: followed.
    fake.setAudioTracks("ShowSteward Music", [true, true, false, false, false, false]);
    await time.settle();
    expect(outputs.routing().tracks).toEqual([true, true, false, false, false, false]);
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

  it("does the same in another OBS profile and for a source made again, and starts with the next stream when live", async () => {
    const { time, fake, outputs, source, ours } = await setup();
    const again = async (): Promise<void> => {
      source.recheck();
      await time.advance(5_000);
    };
    await outputs.repair("all");
    fake.setStreaming(true);
    await time.advance(5_000);
    expect(await outputs.excludeFromVods(true)).toEqual({ ok: true, message: "Music is kept out of your VODs. It starts with your next stream." });
    expect(outputs.routing().vod?.state).toBe("next-stream");
    fake.setStreaming(false);
    await time.advance(5_000);
    expect(outputs.routing().vod?.state).toBe("working");

    const first = fake.profileParameters;
    fake.profile = "Second";
    fake.profileParameters = { "Output/Mode": "Advanced" };
    await again();
    expect(fake.profileParameters).toEqual({ "Output/Mode": "Advanced", "AdvOut/VodTrackEnabled": "true" });
    // Switched off in OBS by the streamer: said, and not switched on again until they ask.
    fake.profileParameters["AdvOut/VodTrackEnabled"] = "false";
    await again();
    expect([fake.profileParameters["AdvOut/VodTrackEnabled"], outputs.routing().vod]).toEqual(["false", { on: true, state: "switched-off", others: [] }]);
    expect((await outputs.excludeFromVods(true)).ok).toBe(true);
    expect(outputs.routing().vod?.state).toBe("working");

    expect((await outputs.remove()).ok).toBe(true);
    await outputs.repair("all");
    await again();
    expect([ours().audioTracks?.[1], outputs.routing().vod?.state]).toEqual([false, "working"]);

    // Off: this profile goes back now, the other one when it is open again.
    expect((await outputs.excludeFromVods(false)).ok).toBe(true);
    expect(fake.profileParameters).toEqual({ "Output/Mode": "Advanced" });
    fake.profile = "Untitled";
    fake.profileParameters = first;
    await again();
    expect(fake.profileParameters).toEqual({});
  });

  it("names what else the VOD goes without and puts it in when asked, and says when it can't work", async () => {
    const { time, fake, outputs, source, ours, world } = await setup();
    const reread = async (): Promise<MusicRouting["vod"]> => {
      source.recheck();
      await time.advance(5_000);
      return outputs.routing().vod;
    };
    await outputs.repair("all");
    fake.setAudioTracks("Mic/Aux", [true, false, false, false, false, false]);
    fake.setAudioTracks("Desktop Audio", [false, false, true, false, false, false]); // not on the stream either
    const mic = fake.inputs.find((i) => i.name === "Mic/Aux")!;
    await outputs.excludeFromVods(true);
    expect(outputs.routing().vod?.others).toEqual([{ uuid: mic.uuid, name: "Mic/Aux" }]);
    // While the mixer has its sound it isn't heard live from here either (decision 81).
    world.replaced = [mic.uuid];
    expect(outputs.routing().vod?.others).toEqual([]);
    world.replaced = [];
    // Nothing the page didn't name can be reached.
    expect((await outputs.putInVods(fake.inputs.find((i) => i.name === "Desktop Audio")!.uuid)).ok).toBe(false);
    expect(await outputs.putInVods(mic.uuid)).toEqual({ ok: true, message: '"Mic/Aux" is in your VODs too.' });
    expect(mic.audioTracks).toEqual([true, true, false, false, false, false]);
    expect(outputs.routing().vod?.others).toEqual([]);

    // Set right by hand and never asked: shown as on. Switched off then, the music is on the streamer's own VOD track.
    fake.setAudioTracks("ShowSteward Music", [true, true, true, true, true, true]);
    await time.settle();
    expect(outputs.routing().vod?.state).toBe("music-on-track");
    fake.streamService = { type: "rtmp_custom", settings: { server: "rtmp://example.test", key: "k" } };
    expect((await reread())?.state).toBe("not-twitch");

    const own = await setup();
    own.fake.profileParameters = { "Output/Mode": "Advanced", "AdvOut/VodTrackEnabled": "true" };
    await own.outputs.repair("all");
    own.fake.setAudioTracks("ShowSteward Music", [true, false, true, true, true, true]);
    await own.outputs.check();
    expect(own.outputs.routing().vod).toMatchObject({ on: true, state: "working" });
    expect((await own.outputs.excludeFromVods(false)).ok).toBe(true);
    expect([own.fake.profileParameters["AdvOut/VodTrackEnabled"], own.ours().audioTracks?.[1]]).toEqual(["true", true]);
    // The stream's own track can't be the VOD's: nothing is changed.
    own.fake.profileParameters["AdvOut/TrackIndex"] = "2";
    expect(await own.outputs.excludeFromVods(true)).toMatchObject({ ok: false, message: expect.stringContaining("the same audio track") as string });
    expect(own.ours().audioTracks?.[1]).toBe(true);
    expect(ours().audioTracks?.[1]).toBe(true);
  });

  it("leaves out the scenes not chosen, counts a hidden one as not heard, and shows it again when asked", async () => {
    const { time, fake, source, outputs, page, hasMusic } = await setup();
    await outputs.repair(["Live Scene"]);
    page("stream");
    fake.addScene("New");
    await time.advance(1_000);
    expect((await outputs.repair(["New"])).ok).toBe(true);
    expect([hasMusic("New"), hasMusic("BRB")]).toEqual([true, false]);
    fake.setItemShown("Live Scene", "ShowSteward Music", false);
    await time.advance(5_000);
    expect(outputs.routing().missingScenes.toSorted()).toEqual(["BRB", "Live Scene", "Starting Soon"]);
    expect(source.state().hiddenScenes).toEqual(["Live Scene"]);
    // Only where it is asked for: BRB and the others are left as they are.
    expect((await outputs.repair(["Live Scene"])).ok).toBe(true);
    expect(outputs.routing().missingScenes.toSorted()).toEqual(["BRB", "Starting Soon"]);
    expect((await outputs.repair("all")).ok).toBe(true);
    expect(outputs.routing().missingScenes).toEqual([]);
  });

  it("goes back where it was heard once it has gone from OBS, with the scenes made since, and not where it was left out or hidden", async () => {
    const { time, fake, outputs, source, page, hasMusic, settings } = await setup();
    const gone = async (): Promise<void> => {
      fake.inputs = fake.inputs.filter((i) => i.name !== "ShowSteward Music");
      for (const scene of fake.scenes) scene.items = scene.items.filter((i) => i.sourceName !== "ShowSteward Music");
      source.recheck();
      await time.advance(1_000);
      expect(outputs.routing().source).toBe("missing");
    };
    page("stream");
    await outputs.repair(["Live Scene", "BRB"]);
    fake.setItemShown("BRB", "ShowSteward Music", false);
    await time.advance(5_000);
    await gone();
    fake.addScene("Raid");
    await time.advance(1_000);
    expect(await outputs.repair("before")).toEqual({ ok: true, message: '"ShowSteward Music" is in 2 scenes.' });
    expect(["Starting Soon", "Live Scene", "BRB", "Raid"].map(hasMusic)).toEqual([false, true, false, true]);

    // From a ShowSteward that did not remember it yet: every scene.
    await gone();
    await settings.update(obsSourcesArea, ({ musicHeardIn: _, ...older }) => older);
    expect(await outputs.repair("before")).toEqual({ ok: true, message: '"ShowSteward Music" is in all 4 of your scenes.' });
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

  it("puts back a switch the music can't do without, and says when the name is someone else's", async () => {
    const first = await setup();
    await first.outputs.repair("all");
    first.ours().settings = { ...first.ours().settings, reroute_audio: false };
    first.source.recheck();
    await first.time.settle();
    expect(first.outputs.routing().problem).toBe('"ShowSteward Music" in OBS needs putting right. Press Repair.');
    await first.outputs.repair("all");
    expect(first.ours().settings).toMatchObject({ reroute_audio: true });

    const other = await setup();
    other.fake.inputs.push({ name: "ShowSteward Music", uuid: "someone-elses", kind: "ffmpeg_source", muted: false, active: false });
    const refused = await other.outputs.repair("all");
    expect(refused.ok).toBe(false);
    expect(refused.message).toContain("is not ShowSteward's music");
  });
});

describe("hearing the music", () => {
  it("switches OBS's monitoring on for the music and off again, but never off when the streamer had it on", async () => {
    const { time, outputs, set, ours } = await setup();
    await outputs.repair("all");
    set({ listenBy: "obs" });
    await time.settle();
    expect([ours().monitorType, outputs.routing().monitoring]).toEqual(["OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT", true]);
    set({ listenBy: "app" });
    await time.settle();
    expect([ours().monitorType, outputs.routing().monitoring]).toEqual(["OBS_MONITORING_TYPE_NONE", false]);
    ours().monitorType = "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT";
    set({ listenBy: "off" });
    await time.settle();
    expect([ours().monitorType, outputs.routing().monitoring]).toEqual(["OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT", true]);
  });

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

  it("tries again when the Listen player does not open, then says so; and names a device that is not connected", async () => {
    const { time, world, outputs, status, page, set } = await setup();
    status("playing");
    expect(world.started).toBe(0); // the window process that is there opens it
    await time.advance(35_000);
    expect(world.started).toBe(2);
    expect(outputs.routing().problem).toMatch(/own player did not open/);
    page("listen");
    expect(outputs.routing()).toMatchObject({ listening: true, problem: null });
    world.output = { name: null, fallback: true };
    set({ listenDevice: { id: "x", name: "Headphones (Arctis Nova 7)" } });
    expect(outputs.routing().problem).toMatch(/^Headphones \(Arctis Nova 7\) is not connected, so you hear the music on your computer's default device/);
  });
});

describe("the test tone", () => {
  it("tells from OBS's own meter whether viewers would hear it, and why not", async () => {
    const { time, fake, outputs, world, page, ours } = await setup();
    expect(await outputs.testTone("stream")).toEqual({ ok: false, message: '"ShowSteward Music" is not in OBS yet. Press Repair to add it.' });
    await outputs.repair("all");
    expect((await outputs.testTone("stream")).message).toMatch(/has not loaded it/);
    page("stream");
    world.duringTone = () => fake.sendMeters("ShowSteward Music", 0.1);
    expect(await outputs.testTone("stream")).toEqual({ ok: true, message: 'The "ShowSteward Music" meter moved in OBS, so viewers would hear it.' });
    world.duringTone = () => fake.sendMeters("ShowSteward Music", 0);
    expect((await outputs.testTone("stream")).message).toMatch(/meter did not move/);
    ours().muted = true;
    expect((await outputs.testTone("stream")).message).toMatch(/is muted in the OBS mixer/);
    const onAir = fake.scenes.find((s) => s.uuid === fake.programSceneUuid)!.name;
    fake.removeSceneItem(onAir, "ShowSteward Music");
    await time.advance(1_000);
    expect((await outputs.testTone("stream")).message).toBe(
      `"ShowSteward Music" is not in the scene on air ("${onAir}"), so viewers don't hear it. Press Repair to add it.`,
    );
    expect(world.tones).toHaveLength(3);
  });

  it("opens the Listen player for a tone to the streamer, names the device, and follows how they listen", async () => {
    const { time, world, outputs, page, set } = await setup();
    const tone = outputs.testTone("listen");
    await time.settle();
    expect(world.listen).toHaveLength(1);
    world.output = { name: "Headphones (Arctis Nova 7)", fallback: false };
    page("listen");
    await time.advance(500);
    expect(await tone).toEqual({ ok: true, message: "It was sent to Headphones (Arctis Nova 7). ShowSteward can't check your ears for you." });
    set({ listenBy: "off" });
    expect((await outputs.testTone("listen")).ok).toBe(false);
    await outputs.repair("all");
    page("stream");
    set({ listenBy: "obs" });
    await time.settle();
    expect((await outputs.testTone("listen")).message).toBe("It was sent to OBS's monitoring device. ShowSteward can't check your ears for you.");
    expect(world.tones).toEqual(["listen", "stream"]);
  });

  it("pauses the music under a tone, once for both paths, and starts it again; music that was paused stays paused", async () => {
    const { time, world, outputs, page, status } = await setup();
    await outputs.repair("all");
    page("stream");
    page("listen");
    world.output = { name: null, fallback: false };
    status("playing");
    const both = Promise.all([outputs.testTone("stream"), outputs.testTone("listen")]);
    await time.advance(2_000);
    await both;
    expect(world.told).toEqual(["pause", "play"]);
    status("paused");
    const again = outputs.testTone("listen");
    await time.advance(2_000);
    await again;
    expect(world.told).toEqual(["pause", "play"]);
  });
});
