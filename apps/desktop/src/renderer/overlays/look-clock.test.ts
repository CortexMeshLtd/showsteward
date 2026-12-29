/**
 * A pretend clock for the overlay page and the closed frames in it, for the tests that try looks in a real browser. Not a test
 * file itself: Vitest runs only `*.unit.test.ts` and `*.int.test.ts`, and the `.test.` in its name keeps it out of the packed app.
 *
 * Time only goes on when a test says so (`forward`, `within`), a sixtieth of a second with each picture the browser really
 * draws. The page, its frames and everything their CSS animates go on together: the next step waits until each frame has done
 * this one, however long that takes. So a slow computer takes longer over a test and sees exactly the same in it.
 */
import type { BrowserContext, Frame, Page } from "@playwright/test";

/** What `pretend` puts in the page. */
interface LookClock {
  now(): number;
  /** Gives back what it says afterwards. */
  run(ms: number): Promise<number>;
  /** Pictures the page may draw while a frame hasn't done its step; then it goes on without that one, until it is heard of again. */
  patience: number;
}
const FRAME_MS = 1_000 / 60;

/** Runs in every page and frame, before anything of theirs. */
function pretend(frameMs: number): void {
  const real = {
    frame: window.requestAnimationFrame.bind(window),
    time: () => Number(Object.getOwnPropertyDescriptor(AnimationTimeline.prototype, "currentTime")!.get!.call(document.timeline) ?? 0),
  };
  let now = 0;

  // ---------- timers ----------
  let ids = 0;
  const timers = new Map<number, { at: number; readonly every: number | null; readonly run: () => void }>();
  let frames = new Map<number, (time: number) => void>();
  const attempt = (run: () => void): void => {
    try {
      run();
    } catch (error) {
      reportError(error);
    }
  };
  const wait =
    (again: boolean) =>
    (run: (...given: unknown[]) => void, ms = 0, ...given: unknown[]): number => {
      const every = Math.max(1, Number(ms) || 0);
      timers.set(++ids, { at: now + every, every: again ? every : null, run: () => run(...given) });
      return ids;
    };
  const forget = (id: number): void => void timers.delete(id);
  Object.assign(window, {
    setTimeout: wait(false),
    setInterval: wait(true),
    clearTimeout: forget,
    clearInterval: forget,
    requestAnimationFrame(run: (time: number) => void) {
      frames.set(++ids, run);
      return ids;
    },
    cancelAnimationFrame: (id: number) => void frames.delete(id),
  });
  performance.now = () => now;
  Object.defineProperty(document.timeline, "currentTime", { get: () => now });

  // ---------- what the CSS animates ----------
  /** Animations that as good as stand still but for our steps, and how fast each should go. Not quite: one at no speed can't be finished. */
  const held = new WeakMap<Animation, number>();
  const SLOWLY = 1e-6;
  /** This page's trees: what is in shadow roots, and in frames this page may reach into, which have no clock of their own. */
  const trees = (root: Document | ShadowRoot = document): (Document | ShadowRoot)[] => {
    const found = [root];
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) found.push(...trees(element.shadowRoot));
      const inside = element.localName === "iframe" ? (element as HTMLIFrameElement).contentDocument : null;
      if (inside && !runsScripts(element)) found.push(...trees(inside));
    }
    return found;
  };
  const running = (): Animation[] => [...new Set(trees().flatMap((tree) => tree.getAnimations()))].filter((a) => a.playState === "running");
  let stood = real.time();
  /** Takes hold of those that have begun. One that ran by itself since the last step is at its start. */
  const hold = (): void => {
    const since = real.time() - stood;
    for (const animation of running()) {
      if (held.has(animation)) continue;
      const { playbackRate, currentTime } = animation;
      held.set(animation, playbackRate);
      animation.playbackRate = playbackRate * SLOWLY;
      if (currentTime !== null && Number(currentTime) <= since) animation.currentTime = 0;
    }
  };
  const moveOn = (ms: number): void => {
    for (const animation of running()) {
      const rate = held.get(animation);
      if (rate === undefined || animation.currentTime === null) continue;
      const at = Number(animation.currentTime) + ms * rate;
      const end = Number(animation.effect?.getComputedTiming().endTime ?? 0);
      animation.currentTime = Math.min(end, Math.max(0, at));
    }
  };

  // ---------- a step ----------
  const step = (ms: number): void => {
    const to = now + ms;
    hold();
    for (;;) {
      const [next] = [...timers].filter(([, { at }]) => at <= to).sort(([a, x], [b, y]) => x.at - y.at || a - b);
      if (!next) break;
      const [id, timer] = next;
      now = Math.max(now, timer.at);
      if (timer.every === null) timers.delete(id);
      else timer.at += timer.every;
      attempt(timer.run);
    }
    now = to;
    moveOn(ms);
    const due = frames;
    frames = new Map();
    for (const run of due.values()) attempt(() => run(now));
    hold();
    stood = real.time();
  };

  // ---------- the frames, each told by the page it is in ----------
  /** A closed frame without scripts has no clock: this page's moves it. */
  function runsScripts(frame: Element): boolean {
    const sandbox = frame.getAttribute("sandbox");
    return sandbox === null || sandbox.includes("allow-scripts");
  }
  type Told = "here" | "owes" | "lost";
  const told = new Map<MessageEventSource, Told>();
  let heard = (): void => undefined;
  window.addEventListener("message", (event) => {
    const { lookStep, lookDone } = (typeof event.data === "object" && event.data !== null ? event.data : {}) as { lookStep?: number; lookDone?: boolean };
    if (lookStep === undefined && lookDone === undefined) return;
    event.stopImmediatePropagation();
    if (lookDone) {
      told.set(event.source!, "here");
      heard();
    } else if (event.source === window.parent) {
      step(lookStep!);
      window.parent.postMessage({ lookDone: true }, "*");
    }
  });
  if (window !== window.top) {
    // An empty page is only what is there before the real one.
    if (location.href !== "about:blank") window.parent.postMessage({ lookDone: true }, "*");
    return;
  }

  const inside = (): Window[] =>
    trees()
      .flatMap((tree) => [...tree.querySelectorAll("iframe")])
      .filter(runsScripts)
      .flatMap((frame) => frame.contentWindow ?? []);
  /** Until each frame there is has loaded and done what it was told. */
  const inStep = async (): Promise<void> => {
    for (let drawn = 0; ;) {
      const behind = inside().filter((frame) => !["here", "lost"].includes(told.get(frame) ?? ""));
      if (behind.length === 0) return;
      if (drawn > clock.patience) for (const frame of behind) told.set(frame, "lost");
      drawn += await Promise.race([new Promise<number>((done) => real.frame(() => done(1))), new Promise<number>((done) => (heard = () => done(0)))]);
    }
  };
  let last: Promise<unknown> = Promise.resolve();
  const clock: LookClock = {
    now: () => now,
    patience: Infinity,
    run(ms) {
      const go = async (): Promise<number> => {
        for (let left = Math.max(1, Math.round(ms / frameMs)); left > 0; left--) {
          await new Promise(real.frame);
          await inStep();
          step(frameMs);
          for (const frame of inside()) {
            const was = told.get(frame);
            if (was === undefined) continue;
            if (was === "here") told.set(frame, "owes");
            frame.postMessage({ lookStep: frameMs }, "*");
          }
        }
        await inStep();
        return now;
      };
      const mine = last.then(go);
      last = mine.catch(() => undefined);
      return mine;
    },
  };
  Object.assign(window, { lookClock: clock });
}

/** Gives every page of this context, and every frame in them, the pretend clock. Before its first page is opened. */
export const withPretendClock = (context: BrowserContext): Promise<unknown> => context.addInitScript(pretend, FRAME_MS);

type WithClock = typeof globalThis & { lookClock: LookClock };

/** Lets this much time pass in the page and everything in it. */
export const forward = (page: Page, ms: number): Promise<number> => page.evaluate((time) => (globalThis as WithClock).lookClock.run(time), ms);

/**
 * From here on something in the page may stand still for good. The page goes on without a frame it hasn't heard of for half a
 * second's worth of its own pictures.
 */
export const mayHang = (page: Page): Promise<void> => page.evaluate(() => void ((globalThis as WithClock).lookClock.patience = 30));

/** Lets time pass in the page until this holds, and fails with what was wrong once `ms` of the page's time has gone by. */
export async function within(page: Page, ms: number, holds: () => unknown): Promise<void> {
  let now = await page.evaluate(() => (globalThis as WithClock).lookClock.now());
  const end = now + ms;
  for (;;) {
    try {
      await holds();
      return;
    } catch (error) {
      if (now >= end) throw error;
    }
    now = await forward(page, FRAME_MS);
  }
}

/** Once every picture in that frame has come or been refused, and what that set off has run. */
export const picturesSettled = (frame: Frame): Promise<void> =>
  frame.evaluate(async () => {
    const all = [...document.images].filter((image) => !image.complete);
    await Promise.all(all.map((image) => new Promise((done) => ["load", "error"].forEach((type) => image.addEventListener(type, done)))));
    const { port1, port2 } = new MessageChannel();
    await new Promise((done) => {
      port1.onmessage = done;
      port2.postMessage(null);
    });
  });
