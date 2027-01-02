import { LOOK_LIMITS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { fakeTimers } from "../testing/fakes.js";
import { createSlowWatch, type SlowLook, type WatchedLook } from "./watch.js";

/** A PC where each look costs frames while it is on the page: `fps` works out the page's rate from the looks there. */
function pc(looks: { look: string; at: number; stuck?: boolean; own?: number }[], fps: (on: ReadonlySet<string>) => number) {
  const timers = fakeTimers(0);
  const off = new Set<string>();
  const blamed: [string, SlowLook][] = [];
  const moves: string[] = [];
  let rate = fps;
  let visible = true;
  let counted = 0;
  const drew: boolean[] = [];
  const now = () => rate(new Set(looks.map((l) => l.look).filter((l) => !off.has(l))));
  const watched = (): WatchedLook[] =>
    looks.map(({ look, at, stuck, own }) => ({
      look,
      at,
      count: (ms, done) => void (stuck || timers.set(() => done(own ?? now()), ms)),
      away(on) {
        moves.push(`${on ? "-" : "+"}${look}`);
        if (on) off.add(look);
        else off.delete(look);
      },
    }));
  const watch = createSlowWatch({
    timers,
    countPage(ms, done, drawing = false) {
      counted++;
      drew.push(drawing);
      timers.set(() => done({ frames: (now() * ms) / 1000, ms }), ms);
    },
    visible: () => visible,
    looks: watched,
    blame(look, how) {
      blamed.push([look, how]);
      looks = looks.filter((l) => l.look !== look);
      off.delete(look);
      watch.changed();
    },
  });
  return {
    timers,
    watch,
    blamed,
    moves,
    off,
    counted: () => counted,
    drew,
    see: (on: boolean) => (visible = on),
    fps: (next: typeof fps) => (rate = next),
    set: (next: typeof looks) => {
      looks = next;
      watch.changed();
    },
  };
}
const A = { look: "a", at: 1 };
const B = { look: "b", at: 2 };
const C = { look: "c", at: 3 };
const SECOND = 1_000;

describe("the watch for slow looks", () => {
  it("takes away the one that slows the page, within about 10 seconds of it, and leaves the others", () => {
    const p = pc([A, B, C], () => 60);
    p.watch.changed();
    p.timers.advance(30 * SECOND);
    expect(p.moves).toEqual([]);
    p.fps((on) => (on.has("b") ? 14 : 59));
    p.timers.advance(17 * SECOND);
    // The newest first: C wasn't it, so it is back. B was, and is put back once to be sure.
    expect(p.moves).toEqual(["-c", "-b", "+b", "-b", "+c"]);
    expect(p.blamed).toMatchObject([["b", { fps: 14, smooth: 59 }]]);
    expect(p.blamed[0]![1].counts.slice(-5)).toEqual([60, 14, 14, 14, 14]);
    p.timers.advance(60 * SECOND);
    expect(p.blamed).toHaveLength(1);
    // While one is away the page draws something in its place, so both counts say the same thing. Else it is left alone.
    expect([p.drew[0], p.drew.at(-1), p.drew.filter(Boolean).length]).toEqual([false, false, 3]);
  });

  it("finds several slow ones, one after the other, though it never saw the page smooth", () => {
    // As four heavy ones did in a browser drawing in software: 14 frames a second, 20 with one less, 29 with two.
    const p = pc([A, B, C], (on) => [60, 38, 21, 14][on.size]!);
    p.watch.changed();
    p.timers.advance(60 * SECOND);
    expect(p.blamed.map(([look]) => look)).toEqual(["c", "b"]);
    // 38 of 60 is slower, and not slow.
    expect(p.off.size).toBe(0);
  });

  it("blames nobody when the PC is slow without them too, puts all back, and rests", () => {
    const p = pc([A, B], () => 60);
    p.watch.changed();
    p.timers.advance(20 * SECOND);
    p.fps(() => 15);
    p.timers.advance(25 * SECOND);
    expect(p.moves).toEqual(["-b", "-a", "+b", "+a"]);
    expect([p.blamed, p.off.size]).toEqual([[], 0]);
    // That is how fast this PC is now, so it isn't slow again.
    p.timers.advance(20 * 60 * SECOND);
    expect(p.moves).toHaveLength(4);
  });

  it("ignores a short stutter, a hidden page, and a page of 30 frames a second", () => {
    const p = pc([A], () => 30);
    p.watch.changed();
    p.timers.advance(20 * SECOND);
    p.fps(() => 5);
    p.timers.advance(5 * SECOND);
    p.fps(() => 30);
    p.timers.advance(20 * SECOND);
    p.fps(() => 1);
    p.see(false);
    p.timers.advance(60 * SECOND);
    expect(p.moves).toEqual([]);
  });

  it("finds a look that is slow in a process of its own while the page round it stays smooth", () => {
    const p = pc([{ ...A, own: 31 }, B], () => 60);
    p.watch.changed();
    p.timers.advance(20 * SECOND);
    expect(p.blamed.map(([look, how]) => [look, how.fps, how.smooth])).toEqual([["a", 31, 60]]);
  });

  it("finds a look that has stopped answering", () => {
    const p = pc([{ ...A, stuck: true }, B], () => 60);
    p.watch.changed();
    p.timers.advance(40 * SECOND);
    expect(p.blamed.map(([look, how]) => [look, how.fps, how.smooth])).toEqual([["a", 0, 60]]);
  });

  /** Slow for so long out of every so long, from the first moment on. */
  const rests = (p: ReturnType<typeof pc>, look: string, slowMs: number, everyMs: number, slow = 14) =>
    p.fps((on) => (on.has(look) && p.timers.now() % everyMs < slowMs ? slow : 60));

  it.each([
    [6, 8],
    [10, 20],
    [5, 10],
  ])("finds one that rests: slow for %i seconds of every %i, which one good count used to clear", (slow, every) => {
    const p = pc([A, B], () => 60);
    p.watch.changed();
    p.timers.advance(30 * SECOND);
    rests(p, "a", slow * SECOND, every * SECOND);
    p.timers.advance(10 * 60 * SECOND);
    expect(p.blamed.map(([look]) => look)).toEqual(["a"]);
    expect(p.off.size).toBe(0);
  });

  it("leaves a look alone that is slow once, when a scene changes or a game loads, or now and then", () => {
    for (const [slow, every] of [
      [8, 60 * 60],
      [4, 60],
      [3, 25],
    ] as const) {
      const p = pc([A, B], () => 60);
      p.watch.changed();
      p.timers.advance(30 * SECOND);
      rests(p, "a", slow * SECOND, every * SECOND);
      p.timers.advance(60 * 60 * SECOND);
      expect([slow, p.blamed]).toEqual([slow, []]);
    }
    // Whatever is on the page, for any time at all: it may be over just as a look has been taken away.
    for (let ms = 5_000; ms < 30_000; ms += 250) {
      const p = pc([A, B], () => 60);
      p.watch.changed();
      p.timers.advance(30 * SECOND);
      const from = p.timers.now();
      p.fps(() => (p.timers.now() - from < ms ? 14 : 60));
      p.timers.advance(20 * 60 * SECOND);
      expect([ms, p.blamed, p.off.size]).toEqual([ms, [], 0]);
    }
    // A game that loads in fits and starts for a minute and a half, whatever is on the page.
    const p = pc([A, B], () => 60);
    p.watch.changed();
    p.timers.advance(30 * SECOND);
    const from = p.timers.now();
    p.fps(() => (p.timers.now() - from < 90 * SECOND && p.timers.now() % (9 * SECOND) < 5 * SECOND ? 12 : 60));
    p.timers.advance(30 * 60 * SECOND);
    expect([p.blamed, p.off.size]).toEqual([[], 0]);
  });

  const until = (p: ReturnType<typeof pc>, isSo: () => boolean) => {
    for (let i = 0; !isSo(); i++) {
      if (i > 3_000) throw new Error("It was never so");
      p.timers.advance(100);
    }
  };
  /** The page is as slow as this until that look is taken away, and from then on it isn't: a game was loading, and it is over just then. */
  const overAsItGoes = (p: ReturnType<typeof pc>, look: string, slow: () => number, then: () => number = () => 60) => {
    p.fps(slow);
    until(p, () => p.off.has(look));
    p.fps(then);
  };
  const started = (...looks: (typeof A)[]) => {
    const p = pc(looks, () => 60);
    p.watch.changed();
    p.timers.advance(30 * SECOND);
    return p;
  };
  /** A game that loads in fits and starts. */
  const inFits = (p: ReturnType<typeof pc>) => () => (p.timers.now() % (9 * SECOND) < 5 * SECOND ? 12 : 60);

  it("puts a look back before it is blamed: smooth with it again, or nearly, and it wasn't the look", () => {
    // 50 of 60 is what this PC does with a game open, and no more slow than without the look.
    for (const back of [60, 50]) {
      const p = started(A);
      overAsItGoes(
        p,
        "a",
        () => 14,
        () => (p.off.has("a") ? 60 : back),
      );
      p.timers.advance(10 * 60 * SECOND);
      expect([back, p.moves, p.blamed]).toEqual([back, ["-a", "+a"], []]);
    }
  });

  it("doesn't blame a look it can't count again, as the page is out of sight by then", () => {
    const p = started(A);
    p.fps((on) => (on.has("a") ? 14 : 60));
    until(p, () => p.moves.length >= 2);
    expect(p.moves).toEqual(["-a", "+a"]);
    p.see(false);
    p.timers.advance(60 * SECOND);
    expect([p.blamed, p.off.size]).toEqual([[], 0]);
    p.see(true);
    p.timers.advance(20 * SECOND);
    expect(p.blamed.map(([look]) => look)).toEqual(["a"]);
  });

  it("blames one that rests only when it is found so twice, one time after the other", () => {
    const once = started(A, B);
    overAsItGoes(once, "b", inFits(once));
    once.timers.advance(10 * 60 * SECOND);
    expect([once.blamed, once.off.size]).toEqual([[], 0]);
    // Another game, and it ends with the other look away.
    overAsItGoes(once, "a", inFits(once));
    once.timers.advance(10 * 60 * SECOND);
    expect([once.blamed, once.off.size]).toEqual([[], 0]);
    overAsItGoes(once, "a", inFits(once));
    once.timers.advance(10 * 60 * SECOND);
    expect(once.blamed.map(([look]) => look)).toEqual(["a"]);
  });

  it("no longer suspects a look once it was as slow without it, or once it was changed", () => {
    const p = started(A);
    overAsItGoes(p, "a", inFits(p));
    p.timers.advance(10 * 60 * SECOND);
    // As slow with it away: put back, and nobody is asked again for 5 minutes.
    p.fps(inFits(p));
    until(p, () => p.off.size > 0);
    until(p, () => p.off.size === 0);
    p.fps(() => 60);
    p.timers.advance(10 * 60 * SECOND);
    overAsItGoes(p, "a", inFits(p));
    p.timers.advance(10 * 60 * SECOND);
    expect(p.blamed).toEqual([]);
    overAsItGoes(p, "a", inFits(p));
    p.timers.advance(10 * 60 * SECOND);
    expect(p.blamed).toHaveLength(1);
    // Put right by the streamer, and on show again.
    p.set([A]);
    p.timers.advance(30 * SECOND);
    overAsItGoes(p, "a", inFits(p));
    p.timers.advance(10 * 60 * SECOND);
    expect(p.blamed).toHaveLength(1);
  });

  it("starts again when other looks come while it is trying, with those it had taken away back", () => {
    const p = pc([A, B], () => 60);
    p.watch.changed();
    p.timers.advance(10 * SECOND);
    p.fps(() => 10);
    while (p.off.size === 0) p.timers.advance(100);
    p.set([A, B, C]);
    expect(p.off.size).toBe(0);
    expect(p.blamed).toEqual([]);
  });

  it("counts nothing with no looks on show, and first learns how smooth a page that has been up a while is", () => {
    const p = pc([], () => 58);
    p.watch.changed();
    p.timers.advance(60 * SECOND);
    expect([p.counted(), p.timers.pending()]).toEqual([0, 0]);
    let ran = 0;
    p.watch.beforeFirst(() => ran++);
    expect(ran).toBe(0);
    p.timers.advance(LOOK_LIMITS.slow.countMs);
    expect(ran).toBe(1);
    // So a look that is slow from its very start is found too: 25 is not slow by itself.
    p.set([A]);
    p.fps((on) => (on.has("a") ? 25 : 58));
    p.timers.advance(20 * SECOND);
    expect(p.blamed.map(([look]) => look)).toEqual(["a"]);
    // While the page is only starting, it isn't kept waiting.
    const young = pc([], () => 60);
    young.watch.beforeFirst(() => ran++);
    expect([ran, young.counted()]).toEqual([2, 0]);
  });
});
