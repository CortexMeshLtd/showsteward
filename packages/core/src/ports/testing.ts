/** Stand-ins and measures for tests, other modules' too. Never in the shipped app (packaging stops on one). */
import { subscribe } from "node:diagnostics_channel";
import { once } from "node:events";
import { createServer, type Server, type Socket } from "node:net";
import { expect, TestRunner, vi, type RunnerTestCase } from "vitest";
import type { Clock, Schedule } from "./index.js";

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

// ------------------------------------------------------------ the network between a test's own servers and what it tests

/** One end of a connection in this process. */
interface End {
  socket: Socket;
  /** "from>to", by port, once it is connected; a named pipe has none. */
  name: string | null;
  peer: string | null;
}
const ends = new Set<End>();
/** Named pipes have no port to know the other end by: each one taken is the longest waiting of those asked for. */
let pipes = 0;
const pipesAsked: End[] = [];
const isPipe = (socket: Socket): boolean => (socket as unknown as { _handle?: object | null })._handle?.constructor.name === "Pipe";
function follow(socket: Socket, asked: boolean): void {
  const end: End = { socket, name: null, peer: null };
  const named = (): void => {
    if (socket.remotePort !== undefined) {
      end.name = `${socket.localPort}>${socket.remotePort}`;
      end.peer = `${socket.remotePort}>${socket.localPort}`;
      return;
    }
    if (asked) {
      if (end.name === null) pipesAsked.push(end);
      return;
    }
    // On a Mac the one taken can be told of before the one that asked hears that it is connected.
    const other = pipesAsked.shift() ?? [...ends].find((one) => one.name === null && one.socket.connecting && isPipe(one.socket));
    if (!other) return;
    end.name = other.peer = `pipe ${++pipes} taken`;
    end.peer = other.name = `pipe ${pipes} asked`;
  };
  if (asked) socket.once("connect", named);
  else named();
  ends.add(end);
}
// Node tells of every socket it makes, whoever asked for it (fetch, ws, http, https).
subscribe("net.client.socket", (message) => follow((message as { socket: Socket }).socket, true));
subscribe("net.server.socket", (message) => follow((message as { socket: Socket }).socket, false));

// A fetch asked for and not yet sent: on a connection kept from the last one, that takes a moment in which nothing else goes on.
const unsent = new Set<unknown>();
const ofRequest = (message: unknown): unknown => (message as { request: unknown }).request;
subscribe("undici:request:create", (message) => unsent.add(ofRequest(message)));
subscribe("undici:client:sendHeaders", (message) => unsent.delete(ofRequest(message)));
subscribe("undici:request:error", (message) => unsent.delete(ofRequest(message)));

/** Bytes as they are on the wire: a TLS client counts them before they are encrypted, and the connection under it after. */
function onTheWire(socket: Socket): { sent: number; got: number } {
  const under = (socket as unknown as { _handle?: { _parent?: { bytesRead: number; bytesWritten: number } } })._handle?._parent;
  return { sent: under?.bytesWritten ?? socket.bytesWritten, got: under?.bytesRead ?? socket.bytesRead };
}

/** Nobody is reading what comes in at this end: never begun, or paused, or what it has read already is still there (`fetch` always reads by asking). */
const unwanted = (socket: Socket): boolean => socket.readableFlowing !== true && (socket.listenerCount("readable") === 0 || socket.readableLength > 0);

/** What is on its way now: a request about to be sent, a connection being made or ending, or bytes one end has sent and the other hasn't read. Null: nothing. */
function onItsWay(): string | null {
  if (unsent.size > 0) return "a request not sent yet";
  const byName = new Map([...ends].flatMap((end) => (end.name === null ? [] : [[end.name, end] as const])));
  for (const end of ends) {
    const { socket, name, peer } = end;
    if (name === null) {
      // One to another program is nothing to wait for here.
      if (socket.destroyed) ends.delete(end);
      else if (socket.connecting) return "a connection being made";
      continue;
    }
    const other = byName.get(peer ?? "");
    if (!other) {
      if (!socket.destroyed) return `a connection ${name} the other end hasn't taken`;
      ends.delete(end);
    } else if (socket.destroyed && other.socket.destroyed) {
      ends.delete(end);
      ends.delete(other);
    } else if (unwanted(other.socket)) {
      continue; // Like an answer not given yet.
    } else if (socket.destroyed) return `the end of ${name}`;
    else if (onTheWire(socket).sent !== onTheWire(other.socket).got) return `bytes sent by ${name}`;
  }
  return null;
}

/** The disk, or a computer's address: asked for, and not back yet. */
const beside = (): string | null => process.getActiveResourcesInfo().find((r) => /^(FSReq|GetAddrInfo)/.test(r)) ?? null;

/** Kept from before a test puts its own time in its place. */
const realLimit = AbortSignal.timeout.bind(AbortSignal);

/**
 * Waits until nothing is on its way between this test's own servers and the code it tests, over HTTP, HTTPS, a WebSocket or a
 * named pipe, nor to or from the disk, and what came has been acted on: with a pretend clock, so that no answer is overtaken by
 * time however slow the computer is. What a server hasn't answered yet, on purpose, isn't waited for. Both ends have to be in
 * this process.
 */
export async function networkAtRest(): Promise<void> {
  const tooLong = realLimit(20_000);
  for (let turns = 0; turns < 20; turns++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    const what = onItsWay() ?? beside();
    if (what === null) continue;
    if (tooLong.aborted) throw new Error(`The network never came to rest: ${what}`);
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

/** Real time again, if a test put a pretend one in its place: first thing in the `afterEach` that closes what it started. */
export const realTime = (): void => current?.restore();

/**
 * Puts a clock that only the test moves in place of this process's own, for code that asks for the time and sets timers itself (a
 * whole Core): `Date`, `performance`, `setTimeout`, `setInterval` and `AbortSignal.timeout`. Node's own insides keep the real
 * one. Don't use `vi.waitFor` or `expect.poll` beside it: they would move it.
 */
export function pretendTime(start = Date.UTC(2026, 11, 17, 19)): PretendTime {
  interface Timer {
    at: number;
    order: number;
    run: () => void;
  }
  const waiting = new Set<Timer>();
  let order = 0;
  // One asked for before this may have been taken by another program, and is no other end of what is taken here.
  pipesAsked.length = 0;
  vi.useFakeTimers({ now: start, toFake: ["Date", "performance"] });
  let now = start;
  const move = (to: number): void => {
    if (to > now) vi.advanceTimersByTime(to - now);
    now = Math.max(now, to);
  };
  const schedule: Schedule = (run, ms) => {
    const timer: Timer = { at: now + Math.max(0, Number(ms) || 0), order: order++, run };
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
  /** Node's own `fetch` sets its timers by the same names: those stay real, or nothing would be sent. */
  const byNode = (): boolean => /^\s*at .*node:internal/.test(new Error().stack?.split("\n")[3] ?? "");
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

  const time: PretendTime = {
    clock: { now: () => new Date(now), steady: () => now },
    schedule,
    now: () => now,
    async advance(ms) {
      const end = now + ms;
      await networkAtRest();
      for (;;) {
        let due: Timer | null = null;
        for (const timer of waiting) if (timer.at <= end && (!due || timer.at < due.at || (timer.at === due.at && timer.order < due.order))) due = timer;
        if (!due) break;
        waiting.delete(due);
        move(due.at);
        due.run();
        await networkAtRest();
      }
      move(end);
    },
    settle: networkAtRest,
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
