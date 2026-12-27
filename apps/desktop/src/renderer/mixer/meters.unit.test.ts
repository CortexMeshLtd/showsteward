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
    const drawn: number[] = [];
    meters.add("mic", (l) => drawn.push(l));
    for (let i = 1; i <= 24; i++) {
      levels({ mic: i / 24 });
      run(80);
    }
    // 24 levels in about 2 seconds, and the 0 it starts with.
    expect(drawn.length).toBeLessThanOrEqual(2 + Math.ceil(2000 / METER_STILL_MS));
    for (const level of drawn) expect((level * 24) % 1).toBeCloseTo(0);
  });
});
