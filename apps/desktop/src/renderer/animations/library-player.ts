/**
 * The real animation player (@showsteward/player) for the library's thumbnails and its preview
 * drawer (S-A01): the same player OBS uses. Loaded on demand by library-stage.tsx, so the player and
 * the built-in animations cost the window nothing until the library opens.
 *
 * Nothing here plays sound: the window has no audio route to the overlay's sound files.
 */
import { browserTimers, builtInLibrary, playAnimation, type AnimationPlayback } from "@showsteward/player";
import { EXIT_MARKER, type AnimationDocument } from "@showsteward/protocol";
import { stillTime } from "../alerts/alerts-format.js";

const frames = (onFrame: (time: number, delta: number) => void): (() => void) => {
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

export interface LibraryRun {
  /** Plays from the start. */
  play(): void;
  /** Pauses, or plays on from where it is (from the start once it has finished). */
  toggle(): void;
  /** Back to the still moment, paused. */
  rest(): void;
  time(): number;
  playing(): boolean;
  stop(): void;
}

/**
 * Puts `doc` in `container`, paused at a still moment once its card has landed, with `variables`
 * over the document's own samples. `onEnd` is called when a play reaches the end.
 */
export function startLibraryRun(container: HTMLElement, doc: AnimationDocument, variables: Readonly<Record<string, string>>, onEnd?: () => void): LibraryRun {
  const still = stillTime(doc.durationMs, doc.markers.find((m) => m.name === EXIT_MARKER)?.t);
  let finished = false;
  const playback: AnimationPlayback = playAnimation(container, doc, {
    variables: { ...doc.samples, ...variables },
    timers: browserTimers(),
    frames,
    autoplay: false,
    muted: true,
    onFinish: () => {
      finished = true;
      onEnd?.();
    },
  });
  playback.seek(still);
  const observer = new ResizeObserver(() => playback.fit());
  observer.observe(container);
  const fromStart = (): void => {
    finished = false;
    playback.seek(0);
    playback.play();
  };
  return {
    play: fromStart,
    toggle() {
      if (playback.state() === "playing") playback.pause();
      else if (finished || playback.state() === "finished") fromStart();
      else playback.play();
    },
    rest() {
      finished = false;
      playback.pause();
      playback.seek(still);
    },
    time: () => (finished ? playback.durationMs : playback.time()),
    playing: () => playback.state() === "playing",
    stop() {
      observer.disconnect();
      playback.stop();
    },
  };
}
