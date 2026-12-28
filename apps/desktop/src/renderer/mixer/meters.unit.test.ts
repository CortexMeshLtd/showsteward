import { beforeEach, describe, expect, it } from "vitest";
import type { MixerLevels } from "@showsteward/protocol";
import { createMeters, METER_STALE_MS, METER_STILL_MS, type Meters } from "./meters.js";

describe("the mixer's level bars", () => {
  let time: number;
  let frames: (() => void)[];
  let timers: { at: number; run: () => void }[];
  let take: ((levels: MixerLevels) => void) | null;
  let follows: number;
  let still: boolean;
  let meters: Meters;
  beforeEach(() => {
    time = 1000;
    frames = [];
    timers = [];
    take = null;
    follows = 0;
    still = false;
    meters = createMeters({
      follow: (listener) => {
        follows++;
        take = listener;
        return () => {
          take = null;
        };
      },
      now: () => time,
      frame: (draw) => {
        frames.push(draw);
        return () => {
          frames = frames.filter((f) => f !== draw);
        };
      },
      later: (run, ms) => {
        const timer = { at: time + ms, run };
        timers.push(timer);
        return () => {
          timers = timers.filter((t) => t !== timer);
        };
      },
      still: () => still,
    });
  });
  /** Frames 16 ms apart, with the timers that are due. */
  const run = (ms: number): number => {
    let drawn = 0;
    for (const end = time + ms; time < end;) {
      time += 16;
      for (const t of timers.filter((x) => x.at <= time)) {
        timers = timers.filter((x) => x !== t);
        t.run();
      }
      const now = frames;
      frames = [];
      for (const draw of now) draw();
      drawn += now.length;
    }
    return drawn;
  };
  const levels = (of: Record<string, number>, talking = false): void => take!({ levels: of, talking });

  it("follows the levels only while a bar is on screen and the window shows", () => {
    expect(follows).toBe(0);
    const off = meters.add("mic", () => undefined);
    const other = meters.add("game", () => undefined);
    expect([follows, take !== null]).toEqual([1, true]);
    off();
    expect(take).not.toBeNull();
    meters.shown(false);
    expect(take).toBeNull();
    meters.shown(true);
    expect([follows, take !== null]).toEqual([2, true]);
    other();
    expect(take).toBeNull();
  });

  it("glides to the newest level, faster up than down, and draws nothing more once it is there", () => {
    let mic = -1;
    meters.add("mic", (l) => (mic = l));
    expect(mic).toBe(0);
    levels({ mic: 0.8, game: 0.5 });
    run(48);
    const rose = mic;
    expect(rose).toBeGreaterThan(0.6);
    run(300);
    expect(mic).toBe(0.8);
    expect(run(50)).toBe(0);
    levels({ mic: 0 });
    run(48);
    expect(0.8 - mic).toBeLessThan(rose);
  });

  it("falls when the levels stop coming, and nobody is talking then", () => {
    let mic = 0;
    let told = 0;
    meters.onTalking(() => told++);
    meters.add("mic", (l) => (mic = l));
    levels({ mic: 1 }, true);
    levels({ mic: 1 }, true);
    expect([meters.talking(), told]).toEqual([true, 1]);
    run(METER_STALE_MS + 2000);
    expect([mic, meters.talking(), told]).toEqual([0, false, 2]);
  });

  it("empties a bar and stops talking when it is put away", () => {
    let mic = 0;
    meters.add("mic", (l) => (mic = l));
    levels({ mic: 1 }, true);
    run(200);
    meters.shown(false);
    expect([mic, meters.talking(), run(100)]).toEqual([0, false, 0]);
  });

  it("with less movement, steps a few times a second and never glides", () => {
    still = true;
    const steps: { at: number; level: number }[] = [];
    meters.add("mic", (level) => steps.push({ at: time, level }));
    const heard = [0];
    // 24 levels in about 2 seconds.
    for (let i = 1; i <= 24; i++) {
      heard.push(i / 24);
      levels({ mic: i / 24 });
      run(80);
    }
    run(METER_STILL_MS);
    // Never a level between two that were heard, and the newest one at the end.
    for (const { level } of steps) expect(heard).toContain(level);
    expect(steps.at(-1)!.level).toBe(1);
    // After the 0 it starts with, one step each METER_STILL_MS, on the next frame.
    const drawn = steps.slice(1);
    expect(drawn.length).toBeGreaterThan(5);
    for (const [i, { at }] of drawn.slice(1).entries()) {
      expect(at - drawn[i]!.at).toBeGreaterThanOrEqual(METER_STILL_MS);
      expect(at - drawn[i]!.at).toBeLessThan(METER_STILL_MS + 16);
    }
  });
});
