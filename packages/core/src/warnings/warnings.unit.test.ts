/**
 * The private warnings (D-45, S-42) with a stream made of plain values: when each is said, how often, what keeps
 * it quiet, and the buttons on its banner.
 */
import { WARNINGS_STARTING_SETTINGS, type ObsWarning, type WarningsSettings, type WarningVoice } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import type { AreaRef, Settings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { warningsArea } from "./area.js";
import { createWarnings, type WarningsDeps } from "./warnings.js";

const MINUTE = 60_000;

function memorySettings(): WarningsDeps["settings"] {
  const values = new Map<string, unknown>();
  const listeners = new Map<string, Set<(v: unknown) => void>>();
  const name = (area: AreaRef<unknown>): string => (typeof area === "string" ? area : area.name);
  return {
    get: ((area: AreaRef<unknown>) => values.get(name(area)) ?? structuredClone((area as { defaults: unknown }).defaults)) as Settings["get"],
    set: (area: AreaRef<unknown>, value: unknown) => {
      values.set(name(area), (area as { parse(v: unknown): unknown }).parse(JSON.parse(JSON.stringify(value))));
      for (const listener of listeners.get(name(area)) ?? []) listener(value);
      return Promise.resolve();
    },
    subscribe: ((area: AreaRef<unknown>, listener: (v: unknown) => void) => {
      const set = listeners.get(name(area)) ?? new Set();
      listeners.set(name(area), set.add(listener));
      return () => void set.delete(listener);
    }) as Settings["subscribe"],
    status: (area: AreaRef<unknown>) => ({ state: values.has(name(area)) ? ("loaded" as const) : ("defaults" as const) }),
  };
}

function setup(start: { live?: boolean; settings?: Partial<WarningsSettings> } = {}) {
  const time = createFakeTime();
  const settings = memorySettings();
  void settings.set(warningsArea, { ...WARNINGS_STARTING_SETTINGS, voice: true, ...start.settings });
  const world = {
    live: start.live ?? true,
    startedAt: time.clock.now().getTime(),
    scene: "Gameplay",
    scenes: ["Gameplay", "Be right back", "Chat"],
    obsWarnings: [] as ObsWarning[],
    mixerStopped: false,
    rehearsal: false,
    hearing: null as ((reading: { peakIn: number }) => void) | null,
  };
  const listeners = { obs: new Set<() => void>(), stream: new Set<() => void>() };
  const rehearsalListeners = new Set<(active: boolean) => void>();
  const tell = (set: Set<() => void>): void => set.forEach((l) => l());
  const messages: string[] = [];
  const voices: WarningVoice[] = [];
  let ids = 0;
  const obs = {
    state: () => ({
      status: "connected",
      scenes: world.scenes.map((name) => ({ name, uuid: name })),
      currentScene: { name: world.scene, uuid: world.scene },
      readings: { streaming: world.live, streamDurationMs: time.clock.now().getTime() - world.startedAt },
      warnings: world.obsWarnings,
      mics: [],
    }),
    subscribe: (l: () => void) => {
      listeners.obs.add(l);
      return () => void listeners.obs.delete(l);
    },
    switchScene: () => Promise.resolve(),
  } as unknown as WarningsDeps["obs"];
  const warnings = createWarnings({
    settings,
    obs,
    microphone: {
      name: () => "Mic/Aux",
      listen: (fn) => {
        world.hearing = fn;
        return () => void (world.hearing = null);
      },
    },
    stream: {
      state: () => (world.live ? { state: "live", startedAt: world.startedAt } : { state: "offline" }) as never,
      subscribe: (l) => {
        listeners.stream.add(l);
        return () => void listeners.stream.delete(l);
      },
    },
    adBreak: { playing: () => null, onChange: () => () => undefined },
    mixer: {
      stopped: () => world.mixerStopped,
      subscribe: (l) => {
        listeners.obs.add(l);
        return () => void listeners.obs.delete(l);
      },
    },
    panic: { on: () => false, subscribe: () => () => undefined },
    rehearsal: {
      notSent: () => undefined,
      active: () => world.rehearsal,
      subscribe: (l) => {
        rehearsalListeners.add(l);
        return () => void rehearsalListeners.delete(l);
      },
    },
    show: { part: () => null, subscribe: () => () => undefined },
    say: (text) => Promise.resolve({ ok: true, asset: `said-${text.length}` }),
    voiceName: () => "Stuart Bell",
    listenDevice: () => "Headphones",
    voiceWindow: () => "dashboard",
    message: (title) => void messages.push(title),
    onVoice: (voice) => void voices.push(voice),
    onChange: () => undefined,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
    newId: () => `v${++ids}`,
  });
  /** Time goes by with the microphone hearing `peak` all along (OBS sends a level about 20 times a second). */
  const hear = async (ms: number, peak: number): Promise<void> => {
    for (let gone = 0; gone < ms; gone += 500) {
      await time.advance(500);
      world.hearing?.({ peakIn: peak });
    }
  };
  const codes = (): string[] => warnings.state().items.map((i) => i.code);
  return {
    time,
    world,
    warnings,
    messages,
    voices,
    hear,
    codes,
    obsChanged: () => tell(listeners.obs),
    rehearse: (on: boolean) => {
      world.rehearsal = on;
      rehearsalListeners.forEach((l) => l(on));
    },
  };
}

describe("a silent microphone (D-45)", () => {
  it("is said once by the voice, on the Listen sound device", async () => {
    const t = setup();
    t.warnings.start();
    await t.hear(5 * MINUTE, 0);
    expect(t.voices).toEqual([expect.objectContaining({ id: "v1", window: "dashboard", device: "Headphones" })]);
  });
});

describe("the mixer that stopped (decision 81)", () => {
  it("stays up until it is back, live or not, and is told once while live", async () => {
    const t = setup({ live: false });
    t.warnings.start();
    t.world.mixerStopped = true;
    t.obsChanged();
    expect(t.codes()).toEqual(["mixer-stopped"]);
    expect(t.messages).toEqual([]);
    t.world.mixerStopped = false;
    t.obsChanged();
    expect(t.codes()).toEqual([]);

    const live = setup({ settings: { micSilent: { on: false, minutes: 2 } } });
    live.warnings.start();
    await live.time.advance(3 * MINUTE);
    live.world.mixerStopped = true;
    live.obsChanged();
    live.obsChanged();
    expect(live.messages).toEqual(["The mixer stopped"]);
    expect(live.warnings.remote().first).toEqual({ code: "mixer-stopped", short: "Mixer stopped", icon: "alert" });
  });
});

describe("the Warnings page's own buttons (S-42)", () => {
  it("send a sample message, and make its voice for Hear it", async () => {
    const t = setup();
    expect(t.warnings.showOne()).toEqual({ ok: true, asset: null, device: null });
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
    expect(await t.warnings.hear()).toEqual({ ok: true, asset: "said-26", device: "Headphones" });
  });
});

describe("the fourth review's faults (WARN4)", () => {
  it("WARN4-4: a problem still there from the last stream is said again in the next one", async () => {
    const t = setup({ settings: { micSilent: { on: false, minutes: 2 } } });
    t.warnings.start();
    await t.time.advance(30 * MINUTE);
    t.world.obsWarnings = [{ code: "mic-muted", message: "x" }] as ObsWarning[];
    t.obsChanged();
    expect(t.messages).toEqual(["Your microphone is muted in OBS"]);
    // The stream ends with the microphone still muted; an hour later the next one starts.
    t.world.live = false;
    t.obsChanged();
    await t.time.advance(60 * MINUTE);
    t.world.live = true;
    t.world.startedAt = t.time.clock.now().getTime();
    t.obsChanged();
    await t.time.advance(MINUTE);
    expect(t.messages).toHaveLength(1);
    await t.time.advance(MINUTE + 1_000);
    expect(t.messages).toEqual(["Your microphone is muted in OBS", "Your microphone is muted in OBS"]);
  });

  it("WARN4-4: rehearsal's Mic silent leaves no record, so a real silence just after going live is said", async () => {
    const t = setup({ live: false });
    t.warnings.start();
    t.rehearse(true);
    expect(t.warnings.pretend("mic-silent")).toBeNull();
    expect(t.messages).toHaveLength(1);
    // Live at once: the rehearsal ends. The microphone really is off.
    t.world.live = true;
    t.world.startedAt = t.time.clock.now().getTime();
    t.rehearse(false);
    await t.hear(2 * MINUTE + 2_000, 0);
    expect(t.codes()).toEqual(["mic-silent"]);
    expect(t.messages).toEqual(["Your microphone has gone silent", "Your microphone has gone silent"]);
  });
});
