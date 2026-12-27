/**
 * Where the web player's panel goes (S-M17). It is drawn by the window process over the page, so
 * nothing of the page can be on top of it: what is (a menu, a message, a tooltip) has to be left free.
 * The panel is cut back to make room, or taken off while too little of it would be left.
 */
import type { Box, Placement } from "../../web-player/guards.js";

/** Less than this much of it left, and it is better not there. */
const LEAST = 0.45;
const GAP = 8;

const right = (b: Box): number => b.x + b.width;
const bottom = (b: Box): number => b.y + b.height;

/** The part both have, or null. */
export function overlap(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(right(a), right(b)) - x;
  const height = Math.min(bottom(a), bottom(b)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** The largest straight piece of `area` that `cover` leaves free. */
function besides(area: Box, cover: Box): Box {
  const pieces: Box[] = [
    { ...area, height: cover.y - GAP - area.y },
    { ...area, y: bottom(cover) + GAP, height: bottom(area) - bottom(cover) - GAP },
    { ...area, width: cover.x - GAP - area.x },
    { ...area, x: right(cover) + GAP, width: right(area) - right(cover) - GAP },
  ];
  const size = (b: Box): number => Math.max(0, b.width) * Math.max(0, b.height);
  return pieces.reduce((best, b) => (size(b) > size(best) ? b : best));
}

/**
 * `clips`: the window and everything that scrolls the panel. `covers`: what is in front of it.
 * Null: it should not be seen now.
 */
export function panelPlacement(panel: Box, clips: readonly Box[], covers: readonly Box[]): Placement | null {
  let seen: Box | null = panel;
  for (const clip of clips) seen = seen && overlap(seen, clip);
  if (!seen) return null;
  const most = seen.width * seen.height;
  for (const cover of covers) if (overlap(seen, cover)) seen = besides(seen, cover);
  return seen.width * seen.height < most * LEAST || seen.width <= 0 || seen.height <= 0 ? null : { panel, seen };
}
