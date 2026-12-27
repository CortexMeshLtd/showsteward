/**
 * The page's one animation-frame loop, run only on demand. An idle overlay must cost OBS nothing
 * (milestone 0 spike 0.2: a running loop costs about 6% of a core even when nothing changes),
 * so no frame is requested until something asks for frames, and the loop stops on the first
 * frame after the last demand is withdrawn.
 */
import type { FrameSource } from "../ports.js";

/** Called once per frame with the frame time and the time since the previous frame, in ms. */
export type FrameCallback = (time: number, delta: number) => void;

export interface FrameLoop {
  /** Ask for frames until the returned function is called. A callback that throws is dropped and reported to onError. */
  demand(onFrame: FrameCallback, onError?: (error: unknown) => void): () => void;
  running(): boolean;
  /** Frames drawn in the last second; 0 when the loop is stopped. */
  fps(): number;
  /** Stop and forget every demand. */
  dispose(): void;
}

interface Demand {
  readonly onFrame: FrameCallback;
  readonly onError: ((error: unknown) => void) | undefined;
}

export function createFrameLoop(frames: FrameSource): FrameLoop {
  const demands = new Set<Demand>();
  let handle: number | null = null;
  let last: number | null = null;
  /** Inside a frame: the loop asks for the next one itself, once, when the callbacks are done. */
  let ticking = false;
  const recent: number[] = []; // frame times within the last second

  const stop = () => {
    if (handle !== null) frames.cancel(handle);
    handle = null;
    last = null;
    recent.length = 0;
  };

  const tick = (time: number) => {
    handle = null;
    const delta = last === null ? 0 : time - last;
    last = time;
    recent.push(time);
    while (recent.length > 0 && (recent[0] ?? time) <= time - 1000) recent.shift();
    ticking = true;
    for (const demand of [...demands]) {
      if (!demands.has(demand)) continue; // withdrawn by an earlier callback this frame
      try {
        demand.onFrame(time, delta);
      } catch (error) {
        demands.delete(demand);
        demand.onError?.(error);
      }
    }
    ticking = false;
    if (demands.size > 0) handle = frames.request(tick);
    else stop();
  };

  return {
    demand(onFrame, onError) {
      const demand: Demand = { onFrame, onError };
      demands.add(demand);
      if (handle === null && !ticking) handle = frames.request(tick);
      return () => {
        demands.delete(demand);
        // The pending frame, if any, stops the loop; cancelling now saves even that frame.
        if (demands.size === 0) stop();
      };
    },
    running: () => handle !== null,
    fps: () => (handle === null ? 0 : recent.length),
    dispose() {
      demands.clear();
      stop();
    },
  };
}
