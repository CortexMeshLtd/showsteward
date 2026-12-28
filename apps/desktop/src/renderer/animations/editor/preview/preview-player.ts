/**
 * S-A12's stage is drawn by the real animation player (@showsteward/player), the one OBS uses, at
 * the document's real stage size, scaled to fit. Like the editor's stage (editor-player.ts), a new
 * document or sample builds a new player that takes the old one's place at the same moment; on
 * top, this one keeps what the player found once it had laid the stage out (its layout report,
 * for the checks) and the problems it reported (a font or video that would not load).
 *
 * Sound: the preview is silent unless "Sound" is pressed. Silent means the document's sound layers
 * are left out and its videos muted, in the copy given to the player only. With it, they go through
 * the window's audio graph (sound-audio.ts), so fades are heard as on stream.
 */
import { browserTimers, playAnimation, type AnimationPlayback, type LayoutReport } from "@showsteward/player";
import type { AnimationDocument } from "@showsteward/protocol";
import { windowAudio } from "../sound/sound-audio.js";

const frames = (onFrame: (time: number, delta: number) => void): (() => void) => {
  let last = performance.now();
  let id = requestAnimationFrame(function loop(time) {
    onFrame(time, time - last);
    last = time;
    id = requestAnimationFrame(loop);
  });
  return () => cancelAnimationFrame(id);
};

/** The document as the preview plays it: without sound unless asked for. */
export function silenced(doc: AnimationDocument): AnimationDocument {
  return {
    ...doc,
    layers: doc.layers.map((layer) => {
      if (layer.type === "sound") return { ...layer, hidden: true };
      if (layer.type === "video") return { ...layer, volume: 0 };
      if (layer.type === "group")
        return { ...layer, children: layer.children.map((c) => (c.type === "sound" ? { ...c, hidden: true } : c.type === "video" ? { ...c, volume: 0 } : c)) };
      return layer;
    }),
  };
}

export interface PreviewLaidOut {
  readonly layout: LayoutReport | null;
  readonly problems: readonly string[];
}

export interface PreviewPlayer {
  /** Puts this document on the stage with these words, at `at` ms; plays on if it was playing. */
  show(doc: AnimationDocument, variables: Readonly<Record<string, string>>, at: number, sound: boolean): void;
  seek(ms: number): void;
  play(): void;
  pause(): void;
  time(): number;
  stop(): void;
}

export function createPreviewPlayer(container: HTMLElement, events: { onFinish: () => void; onLaidOut: (result: PreviewLaidOut) => void }): PreviewPlayer {
  let playback: AnimationPlayback | null = null;
  let build = 0;
  const timers = browserTimers();
  return {
    show(doc, variables, at, sound) {
      const wasPlaying = playback?.state() === "playing";
      const problems: string[] = [];
      const mine = ++build;
      let laidOut = false;
      // A problem reported after layout (a video that will not play) is passed on too.
      const tell = (): void => {
        if (mine === build && laidOut) events.onLaidOut({ layout: next.layoutReport(), problems: [...problems] });
      };
      const next: AnimationPlayback = playAnimation(container, sound ? doc : silenced(doc), {
        variables: { ...doc.samples, ...variables },
        timers,
        frames,
        audio: sound ? windowAudio() : null,
        autoplay: false,
        // The layers themselves: they are what is being edited.
        card: null,
        onFinish: events.onFinish,
        report: (message) => {
          if (problems.includes(message)) return;
          problems.push(message);
          tell();
        },
      });
      next.seek(at);
      playback?.stop();
      playback = next;
      if (wasPlaying) next.play();
      void next.ready.then(() => {
        laidOut = true;
        tell();
      });
    },
    seek(ms) {
      playback?.seek(ms);
    },
    play() {
      playback?.play();
    },
    pause() {
      playback?.pause();
    },
    time: () => playback?.time() ?? 0,
    stop() {
      build++;
      playback?.stop();
      playback = null;
    },
  };
}
