/**
 * An alert in its look's frame (decision 72, S-O68): the three moments as classes on the body, and the times the CSS reads.
 * It is played from the top each time, so nothing of the alert before it is left, and it can be put at any moment of itself
 * for the Studio's time line: every animation is set to where it would be by then, counted from the moment it began in.
 *
 * An exported theme page plays its look for alerts with this too (../theme-page/widget-looks.ts).
 */
import type { AlertMoment, LookPlay, LookType } from "@showsteward/protocol/widget-look-rules";
import type { LookPage } from "./view.js";

/** The page of a look for alerts, after BASE_CSS: the card's box, with what is in it in the middle. */
export const ALERT_CSS = "body{display:grid;place-items:center;place-content:center}*,::before,::after{box-sizing:border-box}";
/**
 * And of one for a sound's small alert: what is in it is put in the corner it shows in, one part under another, with room
 * round it for a glow (SOUND_ALERT_BOX). In a layer, so whatever the look's own CSS says of the page wins.
 */
export const SOUND_ALERT_CSS =
  "@layer ss{body{display:grid;grid-template-columns:minmax(0,max-content);place-content:start var(--ss-align);box-sizing:border-box;padding:46px}.at-bottom{align-content:end}}";
/**
 * And of an animation (decision 92), which is as big as its stage. Its tags fill what they are in unless its CSS says
 * otherwise. A page that runs no script gives a video its controls, which are never seen here.
 */
export const ANIMATION_CSS =
  "body{position:relative}*,::before,::after{box-sizing:border-box}ss-effect,ss-video{display:block;position:absolute;inset:0;pointer-events:none}ss-sound{display:none}" +
  "ss-video>video{display:block;width:100%;height:100%}video::-webkit-media-controls{display:none!important}" +
  "[data-blank]{display:none!important}[data-card]{transition:opacity 250ms ease}[data-covered]{opacity:0!important}[data-covered] *{visibility:hidden!important}[data-at-once]{transition:none}";
/** What a kind's page starts with, after BASE_CSS. */
export const playedCss = (type: LookType | "animation"): string =>
  type === "animation"
    ? ANIMATION_CSS
    : type === "alert"
      ? `${ALERT_CSS}ss-effect,ss-sound,ss-video{display:none}`
      : type === "sound-alert"
        ? SOUND_ALERT_CSS
        : "";

/** Movement written in a drawing goes by a clock of the drawing's own, and not with the CSS's animations. */
export const MOVES_ITSELF = "animate,animateTransform,animateMotion,set";

type Times = Pick<LookPlay, "lengthMs" | "inMs" | "outMs" | "stays">;

export interface Moments {
  play(times: Times, at: number, held: boolean): void;
  /** To this moment of the alert it has. */
  seek(at: number, held: boolean): void;
  /** One that stays until it is hidden goes out now. */
  leave(): void;
  /** What `read` makes of it half-way through, before anything of that is seen: it is back where it was straight after. */
  halfWay<T>(read: () => T): T | null;
  /** How far into the alert it is, and whether it is held there; null between two. */
  where(): { readonly at: number; readonly held: boolean; readonly lengthMs: number } | null;
  /** Nothing is on show, and nothing in it is drawn or moves. */
  rest(): void;
}

export function createMoments(
  /** The page it is drawn on (view.ts). */
  { root, animations }: Pick<LookPage, "root" | "animations">,
  /** Its timers and clock: the page's own where the frame may run none. */
  win: Pick<Window, "setTimeout" | "clearTimeout" | "performance">,
  setMoment: (moment: AlertMoment | null) => void,
  /** Round a change that comes by itself: before it, and once it is laid out. */
  busy: (on: boolean) => void = () => undefined,
): Moments {
  let times: Times | null = null;
  let timer = 0;
  /** When it began, by the clock. */
  let began = 0;
  /** Where it was stopped. */
  let stopped: number | null = null;

  const seconds = (ms: number): string => `${Math.round(ms) / 1000}s`;
  /** Nothing in it can undo this, whatever its own CSS says. */
  const draw = (on: boolean): void => {
    if (on) root.style.removeProperty("display");
    else root.style.setProperty("display", "none", "important");
  };
  /** The clocks of the drawings in it: at this moment, and going on or not. */
  const setDrawings = (at: number, held: boolean): void => {
    if (!root.querySelector(MOVES_ITSELF)) return;
    for (const svg of root.querySelectorAll("svg")) {
      svg.setCurrentTime(Math.max(0, at) / 1000);
      if (held) svg.pauseAnimations();
      else svg.unpauseAnimations();
    }
  };
  /** What each moment starts at. One that stays has no way out until it is told. */
  const starts = ({ lengthMs, inMs, outMs, stays }: Times): readonly (readonly [AlertMoment, number])[] => [
    ["coming-in", 0],
    ["on-show", inMs],
    ...(stays ? [] : [["going-out", Math.max(inMs, lengthMs - outMs)] as const]),
  ];

  const wait = (after: number): void => {
    win.clearTimeout(timer);
    if (!times) return;
    const next = starts(times).find(([, at]) => at > after);
    if (!next) return;
    const [moment, at] = next;
    timer = win.setTimeout(
      () => {
        busy(true);
        setMoment(moment);
        void root.offsetHeight;
        busy(false);
        wait(at);
      },
      Math.max(0, began + at - win.performance.now()),
    );
  };

  const seek = (at: number, held: boolean): void => {
    if (!times) return;
    win.clearTimeout(timer);
    // Not drawn and drawn again: every animation is gone, and starts from the top.
    draw(false);
    void root.offsetHeight;
    setMoment("coming-in");
    draw(true);
    began = win.performance.now() - at;
    stopped = held ? at : null;
    if (at > 0 || held) {
      const since = new Map<Animation, number>();
      const put = (to: number): void => {
        for (const [animation, from] of since) if (animation.playState !== "idle") animation.currentTime = Math.max(0, to - from);
      };
      for (const [moment, from] of starts(times)) {
        if (from > at) break;
        put(from);
        setMoment(moment);
        for (const animation of animations()) {
          if (since.has(animation)) continue;
          since.set(animation, from);
          animation.pause();
        }
      }
      put(at);
      // One that is over would start again from the top.
      if (!held)
        for (const animation of since.keys())
          if (animation.playState === "paused" && Number(animation.currentTime) < Number(animation.effect?.getComputedTiming().endTime ?? 0)) animation.play();
    }
    setDrawings(at, held);
    if (!held) wait(at);
  };
  const where = (): ReturnType<Moments["where"]> => times && { at: stopped ?? win.performance.now() - began, held: stopped !== null, lengthMs: times.lengthMs };

  draw(false);
  return {
    play(next, at, held) {
      times = next;
      root.style.setProperty("--alert-length", seconds(next.lengthMs));
      root.style.setProperty("--alert-in", seconds(next.inMs));
      root.style.setProperty("--alert-out", seconds(next.outMs));
      seek(at, held);
    },
    seek,
    halfWay(read) {
      const now = where();
      if (!now) return null;
      seek(now.lengthMs / 2, true);
      const found = read();
      seek(now.at, now.held);
      return found;
    },
    where,
    leave() {
      if (!times) return;
      win.clearTimeout(timer);
      setMoment("going-out");
    },
    rest() {
      times = null;
      win.clearTimeout(timer);
      draw(false);
      setDrawings(0, true);
      setMoment(null);
    },
  };
}
