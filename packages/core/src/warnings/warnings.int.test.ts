/**
 * The private warnings and the scene for ad breaks over real modules (WARN4-13): the real OBS client on the fake OBS
 * (obs-websocket v5, its meters and scene switches), the pre-show check's real microphone, the real event bus and
 * ad-breaks module, the real panic button and the real settings store. Only the stream's live state, Read aloud and
 * the windows are given as values. What is read is `warnings.state`, as the Core publishes it.
 */
import { eventCatalogue, panicIsOn, WARNINGS_STARTING_SETTINGS, type WarningsSettings, type WarningsState } from "@showsteward/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { createAdBreaks } from "../ad-breaks/index.js";
import { createEventBus } from "../engine/index.js";
import { notificationsArea } from "../notifications/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime, makeScene } from "../obs/testing.js";
import { createPanic, panicArea, panicNowArea, type PanicParts } from "../panic/index.js";
import { silentLogger } from "../ports/index.js";
// eslint-disable-next-line no-restricted-imports -- the pre-show check keeps its microphone inside; this test needs the real one on the fake OBS.
import { createMicrophone } from "../preshow/microphone.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { carryNotificationsChoice, warningsArea, warningsNowArea } from "./area.js";
import { createWarnings } from "./warnings.js";

const MINUTE = 60_000;
const stops: (() => unknown)[] = [];
afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

async function open(settingsNow: Partial<WarningsSettings> = {}) {
  const time = createFakeTime();
  const fake = createFakeObs();
  fake.scenes.push(makeScene("Chat"));
  fake.stream.outputActive = true;
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [obsArea, warningsArea, warningsNowArea, notificationsArea, panicArea, panicNowArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  await settings.set(warningsArea, { ...WARNINGS_STARTING_SETTINGS, ...settingsNow });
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
  await obs.start();
  stops.push(() => obs.stop());
  const microphone = createMicrophone({ obs, chosen: () => null, renamed: () => undefined, onChange: () => undefined, logger: silentLogger });
  stops.push(microphone.start());
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const adBreaks = createAdBreaks({
    bus,
    rules: { list: () => [], subscribe: () => () => undefined },
    stats: { state: () => ({ ads: null }), subscribe: () => () => undefined },
    clockAhead: () => 0,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  adBreaks.start();
  stops.push(() => adBreaks.stop());
  const parts = {
    alerts: { stop: () => ({ cancelled: 0, dropped: 0 }), hold: () => undefined, letGo: () => ({ held: 0, stillHeld: false }), held: () => null },
    overlay: { setHidden: () => undefined },
    music: {
      state: () => ({ nowPlaying: { status: "paused" }, settings: { streamVolume: 0.5 } }),
      setVolumeFraction: () => undefined,
      play: () => Promise.resolve(),
      pause: () => undefined,
    },
    obs,
    chatModes: {
      settings: () => ({ modes: null, reason: null }),
      subscribeSettings: () => () => undefined,
      moderate: () => Promise.reject(new Error("not here")),
    },
    shield: {
      state: () => ({ active: false, by: null, byYou: false, at: null, changing: null, failure: null }),
      subscribe: () => () => undefined,
      set: () => Promise.reject(new Error("not here")),
    },
    timers: { setPaused: () => undefined },
    commands: { hold: () => undefined, letGo: () => ({ held: 0, pastLimit: 0 }), held: () => 0 },
    chat: { send: () => Promise.reject(new Error("not here")) },
    twitchConnected: () => false,
    channel: () => null,
    time: () => "21:10",
  } as unknown as Omit<PanicParts, "wait">;
  const panic = createPanic({ settings, parts, clock: time.clock, schedule: time.schedule, logger: silentLogger, note: () => undefined });
  panic.start();
  stops.push(() => panic.stop());

  const messages: string[] = [];
  let published: WarningsState | null = null;
  const startedAt = time.clock.now().getTime();
  const warnings = createWarnings({
    settings,
    obs,
    microphone,
    stream: { state: () => ({ state: "live", startedAt }) as never, subscribe: () => () => undefined },
    adBreak: adBreaks,
    panic: { on: () => panicIsOn(panic.state()), subscribe: (listener) => panic.subscribe(() => listener()) },
    rehearsal: { active: () => false, subscribe: () => () => undefined, notSent: () => undefined },
    show: { part: () => null, subscribe: () => () => undefined },
    say: () => Promise.resolve({ ok: true, asset: "tts-1" }),
    voiceName: () => "Stuart Bell",
    listenDevice: () => null,
    voiceWindow: () => "dashboard",
    message: (title) => void messages.push(title),
    onVoice: () => undefined,
    onChange: (state) => void (published = state),
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  warnings.start();
  stops.push(() => warnings.stop());
  await time.advance(1_000);
  expect(obs.state().status).toBe("connected");

  const onAir = (): string => fake.scenes.find((s) => s.uuid === fake.programSceneUuid)!.name;
  /** Time goes by with OBS sending the microphone's level twice a second. */
  const hear = async (ms: number, peak: number): Promise<void> => {
    for (let gone = 0; gone < ms; gone += 500) {
      fake.sendMeters("Mic/Aux", peak);
      await time.advance(500);
    }
  };
  const adStarts = async (): Promise<void> => {
    bus.publish({ type: "twitch.ad_break.started", source: "twitch", payload: { durationSeconds: 90, automatic: false } });
    await time.advance(500);
  };
  return { time, fake, obs, panic, warnings, settings, messages, state: () => published!, onAir, hear, adStarts };
}

describe("the warnings over the real OBS client, microphone, ad breaks and panic button", () => {
  it("a silent microphone is told once; on a waiting scene it isn't judged, and the scene is up too long", async () => {
    const t = await open({ waitingScene: { on: true, minutes: 10, scenes: null } });
    await t.hear(3 * MINUTE, 0);
    expect(t.state().items.map((i) => i.code)).toEqual(["mic-silent"]);
    expect(t.state().items[0]).toMatchObject({ mic: "Mic/Aux", title: "Your microphone has gone silent" });
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
    expect(t.state()).toMatchObject({ count: 1, on: ["mic-silent"], voice: { name: "Stuart Bell", device: null } });

    // Away on "BRB": the silence is not a fault there, and after 10 minutes the scene is.
    t.fake.switchScene("BRB");
    await t.hear(10 * MINUTE + 2_000, 0);
    expect(t.state().items.map((i) => i.code)).toEqual(["waiting-scene"]);
    expect(t.state().items[0]).toMatchObject({ scene: "BRB", back: "Live Scene" });
    expect(t.messages).toEqual(["Your microphone has gone silent", '"BRB" has been up for 10 minutes']);
  });

  it("an ad break with panic pressed during it: OBS stays on the panic's scene when the ads end", async () => {
    const t = await open({ micSilent: { on: false, minutes: 2 }, ads: { switchScene: true, scene: "BRB", onlyFrom: [], tellBefore: 60 } });
    await t.time.advance(5 * MINUTE);
    await t.adStarts();
    expect(t.onAir()).toBe("BRB");
    expect(t.state().ads.playing).toMatchObject({ scene: "BRB", back: "Live Scene" });
    // The panic button's scene step: "Be right back" by name, here "BRB", already on.
    t.panic.press("dashboard");
    await t.time.advance(5_000);
    expect(panicIsOn(t.panic.state())).toBe(true);
    await t.time.advance(90_000);
    expect(t.onAir()).toBe("BRB");
    expect(t.state().ads).toEqual({ playing: null, problem: null, stuck: null });
    expect(t.settings.get(warningsNowArea).adSwitch).toBeNull();
    // Ten minutes on panic's scene: no offer to switch back to the game.
    await t.time.advance(10 * MINUTE);
    expect(t.state().items).toEqual([]);
  });

  it("an ad break while panic is on leaves the panic's scene on air", async () => {
    const t = await open({ micSilent: { on: false, minutes: 2 }, ads: { switchScene: true, scene: "Chat", onlyFrom: [], tellBefore: 60 } });
    await t.time.advance(5 * MINUTE);
    t.panic.press("dashboard");
    await t.time.advance(5_000);
    expect(t.onAir()).toBe("BRB");
    await t.adStarts();
    expect(t.onAir()).toBe("BRB");
    await t.time.advance(91_000);
    expect(t.onAir()).toBe("BRB");
    expect(t.fake.requests.filter((r) => r === "SetCurrentProgramScene")).toHaveLength(1);
  });

  it("OBS away as the ads end: the dashboard says so, and it goes back when OBS is there again", async () => {
    const t = await open({ micSilent: { on: false, minutes: 2 }, ads: { switchScene: true, scene: "BRB", onlyFrom: [], tellBefore: 60 } });
    await t.time.advance(5 * MINUTE);
    await t.adStarts();
    expect(t.onAir()).toBe("BRB");
    expect(t.settings.get(warningsNowArea).adSwitch).toMatchObject({ scene: "BRB", back: "Live Scene" });
    t.fake.quit();
    await t.time.advance(91_000);
    expect(t.state().ads.stuck).toEqual({
      title: 'Still on "BRB" after the ads',
      text: `OBS isn't connected. ShowSteward switches back to "Live Scene" when it is.`,
    });
    t.fake.launch();
    await t.time.advance(MINUTE);
    expect(t.obs.state().status).toBe("connected");
    expect(t.onAir()).toBe("Live Scene");
    expect(t.state().ads.stuck).toBeNull();
    expect(t.settings.get(warningsNowArea).adSwitch).toBeNull();
  });
});

describe("WARN4-12: the Windows message starts from the old Stream problems choice", () => {
  it("is off when Notifications had Stream problems off for Windows and sound, once, with the real settings store", async () => {
    const time = createFakeTime();
    const fs = createMemoryFileSystem();
    const areas = [warningsArea, warningsNowArea, notificationsArea];
    const before = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas, fs });
    await before.open();
    expect(carryNotificationsChoice(before)).toBeNull();
    const prefs = before.get(notificationsArea);
    await before.set(notificationsArea, { ...prefs, events: { ...prefs.events, "stream-problems": { app: true, system: false, sound: false } } });
    await before.flush();

    const after = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas, fs });
    await after.open();
    expect(after.get(warningsArea).windows).toBe(true);
    await carryNotificationsChoice(after);
    expect(after.get(warningsArea).windows).toBe(false);
    await after.flush();

    // Done once: the streamer's later choice on S-42 stays.
    const later = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas, fs });
    await later.open();
    await later.set(warningsArea, { ...later.get(warningsArea), windows: true });
    expect(carryNotificationsChoice(later)).toBeNull();
    expect(later.get(warningsArea).windows).toBe(true);
  });
});
