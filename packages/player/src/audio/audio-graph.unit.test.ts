import { describe, expect, it } from "vitest";
import type { PlayerAudioState, PlayerDuck } from "../state/player-state.js";
import { FakeAudioContext, fakeTimers, type FakeGain } from "../testing/fakes.js";
import { createAudioGraph, VOLUME_GLIDE_S } from "./audio-graph.js";
import { gainAt, schedule, type DuckSpan } from "./duck-envelope.js";

const NOW = 1_000_000;

function setup() {
  const timers = fakeTimers(NOW);
  const ctx = new FakeAudioContext();
  let created = 0;
  const gestures: (() => void)[] = [];
  const graph = createAudioGraph({
    createContext: () => {
      created++;
      return ctx;
    },
    timers,
    onFirstGesture: (run) => {
      gestures.push(run);
      return () => gestures.splice(gestures.indexOf(run), 1);
    },
  });
  /** Moves the wall clock and, while the context runs, the audio clock with it. */
  const advance = (ms: number) => {
    const running = ctx.state === "running";
    timers.advance(ms);
    if (running) ctx.currentTime += ms / 1000;
  };
  /** The music bus's duck param, as scheduled on the audio clock. */
  const musicParam = () => (graph.input("music").connections[0] as FakeGain).gain;
  /** Its value at a wall-clock time, for a context that has run since the start (audio time 10 = NOW). */
  const musicDuck = () => {
    const param = musicParam();
    return (wall: number) => param.at(10 + (wall - NOW) / 1000);
  };
  return { timers, ctx, graph, created: () => created, gestures, advance, musicParam, musicDuck };
}

const feedDuck = (over: Partial<PlayerDuck> = {}): PlayerDuck => ({
  id: "alert-1",
  buses: ["music"],
  level: 0.25,
  start: NOW + 1000,
  end: NOW + 3000,
  attackMs: 200,
  releaseMs: 500,
  ...over,
});
const audioState = (ducks: PlayerDuck[], over: Partial<PlayerAudioState> = {}): PlayerAudioState => ({ master: 1, buses: {}, ducks, ...over });

describe("duck curve", () => {
  it("lowers for exactly the duck's span and restores to exactly 1", () => {
    const duck: DuckSpan = { level: 0.25, start: 1000, end: 3000, attackMs: 200, releaseMs: 500 };
    expect(schedule([duck], 0)).toEqual([
      { time: 0, gain: 1 },
      { time: 1000, gain: 1 },
      { time: 1200, gain: 0.25 },
      { time: 3000, gain: 0.25 },
      { time: 3500, gain: 1 },
    ]);
    expect(gainAt([duck], 1100)).toBeCloseTo(0.625, 12);
    expect(gainAt([duck], 3500)).toBe(1);
  });

  it("combines overlapping ducks by the deepest at each moment, with exact corners where ramps cross", () => {
    const a: DuckSpan = { level: 0.5, start: 0, end: 3000, attackMs: 100, releaseMs: 1000 };
    const b: DuckSpan = { level: 0.2, start: 2000, end: 5000, attackMs: 400, releaseMs: 500 };
    const points = schedule([a, b], 0);
    expect(points[points.length - 1]).toEqual({ time: 5500, gain: 1 });
    // Every point and every midpoint between points matches the true lowest gain.
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1];
      const q = points[i];
      if (!p || !q) continue;
      const mid = (p.time + q.time) / 2;
      expect((p.gain + q.gain) / 2).toBeCloseTo(gainAt([a, b], mid), 12);
    }
    // b's attack crosses a's held level: 1 - 0.8 * t / 400 = 0.5 at t = 250.
    const corner = points.find((p) => Math.abs(p.time - 2250) < 1e-6);
    expect(corner?.gain).toBeCloseTo(0.5, 12);
    // a releasing under b changes nothing.
    expect(gainAt([a, b], 3500)).toBe(0.2);
  });

  it("releases a duck cut short during its attack from wherever it got to, never stepping", () => {
    const short: DuckSpan = { level: 0, start: 0, end: 50, attackMs: 100, releaseMs: 100 };
    expect(schedule([short], 0)).toEqual([
      { time: 0, gain: 1 },
      { time: 50, gain: 0.5 },
      { time: 150, gain: 1 },
    ]);
    const instant: DuckSpan = { level: 0, start: 0, end: 1000, attackMs: 0, releaseMs: 0 };
    expect(schedule([instant], 0).map((p) => p.time)).toEqual([0, 10, 1000, 1010]);
  });
});

describe("audio graph", () => {
  it("creates no audio context until sound is needed", () => {
    const { graph, created } = setup();
    graph.setVolume("music", 0.5);
    graph.duck({ buses: ["music"], durationMs: 1000 });
    expect(created()).toBe(0);
    graph.input("alerts");
    expect(created()).toBe(1);
  });

  it("follows a duck from the Core on the audio clock, exactly in time, and restores the level", () => {
    const { graph, musicDuck } = setup();
    graph.applyState(audioState([feedDuck()]));
    const gain = musicDuck();
    expect(gain(NOW + 1000)).toBe(1);
    expect(gain(NOW + 1100)).toBeCloseTo(0.625, 9);
    expect(gain(NOW + 1200)).toBeCloseTo(0.25, 9);
    expect(gain(NOW + 3000)).toBeCloseTo(0.25, 9);
    expect(gain(NOW + 3250)).toBeCloseTo(0.625, 9);
    expect(gain(NOW + 3500)).toBe(1);
    expect(gain(NOW + 60_000)).toBe(1);
  });

  it("combines a widget's duck with the Core's and restores exactly when both are over", () => {
    const { graph, musicDuck } = setup();
    graph.applyState(audioState([feedDuck()]));
    graph.duck({ buses: ["music"], level: 0.1, start: NOW + 2000, durationMs: 2000, attackMs: 100, releaseMs: 100 });
    const gain = musicDuck();
    expect(gain(NOW + 1500)).toBeCloseTo(0.25, 9);
    expect(gain(NOW + 2100)).toBeCloseTo(0.1, 9);
    expect(gain(NOW + 3400)).toBeCloseTo(0.1, 9); // the Core's duck is releasing underneath
    expect(gain(NOW + 4050)).toBeCloseTo(0.55, 9);
    expect(gain(NOW + 4100)).toBe(1);
  });

  it("holds an open duck until released, then ramps back up from where it is", () => {
    const { graph, musicDuck, advance } = setup();
    graph.hold(); // something is playing, so the context keeps running
    const handle = graph.duck({ buses: ["music"], level: 0.2, attackMs: 100, releaseMs: 400 });
    advance(10_000);
    expect(graph.duckGain("music")).toBeCloseTo(0.2, 9);
    handle.release();
    const gain = musicDuck();
    expect(gain(NOW + 10_000)).toBeCloseTo(0.2, 9);
    expect(gain(NOW + 10_200)).toBeCloseTo(0.6, 9);
    expect(gain(NOW + 10_400)).toBe(1);
  });

  it("releases a Core duck that a new state leaves out, and ignores one that is already over on resync", () => {
    const { graph, timers } = setup();
    graph.applyState(audioState([feedDuck({ end: null })]));
    timers.advance(2000);
    expect(graph.duckGain("music")).toBeCloseTo(0.25, 9);
    graph.applyState(audioState([]));
    expect(graph.duckGain("music", NOW + 2000 + 250)).toBeCloseTo(0.625, 9);
    expect(graph.duckGain("music", NOW + 2000 + 500)).toBe(1);

    timers.advance(10_000);
    graph.applyState(audioState([feedDuck()])); // a resync long after that duck ended
    expect(graph.duckGain("music")).toBe(1);
  });

  it("glides volume changes instead of stepping them, and is at the new level a set time later, whatever played meanwhile", () => {
    // Chrome runs no setTargetAtTime glide on a bus that nothing is playing into, so the glide began with the next
    // sound: the first alert after lowering Alert sounds started at the old level (2b/alert-sounds-volume-kept). A ramp
    // is fixed in time by its events alone.
    const { graph, ctx } = setup();
    const music = graph.input("music").gain;
    const master = ctx.gains[0]!.gain;
    const t = ctx.currentTime;
    graph.applyState(audioState([], { master: 0.8, buses: { music: 0.4 } }));
    expect(ctx.gains.some((g) => g.gain.events.some((e) => e.kind === "target"))).toBe(false);
    expect([music.at(t), music.at(t + VOLUME_GLIDE_S / 2), music.at(t + VOLUME_GLIDE_S), music.at(t + 5)]).toEqual([1, 0.7, 0.4, 0.4]);
    expect([master.at(t), master.at(t + VOLUME_GLIDE_S), master.at(t + 5)]).toEqual([1, 0.8, 0.8]);
    // The same volume again changes nothing.
    const events = music.events.length;
    graph.applyState(audioState([], { master: 0.8, buses: { music: 0.4 } }));
    expect(music.events).toHaveLength(events);
  });

  it("sets a volume changed while the context sleeps at once, dropping a glide the sleep cut short", async () => {
    const { graph, ctx, advance } = setup();
    const alerts = graph.input("alerts").gain;
    graph.applyState(audioState([], { buses: { alerts: 0.5 } }));
    // Asleep in the middle of that glide: the audio clock stands still before its end.
    advance(VOLUME_GLIDE_S * 500);
    await ctx.suspend();
    graph.applyState(audioState([], { buses: { alerts: 0.3 } }));
    expect(ctx.state).toBe("suspended");
    expect([alerts.at(ctx.currentTime), alerts.at(ctx.currentTime + 1)]).toEqual([0.3, 0.3]);
  });

  it("wakes again when something asks for sound while the context is still falling asleep", async () => {
    const { graph, ctx, advance } = setup();
    graph.hold()();
    let asleep = () => {};
    ctx.suspend = () =>
      new Promise((resolve) => {
        asleep = () => {
          ctx.setState("suspended");
          resolve();
        };
      });
    advance(3000);
    graph.hold(); // the context still says it is running
    asleep();
    await Promise.resolve();
    expect(ctx.state).toBe("running");
  });

  it("suspends the context when nothing holds it, and schedules ducks again when it runs", () => {
    const { graph, ctx, advance, musicParam } = setup();
    const release = graph.hold();
    release();
    advance(2999);
    expect(ctx.state).toBe("running");
    advance(1);
    expect(ctx.state).toBe("suspended");
    expect(ctx.currentTime).toBeCloseTo(13, 9);

    // The audio clock stands still while suspended, so a duck asked for now is scheduled on resume.
    graph.duck({ buses: ["music"], level: 0.5, start: NOW + 6000, durationMs: 1000, attackMs: 100, releaseMs: 100 });
    advance(2000);
    graph.hold(); // wall NOW + 5000, audio clock still at 13: the duck starts at audio time 14
    expect(ctx.state).toBe("running");
    const param = musicParam();
    expect(param.at(14)).toBe(1);
    expect(param.at(14.1)).toBeCloseTo(0.5, 9);
    expect(param.at(15)).toBeCloseTo(0.5, 9);
    expect(param.at(15.1)).toBe(1);
  });

  it("waits for a click when the browser will not start audio by itself", () => {
    const { graph, ctx, gestures } = setup();
    ctx.state = "suspended";
    ctx.resume = () => Promise.resolve(); // a tab without a click: stays suspended
    graph.hold();
    expect(gestures).toHaveLength(1);
    ctx.resume = () => {
      ctx.setState("running");
      return Promise.resolve();
    };
    gestures[0]?.();
    expect(ctx.state).toBe("running");
  });
});
