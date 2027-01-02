/**
 * The panic button with a stream made of plain values: what each step changes, what it leaves
 * alone, what Undo puts back, and what happens when Twitch or OBS doesn't answer, a step lands late,
 * or ShowSteward closes in between.
 */
import { panicCounts, PANIC_STARTING_SETTINGS, panicSettingsSchema, type ChatModes, type ShieldModeState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { ObsError } from "../obs/index.js";
import { silentLogger } from "../ports/index.js";
import type { AreaRef, Settings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { panicNowArea } from "./areas.js";
import { createPanic, PANIC_RESUME_MS, type PanicDeps } from "./panic.js";

const MODES: ChatModes = { emotesOnly: false, followersMinutes: null, slowSeconds: null, subscribersOnly: false, uniqueChat: false };

function memorySettings(): PanicDeps["settings"] & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  const listeners = new Map<string, Set<(v: unknown) => void>>();
  const name = (area: AreaRef<unknown>): string => (typeof area === "string" ? area : area.name);
  return {
    values,
    get: ((area: AreaRef<unknown>) => values.get(name(area)) ?? structuredClone((area as { defaults: unknown }).defaults)) as Settings["get"],
    set: (area: AreaRef<unknown>, value: unknown) => {
      // As the disk would have it.
      values.set(name(area), (area as { parse(v: unknown): unknown }).parse(JSON.parse(JSON.stringify(value))));
      for (const listener of listeners.get(name(area)) ?? []) listener(value);
      return Promise.resolve();
    },
    subscribe: ((area: AreaRef<unknown>, listener: (v: unknown) => void) => {
      const set = listeners.get(name(area)) ?? new Set();
      listeners.set(name(area), set.add(listener));
      return () => void set.delete(listener);
    }) as Settings["subscribe"],
  };
}

function setup(start: { settings?: ReturnType<typeof memorySettings>; away?: boolean } = {}) {
  const time = createFakeTime();
  const world = {
    held: null as number | null,
    hidden: false,
    volume: 0.45,
    music: "playing",
    /** The files of every song have gone meanwhile. */
    noSongs: false,
    obs: start.away ? "connecting" : "connected",
    scene: "Gameplay",
    scenes: ["Gameplay", "Be right back", "Starting soon"],
    twitch: !start.away,
    channel: { id: "1001", name: "Bonesy" },
    modes: { ...MODES } as ChatModes | null,
    /** Twitch answers nothing until this is called. */
    stall: null as null | Promise<void>,
    shield: { active: false, by: null, byYou: false, at: null, changing: null, failure: null } as ShieldModeState,
  };
  const parts: PanicDeps["parts"] = {
    alerts: {
      stop() {
        world.held = 0;
        return { cancelled: 1, dropped: 2 };
      },
      hold: () => void (world.held = 0),
      letGo() {
        const held = world.held ?? 0;
        world.held = null;
        return { held, stillHeld: false };
      },
      held: () => world.held,
    },
    commands: { hold: () => undefined, letGo: () => ({ held: 0, pastLimit: 0 }), held: () => 0 },
    overlay: { setHidden: (hidden) => void (world.hidden = hidden) },
    music: {
      state: () => ({ nowPlaying: { status: world.music }, playingFrom: "queue", settings: { streamVolume: world.volume } }),
      setVolumeFraction: (_o, v) => void (world.volume = v),
      play: () => Promise.resolve(void (world.music = world.noSongs ? "stopped" : "playing")),
      pause: () => void (world.music = "paused"),
    },
    obs: {
      state: () => ({ status: world.obs, currentScene: { name: world.scene }, scenes: world.scenes.map((name) => ({ name })) }) as never,
      switchScene: ({ sceneName }: { sceneName?: string }) => {
        if (world.obs !== "connected") return Promise.reject(new ObsError("not-connected", "no"));
        world.scene = sceneName ?? "";
        return Promise.resolve();
      },
      setInputMuted: () => Promise.resolve(),
      isInputMuted: () => Promise.resolve(false),
      call: () => Promise.reject(new ObsError("not-found", "gone")),
    },
    chatModes: {
      settings: () => ({ modes: world.modes, reason: null }),
      subscribeSettings: () => () => undefined,
      async moderate(params) {
        await world.stall;
        if (params.action === "modes") world.modes = { ...MODES, ...world.modes, ...params.modes };
        return { ok: true, done: "Done" };
      },
    },
    shield: {
      state: () => world.shield,
      subscribe: () => () => undefined,
      async set(on) {
        await world.stall;
        world.shield = { ...world.shield, active: on, by: "Sam", byYou: true, at: time.clock.now().getTime() };
        return { ok: true, done: "Done" };
      },
    },
    timers: { setPaused: () => undefined },
    chat: { send: () => Promise.resolve({ ok: true, from: "broadcaster", messageIds: [], fellBack: false }) },
    twitchConnected: () => world.twitch,
    channel: () => (world.twitch ? world.channel : null),
    time: () => "21:10",
  };
  const settings = start.settings ?? memorySettings();
  const notes: string[] = [];
  const panic = createPanic({ settings, parts, clock: time.clock, schedule: time.schedule, logger: silentLogger, note: (n) => notes.push(n.text) });
  panic.start();
  const pass = (ms: number): Promise<void> => time.advance(ms);
  const steps = () => Object.fromEntries(panic.state().steps.map((s) => [s.id, s]));
  return { panic, world, time, notes, settings, pass, steps };
}

const withSteps = (off: string[] = []) =>
  panicSettingsSchema.parse({ ...PANIC_STARTING_SETTINGS, steps: PANIC_STARTING_SETTINGS.steps.map((s) => ({ ...s, on: !off.includes(s.id) })) });

describe("the panic button", () => {
  it("says there was nothing to play when the songs it paused have gone", async () => {
    const { panic, world, pass, steps } = setup();
    const before = withSteps();
    await panic.saveSettings({ ...before, steps: before.steps.map((s) => (s.kind === "music" ? { ...s, how: "pause" as const } : s)) });
    panic.press("dashboard");
    await pass(800);
    expect(world.music).toBe("paused");
    world.noSongs = true;
    panic.undo("dashboard");
    await pass(800);
    expect(steps().music).toMatchObject({ undo: "left", undone: "Music: there was nothing to play" });
  });

  /** Panic on, Undo pressed, and ShowSteward closed at once; then started again with OBS and Twitch not connected yet. */
  async function cutOff() {
    const first = setup();
    first.panic.press("dashboard");
    await first.pass(800);
    first.world.stall = new Promise(() => undefined);
    first.panic.undo("dashboard");
    first.panic.stop();
    await first.pass(6_000);
    const start = () => {
      const again = setup({ settings: first.settings, away: true });
      again.world.volume = 0;
      again.world.scene = "Be right back";
      again.world.modes = { ...MODES, followersMinutes: 0 };
      again.world.shield = { ...first.world.shield, active: true };
      return again;
    };
    return { settings: first.settings, start };
  }

  it("what could not be put back is kept over a restart until it is done, or closed by hand", async () => {
    const { settings, start } = await cutOff();
    const again = start();
    await again.pass(PANIC_RESUME_MS + 2_000);
    expect(again.panic.state().phase).toBe("undone");
    expect(panicCounts(again.panic.state())).toMatchObject({ notPutBack: 3 });
    again.panic.stop();

    const third = start();
    expect(third.panic.state()).toMatchObject({ phase: "undone", endedAt: expect.any(Number) as unknown });
    expect(third.world).toMatchObject({ hidden: false, held: null });
    third.world.obs = "connected";
    third.world.twitch = true;
    for (const id of ["scene", "followers-only", "shield-mode"]) third.panic.retry(id);
    await third.pass(11_000);
    expect(third.world.scene).toBe("Gameplay");
    expect(third.world.modes?.followersMinutes).toBeNull();
    expect(third.panic.state().phase).toBe("off");
    expect(settings.get(panicNowArea)).toEqual({ panic: null });
  });

  it("offers what puts each step right: Twitch's own chat until ShowSteward is back on Twitch, then trying again, and choosing what has gone", async () => {
    const { panic, world, pass, steps } = setup();
    const settings = withSteps();
    await panic.saveSettings({
      ...settings,
      steps: [
        ...settings.steps.map((s) => (s.kind === "scene" ? { ...s, scene: "Gone" } : s)),
        { id: "x-blur", kind: "filter", on: true, source: "Webcam", filter: "Blur" },
      ],
    });
    world.twitch = false;
    panic.press("tray");
    await pass(1_000);
    const fix = (id: string) => steps()[id]?.problem?.fix;
    expect([fix("scene"), fix("x-blur"), fix("followers-only"), fix("shield-mode")]).toEqual(["choose-scene", "choose-step", "open-chat", "open-chat"]);
    world.twitch = true;
    expect([fix("followers-only"), fix("shield-mode")]).toEqual(["try-again", "try-again"]);
  });

  it("pressed again after an Undo that couldn't put everything back: the next Undo puts it all back, to before the first", async () => {
    const { panic, world, pass, steps, settings, notes } = setup();
    panic.press("deck");
    await pass(800);
    world.twitch = false;
    world.obs = "connecting";
    panic.undo("deck");
    await pass(800);
    expect(panicCounts(panic.state())).toMatchObject({ notPutBack: 3 });

    world.twitch = true;
    world.obs = "connected";
    expect(panic.press("deck").phase).toBe("running");
    await pass(800);
    expect(panicCounts(panic.state())).toMatchObject({ total: 6, done: 6, failed: 0, changed: 6 });
    expect(steps().scene).toMatchObject({ detail: 'From "Gameplay"', putsBack: 'Back to "Gameplay"' });
    expect(steps()["followers-only"]).toMatchObject({ did: "Turned on followers-only chat", putsBack: "Turns it off" });
    panic.undo("deck");
    await pass(800);
    expect(panicCounts(panic.state())).toMatchObject({ putBack: 6, notPutBack: 0 });
    expect(world).toMatchObject({ scene: "Gameplay", hidden: false, volume: 0.45, held: null });
    expect(world.modes?.followersMinutes).toBeNull();
    expect(world.shield.active).toBe(false);
    expect(settings.get(panicNowArea)).toEqual({ panic: null });
    expect(notes.at(-1)).toBe("Panic button undone on a deck");
  });

  it("what is still to be put back outlives a second panic that Twitch doesn't answer either, and a restart", async () => {
    const first = setup();
    first.panic.press("deck");
    await first.pass(800);
    first.world.twitch = false;
    first.panic.undo("deck");
    await first.pass(800);
    first.panic.press("deck");
    await first.pass(800);
    expect(first.steps()["followers-only"]).toMatchObject({ status: "failed" });
    first.panic.undo("deck");
    await first.pass(800);
    expect(first.steps()["followers-only"]).toMatchObject({ undo: "failed" });
    expect(panicCounts(first.panic.state())).toMatchObject({ notPutBack: 2 });
    first.panic.press("deck");
    first.panic.stop();

    const again = setup({ settings: first.settings });
    again.world.modes = { ...MODES, followersMinutes: 0 };
    again.world.shield = first.world.shield;
    again.panic.undo("deck");
    await again.pass(800);
    expect(again.world.modes.followersMinutes).toBeNull();
    expect(again.world.shield.active).toBe(false);
    expect(panicCounts(again.panic.state())).toMatchObject({ notPutBack: 0 });
  });

  it("pressed again, it leaves what somebody changed since as they have it, and keeps a step that is no longer in the list", async () => {
    const { panic, world, pass, steps } = setup();
    panic.press("deck");
    await pass(800);
    world.twitch = false;
    world.obs = "connecting";
    panic.undo("deck");
    await pass(800);
    world.twitch = true;
    world.obs = "connected";
    // The streamer went on to another scene, a mod set ten minutes, and shield mode was taken off the list.
    world.scene = "Starting soon";
    world.modes = { ...MODES, followersMinutes: 10 };
    await panic.saveSettings(withSteps(["shield-mode"]));
    panic.press("deck");
    await pass(800);
    expect(steps()["followers-only"]).toMatchObject({ status: "same" });
    expect(panic.state().steps.map((s) => s.id)).toEqual(["stop-alerts", "hide-overlay", "music", "scene", "followers-only", "shield-mode"]);
    panic.undo("deck");
    await pass(800);
    expect(world.scene).toBe("Starting soon");
    expect(world.modes.followersMinutes).toBe(10);
    expect(world.shield.active).toBe(false);
  });

  it("pressed while an Undo waits for OBS and Twitch: it works at once, and its own Undo puts everything back", async () => {
    const { start } = await cutOff();
    const again = start();
    await again.pass(2_000);
    expect(again.panic.state().phase).toBe("undoing");
    expect(again.world).toMatchObject({ hidden: false, held: null });
    again.panic.press("tray");
    await again.pass(50);
    expect(again.panic.state().phase).toBe("running");
    await again.pass(150);
    expect(again.world).toMatchObject({ hidden: true, held: 0 });
    await again.pass(PANIC_RESUME_MS);
    // The old Undo has stopped waiting, and puts nothing back any more.
    again.world.obs = "connected";
    again.world.twitch = true;
    await again.pass(2_000);
    expect(again.world).toMatchObject({ scene: "Be right back", hidden: true });
    expect(again.world.shield.active).toBe(true);
    again.panic.undo("tray");
    await again.pass(1_000);
    expect(again.world).toMatchObject({ scene: "Gameplay", hidden: false, volume: 0.45 });
    expect(again.world.modes?.followersMinutes).toBeNull();
    expect(again.world.shield.active).toBe(false);
  });

  it("pressed in the middle of an Undo: what Twitch puts back after the press is turned on again, and held alerts stay held", async () => {
    const { panic, world, pass } = setup();
    panic.press("dashboard");
    await pass(800);
    world.held = 2;
    let answer = (): void => undefined;
    world.stall = new Promise((resolve) => (answer = resolve));
    panic.undo("dashboard");
    await pass(150);
    // Shield mode and followers-only chat are on their way off; the alerts' turn hasn't come.
    panic.press("hotkey");
    await pass(50);
    expect(world.held).toBe(2);
    answer();
    world.stall = null;
    await pass(1_000);
    expect(panic.state().phase).toBe("on");
    expect(world.modes?.followersMinutes).toBe(0);
    expect(world.shield.active).toBe(true);
    expect(world.hidden).toBe(true);
    panic.undo("dashboard");
    await pass(1_000);
    expect(world.modes?.followersMinutes).toBeNull();
    expect(world.shield.active).toBe(false);
    expect(world).toMatchObject({ scene: "Gameplay", volume: 0.45, hidden: false });
  });

  it("the hotkey works while an Undo is on its way too", async () => {
    const { panic, pass } = setup();
    panic.press("dashboard");
    await pass(800);
    panic.undo("dashboard");
    expect(panic.pressHotkey()).toMatchObject({ phase: "undoing", pressAgainUntil: expect.any(Number) as unknown });
    expect(panic.pressHotkey().phase).toBe("running");
  });

  it("puts Twitch's steps back only on the channel they were done on, and says which that is", async () => {
    const { panic, world, pass, steps } = setup();
    panic.press("dashboard");
    await pass(800);
    const own = [world.modes, world.shield] as const;
    world.channel = { id: "2002", name: "OtherChannel" };
    world.modes = { ...MODES, followersMinutes: 0 };
    panic.undo("dashboard");
    await pass(800);
    expect(world.modes).toEqual({ ...MODES, followersMinutes: 0 });
    expect(world.shield.active).toBe(true);
    expect(steps()["followers-only"]).toMatchObject({
      undo: "failed",
      problem: { reason: "The panic button changed this on another channel. Sign in as Bonesy to put it back.", fix: "try-again" },
    });
    world.channel = { id: "1001", name: "Bonesy" };
    [world.modes, world.shield] = own;
    panic.retry("followers-only");
    panic.retry("shield-mode");
    await pass(100);
    expect(world.modes?.followersMinutes).toBeNull();
    expect(world.shield.active).toBe(false);
  });

  it("a panic kept before channels were still loads, and Undo works", async () => {
    const first = setup();
    first.panic.press("dashboard");
    await first.pass(800);
    first.panic.stop();
    const kept = structuredClone(first.settings.get(panicNowArea)) as { panic: { endedAt?: unknown; steps: { found: Record<string, unknown> | null }[] } };
    delete kept.panic.endedAt;
    for (const { found } of kept.panic.steps) {
      delete found?.channel;
      delete found?.channelName;
    }
    await first.settings.set(panicNowArea, kept as never);
    const again = setup({ settings: first.settings });
    again.world.modes = { ...MODES, followersMinutes: 0 };
    again.panic.undo("dashboard");
    await again.pass(800);
    expect(again.world.modes.followersMinutes).toBeNull();
  });
});
