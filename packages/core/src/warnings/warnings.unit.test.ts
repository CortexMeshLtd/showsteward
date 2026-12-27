/**
 * The private warnings (D-45, S-42) with a stream made of plain values: when each is said, how often, what keeps
 * it quiet, and the buttons on its banner.
 */
import { WARNINGS_STARTING_SETTINGS, type ObsWarning, type WarningsSettings, type WarningsState, type WarningVoice } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import type { AreaRef, Settings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { warningsArea } from "./area.js";
import { createWarnings, MIC_SILENT_OFF, NO_LISTEN_DEVICE, type WarningsDeps } from "./warnings.js";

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

function setup(start: { live?: boolean; settings?: Partial<WarningsSettings>; device?: string | null } = {}) {
  const time = createFakeTime();
  const settings = memorySettings();
  void settings.set(warningsArea, { ...WARNINGS_STARTING_SETTINGS, voice: true, ...start.settings });
  const world = {
    live: start.live ?? true,
    startedAt: time.clock.now().getTime(),
    scene: "Gameplay",
    scenes: ["Gameplay", "Be right back", "Chat"],
    obsWarnings: [] as ObsWarning[],
    ad: null as { endsAt: number } | null,
    panic: false,
    mixerStopped: false,
    rehearsal: false,
    part: null as { id: string; scene: string | null; endsAt: number | null } | null,
    hearing: null as ((reading: { peakIn: number }) => void) | null,
    device: start.device === undefined ? "Headphones" : start.device,
  };
  const listeners = { obs: new Set<() => void>(), stream: new Set<() => void>(), ad: new Set<() => void>(), panic: new Set<() => void>() };
  const rehearsalListeners = new Set<(active: boolean) => void>();
  const tell = (set: Set<() => void>): void => set.forEach((l) => l());
  const messages: string[] = [];
  const abouts: string[] = [];
  const voices: WarningVoice[] = [];
  const states: WarningsState[] = [];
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
    switchScene: ({ sceneName }: { sceneName: string }) => {
      world.scene = sceneName;
      tell(listeners.obs);
      return Promise.resolve();
    },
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
    adBreak: {
      playing: () => world.ad,
      onChange: (l) => {
        listeners.ad.add(l);
        return () => void listeners.ad.delete(l);
      },
    },
    mixer: {
      stopped: () => world.mixerStopped,
      subscribe: (l) => {
        listeners.obs.add(l);
        return () => void listeners.obs.delete(l);
      },
    },
    panic: {
      on: () => world.panic,
      subscribe: (l) => {
        listeners.panic.add(l);
        return () => void listeners.panic.delete(l);
      },
    },
    rehearsal: {
      notSent: () => undefined,
      active: () => world.rehearsal,
      subscribe: (l) => {
        rehearsalListeners.add(l);
        return () => void rehearsalListeners.delete(l);
      },
    },
    show: { part: () => world.part, subscribe: () => () => undefined },
    say: (text) => Promise.resolve({ ok: true, asset: `said-${text.length}` }),
    voiceName: () => "Stuart Bell",
    listenDevice: () => world.device,
    voiceWindow: () => "dashboard",
    message: (title, _text, about) => {
      messages.push(title);
      abouts.push(about);
    },
    onVoice: (voice) => void voices.push(voice),
    onChange: (state) => void states.push(state),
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
    abouts,
    voices,
    states,
    hear,
    codes,
    obsChanged: () => tell(listeners.obs),
    adChanged: () => tell(listeners.ad),
    panicChanged: () => tell(listeners.panic),
    rehearse: (on: boolean) => {
      world.rehearsal = on;
      rehearsalListeners.forEach((l) => l(on));
    },
  };
}

describe("a silent microphone (D-45)", () => {
  it("is said once, by a Windows message and the voice, after the minutes S-42 sets", async () => {
    const t = setup();
    t.warnings.start();
    await t.hear(MINUTE + 59_000, 0);
    expect(t.codes()).toEqual([]);
    await t.hear(2_000, 0);
    expect(t.codes()).toEqual(["mic-silent"]);
    expect(t.warnings.state().items[0]).toMatchObject({ title: "Your microphone has gone silent", mic: "Mic/Aux" });
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
    expect(t.voices).toEqual([expect.objectContaining({ id: "v1", window: "dashboard", device: "Headphones" })]);
    await t.hear(3 * MINUTE, 0);
    expect(t.messages).toHaveLength(1);
    expect(t.warnings.remote()).toEqual({ count: 1, first: { code: "mic-silent", short: "Mic silent", icon: "micoff" } });
  });

  it("puts itself right when heard, and isn't said again if it comes back within 5 minutes", async () => {
    const t = setup();
    t.warnings.start();
    await t.hear(2 * MINUTE + 1_000, 0);
    await t.hear(500, 0.05);
    expect(t.codes()).toEqual([]);
    expect(t.warnings.state().cleared?.title).toBe("We can hear you again");
    await t.time.advance(6_000);
    expect(t.warnings.state().cleared).toBeNull();
    await t.hear(2 * MINUTE + 1_000, 0);
    expect(t.codes()).toEqual(["mic-silent"]);
    expect(t.messages).toHaveLength(1);
  });

  it("says nothing in a stream's first 2 minutes, or while offline", async () => {
    const t = setup({ settings: { micSilent: { on: true, minutes: 1 } } });
    t.warnings.start();
    await t.hear(MINUTE + 30_000, 0);
    expect(t.codes()).toEqual(["mic-silent"]);
    expect(t.messages).toEqual([]);
    await t.hear(31_000, 0);
    expect(t.messages).toEqual(["Your microphone has gone silent"]);

    const off = setup({ live: false });
    off.warnings.start();
    expect(off.world.hearing).toBeNull();
  });

  it("counts an ad break as heard, and holds what starts while panic is on until it is off", async () => {
    const t = setup();
    t.warnings.start();
    await t.hear(MINUTE, 0);
    t.world.ad = { endsAt: t.time.clock.now().getTime() + 3 * MINUTE };
    t.adChanged();
    await t.hear(3 * MINUTE, 0);
    expect(t.codes()).toEqual([]);
    t.world.ad = null;
    t.adChanged();
    t.world.panic = true;
    t.panicChanged();
    await t.hear(2 * MINUTE + 1_000, 0);
    expect(t.codes()).toEqual(["mic-silent"]);
    expect(t.messages).toEqual([]);
    t.world.panic = false;
    t.panicChanged();
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
  });

  it("stops for 30 minutes after I'm being quiet, and stops listening meanwhile", async () => {
    const t = setup();
    t.warnings.start();
    await t.hear(2 * MINUTE + 1_000, 0);
    expect((await t.warnings.quiet()).ok).toBe(true);
    expect(t.codes()).toEqual([]);
    expect(t.world.hearing).toBeNull();
    expect(t.warnings.state().quietUntil).toBe(t.time.clock.now().getTime() + 30 * MINUTE);
    await t.time.advance(30 * MINUTE + 1_000);
    expect(t.world.hearing).not.toBeNull();
    expect(t.warnings.state().quietUntil).toBeNull();
  });

  it("is raised at once by a rehearsal's Mic silent, and goes when the rehearsal ends", () => {
    const t = setup({ live: false });
    t.warnings.start();
    t.rehearse(true);
    t.warnings.pretend("mic-silent");
    expect(t.codes()).toEqual(["mic-silent"]);
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
    t.rehearse(false);
    expect(t.codes()).toEqual([]);
  });
});

describe("a waiting scene up too long (D-45)", () => {
  it("warns after its minutes with the scene to go back to; 5 more minutes, and Switch to", async () => {
    const t = setup({ settings: { micSilent: { on: false, minutes: 2 } } });
    t.warnings.start();
    expect(t.warnings.state().found).toEqual(["Be right back"]);
    await t.time.advance(3 * MINUTE);
    t.world.scene = "Be right back";
    t.obsChanged();
    await t.time.advance(10 * MINUTE - 1_000);
    expect(t.codes()).toEqual([]);
    await t.time.advance(2_000);
    expect(t.warnings.state().items[0]).toMatchObject({ code: "waiting-scene", title: '"Be right back" has been up for 10 minutes', back: "Gameplay" });
    expect(t.messages).toEqual(['"Be right back" has been up for 10 minutes']);

    expect(t.warnings.moreTime().ok).toBe(true);
    expect(t.codes()).toEqual([]);
    await t.time.advance(5 * MINUTE);
    expect(t.codes()).toEqual(["waiting-scene"]);
    expect(t.messages).toHaveLength(2);

    expect((await t.warnings.switchTo("Gameplay")).ok).toBe(true);
    expect(t.world.scene).toBe("Gameplay");
    expect(t.codes()).toEqual([]);
    expect(await t.warnings.switchTo("Nowhere")).toMatchObject({ ok: false, reason: 'There is no "Nowhere" in OBS now.' });
  });

  it("doesn't count ad breaks, and follows a running order part's planned length", async () => {
    const t = setup({ settings: { micSilent: { on: false, minutes: 2 }, waitingScene: { on: true, minutes: 5, scenes: ["Chat"] } } });
    t.warnings.start();
    t.world.scene = "Chat";
    t.obsChanged();
    await t.time.advance(3 * MINUTE);
    t.world.ad = { endsAt: t.time.clock.now().getTime() + 3 * MINUTE };
    t.adChanged();
    await t.time.advance(3 * MINUTE);
    t.world.ad = null;
    t.adChanged();
    expect(t.codes()).toEqual([]);
    await t.time.advance(2 * MINUTE + 1_000);
    expect(t.codes()).toEqual(["waiting-scene"]);

    const s = setup({ settings: { micSilent: { on: false, minutes: 2 } } });
    s.world.part = { id: "p1", scene: "Be right back", endsAt: s.time.clock.now().getTime() + 20 * MINUTE };
    s.warnings.start();
    s.world.scene = "Be right back";
    s.obsChanged();
    await s.time.advance(15 * MINUTE);
    expect(s.codes()).toEqual([]);
    await s.time.advance(5 * MINUTE + 1_000);
    expect(s.codes()).toEqual(["waiting-scene"]);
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

describe("OBS's warnings and the deck button (D-45, S-42)", () => {
  it("tells OBS's warnings once each, leaving out the ones switched off", async () => {
    const t = setup({ settings: { micSilent: { on: false, minutes: 2 }, frames: { on: false } } });
    t.warnings.start();
    await t.time.advance(3 * MINUTE);
    t.world.obsWarnings = [
      { code: "network-drops", message: "Dropped." },
      { code: "mic-muted", message: "Muted." },
    ] as ObsWarning[];
    t.obsChanged();
    expect(t.messages).toEqual(["Your microphone is muted in OBS"]);
    expect(t.warnings.state()).toMatchObject({ count: 1, off: ["network-drops"] });
    expect(t.warnings.remote().first).toEqual({ code: "mic-muted", short: "Mic muted", icon: "micoff" });
    t.obsChanged();
    expect(t.messages).toHaveLength(1);
  });

  it("sends S-42's sample message, and makes its voice for Hear it", async () => {
    const t = setup();
    expect(t.warnings.showOne()).toEqual({ ok: true, asset: null, device: null });
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
    expect(await t.warnings.hear()).toEqual({ ok: true, asset: "said-26", device: "Headphones" });
  });
});

describe("the fourth review's faults (WARN4)", () => {
  it("WARN4-1: with no Listen sound device chosen the voice says nothing, and Hear it says why", async () => {
    const t = setup({ device: null });
    t.warnings.start();
    await t.hear(2 * MINUTE + 1_000, 0);
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
    expect(t.voices).toEqual([]);
    expect(t.warnings.state().voice).toEqual({ name: "Stuart Bell", device: null });
    expect(await t.warnings.hear()).toEqual({ ok: false, reason: NO_LISTEN_DEVICE });
  });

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

  it("WARN4-5: rehearsal's Mic silent isn't ended by a quiet room; it goes after a minute with We can hear you again", async () => {
    const t = setup({ live: false });
    t.warnings.start();
    t.rehearse(true);
    await t.hear(3_000, 0.002); // a fan or a preamp's hiss, -54 dB
    t.warnings.pretend("mic-silent");
    await t.hear(30_000, 0.002);
    expect(t.codes()).toEqual(["mic-silent"]);
    expect(t.warnings.state().cleared).toBeNull();
    await t.hear(31_000, 0.002);
    expect(t.codes()).toEqual([]);
    expect(t.warnings.state().cleared?.title).toBe("We can hear you again");

    // I'm being quiet ends it at once.
    t.warnings.pretend("mic-silent");
    await t.warnings.quiet();
    expect(t.codes()).toEqual([]);
  });

  it("REH4-10: rehearsal's Mic silent says why when that warning is switched off", () => {
    const t = setup({ live: false, settings: { micSilent: { on: false, minutes: 2 } } });
    t.warnings.start();
    t.rehearse(true);
    expect(t.warnings.pretend("mic-silent")).toBe("The microphone warning is switched off on the Warnings page.");
    expect(MIC_SILENT_OFF).toBe("The microphone warning is switched off on the Warnings page.");
    expect(t.codes()).toEqual([]);
    expect(t.messages).toEqual([]);
  });

  it("WARN4-7: one overloaded PC is said once, counted once, and its message is about one key", async () => {
    const t = setup({ settings: { micSilent: { on: false, minutes: 2 } } });
    t.warnings.start();
    await t.time.advance(5 * MINUTE);
    t.world.obsWarnings = [
      { code: "cpu-high", message: "x" },
      { code: "render-lag", message: "x" },
    ] as ObsWarning[];
    t.obsChanged();
    await t.time.advance(10_000);
    t.world.obsWarnings = [...t.world.obsWarnings, { code: "encoder-lag", message: "x" }] as ObsWarning[];
    t.obsChanged();
    await t.time.advance(1_000);
    expect(t.messages).toEqual(["Your PC can't keep up"]);
    expect(t.abouts).toEqual(["PC behind"]);
    expect(t.voices).toHaveLength(1);
    expect(t.warnings.remote()).toEqual({ count: 1, first: { code: "encoder-lag", short: "PC behind", icon: "alert" } });
    expect(t.warnings.state()).toMatchObject({ count: 1, on: ["encoder-lag", "render-lag", "cpu-high"] });
  });

  it("WARN4-9: on a waiting scene the microphone isn't judged; its clock starts again when the streamer is back", async () => {
    const t = setup();
    t.warnings.start();
    await t.hear(5 * MINUTE, 0.2);
    t.world.scene = "Be right back";
    t.obsChanged();
    await t.hear(5 * MINUTE, 0);
    expect(t.codes()).toEqual([]);
    t.world.scene = "Gameplay";
    t.obsChanged();
    await t.hear(MINUTE + 50_000, 0);
    expect(t.messages).toEqual([]);
    await t.hear(15_000, 0);
    expect(t.messages).toEqual(["Your microphone has gone silent"]);
  });

  it("WARN4-2: while panic is on, a waiting scene isn't up too long", async () => {
    const t = setup({ settings: { micSilent: { on: false, minutes: 2 } } });
    t.warnings.start();
    await t.time.advance(5 * MINUTE);
    t.world.panic = true;
    t.world.scene = "Be right back";
    t.panicChanged();
    t.obsChanged();
    await t.time.advance(11 * MINUTE);
    expect(t.codes()).toEqual([]);
    expect(t.warnings.remote()).toEqual({ count: 0, first: null });
  });
});
