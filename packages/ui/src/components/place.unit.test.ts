// Where a menu goes (place.ts): always inside the window. The cases are the audit's (UX-004).
import { describe, expect, it } from "vitest";
import { placeBeside, placeFloating, TOO_LITTLE_ROOM } from "./place.js";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
const inside = (p: { left: number; top: number; maxHeight: number }, size: { width: number; height: number }, view: { width: number; height: number }) => {
  const height = Math.min(size.height, p.maxHeight);
  return p.left >= 8 && p.top >= 8 && p.left + size.width <= view.width - 8 && p.top + height <= view.height - 8;
};

describe("placeFloating", () => {
  it("opens under its button, right edges together, when it fits", () => {
    const p = placeFloating(box(900, 100, 40, 28), { width: 250, height: 300 }, { width: 1920, height: 1080 });
    expect(p).toEqual({ left: 690, top: 132, maxHeight: 1080 - 128 - 4 - 8, maxWidth: 1904, above: false });
  });

  it("lines up left edges when asked", () => {
    expect(placeFloating(box(300, 100, 40, 28), { width: 250, height: 100 }, { width: 1920, height: 1080 }, { align: "left" }).left).toBe(300);
  });

  it("opens above a chat line near the foot of a 1366 x 768 window, all of it inside (LIV-01)", () => {
    const view = { width: 1366, height: 768 };
    const size = { width: 250, height: 448 };
    const p = placeFloating(box(400, 600, 600, 30), size, view);
    expect(p.above).toBe(true);
    expect(p.top).toBe(600 - 4 - 448);
    expect(inside(p, size, view)).toBe(true);
  });

  it("scrolls inside itself in a 1280 x 512 window, as tall as the larger side (LIV-01)", () => {
    const view = { width: 1280, height: 512 };
    const size = { width: 250, height: 448 };
    const p = placeFloating(box(400, 300, 600, 25), size, view);
    expect(p.above).toBe(true);
    expect(p.maxHeight).toBe(300 - 4 - 8);
    expect(p.top).toBe(8);
    expect(inside(p, size, view)).toBe(true);
  });

  it("never crosses the window's left edge when its button sits near it (LIV-02: x -101 before)", () => {
    const p = placeFloating(box(20, 200, 169, 30), { width: 290, height: 327 }, { width: 1366, height: 768 });
    expect(p.left).toBe(8);
  });

  it("never crosses the right edge with left alignment, nor gets wider than the window", () => {
    const view = { width: 640, height: 420 };
    expect(placeFloating(box(600, 50, 30, 28), { width: 290, height: 100 }, view, { align: "left" }).left).toBe(640 - 8 - 290);
    const wide = placeFloating(box(10, 50, 30, 28), { width: 900, height: 100 }, view);
    expect(wide.left).toBe(8);
    expect(wide.maxWidth).toBe(624);
  });

  it("covers its button in a window too short for either side", () => {
    const p = placeFloating(box(100, 60, 40, 28), { width: 200, height: 400 }, { width: 800, height: 200 });
    expect(Math.max(200 - 88 - 12, 60 - 12)).toBeLessThan(TOO_LITTLE_ROOM);
    expect(p).toMatchObject({ top: 8, maxHeight: 184, above: false });
  });

  it("stays under the button when it is taller than the room below but there is less above", () => {
    const p = placeFloating(box(100, 150, 40, 28), { width: 200, height: 900 }, { width: 1366, height: 768 });
    expect(p).toMatchObject({ above: false, top: 182, maxHeight: 768 - 178 - 12 });
  });
});

describe("placeBeside (D-62)", () => {
  const bar = { right: 56, top: 36 };

  it("stands beside the bar, its top level with its icon", () => {
    expect(placeBeside(box(8, 100, 40, 40), bar, { width: 364, height: 560 }, { width: 1100, height: 720 })).toEqual({
      left: 64,
      top: 100,
      width: 364,
      maxHeight: 720 - 44 - 8,
    });
  });

  it("moves up when there is no room below its icon", () => {
    expect(placeBeside(box(8, 500, 40, 40), bar, { width: 320, height: 400 }, { width: 1100, height: 720 }).top).toBe(720 - 8 - 400);
  });

  it("is as tall as there is room for in the smallest window, under the title bar", () => {
    const place = placeBeside(box(8, 100, 40, 40), bar, { width: 364, height: 560 }, { width: 640, height: 420 });
    expect(place).toEqual({ left: 64, top: 44, width: 364, maxHeight: 420 - 44 - 8 });
  });

  it("is narrower in a window with less room than that", () => {
    expect(placeBeside(box(8, 100, 40, 40), bar, { width: 364, height: 100 }, { width: 400, height: 420 }).width).toBe(400 - 64 - 8);
  });
});
