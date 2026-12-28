/**
 * The editor's stage is drawn by the real animation player (@showsteward/player), the one OBS uses:
 * there is no second renderer. Loaded on demand with the editor.
 *
 * Cheap where it can be: moving the playhead, playing and pausing use the player that is there
 * (seek, play, pause). Only a changed document or new sample words build a new one, and then the
 * new one is put in place before the old one is taken away, at the same moment, so nothing flickers.
 * The stage asks for at most one rebuild per animation frame however fast the changes come, and none
 * while a handle is being dragged (the drag is shown with a CSS transform until it ends).
 */
import { browserTimers, playAnimation, type AnimationPlayback, type LayoutReport } from "@showsteward/player";
import type { AnimationDocument } from "@showsteward/protocol";
import { windowAudio } from "./sound/sound-audio.js";

const frames = (onFrame: (time: number, delta: number) => void): (() => void) => {
  let last = performance.now();
  let id = requestAnimationFrame(function loop(time) {
    onFrame(time, time - last);
    last = time;
    id = requestAnimationFrame(loop);
  });
  return () => cancelAnimationFrame(id);
};

export interface EditorPlayer {
  /** Puts this document on the stage, showing the frame at `at` ms; plays on if it was playing. */
  show(doc: AnimationDocument, variables: Readonly<Record<string, string>>, at: number): void;
  seek(ms: number): void;
  play(): void;
  pause(): void;
  time(): number;
  playing(): boolean;
  /** Where the stage has laid out each layer; null before its fonts have loaded. */
  layout(): LayoutReport | null;
  /** Takes everything off the stage. */
  stop(): void;
}

export function createEditorPlayer(container: HTMLElement, onFinish: () => void, make: typeof playAnimation = playAnimation): EditorPlayer {
  let playback: AnimationPlayback | null = null;
  // Asked to play, and neither paused nor at its end. The playback can't be asked: until its fonts have loaded it says it is
  // paused, and a slider let go of just after a change was then never played.
  let going = false;
  const timers = browserTimers();
  // S-A06/S-A09: moving the playhead plays a snippet of the sound under it, but a rebuilt stage does not.
  let rebuilding = false;
  return {
    show(doc, variables, at) {
      rebuilding = true;
      const next = make(container, doc, {
        variables: { ...doc.samples, ...variables },
        timers,
        frames,
        autoplay: false,
        onFinish: () => {
          going = false;
          onFinish();
        },
        // S-A09: sound goes through the window's audio graph, so its fades and volume are heard as on stream.
        audio: windowAudio(),
        get scrubSound() {
          return !rebuilding;
        },
      });
      next.seek(at);
      rebuilding = false;
      playback?.stop();
      playback = next;
      if (going) next.play();
    },
    seek(ms) {
      playback?.seek(ms);
    },
    play() {
      going = true;
      playback?.play();
    },
    pause() {
      going = false;
      playback?.pause();
    },
    time: () => playback?.time() ?? 0,
    playing: () => playback?.state() === "playing",
    layout: () => playback?.layoutReport() ?? null,
    stop() {
      going = false;
      playback?.stop();
      playback = null;
    },
  };
}
