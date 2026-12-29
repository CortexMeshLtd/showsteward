/**
 * For this folder's unit tests: the running order with the real rule engine, settings and OBS module, on
 * fake time and with the fake OBS. Chat and Twitch are recorders that can fail, give no answer, or take long.
 */
import type { PanicState, PreshowCheck, Show, ShowPart, ShowThing } from "@showsteward/protocol";
import { expect } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea, type RunReport } from "../engine/index.js";
import { registerObsActions, setStreaming, startObsEvents } from "../obs-actions/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime, makeScene, type FakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { registerShowActions } from "./actions.js";
import { createShows, showNowArea, showsArea } from "./index.js";

export const MIN = 60_000;

export const act = (action: string, params: Record<string, unknown> = {}): ShowThing["action"] => ({ type: "action", action, params });
export const scene = (name: string) => act("obs.switch-scene", { scene: name });
export const say = (text: string) => act("chat.send", { text });
export const thing = (n: number, action: ShowThing["action"]): ShowThing => ({ id: `th-00000${n}`, action });
export const part = (n: number, name: string, things: ShowThing[], more: Partial<ShowPart> = {}): ShowPart => ({
  id: `pt-00000${n}`,
  name,
  things,
  minutes: null,
  movesOn: false,
  ...more,
});
export const P = { soon: "pt-000001", chat: "pt-000002", game: "pt-000003", end: "pt-000004" };

export const FRIDAY: Show = {
  id: "sh-000001",
  name: "Friday",
  goLive: false,
  endStream: false,
  parts: [
    part(1, "Starting soon", [thing(1, scene("Starting Soon")), thing(2, say("We start soon"))]),
    part(2, "Chat", [thing(3, scene("Live Scene")), thing(4, say("Hello"))], { minutes: 10 }),
    part(3, "Gameplay", [thing(5, scene("Gameplay")), thing(6, act("twitch.marker"))]),
    part(4, "Ending", [thing(7, scene("BRB"))]),
  ],
};

export interface World {
  /** From a ShowSteward that closed: the same PC, disk and OBS. */
  time?: FakeTime;
  fs?: ReturnType<typeof createMemoryFileSystem>;
  fake?: ReturnType<typeof createFakeObs>;
  /** Null: no shows yet. */
  show?: Show | null;
  ready?: boolean;
  windowOpen?: boolean;
  testMode?: boolean;
  /** A rehearsal runs (D-47): what the shows started now tell rules is pretend. */
  rehearsing?: boolean;
  /** What windows ask before it has started. */
  before?: (shows: ReturnType<typeof createShows>) => void;
}

export async function setup(world: World = {}) {
  const time = world.time ?? createFakeTime();
  const fs = world.fs ?? createMemoryFileSystem();
  const fake = world.fake ?? createFakeObs();
  if (!world.fake) fake.scenes.push(makeScene("Gameplay"));
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [rulesArea, obsArea, showsArea, showNowArea],
    fs,
    schedule: time.schedule,
  });
  await settings.open();
  if (!world.fs && world.show !== null) await settings.set(showsArea, { shows: [world.show ?? FRIDAY], picked: (world.show ?? FRIDAY).id });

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
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const store = createRuleStore({ settings, clock: time.clock, logger: silentLogger });
  const registry = createActionRegistry();
  registerObsActions(registry, obs);
  startObsEvents({ obs, bus, logger: silentLogger });

  /** What chat and Twitch were asked, in order. */
  const did: string[] = [];
  /** What one of them does instead of working: fail with this, go on until it is stopped, or take this long whatever it is told. */
  const trouble = new Map<string, Error | "wait" | number>();
  for (const name of ["chat.send", "twitch.marker", "twitch.set-title", "twitch.set-category", "sound.play"])
    registry.register<Record<string, unknown>>({
      name,
      label: `Label of ${name}`,
      outsideEffects: true,
      parse: (p) => p,
      async run(p, ctx) {
        // The text as the run fills it in ({show}, {part}).
        const word = `${name}${typeof p.text === "string" ? `:${ctx.render(p.text)}` : ""}`;
        did.push(word);
        const how = trouble.get(word);
        if (how === "wait") await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve()));
        else if (typeof how === "number") {
          await new Promise<void>((resolve) => void time.schedule(resolve, how));
          did.push(`${word} landed`);
        } else if (how) throw how;
      },
    });

  const engine = createEngine({ bus, rules: store, actions: registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 });
  const notes: string[] = [];
  const windows = { opened: 0 };
  const panic = { phase: "off" as PanicState["phase"], listeners: new Set<() => void>() };
  const check = { ready: world.ready ?? true, runs: 0, hangs: false, startedAnyway: [] as string[] };
  let ids = 0;
  const shows = createShows({
    settings,
    engine,
    registry,
    rule: (id) => store.get(id) ?? undefined,
    playlist: () => undefined,
    obs,
    setStreaming: (on) => setStreaming(obs, on, time.schedule),
    panic: {
      state: () => ({ phase: panic.phase }),
      subscribe: (listener) => {
        panic.listeners.add(listener);
        return () => void panic.listeners.delete(listener);
      },
    },
    check: (show) => {
      check.runs++;
      if (check.hangs) return new Promise(() => undefined);
      const line = { id: "obs", level: check.ready ? "ok" : "bad" };
      return Promise.resolve({ phase: "done", at: 0, show: show.id, lines: [line] } as unknown as PreshowCheck);
    },
    startedAnyway: (showId) => void check.startedAnyway.push(showId),
    testMode: () => world.testMode === true,
    viewers: () => 128,
    windowOpen: () => world.windowOpen !== false,
    openWindow: () => void windows.opened++,
    note: (text) => void notes.push(text),
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    newId: () => `${String(++ids).padStart(8, "0")}-0000-4000-8000-000000000000`,
    bus,
    rehearsing: () => world.rehearsing === true,
  });
  /** What the running order told rules (decision record 55), with the marks it went round with. */
  const told: { type: string; payload: Record<string, unknown>; rehearsal: boolean; chain: readonly string[] }[] = [];
  bus.subscribe(
    (event, meta) =>
      void told.push({ type: event.type, payload: event.payload as Record<string, unknown>, rehearsal: meta.rehearsal === true, chain: meta.chain ?? [] }),
    { types: ["show.started", "show.part_started", "show.ended"] },
  );
  registerShowActions(registry, shows);
  bus.subscribe((event) => shows.stream.obsChanged(event.type === "obs.stream.started"), { types: ["obs.stream.started", "obs.stream.stopped"] });
  engine.start();
  await obs.start();
  await time.settle();
  world.before?.(shows);
  shows.start();

  const now = () => shows.state();
  const running = () => now().running;
  const sceneNow = () => fake.scenes.find((s) => s.uuid === fake.programSceneUuid)?.name;
  const started = async (): Promise<void> => {
    expect(shows.startShow("dashboard")).toMatchObject({ ok: true });
    await time.settle();
    expect(running()).not.toBeNull();
  };
  /** As the panic button does: what runs is cancelled when it goes on. */
  const setPanic = async (on: boolean): Promise<void> => {
    panic.phase = on ? "on" : "undone";
    if (on) engine.cancelAll();
    for (const listener of panic.listeners) listener();
    await time.settle();
  };
  /** ShowSteward closes, and opens again this much later. */
  const reopen = async (awayMs: number) => {
    shows.stop();
    engine.stop();
    await time.settle();
    await settings.flush();
    obs.stop();
    await time.advance(awayMs);
    return setup({ time, fs, fake });
  };
  /** Runs a rule as its Run now does, and gives its report. */
  const runRule = async (id: string, test = false): Promise<RunReport | null> => {
    const event = { id: "ev", type: "manual.fired", timestamp: 0, source: "manual" as const, payload: { ruleId: id, from: "dashboard" } };
    const started = engine.runRule(id, event, { test });
    return started.fired ? engine.whenDone(started.runId) : null;
  };
  const ask = async (answer: "yes" | "show-only" | "no") => {
    const result = shows.answer(now().asking!.id, answer);
    await time.settle();
    return result;
  };
  return {
    time,
    fs,
    fake,
    store,
    settings,
    engine,
    bus,
    told,
    shows,
    did,
    trouble,
    notes,
    check,
    windows,
    now,
    running,
    sceneNow,
    started,
    setPanic,
    reopen,
    runRule,
    ask,
  };
}
