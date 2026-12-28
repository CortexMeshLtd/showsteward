/**
 * S-O33's Checks: how smoothly a look runs while it moves, and what holds it back. Its frames are counted while everything in
 * it moves, and again while the very same picture stands still: so a slow PC, or a preview that is drawn 30 times a second,
 * isn't held against it. When it does drop frames it is tried without its blurs, filters, shadows and the like, one at a time, and
 * a cause is only named when it ran better without.
 *
 * Only the Studio's preview asks for it, never a page on stream. It takes under two seconds, and longer for one that is slow: about eight on
 * a fast PC.
 */
import { LOOK_CAUSE_NAME, LOOK_LIMITS, lookDrops, lookKindOf, type LookCause, type LookMoves, type LookType } from "@showsteward/protocol/widget-look-rules";
import { countFrames, touching } from "../looks/count-frames.js";
import { setVars } from "./build.js";
import { MOVES_ITSELF } from "./moments.js";
import type { LookView } from "./view.js";

const { countMs, stillMs, stills, pairs, settleMs, settleFrames, causes: MOST_TRIED } = LOOK_LIMITS.move;
const { betterBy } = LOOK_LIMITS.slow;
/** Stronger than anything a look's own CSS can say, but for "!important" in a style attribute. */
const ALL = ["", "::before", "::after"].map((part) => `:is(*,#ss#ss#ss)${part}`).join();
const STILL = `${ALL}{animation-play-state:paused!important;transition:none!important}`;
const WITHOUT: Readonly<Record<Exclude<LookCause, "moves">, string>> = {
  backdrop: `${ALL}{backdrop-filter:none!important}`,
  blur: `${ALL}{filter:none!important}`,
  filter: `${ALL}{filter:none!important}`,
  shadow: `${ALL}{box-shadow:none!important;text-shadow:none!important}`,
};
/** Moving any other makes a browser lay out or paint for every frame. */
const CHEAP: ReadonlySet<string> = new Set(["transform", "translate", "rotate", "scale", "opacity", "offset", "easing", "composite", "computedOffset"]);

interface Suspect {
  readonly what: LookCause;
  /** The largest part of the look that has it. */
  on: string;
  size: number;
}

/** `.glow`, `#sky::before` or `svg`: what the streamer would look for in the CSS. */
function nameOf(element: Element, part: string): string {
  const names = [...[...element.classList].map((name) => `.${name}`), ...(element.id ? [`#${element.id}`] : []), element.localName];
  return names.map((name) => `${name}${part}`).find((name) => LOOK_CAUSE_NAME.test(name)) ?? "";
}

const isMoving = (animation: Animation): boolean => animation.playState === "running" || animation.playState === "paused";

/**
 * Its frames while it stands still, by as many counts as it takes. `moving`: its rate while it moved. Nothing is slower
 * standing still than moving, so a count that says so was taken while the browser was still painting what had moved, which takes
 * a slow PC seconds. The count in which it caught up began before it had, so there is one more after that.
 */
export function countStanding(count: Count, moving: number, done: (fps: number) => void): void {
  let best = 0;
  let left = stills;
  let behind = false;
  const next = (): void =>
    count((fps) => {
      best = Math.max(best, fps);
      left--;
      const wasBehind = behind;
      behind = lookDrops({ fps, still: moving });
      if (left > 0 && (behind || wasBehind)) next();
      else done(best);
    });
  next();
}

/** One count. */
type Count = (then: (fps: number) => void) => void;

/**
 * How it runs while it moves, beside standing still. It only drops frames when its best while moving is under its worst standing
 * still, in `pairs` turns of each: where the rate goes up and down by itself (GitHub's Mac, or a PC with a game on), one turn of
 * standing still blamed 6 of 27 looks that were fine, and three blamed none (2026-12-28). One that keeps up has one turn.
 */
export function compareRates(moving: Count, still: (moved: number, then: (fps: number) => void) => void, done: (fps: number, rest: number) => void): void {
  let best = 0;
  let worst = Infinity;
  let left = pairs;
  const next = (): void =>
    moving((moved) =>
      still(moved, (rest) => {
        best = Math.max(best, moved);
        worst = Math.min(worst, rest);
        if (--left > 0 && lookDrops({ fps: best, still: worst })) next();
        else done(best, worst);
      }),
    );
  next();
}

export interface Smooth {
  /** Null: it isn't being drawn, or was told something else meanwhile. */
  measure(done: (moves: LookMoves | null) => void): void;
  /** It is being moved about, so nothing in it is where it will be. */
  readonly busy: () => boolean;
  /** Something else is asked of the look now, which wins. */
  stop(): void;
}

export function createSmooth(win: Window, { root, body, type, view }: { root: HTMLElement; body: HTMLElement; type: LookType; view: LookView }): Smooth {
  const doc = root.ownerDocument;
  const { moments } = view;
  let running: { readonly end: (moves: LookMoves | null) => void } | null = null;

  /** Everything the CSS animates begins again, and what slides to a value does so from nothing. */
  const fromTheTop = (): void => {
    const last = view.last();
    // Credits would roll from their first line again: they are moving as it is.
    if (!last || last.away || last.start) return;
    root.style.setProperty("display", "none", "important");
    void root.offsetHeight;
    root.style.removeProperty("display");
    setVars(root, Object.fromEntries(Object.keys(last.vars).map((name) => [name, 0])));
    void body.offsetHeight;
    const { classes } = lookKindOf(type);
    view.show({ ...last, pulse: ["new", "coming"].filter((name) => Object.hasOwn(classes, name)) }, true);
  };

  /** What may be slow in it, the likeliest first. */
  const suspects = (): Suspect[] => {
    const found = new Map<LookCause, Suspect>();
    const add = (what: LookCause, element: Element, part: string): void => {
      const { width, height } = element.getBoundingClientRect();
      const size = width * height;
      const known = found.get(what);
      if (!known || size > known.size) found.set(what, { what, on: nameOf(element, part), size });
    };
    for (const element of body.querySelectorAll("*"))
      for (const part of ["", "::before", "::after"]) {
        const style = win.getComputedStyle(element, part || null);
        if (part && (style.content === "none" || style.content === "normal")) continue;
        if (style.backdropFilter && style.backdropFilter !== "none") add("backdrop", element, part);
        if (style.filter && style.filter !== "none") add(/\bblur\(/.test(style.filter) ? "blur" : "filter", element, part);
        if (style.boxShadow !== "none" || style.textShadow !== "none") add("shadow", element, part);
      }
    for (const animation of costly()) {
      const { target, pseudoElement } = animation.effect as KeyframeEffect;
      if (target) add("moves", target, pseudoElement ?? "");
    }
    // The same style is taken away for both, so one of them is enough.
    if (found.has("blur")) found.delete("filter");
    return (["blur", "filter", "backdrop", "moves", "shadow"] as const).flatMap((what) => found.get(what) ?? []).slice(0, MOST_TRIED);
  };
  const costly = (): Animation[] =>
    doc.getAnimations().filter((animation) => {
      const { effect } = animation;
      return (
        isMoving(animation) && effect instanceof KeyframeEffect && effect.getKeyframes().some((frame) => Object.keys(frame).some((name) => !CHEAP.has(name)))
      );
    });

  return {
    measure(done) {
      running?.end(null);
      const last = view.last();
      const was = moments?.where() ?? null;
      if (!last || last.away || (moments && !was) || win.innerWidth === 0 || win.innerHeight === 0) return done(null);

      const touch = touching(doc);
      const style = doc.createElement("style");
      doc.head.append(style);
      let stopCount = (): void => undefined;
      let restore = false;
      let moved = false;
      const mine = {
        end(moves: LookMoves | null) {
          if (running !== mine) return;
          running = null;
          stopCount();
          touch.remove();
          style.remove();
          // Told something else: that says where it is now.
          if (moves && was?.held && moments) moments.seek(was.at, true);
          else if (moves && restore) fromTheTop();
          done(moves);
        },
      };
      running = mine;

      const count = (ms: number, then: (fps: number) => void): void => {
        stopCount = countFrames(
          win,
          ms,
          ({ frames, ms: took }) => {
            if (running !== mine) return;
            // Nobody draws it at the moment.
            if (frames === 0) mine.end(null);
            else then((frames * 1_000) / took);
          },
          touch.next,
        );
      };
      /** Its worst rate while it moves. An alert held in the Studio's time line plays its way in, and then its middle. */
      const moving = (then: (fps: number) => void, prepare: () => void = () => undefined): void => {
        const parts: (() => void)[] =
          was?.held && moments ? [() => moments.seek(0, false), () => moments.seek(was.lengthMs / 2, false)] : moments ? [() => undefined] : [fromTheTop];
        let worst = Infinity;
        const next = (): void => {
          const part = parts.shift();
          if (!part) return then(worst);
          part();
          moved ||= doc.getAnimations().some(isMoving) || body.querySelector(MOVES_ITSELF) !== null;
          prepare();
          count(countMs, (fps) => {
            worst = Math.min(worst, fps);
            next();
          });
        };
        next();
      };
      const still = (rate: number, then: (fps: number) => void): void => {
        style.textContent = STILL;
        if (was?.held && moments) moments.seek(was.at, true);
        const drawings = [...body.querySelectorAll("svg")];
        for (const svg of drawings) svg.pauseAnimations();
        const standing = (fps: number): void => {
          style.textContent = "";
          if (!was?.held) for (const svg of drawings) svg.unpauseAnimations();
          then(fps);
        };
        // Frames that were still being painted as it stopped aren't those of the picture that stands still.
        const settled = win.setTimeout(
          () => countStanding((counted) => count(stillMs, counted), rate, standing),
          Math.max(settleMs, (settleFrames * 1_000) / rate),
        );
        stopCount = () => win.clearTimeout(settled);
      };

      const tidy = (fps: number): number => Math.round(fps * 10) / 10;
      const say = (fps: number, rest: number, cause?: LookMoves["cause"]): void => mine.end({ fps: tidy(fps), still: tidy(rest), ...(cause ? { cause } : {}) });
      const without = (fps: number, rest: number): void => {
        const left = suspects();
        const next = (): void => {
          const suspect = left.shift();
          if (!suspect) return say(fps, rest);
          const moves = suspect.what === "moves";
          restore ||= moves;
          if (suspect.what !== "moves") style.textContent = WITHOUT[suspect.what];
          moving(
            (better) => {
              style.textContent = "";
              if (better >= fps * betterBy && suspect.on !== "") say(fps, rest, { what: suspect.what, on: suspect.on });
              // What is still being painted would be held against the one after it.
              else still(better, next);
            },
            () => {
              if (moves) for (const animation of costly()) animation.cancel();
            },
          );
        };
        next();
      };

      compareRates(
        moving,
        (rate, then) =>
          // Nothing in it moves: being drawn for the first time took longer, and that is all.
          still(rate, (rest) => (moved ? then(rest) : say(rest, rest))),
        (fps, rest) => (lookDrops({ fps, still: rest }) ? without(fps, rest) : say(fps, rest)),
      );
    },
    busy: () => running !== null,
    stop() {
      running?.end(null);
    },
  };
}
