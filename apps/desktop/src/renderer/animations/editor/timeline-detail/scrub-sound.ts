/**
 * S-A06 "Scrubbing": "sounds play a short snippet as you pass them". A second player, the real
 * one, holding only the animation's sound layers and nothing to see, paused, with the player's own
 * scrubSound: each scrub seeks it and it plays SCRUB_SNIPPET_MS of whatever sound is under the
 * playhead. The stage keeps its own player for what is seen and for playing.
 */
import { browserTimers, playAnimation, type AnimationPlayback } from "@showsteward/player";
import type { AnimationDocument, LeafLayer } from "@showsteward/protocol";

const noFrames = (): (() => void) => () => {};

export interface ScrubSound {
  /** The document changed: sounds are taken from it the next time it scrubs. */
  update(doc: AnimationDocument): void;
  /** The playhead was moved by hand to t (ms), while paused. */
  scrub(t: number): void;
  stop(): void;
}

/** The document with only its sound layers (those inside groups come out of them). */
export function soundsOnly(doc: AnimationDocument): AnimationDocument | null {
  const sounds: LeafLayer[] = [];
  for (const layer of doc.layers) {
    if (layer.type === "sound") sounds.push(layer);
    else if (layer.type === "group" && !layer.hidden)
      for (const c of layer.children) if (c.type === "sound") sounds.push({ ...c, start: Math.max(c.start, layer.start) });
  }
  const audible = sounds.filter((s) => !s.hidden);
  return audible.length === 0 ? null : { ...doc, layers: audible };
}

export function createScrubSound(): ScrubSound {
  const host = document.createElement("div");
  let doc: AnimationDocument | null = null;
  let built: AnimationDocument | null = null;
  let playback: AnimationPlayback | null = null;
  const timers = browserTimers();
  return {
    update(next) {
      doc = next;
    },
    scrub(t) {
      if (!doc) return;
      if (built !== doc) {
        playback?.stop();
        playback = null;
        built = doc;
        const sounds = soundsOnly(doc);
        if (sounds) {
          try {
            playback = playAnimation(host, sounds, { timers, frames: noFrames, autoplay: false, scrubSound: true });
          } catch {
            playback = null;
          }
        }
      }
      playback?.seek(t);
    },
    stop() {
      playback?.stop();
      playback = null;
      built = null;
    },
  };
}
