/**
 * The real animation player (@showsteward/player) for S-10's preview stage. Loaded on demand by
 * alert-preview.tsx, so the player and the built-in animations cost the window nothing until an
 * alert editor opens.
 */
import {
  animationTime,
  browserTimers,
  builtInLibrary,
  cardTimes,
  fitLength,
  playAnimation,
  playOn,
  shownText,
  type AnimationPlayback,
} from "@showsteward/player";
import { ALERT_CARD_LAYERS, EXIT_MARKER, type AlertPreview, type AnimationDocument, type AnimationLayer } from "@showsteward/protocol";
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

const findLayer = (layers: readonly AnimationLayer[], id: string): AnimationLayer | undefined => {
  for (const layer of layers) {
    if (layer.id === id) return layer;
    const inner = layer.type === "group" ? findLayer(layer.children, id) : undefined;
    if (inner) return inner;
  }
  return undefined;
};

/** The player's layout report for the card's lines, with where each was cut read from the page. */
function lineFits(container: HTMLElement, playback: AnimationPlayback, doc: AnimationDocument): LineFit[] {
  const report = playback.layoutReport();
  if (!report) return [];
  const fits: LineFit[] = [];
  for (const [line, id] of [
    ["main", ALERT_CARD_LAYERS.main],
    ["second", ALERT_CARD_LAYERS.second],
  ] as const) {
    const layer = report.layers.find((l) => l.id === id && l.type === "text");
    const words = [...container.querySelectorAll<HTMLElement>("[data-layer]")].find((el) => el.dataset.layer === id)?.querySelector(".ss-anim__words");
    if (!layer || !words) continue;
    const chars = words.textContent?.length ?? 0;
    const own = findLayer(doc.layers, id);
    const lines = own?.type === "text" && own.overflow === "wrap" ? own.maxLines : 1;
    fits.push({
      line,
      chars,
      shrink: layer.shrink ?? 1,
      cut: layer.overflowed,
      shown: layer.overflowed ? shownText(container, id) : null,
      fits: charactersFitting(chars, layer.room, layer.needed, lines),
    });
  }
  return fits;
}

/** A built-in animation's document, as this copy's player builds it ("Edit in Animation Studio" copies it). */
export function builtInDocument(id: string): AnimationDocument | undefined {
  return builtInLibrary().get(id);
}

/**
 * Puts the alert's animation, `doc` (a built-in or one of the streamer's own; alert-preview.tsx
 * fetches it), in `container`, paused at a still moment once the card has landed. Pictures, videos
 * and fonts come from the window's /assets/, as in the library's and the Studio's previews. Null when
 * the player cannot draw it (a damaged document).
 */
export function startPreview(container: HTMLElement, preview: AlertPreview, doc: AnimationDocument): PreviewRun | null {
  const still = stillTime(doc.durationMs, doc.markers.find((m) => m.name === EXIT_MARKER)?.t);
  const times = cardTimes(doc, preview.durationMs > 0 ? preview.durationMs : null, false, "animation");
  let followed = false;
  let cancel = (): void => {};
  let playback: AnimationPlayback;
  try {
    playback = playAnimation(container, doc, {
      variables: preview.variables,
      text: preview.text,
      timers: browserTimers(),
      frames,
      autoplay: false,
      muted: true,
      onFinish: () => !followed && playback.seek(still),
    });
    playback.seek(still);
  } catch {
    container.replaceChildren();
    return null;
  }
  const fits = playback.ready.then(
    () => lineFits(container, playback, doc),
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
