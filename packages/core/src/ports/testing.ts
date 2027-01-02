/** Stand-ins and measures for tests, other modules' too. Never in the shipped app (packaging stops on one). */
import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { expect, TestRunner, vi, type RunnerTestCase } from "vitest";
import type { Clock, Schedule } from "./index.js";
import { beside, finishedEver, forgetsPipes, notSentYet, onItsWay, working } from "./testing/network.js";

/** What the processor has spent on this thread since, in ms: nothing another program does, and no wait, is in it. */
function spentSince(from: NodeJS.CpuUsage): number {
  const { user, system } = process.threadCpuUsage(from);
  return (user + system) / 1000;
}
function spentOn(run: () => unknown): number {
  const from = process.threadCpuUsage();
  run();
  return spentSince(from);
}

let kept = 0;
function plainJob(): void {
  for (let i = 0; i < 30_000_000; i++) kept = (Math.imul(kept, 31) + i) | 0;
}
let plain: number | null = null;
/** The processor's time for some work, in ms, as plain jobs: see workOf. */
export function plainJobs(ms: number): number {
  plain ??= Math.min(...[1, 2, 3].map(() => spentOn(plainJob)));
  return ms / plain;
}

/**
 * How much work `run` is, in plain jobs (one is thirty million small sums): for a check that no text, however it is made,
 * holds ShowSteward up. No clock is read: a busy computer changes nothing, and on a slow one the plain job is as much slower.
 * The least of up to 8 goes, as the first of anything takes more; they end once one is `most` or less, or hopeless.
 */
export function workOf(run: () => unknown, most: number): number {
  let least = Infinity;
  for (let go = 0; go < 8 && least > most && !(least > most * 30 && go > 0); go++) least = Math.min(least, plainJobs(spentOn(run)));
  return least;
}

/** How much work `run` is on this thread, waits left out, and the most of it with nothing else having its turn: in plain jobs too. */
export async function turnsOf(run: () => Promise<unknown>): Promise<{ all: number; most: number }> {
  let most = 0;
  let turn = process.threadCpuUsage();
  let going = true;
  const next = (): void => {
    most = Math.max(most, spentSince(turn));
    turn = process.threadCpuUsage();
    if (going) setImmediate(next);
  };
  setImmediate(next);
  const from = process.threadCpuUsage();
  await run();
  const all = spentSince(from);
  going = false;
  await new Promise<void>((resolve) => setImmediate(resolve));
  return { all: plainJobs(all), most: plainJobs(most) };
}

/** Kept from before a test puts its own time in its place. */
const realLimit = AbortSignal.timeout.bind(AbortSignal);
const realNow = performance.now.bind(performance);
/** So long without a step on, in real time, and nothing more will come. */
const STUCK_MS = 20_000;

/**
 * Waits until nothing is on its way between this test's own servers and the code it tests, over HTTP, HTTPS, a WebSocket or a
 * named pipe, nor to or from the disk, and what came has been acted on: with a pretend clock, so that no answer is overtaken by
 * time however slow the computer is. What a server hasn't answered yet, on purpose, isn't waited for. Both ends have to be in
 * this process. `threads`: our own threads and programs have to be done as well (at-work.ts). It gives up when nothing has moved
 * for a while, however long the whole of it takes: a thousand songs are read one after another, on a computer that is busy.
 * `apart`: what this process is connected to is another program now, and whoever moves its time sees to what is between the two.
 * `now`: for its own test.
 */
export async function networkAtRest({ threads = false, now = realNow, apart = (): boolean => false } = {}): Promise<void> {
  let last = "";
  let since = now();
  for (let turns = 0; turns < 20; turns++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    const what = (apart() ? notSentYet() : onItsWay()) ?? beside() ?? (threads ? working() : null);
    if (what === null) {
      last = "";
      continue;
    }
    const at = `${finishedEver()} ${what}`;
    if (at !== last) [last, since] = [at, now()];
    else if (now() - since > STUCK_MS) throw new Error(`Nothing came to rest: ${what}`);
    turns = -1;
  }
}

/**
 * A port nothing uses now, with room for the next ones up, which are tried when it is taken. Near the top the mixer begins again
 * at its usual one, and there the installed ShowSteward may be.
 */
export async function freePort(): Promise<number> {
  const tooHigh: Server[] = [];
  for (;;) {
    const server = createServer().listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    tooHigh.push(server);
    if (port >= 64_900) continue;
    await Promise.all(tooHigh.map((one) => new Promise((resolve) => one.close(resolve))));
    return port;
  }
}

/** What is so once nothing is on its way any more: looked at once. */
export async function atRest(check: () => unknown): Promise<void> {
  await networkAtRest();
  await check();
}

/** For a client of the Core's (createIpcClient): it waits for each answer for as long as the test does. */
export const patient = { requestTimeoutMs: 2 ** 31 - 1, helloTimeoutMs: 2 ** 31 - 1 } as const;

let current: PretendTime | null = null;

/**
 * Waits for `check` to be true, or for the assertions in it to pass, looking again each time something may have gone on. It has
 * no limit of its own: the test's is the only one, and a test that ran out of it says what was still waited for.
 */
export async function until(check: () => unknown): Promise<void> {
  let missing: unknown;
  let over = false;
  TestRunner.getCurrentTest<RunnerTestCase | undefined>()?.context.onTestFinished(() => {
    if (!over) console.error("Still waited for when the test ended:", missing);
    over = true;
  });
  const met = async (): Promise<boolean> => {
    try {
      if ((await check()) !== false) return true;
      missing = check.toString();
    } catch (err) {
      missing = err;
    }
    return over;
  };
  for (let looks = 0; looks < 1_000 || current; looks++) {
    if (await met()) return void (over = true);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  // Another program or thread has something to do first, and is given the processor for it.
  await vi.waitFor(async () => expect(await met()).toBe(true), { timeout: 2 ** 31 - 1, interval: 5 });
  over = true;
}

// ------------------------------------------------------------ time

export interface PretendTime {
  clock: Clock;
  schedule: Schedule;
  now(): number;
  /** Moves time forward, running each timer due at its time, with everything it set going at rest before the next. */
  advance(ms: number): Promise<void>;
  /**
   * The same for days, and only for them: walked through, a day is every second's timers 86,400 times. As with a laptop's lid shut
   * and opened again: the clock goes on to the next of the long waits, and whatever was due by then goes off once, late. The last
   * minute is walked through, so that what is due there comes at its time.
   */
  leap(ms: number): Promise<void>;
  /** The PC sleeps for so long: nothing runs, and whatever came due meanwhile goes off once, late, in the order it was due. */
  sleeps(ms: number): Promise<void>;
  /** Everything at rest, without moving time. */
  settle(): Promise<void>;
  /** Moves time by a step for as long as it isn't so: at once when it is, and an error after `most`. Without a step nothing is waited for but rest. */
  until: (what: string, met: () => boolean, stepMs?: number, most?: number) => Promise<void>;
  /**
   * What the assertions in `check` say, once everything is at rest, and after each step of time that has to pass for it. For what
   * ShowSteward does of itself a while later; give `most` when how long is part of what is tested, and `Infinity` when another
   * program or thread, or the system's own watching of files, has to do something: its turn can't be seen, only its answer.
   */
  sees(check: () => unknown, stepMs?: number, most?: number): Promise<void>;
  /** Moves time until `work` is done, for work that waits on timers of its own. Gives its answer. */
  during<T>(work: T | Promise<T>, stepMs?: number): Promise<T>;
  /** The same thing, with time moved for as long as anything asked of it takes. */
  driven<T extends object>(it: T, stepMs?: number): T;
  /** Real time again. Done by itself when the test ends. */
  restore(): void;
}

/** What has a clock of its own and moves with the pretend one: the pages a scenario has open in a browser (tests/features). */
export interface Alongside {
  /** Whether anything went on in it since the last look: true when it was at rest all the while. `still`: it was, and has been neither moved nor touched by the test since. */
  rest(still: boolean): Promise<boolean>;
  /** `leap`: whatever is due by then goes off once, at the end of it. */
  move(ms: number, leap?: boolean): Promise<void>;
  /** The most it may be moved at once, so that what its timers ask for is answered in time. Infinity while there is nothing. */
  step(): number;
  /** How long until the next of its own timers goes off, of waits at least `longer` ms long: it is never moved past one, but where it leaps. */
  due?(longer?: number): number;
}

/** Real time again, if a test put a pretend one in its place: first thing in the `afterEach` that closes what it started. */
export const realTime = (): void => current?.restore();

/**
 * Puts a clock that only the test moves in place of this process's own, for code that asks for the time and sets timers itself (a
 * whole Core): `Date`, `performance`, `setTimeout`, `setInterval` and `AbortSignal.timeout`. Node's own insides keep the real
 * one. Don't use `vi.waitFor` or `expect.poll` beside it: they would move it.
 *
 * `threads`: no time passes while a thread or program of ours is at work either (at-work.ts), so none is given up on because the
 * computer is slow. Not for a test that holds one back on purpose, to see it given up on. `alongside`: moved and waited for too.
 */
export function pretendTime(
  start = Date.UTC(2026, 11, 17, 19),
  options: { threads?: boolean; alongside?: Alongside; apart?: () => boolean } = {},
): PretendTime {
  const { alongside } = options;
  /** `still`: it was at rest, and neither moved nor touched since. */
  const atRest = async (still = false): Promise<void> => {
    do await networkAtRest(options);
    while (alongside && !(await alongside.rest(still)));
  };
  interface Timer {
    /** How long a wait it is. */
    ms: number;
    at: number;
    order: number;
    run: () => void;
  }
  const waiting = new Set<Timer>();
  let order = 0;
  // One asked for before this may have been taken by another program, and is no other end of what is taken here.
  forgetsPipes();
  vi.useFakeTimers({ now: start, toFake: ["Date", "performance"] });
  let now = start;
  const move = (to: number): void => {
    if (to > now) vi.advanceTimersByTime(to - now);
    now = Math.max(now, to);
  };
  const schedule: Schedule = (run, ms) => {
    const wait = Math.max(0, Number(ms) || 0);
    const timer: Timer = { ms: wait, at: now + wait, order: order++, run };
    waiting.add(timer);
    return () => void waiting.delete(timer);
  };

  const real = { setTimeout, clearTimeout, setInterval, clearInterval };
  /** What Node gives for a timer, as far as anyone uses it. */
  const handle = (run: () => void, ms: number, again: boolean): NodeJS.Timeout => {
    let cancel = (): void => undefined;
    const set = (): void => {
      cancel = schedule(
        () => {
          // As Node does: what the timer runs may stop it.
          if (again) set();
          run();
        },
        Math.max(1, ms),
      );
    };
    set();
    const timer = {
      ref: () => timer,
      unref: () => timer,
      hasRef: () => true,
      refresh: () => (cancel(), set(), timer),
      close: () => (cancel(), timer),
      cancel: () => cancel(),
      [Symbol.dispose]: () => cancel(),
    };
    return timer as unknown as NodeJS.Timeout;
  };
  const stop = (timer: unknown, stopReal: (timer: never) => void): void => {
    const own = (timer as { cancel?: () => void } | null | undefined)?.cancel;
    if (own) own();
    else if (timer !== undefined && timer !== null) stopReal(timer as never);
  };
  /** Node's own `fetch` sets its timers by the same names, and so does what drives a browser or the whole app: those stay real, or nothing would be sent. */
  const byNode = (): boolean =>
    /^\s*at .*(node:internal|[\\/]playwright-core[\\/]|[\\/]tests[\\/]plan[\\/]support[\\/])/.test(new Error().stack?.split("\n")[3] ?? "");
  const made =
    (again: boolean, realOne: (run: () => void, ms: number) => NodeJS.Timeout) =>
    (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]): NodeJS.Timeout =>
      byNode() ? realOne(() => run(...args), ms) : handle(() => run(...args), ms, again);
  globalThis.setTimeout = made(false, real.setTimeout) as unknown as typeof setTimeout;
  globalThis.setInterval = made(true, real.setInterval) as unknown as typeof setInterval;
  globalThis.clearTimeout = (timer: unknown) => stop(timer, real.clearTimeout);
  globalThis.clearInterval = (timer: unknown) => stop(timer, real.clearInterval);
  AbortSignal.timeout = (ms) => {
    const late = new AbortController();
    schedule(() => late.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")), ms);
    return late.signal;
  };

  let pretending = true;
  const restore = (): void => {
    if (!pretending) return;
    pretending = false;
    current = null;
    Object.assign(globalThis, {
      setTimeout: real.setTimeout,
      clearTimeout: real.clearTimeout,
      setInterval: real.setInterval,
      clearInterval: real.clearInterval,
    });
    AbortSignal.timeout = realLimit;
    vi.useRealTimers();
  };
  TestRunner.getCurrentTest<RunnerTestCase | undefined>()?.context.onTestFinished(restore);

  /** On to then in one go: whatever was due by then goes off once, late. */
  const late = async (to: number): Promise<void> => {
    const passed = to - now;
    move(to);
    await alongside?.move(passed, true);
    const missed = [...waiting].filter(({ at }) => at <= now).sort((a, b) => a.at - b.at || a.order - b.order);
    for (const timer of missed) {
      // One before it may have stopped it.
      if (!waiting.delete(timer)) continue;
      timer.run();
      await atRest();
    }
    await atRest();
  };
  const time: PretendTime = {
    clock: { now: () => new Date(now), steady: () => now },
    schedule,
    now: () => now,
    async advance(ms) {
      const [begun, end] = [now, now + ms];
      await atRest();
      for (;;) {
        let due: Timer | null = null;
        for (const timer of waiting) if (timer.at <= end && (!due || timer.at < due.at || (timer.at === due.at && timer.order < due.order))) due = timer;
        // In the middle of a long while nobody looks: bigger steps do.
        const middle = now - begun >= 5_000 && end - now >= 5_000;
        const to = Math.min(due?.at ?? end, now + Math.min((alongside?.step() ?? Infinity) * (middle ? 4 : 1), alongside?.due?.() ?? Infinity));
        const passed = to - now;
        move(to);
        if (passed > 0) await alongside?.move(passed);
        if (due?.at === to) {
          // What came in while a page was moved may have called it off.
          if (waiting.delete(due)) due.run();
        } else if (to === end && !alongside) break;
        await atRest(passed === 0);
        if (due?.at !== to && to === end) break;
      }
    },
    async leap(ms) {
      const walked = Math.min(ms, 60_000);
      const end = now + ms - walked;
      // Those worth a stop: a longer while has fewer, and takes no longer.
      const long = Math.max(10 * 60_000, ms / 50);
      await atRest();
      while (now < end)
        await late(
          Math.min(
            end,
            now + Math.max(1, alongside?.due?.(long) ?? Infinity),
            ...[...waiting].filter((timer) => timer.ms >= long).map(({ at }) => Math.max(at, now + 1)),
          ),
        );
      await time.advance(walked);
    },
    async sleeps(ms) {
      await atRest();
      await late(now + ms);
      // What was put off until just now by what went off: a timer takes a millisecond at least.
      await time.advance(1);
    },
    settle: () => atRest(),
    async until(what, met, stepMs = 0, most = stepMs * 2_000) {
      const end = now + most;
      await time.advance(0);
      while (!met()) {
        if (now >= end) throw new Error(`Waited too long for: ${what}`);
        await time.advance(stepMs);
      }
    },
    async sees(check, stepMs = 250, most = 10 * 60_000) {
      const end = now + most;
      await time.advance(0);
      for (;;) {
        try {
          return void (await check());
        } catch (err) {
          if (now >= end) throw err;
        }
        await time.advance(stepMs);
      }
    },
    async during(work, stepMs = 250) {
      // In what a test tidies up with, too.
      if (!pretending) return work;
      let done = false;
      const over = (): boolean => (done = true);
      Promise.resolve(work).then(over, over);
      const end = now + 60 * 60_000;
      await time.advance(0);
      while (!done && now < end) await time.advance(stepMs);
      return work;
    },
    driven: (it, stepMs) =>
      new Proxy(it, {
        get(of, name) {
          const value: unknown = Reflect.get(of, name);
          if (typeof value !== "function") return value;
          return (...args: unknown[]): unknown => {
            const answer: unknown = Reflect.apply(value, of, args);
            return answer instanceof Promise ? time.during(answer, stepMs) : answer;
          };
        },
      }),
    restore,
  };
  current = time;
  return time;
}
