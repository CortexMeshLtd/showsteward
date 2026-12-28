/**
 * How many frames a page draws in a while, by its own requestAnimationFrame: the overlay page counts itself with it, and a
 * look's closed frame counts itself (it may be drawn by another process). Both answers are needed to know a look is slow.
 *
 * A page that only asks for frames is told of 60 a second even while the browser is still busy painting one of them: with 300
 * blurs, 60 were counted for four seconds in which four pictures reached the screen (Electron 45, 2026-12-28). Only one that
 * changes something in each frame has to wait for the one before it to be painted. So while something may be slow, a spot nobody
 * can see changes with every frame (`touching`).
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

export interface Touch {
  /** For every frame. */
  readonly next: () => void;
  readonly remove: () => void;
}
/** Two dots in a corner that go from almost clear to almost clear. Nothing a page's own CSS says can reach it. */
export function touching(doc: Document): Touch {
  const spot = doc.createElement("div");
  for (const [name, value] of Object.entries({
    all: "initial",
    position: "fixed",
    right: "0",
    bottom: "0",
    width: "2px",
    height: "2px",
    "pointer-events": "none",
  }))
    spot.style.setProperty(name, value, "important");
  doc.documentElement.append(spot);
  let turn = 0;
  return {
    next: () => spot.style.setProperty("background", `rgba(${(turn = 255 - turn)},0,0,.004)`, "important"),
    remove: () => spot.remove(),
  };
}

/** `touch`: called for every frame, to change something in it. */
export function countFrames(win: Window, ms: number, done: (count: FrameCount) => void, touch?: () => void): () => void {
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
    touch?.();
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
