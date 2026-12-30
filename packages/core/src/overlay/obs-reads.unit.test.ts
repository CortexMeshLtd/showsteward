/**
 * How much of OBS is read after the commonest events (PERF-01), with every module that follows the overlay's and the
 * music's sources wired as core.ts wires them, over the in-memory fake OBS on fake time. A module that starts to read
 * everything again by itself goes past a limit here. Each limit has a test beside it that a real change is still seen.
 */
import { describe, expect, it } from "vitest";
import { createMusicObsSource } from "../music-audio/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime, makeScene, type FakeInput } from "../obs/testing.js";
import {
  createLayoutSources,
  createObsSources,
  createOverlayOnAirCheck,
  createSourceKeeper,
  createViewSources,
  MUSIC_SOURCE,
  obsSourcesArea,
  settingsMonitoringMemory,
  settingsMusicSourceMemory,
  settingsMusicVodMemory,
  settingsSceneMemory,
  settingsSourceMemory,
  type ObsSources,
} from "../obs-sources/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { FORMER_OVERLAY_SETTINGS, MAIN_LAYOUT, overlayLayoutArea } from "./area.js";
import { createOverlay } from "./overlay.js";
import { overlayScenesArea } from "./scenes-area.js";
import { createSceneLayouts, SWITCH_TRUSTS_MS } from "./scene-layouts.js";
import { overlayViewsArea } from "./views-area.js";

const SCENES = 20;
/** The streamer's own browser sources, besides ShowSteward's three (two layouts and the music). */
const BROWSERS = 3;

async function setup() {
  const time = createFakeTime();
  const fake = createFakeObs();
  let port = 7420;
  const page = (): string => `http://127.0.0.1:${port}/overlay/`;
  const layoutUrl = (n: number): string => `${page()}${n}`;
  const musicUrl = (): string => `http://127.0.0.1:${port}/music/`;
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [obsArea, obsSourcesArea, overlayLayoutArea, overlayScenesArea, overlayViewsArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();

  // Main in the even scenes, Breaks in the odd ones, the music in all of them, and the streamer's own things too.
  fake.scenes = Array.from({ length: SCENES }, (_, i) => makeScene(`Scene ${i + 1}`));
  fake.programSceneUuid = fake.scenes[0]!.uuid;
  const browser = (name: string, url: string, more: object = {}): FakeInput => {
    const input: FakeInput = {
      name,
      uuid: `uuid-${name}`,
      kind: "browser_source",
      settings: { url, width: 1920, height: 1080, ...more },
      muted: false,
      active: true,
    };
    fake.inputs.push(input);
    return input;
  };
  const main = browser("ShowSteward Overlay: Main", layoutUrl(1));
  const breaks = browser("ShowSteward Overlay: Breaks", layoutUrl(2));
  const music = browser("ShowSteward Music", musicUrl(), { ...MUSIC_SOURCE.create, width: 32, height: 32 });
  const theirs = Array.from({ length: BROWSERS }, (_, i) => browser(`Widget ${i + 1}`, `https://example.com/${i + 1}`));
  let id = 0;
  fake.scenes.forEach((s, i) => {
    for (const input of [music, theirs[i % BROWSERS]!, i % 2 === 0 ? main : breaks])
      s.items.push({ sceneItemId: ++id, sourceName: input.name, sourceUuid: input.uuid, enabled: true });
  });
  await settings.set(overlayLayoutArea, {
    ...FORMER_OVERLAY_SETTINGS,
    perLayout: true,
    layouts: [
      { ...FORMER_OVERLAY_SETTINGS.layouts[0]!, number: 1 },
      { ...FORMER_OVERLAY_SETTINGS.layouts[0]!, id: "breaks", name: "Breaks", number: 2 },
    ],
    nextNumber: 3,
    scenes: fake.scenes.map((s, i) => ({ uuid: s.uuid, name: s.name, layout: i % 2 === 0 ? MAIN_LAYOUT : "breaks" })),
  });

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
  const overlay = createOverlay({
    settings,
    bus: { subscribe: () => () => undefined },
    publishState: () => undefined,
    publishEvent: () => undefined,
    clock: time.clock,
    logger: silentLogger,
  });
  const common = { obs, clock: time.clock, logger: silentLogger, schedule: time.schedule };
  const sharedMemory = settingsSourceMemory(settings, silentLogger);
  const oldSource = createObsSources({ obs, overlayUrl: page, logger: silentLogger, memory: sharedMemory });
  let made = [
    { uuid: main.uuid, number: 1 },
    { uuid: breaks.uuid, number: 2 },
  ];
  const layoutSources = createLayoutSources({
    obs,
    addressOf: layoutUrl,
    made: { list: () => made, add: (uuid, number) => void (made = [...made, { uuid, number }]), forget: (u) => void (made = made.filter((m) => m.uuid !== u)) },
    sharedUuids: () => sharedMemory.list(),
    logger: silentLogger,
  });
  const views = createViewSources({ obs, pageUrl: page, logger: silentLogger });
  const sources: ObsSources = {
    plan: (o) => layouts.sources!.plan(o),
    onAir: (o) => layouts.sources!.onAir(o),
    ensure: (o) => layouts.sources!.ensure(o),
    remove: () => layouts.sources!.remove(),
  };
  const onAir = createOverlayOnAirCheck({ ...common, sources });
  const keeper = createSourceKeeper({
    ...common,
    sources,
    scenes: settingsSceneMemory(settings, silentLogger),
    publish: (check) => layouts.checked(check),
    views: { repairMoved: async () => void (await views.repairMoved(), await layoutSources.repairMoved()) },
  });
  const layouts = createSceneLayouts({
    settings,
    overlay,
    obs,
    sources: oldSource,
    layoutSources,
    keeper,
    views,
    pageUrl: page,
    layoutUrl,
    answering: () => true,
    publish: () => undefined,
    newId: () => "new",
    logger: silentLogger,
    clock: () => time.clock.now().getTime(),
    schedule: time.schedule,
  });
  const musicSource = createMusicObsSource({
    ...common,
    pageUrl: musicUrl,
    memory: settingsSourceMemory(settings, silentLogger, "music"),
    scenes: settingsSceneMemory(settings, silentLogger, "music"),
    heardIn: settingsSceneMemory(settings, silentLogger, "music heard"),
    leftOut: settingsSceneMemory(settings, silentLogger, "music left out"),
    source: settingsMusicSourceMemory(settings, silentLogger),
    vod: settingsMusicVodMemory(settings),
    monitoringIsOurs: settingsMonitoringMemory(settings, silentLogger),
    wantMonitoring: () => false,
    pageReady: () => true,
    obsAsked: () => 0,
    onChange: () => undefined,
  });
  overlay.start();
  onAir.start();
  keeper.start();
  musicSource.start();
  layouts.start();

  /** Requests OBS gets because of `run`, all told and by type. */
  const reads = async (run: () => unknown): Promise<{ total: number; of: (type: string) => number }> => {
    const from = fake.requests.length;
    await run();
    await time.advance(8_000);
    // The health poll goes on by itself.
    const sent = fake.requests.slice(from).filter((r) => !["GetStats", "GetStreamStatus", "GetRecordStatus"].includes(r));
    return { total: sent.length, of: (type) => sent.filter((r) => r === type).length };
  };
  const connecting = await reads(() => obs.start());
  const movePort = (): void => void (port = 7421);
  /** The layout the scene on air is said to show, and whether viewers see it. */
  const shown = () => {
    const answer = onAir.answer();
    return answer && "sourceName" in answer ? [answer.status, answer.sceneName, answer.sourceName] : [answer?.status];
  };
  return { time, fake, obs, overlay, layouts, keeper, musicSource, reads, connecting, main, breaks, browser, movePort, shown };
}

/** One read of every scene, for the overlay's sources: scenes, inputs, canvas, each browser source, each scene, each layout source's mute. */
const FULL_READ = 3 + (BROWSERS + 3) + SCENES + 2;
/** What the microphones' own check asks after a switch or an eye (obs.ts): not part of this. */
const MICS = 3;

describe("what is read from OBS after an event (PERF-01)", () => {
  it("reads every scene once for the overlay and once for the music when OBS connects", async () => {
    const h = await setup();
    expect(h.connecting.of("GetSceneItemList")).toBe(2 * SCENES);
    expect(h.connecting.total).toBeLessThanOrEqual(2 * FULL_READ + 10);
    expect(h.shown()).toEqual(["on-air", "Scene 1", h.main.name]);
    expect(h.musicSource.state().scenes).toHaveLength(SCENES);
  });

  it("reads no scene on a plain scene switch, and says what the new one shows", async () => {
    const h = await setup();
    const switched = await h.reads(() => h.fake.switchScene("Scene 2"));
    expect([switched.of("GetSceneItemList"), switched.of("GetInputSettings")]).toEqual([0, 0]);
    expect(switched.total).toBeLessThanOrEqual(MICS);
    expect(h.shown()).toEqual(["on-air", "Scene 2", h.breaks.name]);
    expect(h.overlay.onAirLayout()).toBe("breaks");
  });

  it("reads again on a switch when something changed since: an eye turned off in the same moment, or a source pointed elsewhere by hand", async () => {
    const h = await setup();
    await h.reads(() => {
      h.fake.setItemShown("Scene 2", h.breaks.name, false);
      h.fake.switchScene("Scene 2");
    });
    expect(h.shown()).toEqual(["hidden", "Scene 2", h.breaks.name]);
    // No scene or source came or went, so nothing else looks at this one: only the switch does.
    await h.reads(() => h.obs.call("SetInputSettings", { inputUuid: h.main.uuid, inputSettings: { url: "https://example.com/other" } }));
    const switched = await h.reads(() => h.fake.switchScene("Scene 3"));
    expect(switched.of("GetSceneItemList")).toBe(SCENES);
    expect(h.shown()).toEqual(["not-in-scene"]);
  });

  it("sees a source added by hand on the next switch, and doesn't go by an old read for ever if OBS said nothing", async () => {
    const h = await setup();
    await h.reads(() => {
      h.fake.addBrowserSource("Scene 3", h.breaks.name, "");
      h.fake.switchScene("Scene 3");
    });
    expect(h.layouts.state().scenes.find((s) => s.name === "Scene 3")?.holds).toHaveLength(2);
    // An eye turned off with no event for it.
    h.fake.scenes.find((s) => s.name === "Scene 2")!.items.find((i) => i.sourceName === h.breaks.name)!.enabled = false;
    await h.time.advance(SWITCH_TRUSTS_MS);
    await h.reads(() => h.fake.switchScene("Scene 2"));
    expect(h.shown()).toEqual(["hidden", "Scene 2", h.breaks.name]);
  });

  it("reads nothing when the microphone is muted, and looks again when a layout's own source is", async () => {
    const h = await setup();
    expect((await h.reads(() => h.fake.setMuted("Mic/Aux", true))).total).toBe(0);
    const ours = await h.reads(() => h.fake.setMuted(h.main.name, true));
    expect(ours.total).toBeLessThanOrEqual(FULL_READ);
    expect(h.layouts.state().layouts.map((l) => l.obs?.muted)).toEqual([true, false]);
    expect((await h.reads(() => undefined)).total).toBe(0);
  });

  it("reads once for the overlay's checks when a source is shown or hidden, and always when a person asks", async () => {
    const h = await setup();
    const eye = await h.reads(() => h.fake.setItemShown("Scene 2", h.breaks.name, false));
    expect(eye.of("GetSceneItemList")).toBe(2 * SCENES); // the overlay's and the music's
    expect(eye.total).toBeLessThanOrEqual(2 * FULL_READ + MICS);
    expect(h.keeper.state().hidden?.map((s) => s.sceneName)).toEqual(["Scene 2"]);
    expect((await h.reads(() => void h.keeper.checkNow())).of("GetSceneItemList")).toBe(SCENES);
  });

  it("still points every source at the overlay's new address after its port moved, a view's from before layouts too", async () => {
    const h = await setup();
    const view = h.browser("ShowSteward: Chat only", "http://127.0.0.1:7420/overlay/?view=Chat%20only");
    h.movePort();
    await h.reads(() => h.keeper.recheck());
    expect([h.main, h.breaks, view].map((i) => i.settings?.url)).toEqual([
      "http://127.0.0.1:7421/overlay/1",
      "http://127.0.0.1:7421/overlay/2",
      expect.stringMatching(/^http:\/\/127\.0\.0\.1:7421\/overlay\/\?view=Chat/),
    ]);
    expect(h.keeper.state().repaired).toMatchObject({ fromUrl: "http://127.0.0.1:7420/overlay/1", toUrl: "http://127.0.0.1:7421/overlay/1" });
  });

  it("reads Twitch's VOD track on connecting and when asked, not after every event (lesson 224: OBS never says it changed)", async () => {
    const h = await setup();
    expect([h.connecting.of("GetProfileParameter") > 0, h.musicSource.state().vodTrack]).toEqual([true, "off"]);
    Object.assign(h.fake.profileParameters, { "SimpleOutput/UseAdvanced": "true", "SimpleOutput/VodTrackEnabled": "true" });
    expect((await h.reads(() => h.fake.setItemShown("Scene 2", h.breaks.name, false))).of("GetProfileParameter")).toBe(0);
    await h.reads(() => void h.musicSource.check());
    expect(h.musicSource.state().vodTrack).toBe(2);
    // Changed while OBS was away: read again when it is back.
    h.fake.profileParameters["SimpleOutput/VodTrackEnabled"] = "false";
    h.fake.drop();
    await h.reads(() => undefined);
    expect([h.obs.state().status, h.musicSource.state().vodTrack]).toEqual(["connected", "off"]);
  });
});
