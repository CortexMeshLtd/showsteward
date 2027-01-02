/**
 * The real animation player (@showsteward/player) in the Studio's window: the same one OBS uses, loaded on demand
 * (library-stage.tsx). For one thing the overlay's own page can't be asked to draw: an animation as it is being typed (S-O87),
 * and for the small pictures beside an alert.
 *
 * Nothing here plays sound: the window has no audio route to the overlay's sound files.
 */
import { applyStageTheme, browserTimers, builtInLibrary, checkFlashing, playAnimation, type AnimationPlayback, type FlashFinding } from "@showsteward/player";
import { samplesOf, type AnimationDocument, type PlayerTheme } from "@showsteward/protocol";
import type { AlertTimes, ClockCommand } from "../alert-looks/alert-clock.js";
import { stillTime } from "../alerts/alerts-format.js";

type Draws = (onFrame: (time: number, delta: number) => void) => () => void;
const frames: Draws = (onFrame) => {
  let last = performance.now();
  let id = requestAnimationFrame(function loop(time) {
    onFrame(time, time - last);
    last = time;
    id = requestAnimationFrame(loop);
  });
  return () => cancelAnimationFrame(id);
};

/** A built-in animation's document, as this copy's player builds it. */
export function builtInDocument(id: string): AnimationDocument | undefined {
  return builtInLibrary().get(id);
}

/** Fits the stage to its box for as long as it is there. */
function fitted(container: HTMLElement, playback: AnimationPlayback): () => void {
  const observer = new ResizeObserver(() => playback.fit());
  observer.observe(container);
  return () => {
    observer.disconnect();
    playback.stop();
  };
}

export interface LibraryRun {
  /** Plays from the start. */
  play(): void;
  /** Back to the still moment, paused. */
  rest(): void;
  stop(): void;
}

/** Puts `doc` in `container`, paused at a still moment once everything has landed. */
export function startLibraryRun(container: HTMLElement, doc: AnimationDocument): LibraryRun {
  const still = stillTime(doc.durationMs, doc.leavesAt ?? undefined);
  const playback = playAnimation(container, doc, { variables: samplesOf(doc), timers: browserTimers(), frames, autoplay: false, muted: true });
  playback.seek(still);
  return {
    play() {
      playback.seek(0);
      playback.play();
    },
    rest() {
      playback.pause();
      playback.seek(still);
    },
    stop: fitted(container, playback),
  };
}

/** Where words are looked at, of the time when all of them should be there. */
const CUT_AT = [0.35, 0.5, 0.65] as const;

export interface FollowedRun {
  /** Goes where the page's clock is told to be (alert-looks/alert-clock.ts). */
  follow(command: ClockCommand): void;
  /** Whether some of its words are cut off for the whole middle of it, so not only as they go past; null while that isn't known. */
  cut(): boolean | null;
  stop(): void;
}

/** `doc` in `container`, on a clock of its page's. */
export function startFollowedRun(
  container: HTMLElement,
  doc: AnimationDocument,
  { variables, theme, onProblem }: { variables: Readonly<Record<string, string>>; theme: PlayerTheme | null; onProblem?: (message: string) => void },
): FollowedRun {
  applyStageTheme(container, theme);
  const playback = playAnimation(container, doc, {
    variables: { ...samplesOf(doc), ...variables },
    timers: browserTimers(),
    frames,
    autoplay: false,
    muted: true,
    page: { theme },
    ...(onProblem ? { report: onProblem } : {}),
  });
  return {
    follow({ at, playing }) {
      if (!playing) playback.pause();
      playback.seek(at);
      if (playing) playback.play();
    },
    cut() {
      const { lengthMs, inMs, outMs } = timesOf(doc);
      const at = playback.time();
      const cuts = CUT_AT.map((share) => {
        playback.seek(inMs + (lengthMs - outMs - inMs) * share);
        const words = playback.wordsCut();
        return words === null ? null : words || playback.layoutReport()!.lines.some((l) => l.overflowed || l.clippedLines > 0);
      });
      playback.seek(at);
      return cuts.includes(null) ? null : cuts.every(Boolean);
    },
    stop: fitted(container, playback),
  };
}

export const timesOf = ({ durationMs, comesInMs, leavesAt }: Pick<AnimationDocument, "durationMs" | "comesInMs" | "leavesAt">): AlertTimes => ({
  lengthMs: durationMs,
  inMs: Math.min(comesInMs, leavesAt ?? durationMs),
  outMs: leavesAt === null ? 0 : durationMs - leavesAt,
});

/** Flashing that is strong enough to harm somebody, or null (WCAG 2.3.1). */
export const strongFlashing = (doc: AnimationDocument): FlashFinding | null => checkFlashing(doc).findings.find((f) => f.strong) ?? null;
