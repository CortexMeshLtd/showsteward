import { describe, expect, it } from "vitest";
import { createAlertClock, keyTo, momentAt, momentLengths, restAt, type AlertTimes } from "./alert-clock.js";

const TIMES: AlertTimes = { lengthMs: 5_000, inMs: 600, outMs: 1_000 };

/** A page whose time is ours: `run` lets that much of it pass, frame by frame. */
function begin() {
  let time = 0;
  let frame: (() => void) | null = null;
  const waits: { at: number; run: () => void }[] = [];
  const clock = createAlertClock({
    now: () => time,
    frame: (run) => {
      frame = run;
      return () => void (frame = null);
    },
    later: (run, ms) => {
      const wait = { at: time + ms, run };
      waits.push(wait);
      return () => void (waits.includes(wait) && waits.splice(waits.indexOf(wait), 1));
    },
  });
  clock.setTimes(TIMES);
  return {
    clock,
    run: (ms: number) => {
      for (const end = time + ms; time < end;) {
        time += 50;
        const now = frame;
        frame = null;
        now?.();
        for (const wait of waits.filter((w) => w.at <= time)) {
          waits.splice(waits.indexOf(wait), 1);
          wait.run();
        }
      }
    },
    at: () => Math.round(clock.now().at),
  };
}

describe("an alert's time line (S-O64, S-O67)", () => {
  it("rests in the middle, plays once from the start and rests again, telling the pictures only when something is asked", () => {
    const { clock, run, at } = begin();
    expect([at(), clock.now().playing]).toEqual([restAt(5_000), false]);
    const first = clock.command();
    clock.play();
    expect(clock.command()).toMatchObject({ at: 0, playing: true });
    expect(clock.command().turn).toBeGreaterThan(first.turn);
    const asked = clock.command();
    run(2_000);
    expect([at(), clock.command()]).toEqual([2_000, asked]);
    run(3_600);
    expect([at(), clock.now().playing]).toEqual([restAt(5_000), false]);
  });

  it("stops where it is dragged to, goes on from there, and never past either end", () => {
    const { clock, run, at } = begin();
    clock.go(4_200);
    run(1_000);
    expect([at(), clock.command()]).toMatchObject([4_200, { at: 4_200, playing: false }]);
    clock.toggle();
    run(300);
    expect([at(), clock.now().playing]).toEqual([4_500, true]);
    clock.toggle();
    expect(clock.command()).toMatchObject({ at: 4_500, playing: false });
    clock.go(99_999);
    expect(at()).toBe(5_000);
    // From its end it starts again.
    clock.play();
    expect(clock.command().at).toBe(0);
    clock.go(-5);
    expect(at()).toBe(0);
  });

  it("plays again and again until that is switched off", () => {
    const { clock, run } = begin();
    clock.setLoop(true);
    clock.play();
    const { turn } = clock.command();
    run(5_000 + 700 + 1_000);
    expect([clock.now().playing, clock.command().turn > turn]).toEqual([true, true]);
    clock.setLoop(false);
    run(5_000 + 600);
    expect(clock.now().playing).toBe(false);
  });

  it("follows an alert of another length: at its middle while it rests, at the same moment while it is stopped", () => {
    const { clock, at } = begin();
    clock.setTimes({ lengthMs: 3_000, inMs: 300, outMs: 300 });
    expect(at()).toBe(restAt(3_000));
    clock.go(2_000);
    const { turn } = clock.command();
    clock.setTimes({ lengthMs: 9_000, inMs: 300, outMs: 300 });
    expect([at(), clock.command().turn]).toEqual([2_000, turn]);
    clock.setTimes({ lengthMs: 1_500, inMs: 300, outMs: 300 });
    expect(at()).toBe(1_500);
  });

  it("knows its three moments and where each key goes", () => {
    expect([0, 599, 600, 3_999, 4_000, 5_000].map((ms) => momentAt(TIMES, ms))).toEqual([
      ...["coming-in", "coming-in"],
      ...["on-show", "on-show"],
      ...["going-out", "going-out"],
    ]);
    expect(momentLengths(TIMES)).toEqual([600, 3_400, 1_000]);
    const now = { at: 4_950, times: TIMES };
    expect(["ArrowRight", "ArrowLeft", "PageDown", "Home", "End", "a", "toString"].map((key) => keyTo(key, now))).toEqual([
      5_000,
      4_850,
      3_950,
      0,
      5_000,
      null,
      null,
    ]);
  });
});
