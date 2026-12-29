/**
 * The real animation player (@showsteward/player) for S-10's preview stage. Loaded on demand by
 * alert-preview.tsx, so the player and the built-in animations cost the window nothing until an
 * alert editor opens.
 */
import { animationTime, applyStageTheme, browserTimers, cardTimes, fitLength, playAnimation, playOn, type AnimationPlayback } from "@showsteward/player";
import type { AlertPreview, AnimationDocument, PlayerTheme } from "@showsteward/protocol";
import type { AlertTimes, ClockCommand } from "../alert-looks/alert-clock.js";
import { charactersFitting, stillTime, type LineFit } from "./alerts-format.js";

const frames = (onFrame: (time: number, delta: number) => void): (() => void) => {
  let last = performance.now();
  let id = requestAnimationFrame(function loop(time) {
    onFrame(time, time - last);
    last = time;
    id = requestAnimationFrame(loop);
  });
  return () => cancelAnimationFrame(id);
};

const later = (run: () => void, ms: number): (() => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export interface PreviewRun {
  /** Plays from the start for the alert's length, then shows the still moment again. */
  play(): void;
  stop(): void;
  /** When the alert's moments are, for a time line. */
  readonly times: AlertTimes;
  /** Goes where a time line says, and on from there or not. It says when to rest, too. */
  follow(to: Pick<ClockCommand, "at" | "playing">): void;
  /**
   * How the card's main and second lines fit, as they will on stream (UX-062): made smaller, cut and
   * where, and about how many characters fit. Settles once the player has laid the text out; an
   * animation with no such lines (one of the streamer's own) gives none.
   */
  readonly fits: Promise<LineFit[]>;
}

/** The player's layout report for the card's lines, with where each was cut. */
const lineFits = (playback: AnimationPlayback): LineFit[] =>
  (playback.layoutReport()?.lines ?? []).flatMap(({ line, text, shrink, overflowed, shown, room, needed, maxLines }) =>
    line === "title"
      ? []
      : [{ line, chars: text.length, shrink, cut: overflowed, shown: overflowed ? shown : null, fits: charactersFitting(text.length, room, needed, maxLines) }],
  );

/**
 * Puts the alert's animation, `doc` (a built-in or one of the streamer's own; alert-preview.tsx
 * fetches it), in `container`, paused at a still moment once the card has landed. Pictures, videos
 * and fonts come from the window's /assets/, as in the library's previews. `theme`: what the card and the
 * theme's colours are drawn in. Null when the player cannot draw it (a damaged document).
 */
export function startPreview(container: HTMLElement, preview: AlertPreview, doc: AnimationDocument, theme: PlayerTheme | null = null): PreviewRun | null {
  const still = stillTime(doc.durationMs, doc.leavesAt ?? undefined);
  const times = cardTimes(doc, preview.durationMs > 0 ? preview.durationMs : null, false, "animation");
  let followed = false;
  let cancel = (): void => {};
  let playback: AnimationPlayback;
  if (theme) applyStageTheme(container, theme);
  try {
    playback = playAnimation(container, doc, {
      variables: preview.variables,
      text: preview.text,
      timers: browserTimers(),
      frames,
      autoplay: false,
      muted: true,
      page: { ...(theme ? { theme } : {}), card: preview.card, lengthMs: times.lengthMs },
      onFinish: () => !followed && playback.seek(still),
    });
    playback.seek(still);
  } catch {
    container.replaceChildren();
    return null;
  }
  const fits = playback.ready.then(
    () => lineFits(playback),
    () => [],
  );
  return {
    fits,
    times,
    follow({ at, playing }) {
      cancel();
      cancel = () => {};
      followed = true;
      playback.pause();
      playback.seek(animationTime(doc, times.lengthMs, at));
      playback.seekPlay(at, !playing);
      if (playing && at < times.lengthMs) cancel = playOn(playback, doc, times.lengthMs, at, later);
    },
    play() {
      cancel();
      playback.seek(0);
      playback.play();
      // As the overlay's stage does (S-10 "Set a time"). 0: no length was asked for (a command plays it for its own length).
      cancel = fitLength(playback, doc, preview.durationMs > 0 ? preview.durationMs : null, later);
    },
    stop() {
      cancel();
      playback.stop();
    },
  };
}
