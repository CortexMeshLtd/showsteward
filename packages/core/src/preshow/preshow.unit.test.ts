/**
 * The pre-show check over the fake OBS, with the rest of ShowSteward made of plain values: every line it can give,
 * that it changes nothing until a button is pressed, that nothing holds it up, and that its lines stay true.
 */
import {
  preshowVerdict,
  type DonationService,
  type MusicRouting,
  type ObsSourceCheck,
  type PreshowCheck,
  type PreshowLevel,
  type PreshowLine,
  type QueueLaneState,
  type Show,
  type TwitchAuthState,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { showsArea, type RuleOf } from "../shows/index.js";
import type { LastStream, StreamStatusState } from "../stream-status/index.js";
import { preshowArea, preshowTickedArea } from "./area.js";
import type { MixedSound, PreshowParts } from "./looks.js";
import { createPreshow } from "./preshow.js";

const MINUTE = 60_000;

const step = (n: number, action: string, params: Record<string, unknown>): Show["parts"][number]["things"][number] => ({
  id: `th-00000${n}`,
  action: { type: "action", action, params },
});
const show = (...things: Show["parts"][number]["things"]): Show => ({
  id: "sh-normal1",
  name: "A normal stream",
  parts: [{ id: "pt-start1", name: "Starting soon", things, minutes: null, movesOn: false }],
  goLive: false,
  endStream: false,
});
const SHOW = show(step(1, "obs.switch-scene", { scene: "Starting Soon" }), step(2, "obs.switch-scene", { scene: "Live Scene" }));

async function setup(options: { connect?: boolean; noObs?: boolean; files?: ReturnType<typeof createMemoryFileSystem> } = {}) {
  const time = createFakeTime();
  const fake = createFakeObs();
  const fs = options.files ?? createMemoryFileSystem();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [obsArea, preshowArea, preshowTickedArea, showsArea],
    fs,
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
    signedIn: "signed-in" as TwitchAuthState["broadcaster"]["status"],
    info: { title: "Nether hub, part 3", category: { id: "27471", name: "Minecraft" } as { id: string; name: string } | null },
    /** Twitch answers nothing until this is settled. */
    twitchStalls: null as Promise<void> | null,
    lastTitle: "Nether hub, part 2" as string | null,
    panic: false,
    panicScene: null as string | null,
    hidden: null as "panic" | "rule" | null,
    notOnStream: null as string | null,
    sources: { overlay: "ok" as "ok" | "missing", inScenes: ["Starting Soon", "Live Scene"], hidden: [] as string[] },
    /** The scenes whose layout has no alerts. */
    bare: [] as string[],
    page: true,
    /** The rules a show can run, by id. */
    rules: {} as Record<string, ReturnType<RuleOf>>,
    events: { state: "connected", reason: null, skipped: [] } as ReturnType<PreshowParts["twitch"]["events"]>,
    /** What the streamer's alerts start with. */
    alertsOn: ["twitch.follow", "twitch.sub", "twitch.raid"],
    soundsVolume: 100,
    lane: { paused: false, held: false, heldBy: null } as Pick<QueueLaneState, "paused" | "held" | "heldBy">,
    soundsMuted: false,
    music: { has: false, sent: true, web: false, anyForStream: true, problem: null as string | null },
    musicVersion: 0,
    musicHidden: [] as string[],
    routing: {
      source: "connected",
      scenes: ["Starting Soon", "Live Scene"],
      missingScenes: ["BRB"],
      monitoring: false,
      listening: false,
      problem: null,
    } as MusicRouting,
    donations: [] as DonationService[],
    /** The microphone's row, while the mixer has the streamer's sound (decision 81). */
    mixer: null as { mic: MixedSound; game: MixedSound; programs: boolean } | null,
    /** Who is listening to the mixer. */
    ears: new Set<(inputs: Readonly<Record<string, number>>) => void>(),
    /** Everything a button did. */
    did: [] as string[],
    live: { state: "offline" } as StreamStatusState,
    last: null as LastStream | null,
  };
  const check = (): ObsSourceCheck => ({
    checkedAt: 1,
    connected: obs.state().status === "connected",
    overlay: { status: world.sources.overlay, name: "ShowSteward Overlay", changes: [], message: null },
    inScenes: world.sources.inScenes.map((sceneName) => ({ sceneName, sceneUuid: sceneName })),
    hidden: world.sources.hidden.map((sceneName) => ({ sceneName, sceneUuid: sceneName })),
    missing: [],
    repaired: null,
    error: null,
  });
  // As ShowSteward adds it: a browser source with a slider of its own.
  fake.inputs.push({ name: "ShowSteward Overlay", uuid: "overlay", kind: "browser_source", muted: false, active: true });
  const did = (what: string): void => void world.did.push(what);
  const parts: PreshowParts = {
    obs: options.noObs ? null : obs,
    rule: (id) => world.rules[id],
    twitch: {
      state: () => ({ available: true, broadcaster: { status: world.signedIn } as TwitchAuthState["broadcaster"] }),
      read: async () => {
        await world.twitchStalls;
        return world.info;
      },
      shown: () => world.info,
      titleLastTime: () => world.lastTitle,
      events: () => world.events,
    },
    panic: { on: () => world.panic, scene: () => world.panicScene },
    overlay: {
      hiddenBy: () => world.hidden,
      show: () => {
        did("show the overlay");
        world.hidden = null;
      },
      notOnStream: () => world.notOnStream,
      withAlerts: (scenes) => scenes.filter((name) => !world.bare.includes(name)),
      addTo: (scenes) => {
        did(`the overlay in ${scenes.join(", ")}`);
        world.sources.inScenes.push(...scenes);
        return Promise.resolve(null);
      },
      sources: () => Promise.resolve(check()),
      lastSources: check,
      pageOpen: () => world.page,
      reload: () => {
        did("load the page");
        time.schedule(() => (world.page = true), 2_000);
        return Promise.resolve();
      },
    },
    alerts: {
      lane: () => world.lane as QueueLaneState,
      resume: () => {
        did("resume");
        world.lane.paused = false;
      },
      letPlay: () => {
        did("let them play");
        world.lane = { ...world.lane, held: false, heldBy: null };
      },
      startedBy: (event) => world.alertsOn.includes(event),
      volume: () => world.soundsVolume,
      muted: () => world.soundsMuted,
      unmute: () => {
        did("sounds on");
        world.soundsMuted = false;
        return Promise.resolve();
      },
    },
    music: {
      has: () => world.music.has,
      sentToStream: () => world.music.sent,
      fromWeb: () => world.music.web,
      send: () => {
        did("send the music");
        world.music.sent = true;
      },
      anyForStream: () => world.music.anyForStream,
      problemWith: () => Promise.resolve(world.music.problem),
      version: () => world.musicVersion,
      routing: () => world.routing,
      hiddenScenes: () => world.musicHidden,
      sourceName: () => "ShowSteward Music",
      repair: (scenes) => {
        if (scenes === "before") return Promise.resolve("OBS has no scenes yet. Make one in OBS, then try again.");
        did(`the music in ${scenes.join(", ")}`);
        world.musicHidden = world.musicHidden.filter((name) => !scenes.includes(name));
        world.routing = { ...world.routing, missingScenes: world.routing.missingScenes.filter((name) => !scenes.includes(name)) };
        return Promise.resolve(null);
      },
    },
    donations: () => world.donations,
    mixer: {
      carrying: () => world.mixer !== null,
      sound: (kind) => world.mixer?.[kind] ?? null,
      programsReplaced: () => world.mixer?.programs === true,
      unmute: (id) => {
        did(`unmute ${id} in the mixer`);
        return Promise.resolve();
      },
      listen: (listener) => {
        world.ears.add(listener);
        return () => void world.ears.delete(listener);
      },
      subscribe: () => () => undefined,
    },
  };
  const streamListeners = new Set<(state: StreamStatusState) => void>();
  const create = () =>
    createPreshow({
      settings,
      parts,
      stream: {
        state: () => world.live,
        last: () => world.last,
        subscribe(listener) {
          streamListeners.add(listener);
          return () => void streamListeners.delete(listener);
        },
      },
      clock: time.clock,
      logger: silentLogger,
      schedule: time.schedule,
    });
  const preshow = create();
  const levels: PreshowLevel[] = [];
  preshow.onLevel((level) => levels.push(level));
  const stop = preshow.start();
  if (options.connect !== false && !options.noObs) {
    void obs.start();
    await time.settle();
  }

  /** Someone talks into it, or what `peak` says, until it is null. */
  let talking: ((reading: number) => number) | null = null;
  let n = 0;
  const readings = (): void => {
    if (!talking) return;
    if (fake.connected) fake.sendMeters("Mic/Aux", talking(n++));
    time.schedule(readings, 50);
  };
  const talk = (peak: ((reading: number) => number) | null = (i) => (i % 10 < 6 ? 0.25 : 0.001)): void => {
    const silent = !talking;
    talking = peak;
    if (silent) readings();
  };

  const setStream = (state: StreamStatusState, last?: Partial<LastStream>): void => {
    const now = time.clock.now().getTime();
    if (last || !world.last)
      world.last = { channel: "1001", startedAt: now, since: now, endedAt: null, seenAt: now, title: null, titleBefore: null, ...world.last, ...last };
    world.live = state;
    for (const listener of [...streamListeners]) listener(state);
  };

  return {
    time,
    fake,
    obs,
    settings,
    fs,
    world,
    parts,
    preshow,
    create,
    stop,
    levels,
    setStream,
    talk,
    /** Runs it to its end. */
    async run(of: Show | null = null, how: { starting?: boolean } = {}): Promise<PreshowCheck> {
      const promise = preshow.run(of, how);
      await time.advance(20_000);
      return promise;
    },
    /** The line by its id, as it is now. */
    line: (id: string): PreshowLine | undefined => preshow.state().check?.lines.find((l) => l.id === id),
    titles: () => preshow.state().check?.lines.map((l) => `${l.level}: ${l.title}`) ?? null,
  };
}

describe("the pre-show check", () => {
  describe("with the mixer on (decision 81)", () => {
    const sound = (from: string, over: Partial<MixedSound> = {}): MixedSound => ({
      muted: false,
      volume: 80,
      silentIn: [],
      apps: [],
      device: null,
      status: { state: "ok", from, why: null },
      ...over,
    });

    it("the meter on the check's page is the mixer's", async () => {
      const t = await setup();
      t.world.mixer = { mic: sound("Shure MV7+"), game: sound("Choose your game"), programs: false };
      expect(t.preshow.state().mixed).toBe("Shure MV7+");
      t.preshow.listen(true, "studio");
      for (const ear of [...t.world.ears]) ear({ mic: 0.25 });
      expect(t.levels.at(-1)).toMatchObject({ muted: false });
      expect(t.levels.at(-1)!.level).toBeGreaterThan(0.7);
      t.preshow.listen(false, "studio");
      expect(t.world.ears.size).toBe(0);
    });

    it("Unmute unmutes it in the mixer, and no game is not a word when nothing in OBS is quiet for one", async () => {
      const t = await setup();
      t.world.mixer = { mic: sound("Shure MV7+", { muted: true }), game: sound("Choose your game"), programs: false };
      await t.run();
      expect(t.line("game-sound")).toBeUndefined();
      await t.preshow.fix("microphone");
      expect(t.world.did).toEqual(["unmute mic in the mixer"]);
    });
  });

  it("Check everything always listens, however lately the microphone was heard", async () => {
    const t = await setup();
    t.talk();
    await t.run(SHOW);
    expect(t.line("microphone")?.level).toBe("ok");
    t.talk(() => 0);
    await t.run(SHOW);
    expect(t.line("microphone")?.title).toBe("We heard nothing");
  });

  it("the microphone's line follows a mute and Monitor Only changed in OBS after the check, and back again", async () => {
    const t = await setup();
    t.talk();
    await t.run();
    const line = async (request: string, data: Record<string, unknown>) => {
      await t.obs.call(request, { inputName: "Mic/Aux", ...data });
      await t.time.advance(2_000);
      return t.line("microphone")?.level;
    };
    expect(await line("SetInputMute", { inputMuted: true })).toBe("bad");
    expect(await line("SetInputMute", { inputMuted: false })).toBe("ok");
    expect(await line("SetInputAudioMonitorType", { monitorType: "OBS_MONITORING_TYPE_MONITOR_ONLY" })).toBe("bad");
    expect(await line("SetInputAudioMonitorType", { monitorType: "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT" })).toBe("ok");
  });

  it("what was heard before OBS was closed, or of another microphone, doesn't count when a show is started", async () => {
    const t = await setup();
    const heard = async () => {
      t.talk();
      await t.run(SHOW);
      expect(t.line("microphone")?.level).toBe("ok");
      t.talk(() => 0);
    };
    await heard();
    await t.preshow.saveSettings({ ...t.preshow.state().settings, microphone: "Webcam" });
    await t.run(SHOW, { starting: true });
    expect(t.line("microphone")?.title).toBe("We heard nothing");
    await t.preshow.saveSettings({ ...t.preshow.state().settings, microphone: null });
    await heard();
    t.fake.quit();
    await t.time.advance(3_000);
    t.fake.launch();
    await t.time.advance(60_000);
    await t.run(SHOW, { starting: true });
    expect(t.line("microphone")?.title).toBe("We heard nothing");
  });

  it("looks for the show's scenes and the panic button's, and leaves out one only known later", async () => {
    const t = await setup();
    t.world.panicScene = "Away";
    const of = show(step(1, "obs.switch-scene", { scene: "Gameplay" }), step(2, "obs.switch-scene", { scene: "{counter.scene}" }), {
      id: "th-random",
      action: { type: "random", choices: [{ weight: 1, action: { type: "action", action: "obs.switch-scene", params: { scene: "BRB" } } }] } as never,
    });
    await t.settings.set(showsArea, { shows: [of], picked: of.id });
    t.preshow.check();
    await t.time.advance(10_000);
    expect(t.line("scenes")).toMatchObject({
      level: "bad",
      title: 'The scene "Gameplay" isn\'t in OBS',
      fix: { do: "studio", route: "running-order/sh-normal1" },
    });
    expect(t.line("panic-scene")).toMatchObject({ level: "look", title: "The panic button's scene isn't in OBS", fix: { route: "panic-button" } });
    // Made in OBS: the lines follow by themselves.
    t.fake.addScene("Gameplay");
    t.fake.addScene("Away");
    await t.time.advance(3_000);
    expect(t.line("scenes")).toMatchObject({ level: "ok", title: "All 2 scenes in this show are in OBS" });
    expect(t.line("panic-scene")).toBeUndefined();
    t.fake.removeScene("Gameplay");
    t.fake.removeScene("BRB");
    await t.time.advance(3_000);
    expect(t.line("scenes")).toMatchObject({ level: "bad", title: "2 scenes in this show aren't in OBS", detail: '"Gameplay" and "BRB"' });
  });

  it("goes by the title and category the show's first part sets, not by what Twitch has now", async () => {
    const t = await setup();
    t.talk();
    t.world.info.title = t.world.lastTitle!;
    const now = async (...things: Show["parts"][number]["things"]) => {
      const check = await t.run(show(...things));
      const { level, title, detail, fix } = t.line("stream-info")!;
      return [preshowVerdict(check), level, title, detail, fix?.route ?? fix?.do ?? null];
    };
    const title = (words: string, n = 1) => step(n, "twitch.set-title", { title: words });
    const category = step(2, "twitch.set-category", { category: "Chess" });
    expect(await now(title("Nether hub, part 4"), category)).toEqual([
      "ready",
      "ok",
      "Title and category are set",
      '"Nether hub, part 4" · Chess. "Starting soon" sets the title and category',
      null,
    ]);
    // The show's own title can be last time's: that is changed in the show.
    expect(await now(title("Nether hub, part 2"))).toEqual([
      "look",
      "look",
      "The title is the same as last time",
      '"Nether hub, part 2" · Minecraft. "Starting soon" sets the title',
      "running-order/sh-normal1",
    ]);
    // One only known when it starts, or one of several, is not last time's.
    expect(await now(title("Day {counter.days}"))).toEqual(["ready", "ok", "Title and category are set", 'Minecraft. "Starting soon" sets the title', null]);
    t.world.info = { title: "", category: null };
    expect((await now(title("A"), category))[0]).toBe("ready");
    expect(await now(title("A"))).toEqual(["not-ready", "bad", "Your stream has no category", '"A". "Starting soon" sets the title', "stream-info"]);
    // By a rule that it runs; one that may do nothing sets nothing.
    const runs = step(3, "rule.run", { rule: "names" });
    const actions = { type: "sequence", steps: [title("B").action, category.action], stopOnError: false } as const;
    t.world.rules.names = { actions: { ...actions, steps: [...actions.steps] }, enabled: true, conditions: [] };
    expect((await now(runs))[0]).toBe("ready");
    t.world.rules.names = { ...t.world.rules.names, enabled: false };
    expect((await now(runs))[2]).toBe("Your stream has no title or category");
  });

  it("a microphone muted while it is listened to is muted, not silent", async () => {
    const t = await setup();
    t.talk(() => 0);
    const promise = t.preshow.run(null);
    await t.time.advance(1_000);
    t.fake.setMuted("Mic/Aux", true);
    await t.time.advance(500);
    expect((await promise).lines.find((l) => l.kind === "microphone")?.title).toBe("Your microphone is muted in OBS");
  });

  it("a microphone the first part unmutes isn't muted: it is listened to as it is", async () => {
    const t = await setup();
    t.fake.setMuted("Mic/Aux", true);
    t.talk();
    const unmutes = show(step(1, "obs.set-muted", { input: "Mic/Aux", muted: false }));
    expect(preshowVerdict(await t.run(unmutes))).toBe("ready");
    expect(t.line("microphone")).toMatchObject({ level: "ok", title: "Your microphone works" });
    for (const things of [[step(1, "obs.set-muted", { input: "Webcam", muted: false })], [step(1, "obs.set-muted", { input: "Mic/Aux", muted: true })]]) {
      await t.run(show(...things));
      expect(t.line("microphone")?.title).toBe("Your microphone is muted in OBS");
    }
  });

  it("the overlay is judged by the scenes the show uses: not in one is amber, hidden in one is red, and the others don't matter", async () => {
    const t = await setup();
    t.talk();
    t.world.sources = { overlay: "ok", inScenes: ["BRB"], hidden: [] };
    const overlay = async (of: Show | null = SHOW) => {
      await t.run(of);
      return t.preshow.state().check!.lines.filter((l) => l.kind === "alerts");
    };
    expect(await overlay()).toMatchObject([
      {
        id: "overlay-scenes",
        level: "look",
        title: "The overlay isn't in any scene of this show",
        detail: "Alerts don't show in Starting Soon and Live Scene",
        fix: { label: "Put it in them", do: "core" },
      },
    ]);
    expect(await overlay(null)).toMatchObject([
      { level: "look", title: "The overlay isn't in the scene that is on now", detail: "Alerts don't show in Live Scene", fix: { label: "Put it there" } },
    ]);
    t.world.sources.inScenes.push("Live Scene");
    expect(await overlay()).toMatchObject([
      { title: "The overlay isn't in every scene of this show", detail: "Alerts don't show in Starting Soon", fix: { label: "Put it there" } },
    ]);
    // A scene whose layout has no alerts in it misses nothing.
    t.world.bare = ["Starting Soon"];
    expect(await overlay()).toMatchObject([{ level: "ok" }]);
    t.world.bare = [];
    await overlay();
    expect((await t.preshow.fix("overlay-scenes")).ok).toBe(true);
    expect(t.world.did).toEqual(["the overlay in Starting Soon"]);
    expect(t.line("alerts")?.level).toBe("ok");
    t.world.sources.hidden = ["BRB"];
    expect(await overlay()).toMatchObject([{ level: "ok" }]);
    t.world.sources.hidden = ["BRB", "Live Scene"];
    expect(await overlay()).toMatchObject([
      {
        id: "overlay-source",
        level: "bad",
        title: "The overlay is hidden in OBS",
        detail: "ShowSteward Overlay is hidden in Live Scene. In OBS, click the eye beside it to show it.",
      },
    ]);
    // No scene of the show has alerts: said once, whatever the scene on now has.
    t.world.sources.hidden = [];
    t.world.bare = ["Starting Soon", "Live Scene"];
    expect(await overlay()).toMatchObject([{ id: "not-shown", title: "Alerts don't show in any scene of this show" }]);
    t.world.bare = [];
    t.world.notOnStream = "The Breaks layout is on stream now and has no alerts.";
    expect(await overlay()).toMatchObject([{ level: "ok" }]);
  });

  it("a scene left out on purpose is asked about once: started with all the same, it is only named, until it has been put in and goes again", async () => {
    const t = await setup();
    t.talk();
    t.world.sources = { overlay: "ok", inScenes: ["Live Scene"], hidden: [] };
    const overlay = async () => {
      await t.run(SHOW);
      return t.preshow.state().check!.lines.filter((l) => l.kind === "alerts");
    };
    expect(await overlay()).toMatchObject([{ id: "overlay-scenes", level: "look" }]);
    t.preshow.startedAnyway("sh-other001");
    expect(await overlay()).toMatchObject([{ level: "look" }]);
    t.preshow.startedAnyway(SHOW.id);
    expect(await overlay()).toMatchObject([
      { level: "ok", title: "Alerts and the overlay are ready" },
      { id: "overlay-scenes", level: "ok", title: "The overlay isn't in Starting Soon" },
    ]);
    // In none of them is never taken for a choice.
    t.world.sources.inScenes = ["BRB"];
    expect(await overlay()).toMatchObject([{ level: "look", title: "The overlay isn't in any scene of this show" }]);
    t.preshow.startedAnyway(SHOW.id);
    expect(await overlay()).toMatchObject([{ level: "look" }]);
    t.world.sources.inScenes = ["Starting Soon", "Live Scene"];
    expect(await overlay()).toMatchObject([{ level: "ok" }]);
    t.world.sources.inScenes = ["Live Scene"];
    expect(await overlay()).toMatchObject([{ id: "overlay-scenes", level: "look" }]);
  });

  it("alerts nobody hears: the overlay's own slider, mute and monitoring in OBS, and ShowSteward's volume at 0", async () => {
    const t = await setup();
    t.talk();
    await t.run(SHOW);
    const now = async () => {
      await t.time.advance(2_000);
      return t.preshow.state().check!.lines.filter((l) => l.kind === "alerts");
    };
    const set = (request: string, data: Record<string, unknown>) => t.obs.call(request, { inputName: "ShowSteward Overlay", ...data });
    t.fake.setMuted("ShowSteward Overlay", true);
    expect(await now()).toMatchObject([
      { level: "look", title: "The overlay is muted in OBS", detail: "ShowSteward Overlay. Alerts will show without a sound.", fix: { label: "Unmute" } },
    ]);
    await t.preshow.fix("overlay-muted");
    expect(t.fake.inputs.find((i) => i.name === "ShowSteward Overlay")?.muted).toBe(false);
    expect(await now()).toMatchObject([{ level: "ok" }]);
    await set("SetInputVolume", { inputVolumeMul: 0 });
    expect(await now()).toMatchObject([{ level: "look", title: "The overlay is turned right down in OBS" }]);
    await set("SetInputVolume", { inputVolumeMul: 0.5 });
    await set("SetInputAudioMonitorType", { monitorType: "OBS_MONITORING_TYPE_MONITOR_ONLY" });
    expect(await now()).toMatchObject([{ level: "look", title: "Only you hear the overlay" }]);
    await set("SetInputAudioMonitorType", { monitorType: "OBS_MONITORING_TYPE_NONE" });
    t.world.soundsVolume = 0;
    expect(await now()).toMatchObject([{ id: "muted", level: "look", title: "Alert sounds are turned all the way down", fix: null }]);
    // The show's first part turns them up and on.
    t.world.soundsMuted = true;
    await t.run(show(step(1, "alerts.mute-sounds", { to: "unmute" }), step(2, "alerts.sound-volume", { category: "alerts", volume: 60 })));
    expect(t.line("alerts")?.level).toBe("ok");
  });

  it("alerts are not ready while Twitch sends nothing to make them from", async () => {
    const t = await setup();
    t.talk();
    const now = async () => {
      await t.run();
      return t.line("twitch-events") ?? t.line("alerts");
    };
    t.world.events = { state: "reconnecting", reason: "Twitch closed the connection.", skipped: [] };
    expect(await now()).toMatchObject({
      level: "look",
      title: "Twitch isn't sending events",
      detail: "No alerts for follows, subs and raids until it is connected. Twitch closed the connection.",
      fix: { label: "Look again" },
    });
    // Back by itself: the line follows.
    t.world.events = { state: "connected", reason: null, skipped: [] };
    await t.time.advance(2_000);
    expect(t.line("alerts")?.level).toBe("ok");
    t.world.events = { state: "idle", reason: "Needs a permission.", skipped: [] };
    expect(await now()).toMatchObject({ title: "Twitch isn't sending events", fix: { do: "allow", feature: "alerts" } });
    const refused = (type: string, feature: "alerts" | null, reason: string) => ({ type, version: "1", feature, reason });
    t.world.events = {
      state: "connected",
      reason: null,
      skipped: [refused("channel.follow", null, "Twitch did not accept this kind of event just now."), refused("channel.bits.use", null, "Not wanted.")],
    };
    expect(await now()).toMatchObject({
      level: "look",
      title: "Twitch doesn't send every event",
      detail: "No alerts for follows. Twitch did not accept this kind of event just now.",
      fix: { do: "studio", route: "twitch" },
    });
    t.world.events = { ...t.world.events, skipped: [refused("channel.subscribe", "alerts", "Needs permission for alerts.")] };
    expect(await now()).toMatchObject({ detail: "No alerts for subs. Needs permission for alerts.", fix: { label: "Allow", do: "allow", feature: "alerts" } });
    // No alert starts with anything from Twitch: nothing is missing.
    t.world.alertsOn = [];
    t.world.events = { state: "reconnecting", reason: null, skipped: [] };
    expect(await now()).toMatchObject({ level: "ok" });
    t.world.alertsOn = ["twitch.raid"];
    t.world.signedIn = "needs-sign-in";
    expect(await now()).toMatchObject({ detail: "No alerts for raids until you sign in again" });
    // Only just started: it is given a moment to connect.
    t.world.signedIn = "signed-in";
    t.world.events = { state: "connecting", reason: null, skipped: [] };
    t.time.schedule(() => (t.world.events = { state: "connected", reason: null, skipped: [] }), 1_000);
    expect(await now()).toMatchObject({ level: "ok" });
  });

  it("alerts and the overlay: each thing in their way, and its button", async () => {
    const t = await setup();
    Object.assign(t.world, { hidden: "rule", soundsMuted: true, lane: { paused: true, held: true, heldBy: "you" }, page: false });
    await t.run();
    expect(t.titles()?.slice(3)).toEqual([
      "bad: The overlay is hidden",
      "bad: Alerts are paused",
      "look: Alerts are held",
      "look: Alert sounds are muted",
      "bad: The overlay isn't answering",
    ]);
    for (const id of ["overlay-hidden", "paused", "held", "muted"]) {
      const pressed = t.preshow.fix(id);
      await t.time.advance(100);
      expect((await pressed).ok, id).toBe(true);
    }
    const pressed = t.preshow.fix("overlay-source");
    await t.time.advance(3_000);
    expect((await pressed).state.check?.lines.filter((l) => l.kind === "alerts")).toMatchObject([{ level: "ok", title: "Alerts and the overlay are ready" }]);
    expect(t.world.did).toEqual(["show the overlay", "resume", "let them play", "sounds on", "load the page"]);

    t.world.notOnStream = "The Breaks layout is on stream now and has no alerts. Change scene in OBS, or add Alerts to that layout, then try again.";
    t.world.sources.inScenes = [];
    await t.time.advance(2_000);
    expect(t.line("not-shown")).toMatchObject({
      level: "look",
      detail: "The Breaks layout is on stream now and has no alerts. Change scene in OBS, or add Alerts to that layout.",
    });
    expect(t.line("overlay-source")).toMatchObject({
      level: "bad",
      title: "The overlay isn't in any scene",
      detail: "ShowSteward Overlay is not in any scene.",
    });
    // Panic holds and hides everything: one line says so, and its Undo is the way back.
    Object.assign(t.world, { panic: true, hidden: "panic", soundsMuted: true });
    await t.time.advance(2_000);
    expect(t.line("panic")).toMatchObject({ level: "bad", title: "Panic is on", fix: null });
    expect(t.line("muted")).toBeUndefined();
  });

  it("music counts only when the streamer uses it", async () => {
    const t = await setup();
    t.fake.inputs.push({ name: "ShowSteward Music", uuid: "music", kind: "browser_source", muted: true, active: true });
    const music = async (of: Show | null = null) => {
      await t.run(of);
      return t.preshow.state().check!.lines.filter((l) => l.kind === "music");
    };
    expect(await music()).toEqual([]);
    const plays = show(step(1, "music.play", { playlist: "p1" }));
    expect(await music(plays)).toMatchObject([
      { level: "bad", title: "There is no music to play", fix: { route: "music/sources" } },
      { level: "bad", title: "Your music is muted in OBS", fix: { label: "Unmute" } },
    ]);
    await t.preshow.fix("music-muted");
    t.world.music = { ...t.world.music, has: true, problem: "That playlist no longer exists. Choose another one.", sent: false };
    expect(await music(plays)).toMatchObject([
      {
        title: "Music in this show can't be played",
        detail: "That playlist no longer exists. Choose another one.",
        fix: { route: "running-order/sh-normal1" },
      },
      { level: "look", title: "Music isn't sent to your stream", fix: { label: "Send it" } },
    ]);
    // Music in the library that isn't sent to the stream is for the streamer alone.
    expect(await music()).toEqual([]);
    Object.assign(t.world.music, { sent: true, anyForStream: false, problem: null });
    t.world.routing = { ...t.world.routing, source: "missing", scenes: [] };
    expect(await music()).toMatchObject([
      { title: "None of your music is allowed on stream" },
      { title: "Your music isn't in OBS", detail: "ShowSteward Music is not in OBS.", fix: { label: "Repair" } },
    ]);
    // The web player has the sound: a part that plays a playlist which is gone is wrong all the same.
    Object.assign(t.world.music, { web: true, problem: "That playlist no longer exists. Choose another one." });
    expect((await music(plays))[0]).toMatchObject({ title: "Music in this show can't be played" });
    Object.assign(t.world.music, { web: false, problem: null });
    await music();
    // A press that can't be done says why, and the line stays.
    expect(await t.preshow.fix("music-source")).toMatchObject({ ok: false, reason: "OBS has no scenes yet. Make one in OBS, then try again." });
    expect(t.line("music-source")).toBeDefined();
  });

  it("music is judged by the scenes the show uses, and follows what is put right", async () => {
    const t = await setup();
    t.world.music.has = true;
    t.fake.inputs.push({ name: "ShowSteward Music", uuid: "music", kind: "browser_source", muted: false, active: true });
    const music = () => t.preshow.state().check!.lines.filter((l) => l.kind === "music");
    await t.run(SHOW);
    // Not in BRB, which this show never uses.
    expect(music()).toMatchObject([{ level: "ok" }]);
    t.world.routing = { ...t.world.routing, scenes: ["BRB"], missingScenes: ["Starting Soon", "Live Scene"] };
    await t.time.advance(2_000);
    expect(music()).toMatchObject([
      {
        id: "music-scenes",
        level: "look",
        title: "Your music isn't in any scene of this show",
        detail: "Viewers won't hear it in Starting Soon and Live Scene",
        fix: { label: "Put it in them" },
      },
    ]);
    t.world.musicHidden = ["Live Scene"];
    await t.time.advance(2_000);
    expect(music()).toMatchObject([
      {
        id: "music-source",
        level: "bad",
        title: "Your music is hidden in OBS",
        detail: "ShowSteward Music is hidden in Live Scene. Viewers won't hear it there.",
        fix: { label: "Repair" },
      },
      { id: "music-scenes", level: "look", title: "Your music isn't in every scene of this show", fix: { label: "Put it there" } },
    ]);
    await t.preshow.fix("music-source");
    await t.preshow.fix("music-scenes");
    expect(t.world.did).toEqual(["the music in Live Scene", "the music in Starting Soon"]);
    expect(music()).toMatchObject([{ level: "ok" }]);
    await t.obs.call("SetInputVolume", { inputName: "ShowSteward Music", inputVolumeMul: 0 });
    await t.time.advance(2_000);
    expect(music()).toMatchObject([{ level: "bad", title: "Your music is turned right down in OBS" }]);
    await t.obs.call("SetInputVolume", { inputName: "ShowSteward Music", inputVolumeMul: 1 });
    await t.obs.call("SetInputAudioMonitorType", { inputName: "ShowSteward Music", monitorType: "OBS_MONITORING_TYPE_MONITOR_ONLY" });
    await t.time.advance(2_000);
    expect(music()).toMatchObject([{ level: "bad", title: "Only you hear your music" }]);
    await t.obs.call("SetInputAudioMonitorType", { inputName: "ShowSteward Music", monitorType: "OBS_MONITORING_TYPE_NONE" });
    // Labelled in Music since: the line follows, one way and the other.
    for (const anyForStream of [false, true]) {
      t.world.music.anyForStream = anyForStream;
      t.world.musicVersion++;
      await t.time.advance(2_000);
      expect(music()).toMatchObject([{ level: anyForStream ? "ok" : "bad" }]);
    }
  });

  it("a button that changes every scene in OBS is given longer than the others", async () => {
    const t = await setup();
    t.world.sources.inScenes = [];
    await t.run(SHOW);
    t.world.sources.inScenes = ["BRB"];
    await t.run(SHOW);
    const { overlay } = t.parts;
    const addTo = overlay.addTo.bind(overlay);
    overlay.addTo = async (scenes) => {
      await new Promise<void>((resolve) => void t.time.schedule(resolve, 40_000));
      return addTo(scenes);
    };
    const pressed = t.preshow.fix("overlay-scenes");
    await t.time.advance(45_000);
    expect(await pressed).toMatchObject({ ok: true });
  });

  it("one for another show stops the one under way, and whoever asked for that gets no ready", async () => {
    const t = await setup();
    t.talk();
    const other: Show = { ...show(step(1, "obs.switch-scene", { scene: "Gone" })), id: "sh-other01" };
    const first = t.preshow.run(SHOW);
    await t.time.advance(50);
    const second = t.preshow.run(other, { starting: true });
    expect(t.preshow.run(other)).toBe(second);
    await t.time.advance(20_000);
    const [stopped, check] = await Promise.all([first, second]);
    expect(stopped.show).toBe(SHOW.id);
    expect(preshowVerdict(stopped)).toBe("look");
    expect(check.show).toBe(other.id);
    expect(check.lines.find((l) => l.id === "scenes")?.title).toBe('The scene "Gone" isn\'t in OBS');
    expect(t.preshow.state().check).toEqual(check);
    // It is over: the next one is a new one.
    expect(t.preshow.run(other)).not.toBe(second);
  });
});

describe("S-39's meter", () => {
  it("is sent while a window listens, and stops when it says so, or has gone", async () => {
    const t = await setup();
    t.talk();
    t.preshow.listen(true, "one");
    t.preshow.listen(true, "two");
    await t.time.advance(1_000);
    expect(t.levels.length).toBeGreaterThanOrEqual(8);
    expect(t.levels.length).toBeLessThanOrEqual(12);
    expect(t.levels.at(-1)?.heard).toBe(true);
    t.fake.setMuted("Mic/Aux", true);
    await t.time.advance(200);
    expect(t.levels.at(-1)).toMatchObject({ level: 0, muted: true });
    // One stops, the other still listens; it asks again in time, then its window crashes.
    t.preshow.listen(false, "one");
    await t.time.advance(4_000);
    t.preshow.listen(true, "two");
    await t.time.advance(8_000);
    let before = t.levels.length;
    await t.time.advance(1_000);
    expect(t.levels.length).toBeGreaterThan(before);
    await t.time.advance(2_000);
    before = t.levels.length;
    await t.time.advance(5_000);
    expect(t.levels).toHaveLength(before);
  });
});

describe("the reminders", () => {
  const A = "rm-water00";
  const B = "rm-phone00";
  async function withReminders(noObs = true) {
    const t = await setup({ noObs });
    await t.preshow.saveSettings({
      ...t.preshow.state().settings,
      reminders: [
        { id: A, text: "Water" },
        { id: B, text: "Phone on silent" },
      ],
    });
    return t;
  }
  const ticked = (t: { preshow: { state(): { ticked: string[] } } }) => t.preshow.state().ticked;

  it("are ticked by hand, two quick ones both count, and never stand in the way of ready", async () => {
    const t = await withReminders(false);
    await Promise.all([t.preshow.tick(A, true), t.preshow.tick(B, true)]);
    expect(ticked(t)).toEqual([A, B]);
    await t.preshow.tick(A, false);
    expect(ticked(t)).toEqual([B]);
    expect(await t.preshow.tick("rm-nothing0", true)).toMatchObject({ ok: false, reason: "That reminder has been removed." });
    t.talk();
    expect(preshowVerdict(await t.run())).toBe("ready");
    await t.preshow.saveSettings({ ...t.preshow.state().settings, reminders: [{ id: A, text: "Water" }] });
    expect(ticked(t)).toEqual([]);
  });

  it("a stream that ends while the check runs still answers whoever asked", async () => {
    const t = await withReminders(false);
    await t.preshow.tick(A, true);
    const now = t.time.clock.now().getTime();
    t.setStream({ state: "live", startedAt: now }, { since: now });
    await t.time.settle();
    expect(ticked(t)).toEqual([A]); // ticked before it started, for this stream
    const promise = t.preshow.run(null);
    await t.time.advance(500);
    t.setStream({ state: "offline" }, { endedAt: now - 11 * MINUTE });
    await t.time.advance(500);
    const check = await promise;
    expect(check.lines.every((l) => l.level !== "waiting" && l.level !== "listening")).toBe(true);
    expect(t.preshow.state().check).toBeNull();
  });
});
