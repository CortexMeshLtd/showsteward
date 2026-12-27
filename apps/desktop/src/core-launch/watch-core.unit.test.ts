/** A Core that is connected but frozen is ended (SEC2-1), and nothing else ever is. */
import { describe, expect, it } from "vitest";
import { CHECK_MS, FROZEN_MS, SLOW_START_MS, watchCore } from "./watch-core.js";

const CHECKS = FROZEN_MS / CHECK_MS;

function setup() {
  let now = 1_000_000;
  let tick: () => void = () => undefined;
  let changed: () => void = () => undefined;
  let answer: ((value: { pid: number; started: boolean }) => void) | null = null;
  const ended: number[] = [];
  const t = { expected: false, answers: true, pid: 7, started: true, asked: 0, startingPid: null as number | null, questions: 0 };
  let streamer: (again: boolean) => void = () => undefined;
  const client = {
    state: "connected",
    onStateChange: (l: () => void) => ((changed = l), () => undefined),
    request: () => {
      t.asked++;
      return t.answers ? Promise.resolve({ pid: t.pid, started: t.started }) : new Promise<{ pid: number; started: boolean }>((resolve) => (answer = resolve));
    },
  };
  watchCore({
    client,
    expected: () => t.expected,
    end: (pid) => ended.push(pid),
    startingPid: () => Promise.resolve(t.startingPid),
    startAgain: () => (t.questions++, new Promise((resolve) => (streamer = resolve))),
    log: () => undefined,
    now: () => now,
    every: (fn) => ((tick = fn), () => undefined),
  });
  /** `times` checks, each `ms` after the one before. */
  const check = async (times = 1, ms = CHECK_MS): Promise<void> => {
    for (let i = 0; i < times; i++) {
      now += ms;
      tick();
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  const reconnect = (): void => {
    client.state = "connecting";
    changed();
    client.state = "connected";
    changed();
  };
  const says = async (again: boolean): Promise<void> => {
    streamer(again);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { t, ended, check, reconnect, says, answer: () => answer?.({ pid: t.pid, started: t.started }) };
}
const SLOW = SLOW_START_MS / CHECK_MS;

describe("a Core that is connected", () => {
  it("is ended, once, after 20 seconds without an answer, and not before", async () => {
    const s = setup();
    await s.check(50);
    expect(s.ended).toEqual([]);
    s.t.answers = false;
    await s.check(CHECKS); // the first of these asks
    expect(s.ended).toEqual([]);
    await s.check(1);
    expect(s.ended).toEqual([7]);
    await s.check(CHECKS * 3);
    expect(s.ended).toEqual([7]);
  });

  it("is left alone when it answers late, however often", async () => {
    const s = setup();
    await s.check(2);
    s.t.answers = false;
    for (let i = 0; i < 5; i++) {
      await s.check(CHECKS - 1);
      s.answer();
      await s.check(1);
    }
    expect(s.ended).toEqual([]);
  });

  it("is given 20 seconds afresh when the PC slept, this process was held up or the clock was changed", async () => {
    const s = setup();
    await s.check(2);
    s.t.answers = false;
    for (const gap of [8 * 60 * 60_000, 6_000, -60_000]) {
      await s.check(CHECKS - 1);
      await s.check(1, gap);
    }
    await s.check(CHECKS - 1);
    expect(s.ended).toEqual([]);
    await s.check(1);
    expect(s.ended).toEqual([7]);
  });

  it("is ended while it starts only when the streamer says so, asked after three minutes, and again after three more (FIXC3-5)", async () => {
    const s = setup();
    s.t.started = false;
    await s.check(SLOW - 1);
    expect(s.t.questions).toBe(0);
    s.t.answers = false; // frozen on the way, or not: the same question
    await s.check(2);
    expect(s.t.questions).toBe(1);
    await s.check(SLOW * 2);
    expect(s.t.questions).toBe(1);
    await s.says(false);
    await s.check(SLOW - 1);
    expect([s.t.questions, s.ended.length]).toEqual([1, 0]);
    await s.check(2);
    expect(s.t.questions).toBe(2);
    await s.says(true);
    expect(s.ended).toEqual([7]);
  });

  it("is known from its file when it froze before it said a word, and left alone when it has started or gone by the time the streamer answers", async () => {
    const s = setup();
    s.t.answers = false;
    await s.check(SLOW * 2);
    expect(s.t.questions).toBe(0); // no telling which process it is
    s.t.startingPid = 9;
    await s.check(SLOW + 1);
    expect(s.t.questions).toBe(1);
    s.answer();
    await s.says(true);
    expect(s.ended).toEqual([]);

    s.reconnect();
    s.t.answers = false;
    await s.check(SLOW + 1);
    expect(s.t.questions).toBe(2);
    s.reconnect();
    await s.says(true);
    expect(s.ended).toEqual([]);

    await s.check(SLOW + 1);
    await s.says(true);
    expect(s.ended).toEqual([9]);
  });

  it("is not asked about after a sleep, or while ShowSteward quits or updates", async () => {
    const s = setup();
    s.t.started = false;
    await s.check(SLOW - 2);
    await s.check(1, 8 * 60 * 60_000);
    await s.check(SLOW - 1);
    s.t.expected = true;
    await s.check(SLOW * 2);
    expect(s.t.questions).toBe(0);
  });

  it("is left alone while it starts, while ShowSteward quits or updates, and when it has only just connected", async () => {
    const s = setup();
    s.t.started = false;
    await s.check(2);
    s.t.answers = false;
    await s.check(CHECKS * 3);
    expect(s.ended).toEqual([]);

    s.t.started = s.t.answers = true;
    s.reconnect();
    await s.check(2);
    s.t.answers = false;
    s.t.expected = true;
    await s.check(CHECKS * 3);
    expect(s.ended).toEqual([]);
    s.t.expected = false;

    // Another Core has this connection now, and the old one's process id is not its.
    s.t.answers = true;
    await s.check(2);
    s.t.answers = false;
    await s.check(CHECKS - 1);
    s.reconnect();
    s.answer();
    await s.check(CHECKS * 3);
    expect(s.ended).toEqual([]);
  });
});
