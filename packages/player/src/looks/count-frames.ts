/**
 * How many frames a page draws in a while, by its own requestAnimationFrame: the overlay page counts itself with it, and a
 * look's closed frame counts itself (it may be drawn by another process). Both answers are needed to know a look is slow.
 */
export interface FrameCount {
  readonly frames: number;
  /** How long it really took, ms. */
  readonly ms: number;
}

/** Later than this after its time, a page that gets no frames at all says so with 0. */
const LATE_MS = 400;
/** Frames nearer than this are the same one. */
const SAME_FRAME_MS = 1;

export function countFrames(win: Window, ms: number, done: (count: FrameCount) => void): () => void {
  let frames = 0;
  let start = -1;
  let last = -1;
  let handle = 0;
  let ended = false;
  const end = (took: number) => {
    if (ended) return;
    ended = true;
    win.clearTimeout(timer);
    win.cancelAnimationFrame(handle);
    done({ frames, ms: took });
  };
  const timer = win.setTimeout(() => end(start < 0 ? ms : Math.max(1, win.performance.now() - start)), ms + LATE_MS);
  const tick = (time: number) => {
    // The first frame only starts the clock. With several closed frames in one process, each is told of every one's frame,
    // so eight of them would count 480 a second: only a later time is another frame.
    if (start < 0) start = time;
    else if (time - last > SAME_FRAME_MS) frames++;
    last = Math.max(last, time);
    if (time - start >= ms) end(time - start);
    else handle = win.requestAnimationFrame(tick);
  };
  handle = win.requestAnimationFrame(tick);
  return () => {
    ended = true;
    win.clearTimeout(timer);
    win.cancelAnimationFrame(handle);
  };
}
