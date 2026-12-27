/**
 * The panic button with a stream made of plain values: what each step changes, what it leaves
 * alone, what Undo puts back, and what happens when Twitch or OBS doesn't answer, a step lands late,
 * or ShowSteward closes in between.
 */
import { panicCounts, PANIC_STARTING_SETTINGS, panicSettingsSchema, type ChatModes, type PanicStep, type ShieldModeState } from "@showsteward/protocol";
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

function setup(start: { settings?: ReturnType<typeof memorySettings>; modes?: Partial<ChatModes>; shield?: boolean; away?: boolean } = {}) {
  const time = createFakeTime();
  const world = {
    playing: 1,
    waiting: 2,
    held: null as number | null,
    dropped: 0,
    hidden: false,
    volume: 0.45,
    music: "playing",
    obs: start.away ? "connecting" : "connected",
    scene: "Gameplay",
    scenes: ["Gameplay", "Be right back", "Starting soon"],
    muted: false,
    twitch: !start.away,
    channel: { id: "1001", name: "Bonesy" },
    modes: { ...MODES, ...start.modes } as ChatModes | null,
    allowed: true,
    /** Twitch answers nothing until this is called. */
    stall: null as null | Promise<void>,
    shield: { active: start.shield ?? false, by: null, byYou: false, at: start.shield ? 1 : null, changing: null, failure: null } as ShieldModeState,
    timersPaused: false,
    sent: [] as string[],
    /** Chat commands held; null when they run as they come. */
    commands: null as number | null,
  };
  const changed: string[] = [];
  const refused = { ok: false as const, reason: "ShowSteward isn't allowed.", feature: "moderation" as never };
  const parts: PanicDeps["parts"] = {
    alerts: {
      stop() {
        const result = { cancelled: world.playing, dropped: world.waiting };
        world.playing = world.waiting = 0;
        world.held = 0;
        return result;
      },
      hold: () => void (world.held = 0),
      letGo(drop) {
        const held = world.held ?? 0;
        if (drop) world.dropped += held;
        world.held = null;
        return { held, stillHeld: false };
      },
      held: () => world.held,
    },
    commands: {
      hold: () => void (world.commands ??= 0),
      letGo(drop) {
        const held = world.commands ?? 0;
        world.commands = null;
        if (held > 0) changed.push(`${held} commands ${drop ? "dropped" : "run"}, scene ${world.scene}`);
        return { held, pastLimit: 0 };
      },
      held: () => world.commands ?? 0,
    },
    overlay: { setHidden: (hidden) => void (world.hidden = hidden) },
    music: {
      state: () => ({ nowPlaying: { status: world.music }, settings: { streamVolume: world.volume } }),
      setVolumeFraction: (_o, v) => void (world.volume = v),
      play: () => Promise.resolve(void (world.music = "playing")),
      pause: () => void (world.music = "paused"),
    },
    obs: {
      state: () => ({ status: world.obs, currentScene: { name: world.scene }, scenes: world.scenes.map((name) => ({ name })) }) as never,
      switchScene: ({ sceneName }: { sceneName?: string }) => {
        if (world.obs !== "connected") return Promise.reject(new ObsError("not-connected", "no"));
        changed.push(`scene ${sceneName}`);
        world.scene = sceneName ?? "";
        return Promise.resolve();
      },
      setInputMuted: (_t, muted) => Promise.resolve(void (world.muted = muted)),
      isInputMuted: () => Promise.resolve(world.muted),
      call: () => Promise.reject(new ObsError("not-found", "gone")),
    },
    chatModes: {
      settings: () => ({ modes: world.modes, reason: null }),
      subscribeSettings: () => () => undefined,
      async moderate(params) {
        await world.stall;
        if (!world.allowed) return refused;
        if (params.action === "modes") {
          changed.push(`modes ${JSON.stringify(params.modes)}`);
          world.modes = { ...MODES, ...world.modes, ...params.modes };
        }
        return { ok: true, done: "Done" };
      },
    },
    shield: {
      state: () => world.shield,
      subscribe: () => () => undefined,
      async set(on) {
        await world.stall;
        changed.push(`shield ${on}`);
        world.shield = { ...world.shield, active: on, by: "Sam", byYou: true, at: time.clock.now().getTime() };
        return { ok: true, done: "Done" };
      },
    },
    timers: { setPaused: (paused) => void (world.timersPaused = paused) },
    chat: { send: ({ text }) => Promise.resolve(void world.sent.push(text)).then(() => ({ ok: true, from: "broadcaster", messageIds: [], fellBack: false })) },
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
  return { panic, world, time, notes, changed, settings, pass, steps };
}

const withSteps = (over: Partial<typeof PANIC_STARTING_SETTINGS> & { add?: PanicStep[]; off?: string[] }) => {
  const { add = [], off = [], ...rest } = over;
  return panicSettingsSchema.parse({
    ...PANIC_STARTING_SETTINGS,
    ...rest,
    steps: [...PANIC_STARTING_SETTINGS.steps.map((s) => ({ ...s, on: !off.includes(s.id) })), ...add],
  });
};

describe("the panic button", () => {
  it("runs the six steps from the top, says what each did, and Undo puts back only what it changed", async () => {
    const { panic, world, notes, pass, steps } = setup({ modes: { followersMinutes: 10 } });
    expect(panic.state()).toMatchObject({ phase: "off", steps: [], held: null });
    expect(panic.press("dashboard").phase).toBe("running");
    // The first has started at once; the rest follow a moment apart.
    expect(panic.state().steps.map((s) => s.status)).toEqual(["running", "waiting", "waiting", "waiting", "waiting", "waiting"]);
    await pass(800);
    const on = panic.state();
    expect(on).toMatchObject({ phase: "on", scene: "Be right back", held: 0, from: "dashboard" });
    expect(panicCounts(on)).toMatchObject({ total: 6, done: 6, failed: 0, changed: 5 });
    expect(on.steps.map((s) => [s.did, s.putsBack, s.canPutBack])).toEqual([
      ["Stopped 1 alert and dropped 2 waiting", "Alerts on", true],
      ["Hid the overlay", "Shows it again", true],
      ["Muted the music", "Back to 45", true],
      ['Switched to "Be right back"', 'Back to "Gameplay"', true],
      ["Followers-only chat was already on", "Leaves it on", false],
      ["Turned on shield mode", "Turns it off", true],
    ]);
    expect(steps().music?.detail).toBe("Was at 45 on stream");
    expect(world).toMatchObject({ hidden: true, volume: 0, scene: "Be right back" });
    expect(notes).toEqual(["Panic button pressed on the dashboard: 6 steps done"]);

    // Pressing again changes nothing: neither a second panic nor an Undo.
    expect(panic.press("deck").since).toBe(on.since);
    world.held = 3;
    panic.refresh();
    expect(panic.state()).toMatchObject({ held: 3 });
    expect(steps()["stop-alerts"]).toMatchObject({ detail: "3 new alerts held since", putsBack: "Alerts on; the 3 held ones wait for you" });

    // A mod has turned shield mode off meanwhile, so Undo leaves it.
    world.shield = { ...world.shield, active: false, by: "PixelWarden", byYou: false };
    panic.undo("dashboard");
    await pass(800);
    const over = panic.state();
    expect(over).toMatchObject({ phase: "undone", held: null, scene: null });
    expect(over.steps.map((s) => [s.undo, s.undone])).toEqual([
      ["done", "Alerts on; 3 held for you below"],
      ["done", "Overlay showing"],
      ["done", "Music back to 45"],
      ["done", 'Back on "Gameplay"'],
      ["none", null],
      ["left", "Shield mode: left off, as PixelWarden turned it off at 21:10"],
    ]);
    expect(world).toMatchObject({ hidden: false, volume: 0.45, scene: "Gameplay", dropped: 0 });
    expect(world.modes?.followersMinutes).toBe(10);
    await pass(10_000);
    expect(panic.state().phase).toBe("off");
  });

  it("holds chat commands until everything is back, then lets them run or drops them, and says so (decision record 69)", async () => {
    const { panic, world, notes, changed, pass } = setup();
    // Also with "Stop alerts and effects" switched off.
    await panic.saveSettings(withSteps({ off: ["stop-alerts"] }));
    for (const drop of [false, true]) {
      panic.press("dashboard");
      expect(world.commands).toBe(0);
      world.commands = 2;
      await pass(800);
      panic.refresh();
      expect(panic.state()).toMatchObject({ held: null, heldCommands: 2 });
      panic.setDropHeld(drop);
      panic.undo("dashboard");
      expect(world.commands).toBe(2);
      await pass(800);
      expect(panic.state()).toMatchObject({ phase: "undone", heldCommands: 0 });
      expect(changed.at(-1)).toBe(`2 commands ${drop ? "dropped" : "run"}, scene Gameplay`);
      expect(notes.at(-1)).toBe(`Panic button undone on the dashboard. 2 chat commands held meanwhile ${drop ? "were dropped" : "run now"}`);
    }
  });

  it("drops everything held at Undo when that is ticked, and starts ticked when S-33 says so", async () => {
    const { panic, world, pass, steps } = setup();
    await panic.saveSettings(withSteps({ dropHeld: true }));
    panic.press("studio");
    await pass(800);
    expect(panic.state().dropHeld).toBe(true);
    expect(panic.setDropHeld(false).dropHeld).toBe(false);
    panic.setDropHeld(true);
    world.held = 4;
    expect(world.dropped).toBe(0);
    panic.undo("studio");
    await pass(800);
    expect(world.dropped).toBe(4);
    expect(steps()["stop-alerts"]?.undone).toBe("Alerts on; 4 held ones dropped");
  });

  it("a step that can't be done stops nothing, says why and can be tried again", async () => {
    const { panic, world, notes, pass, steps } = setup();
    world.obs = "connecting";
    world.twitch = false;
    panic.press("tray");
    await pass(800);
    expect(panicCounts(panic.state())).toMatchObject({ done: 3, failed: 3 });
    expect(notes[0]).toBe(
      'Panic button pressed in the tray menu: 3 of 6 steps done. Not done: Switch to "Be right back", Followers-only chat, Turn on shield mode',
    );
    expect(steps().scene?.problem).toEqual({ reason: "ShowSteward can't reach OBS. Switch the scene in OBS yourself.", fix: "try-again", feature: null });
    // Both for the same reason, in the same words, so they are listed together.
    expect(steps()["shield-mode"]?.problem).toEqual(steps()["followers-only"]?.problem);
    expect(steps()["shield-mode"]?.problem?.fix).toBe("open-chat");

    world.twitch = true;
    world.obs = "connected";
    expect(steps()["shield-mode"]?.problem?.fix).toBe("try-again");
    world.allowed = false;
    for (const id of ["scene", "followers-only", "shield-mode"]) panic.retry(id);
    await pass(100);
    expect(panicCounts(panic.state())).toMatchObject({ done: 5, failed: 1 });
    expect(steps()["followers-only"]?.problem).toMatchObject({ fix: "allow", feature: "moderation" });
    expect(panic.state().phase).toBe("on");

    // A scene that has gone, and Undo without OBS: the one step waits, panic is over.
    world.obs = "connecting";
    panic.undo("tray");
    await pass(800);
    expect(panic.state().phase).toBe("undone");
    expect(panicCounts(panic.state())).toMatchObject({ putBack: 4, notPutBack: 1 });
    expect(steps().scene).toMatchObject({ undo: "failed", problem: { fix: "try-again" } });
    expect(steps().scene?.problem?.reason).toBe(
      `ShowSteward can't reach OBS, so you are still on "Be right back". Switch in OBS, or try again when it's back.`,
    );
    await pass(20_000);
    expect(panic.state().phase).toBe("undone");
    world.obs = "connected";
    panic.retry("scene");
    await pass(100);
    expect(world.scene).toBe("Gameplay");
    await pass(10_000);
    expect(panic.state().phase).toBe("off");
  });

  it("takes up another scene chosen while panic is on, and switches to it only when asked to try again", async () => {
    const { panic, world, pass, steps } = setup();
    const choose = (scene: string) =>
      panic.saveSettings({ ...panic.state().settings, steps: panic.state().settings.steps.map((s) => (s.kind === "scene" ? { ...s, scene } : s)) });
    await choose("Gone");
    panic.press("dashboard");
    await pass(1_000);
    expect(steps().scene).toMatchObject({ status: "failed", problem: { fix: "choose-scene" } });
    await choose("Starting soon");
    expect(steps().scene).toMatchObject({ status: "failed", title: 'Switch to "Starting soon"', problem: { fix: "try-again" } });
    expect(world.scene).toBe("Gameplay");
    panic.retry("scene");
    await pass(1_000);
    expect(steps().scene?.status).toBe("done");
    expect(world.scene).toBe("Starting soon");
    // One that was done is left alone, and Undo goes back from the scene it switched to.
    await choose("Be right back");
    expect(steps().scene?.status).toBe("done");
    panic.undo("dashboard");
    await pass(1_000);
    expect(world.scene).toBe("Gameplay");
  });

  it("gives a step five seconds; one that lands later turns to done, or is put back if Undo was first", async () => {
    const late = setup();
    let answer = (): void => undefined;
    late.world.stall = new Promise((resolve) => (answer = resolve));
    late.panic.press("dashboard");
    await late.pass(5_700);
    expect(late.steps()["shield-mode"]).toMatchObject({ status: "failed", problem: { reason: "Twitch didn't answer within 5 seconds." } });
    answer();
    await late.pass(50);
    expect(panicCounts(late.panic.state())).toMatchObject({ done: 6, failed: 0 });

    const undone = setup();
    undone.world.stall = new Promise((resolve) => (answer = resolve));
    undone.panic.press("dashboard");
    await undone.pass(5_700);
    undone.panic.undo("dashboard");
    await undone.pass(20_000);
    expect(undone.panic.state().phase).toBe("off");
    answer();
    undone.world.stall = null;
    await undone.pass(100);
    expect(undone.world.shield.active).toBe(false);
    expect(undone.world.modes?.followersMinutes).toBeNull();
  });

  it("Undo pressed while the steps run stops the ones not begun", async () => {
    const { panic, world, pass, changed } = setup();
    panic.press("dashboard");
    await pass(50);
    panic.undo("dashboard");
    await pass(1_000);
    expect(panic.state()).toMatchObject({ phase: "undone" });
    expect(changed).toEqual([]);
    expect(world).toMatchObject({ held: null, hidden: false, volume: 0.45 });
  });

  it("puts back one step at a time, and is over when nothing is left", async () => {
    const { panic, world, pass } = setup();
    panic.press("dashboard");
    await pass(800);
    panic.putBack("hide-overlay");
    await pass(50);
    expect(world.hidden).toBe(false);
    expect(panic.state()).toMatchObject({ phase: "on" });
    expect(panic.state().steps.find((s) => s.id === "hide-overlay")).toMatchObject({ undo: "done", canPutBack: false });
    for (const s of panic.state().steps) panic.putBack(s.id);
    await pass(100);
    expect(panic.state().phase).toBe("undone");
    expect(panic.close().phase).toBe("off");
  });

  it("is still on after a restart, holds and hides again, and Undo still knows how things were", async () => {
    const first = setup();
    first.panic.press("dashboard");
    await first.pass(800);
    first.panic.stop();

    const again = setup({ settings: first.settings });
    again.world.volume = 0;
    again.world.scene = "Be right back";
    again.world.modes = { ...MODES, followersMinutes: 0 };
    again.world.shield = first.world.shield;
    expect(again.panic.state()).toMatchObject({ phase: "on", since: first.panic.state().since, held: 0 });
    expect(again.world.hidden).toBe(true);
    again.panic.undo("hotkey");
    await again.pass(800);
    expect(again.world).toMatchObject({ hidden: false, volume: 0.45, scene: "Gameplay", held: null });
    expect(again.world.modes?.followersMinutes).toBeNull();
    expect(again.world.shield.active).toBe(false);
    again.panic.stop();
    expect(setup({ settings: first.settings }).panic.state().phase).toBe("off");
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

  it("an Undo cut off by closing goes on at the next start, each step once OBS or Twitch is there", async () => {
    const { settings, start } = await cutOff();
    const again = start();
    await again.pass(5_000);
    expect(again.panic.state().phase).toBe("undoing");
    expect(again.world).toMatchObject({ hidden: false, volume: 0.45, scene: "Be right back" });
    again.world.obs = "connected";
    await again.pass(1_000);
    expect(again.world.scene).toBe("Gameplay");
    again.world.twitch = true;
    await again.pass(1_000);
    expect(again.world.modes?.followersMinutes).toBeNull();
    expect(again.world.shield.active).toBe(false);
    expect(panicCounts(again.panic.state())).toMatchObject({ notPutBack: 0 });
    expect(settings.get(panicNowArea)).toEqual({ panic: null });
  });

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
    await panic.saveSettings(withSteps({ off: ["shield-mode"] }));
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

  it("a hotkey is pressed twice within two seconds, or once when S-33 says so", async () => {
    const { panic, time, pass } = setup();
    expect(panic.pressHotkey()).toMatchObject({ phase: "off", pressAgainUntil: time.clock.now().getTime() + 2_000 });
    await pass(2_100);
    expect(panic.state().pressAgainUntil).toBeNull();
    panic.pressHotkey();
    await pass(500);
    expect(panic.pressHotkey()).toMatchObject({ phase: "running", pressAgainUntil: null, from: "hotkey" });
    // A third press in a hurry doesn't undo it.
    await pass(800);
    expect(panic.pressHotkey().phase).toBe("on");

    const once = setup();
    await once.panic.saveSettings(withSteps({ hotkey: "once" }));
    expect(once.panic.pressHotkey().phase).toBe("running");
  });

  it("runs the steps the streamer added, leaves out the ones switched off, and waits only a moment to know the chat modes", async () => {
    const { panic, world, pass, steps } = setup();
    world.modes = null;
    await panic.saveSettings(
      withSteps({
        off: ["stop-alerts", "hide-overlay", "music", "scene", "shield-mode"],
        add: [
          { id: "x-mic", kind: "mute-source", on: true, source: "Mic" },
          { id: "x-blur", kind: "filter", on: true, source: "Webcam", filter: "Blur" },
          { id: "x-timers", kind: "pause-timers", on: true },
          { id: "x-say", kind: "chat-message", on: true, text: "Back in a moment." },
        ],
      }),
    );
    panic.press("dashboard");
    await pass(2_500);
    expect(panic.state()).toMatchObject({ phase: "on", held: null });
    expect(steps()["followers-only"]).toMatchObject({ status: "done", putsBack: "Leaves it on: it isn't known whether it was on before" });
    expect(steps()["x-blur"]?.problem).toMatchObject({ fix: "choose-step" });
    expect(world).toMatchObject({ muted: true, timersPaused: true, sent: ["Back in a moment."] });
    expect(steps()["x-say"]?.canPutBack).toBe(false);
    panic.undo("dashboard");
    await pass(1_000);
    expect(world).toMatchObject({ muted: false, timersPaused: false });
    expect(steps()["followers-only"]?.undo).toBe("left");
    expect(steps()["x-say"]?.undo).toBe("none");
  });
});
