import type { WindowPlace } from "@showsteward/core";
import { describe, expect, it } from "vitest";
import { findMonitor, homeOf, measured, placeWindow, rescueWindow, type Monitor, type Rect } from "./bounds.js";
import { stripPlace } from "./compact.js";

function monitor(id: number, label: string, x: number, y: number, width: number, height: number, scale = 1): Monitor {
  return { id, label, bounds: { x, y, width, height }, workArea: { x, y, width, height: height - 40 }, scale };
}
const MAIN = monitor(1, "DELL", 0, 0, 1920, 1080);
const TALL = monitor(2, "AOC", 1920, -400, 1080, 1920);
const BOTH = [MAIN, TALL];
const SIZE = { width: 1100, height: 720 };

/** The home a window left at `normal` has. */
const left = (normal: Rect, monitors: Monitor[] = BOTH, more: Partial<WindowPlace> = {}): WindowPlace => ({
  ...homeOf({ normal, on: normal, maximized: false, fullScreen: false }, monitors)!,
  ...more,
});
/** The same monitor after a restart of Windows, which may give it another id. */
const renumbered = (m: Monitor, id: number): Monitor => ({ ...m, id });
const at = (m: Monitor, x: number, y: number): Monitor => monitor(m.id, m.label, x, y, m.bounds.width, m.bounds.height, m.scale);

describe("which monitor a window was on", () => {
  const onTall = left({ x: 2000, y: 100, width: 900, height: 1200 }).monitor!;

  it("knows it by its name when Windows has given it another id, and when its resolution or scaling changed", () => {
    expect(findMonitor(onTall, [MAIN, renumbered(TALL, 77)])?.id).toBe(77);
    expect(findMonitor(onTall, [MAIN, monitor(78, "AOC", 1920, 0, 1536, 864, 1.25)])?.id).toBe(78);
    expect(findMonitor(onTall, [MAIN])).toBeNull();
    // Another monitor that was given its old id isn't it.
    expect(findMonitor(onTall, [renumbered(MAIN, 2)])).toBeNull();
  });

  it("tells two of the same model apart: by id while Windows runs, and by where they are after a restart", () => {
    const one = monitor(1, "DELL", 0, 0, 1920, 1080);
    const two = monitor(2, "DELL", 1920, 0, 1920, 1080);
    const onTwo = left({ x: 2100, y: 100, width: 900, height: 700 }, [one, two]).monitor!;
    // Changed places: the id says.
    expect(findMonitor(onTwo, [at(two, 0, 0), at(one, 1920, 0)])?.id).toBe(2);
    expect(findMonitor(onTwo, [renumbered(one, 8), renumbered(two, 9)])?.id).toBe(9);
  });

  it("one that has not said its name yet is known by its id, or its size and scaling", () => {
    expect(findMonitor(onTall, [MAIN, { ...TALL, label: "" }])?.id).toBe(2);
    expect(findMonitor(onTall, [MAIN, { ...renumbered(TALL, 9), label: "" }])?.id).toBe(9);
    expect(findMonitor(onTall, [{ ...MAIN, label: "" }])).toBeNull();
  });
});

describe("where a window opens", () => {
  it("goes with its monitor when the screens are arranged another way, or another one is the main one", () => {
    const home = left({ x: 2000, y: 100, width: 900, height: 1200 });
    const now = [at(TALL, 0, 0), at(MAIN, -1920, 300)];
    expect(placeWindow(home, now, SIZE).bounds).toEqual({ x: 80, y: 500, width: 900, height: 1200 });
  });

  it("its monitor away: wholly on the main screen, at its size where that fits, maximised but not full screen, and it says that isn't its home", () => {
    const home = left({ x: 2000, y: 100, width: 900, height: 1200 }, BOTH, { maximized: true, fullScreen: true });
    expect(placeWindow(home, [MAIN], SIZE)).toEqual({ bounds: { x: 510, y: 0, width: 900, height: 1040 }, maximized: true, fullScreen: false, home: false });
  });

  it("across two monitors, or left partly off the edge, it stays so while they are as they were", () => {
    const across = { x: 1500, y: 100, width: 1100, height: 720 };
    expect(placeWindow(left(across), BOTH, SIZE).bounds).toEqual(across);
    // The other half of it has gone: pulled onto its own.
    expect(placeWindow(left({ ...across, x: 1000 }), [MAIN], SIZE).bounds).toEqual({ x: 820, y: 100, width: 1100, height: 720 });
    const off = { x: -300, y: 500, width: 1100, height: 720 };
    expect(placeWindow(left(off), BOTH, SIZE).bounds).toEqual(off);
    // Nothing of its title bar to take hold of: pulled back.
    expect(placeWindow(left({ ...off, x: -1060 }), BOTH, SIZE).bounds).toMatchObject({ x: 0, y: 320 });
    // Snapped to a side: its resize edges are just outside the screen.
    const snapped = { x: -7, y: 0, width: 974, height: 1047 };
    expect(placeWindow(left(snapped), BOTH, SIZE).bounds).toEqual(snapped);
  });

  it("a maximised window belongs to the monitor it fills, not the one its smaller place was on", () => {
    const home = homeOf({ normal: { x: 100, y: 80, ...SIZE }, on: { x: 1920, y: -400, width: 1080, height: 1880 }, maximized: true, fullScreen: false }, BOTH)!;
    expect(home.monitor!.label).toBe("AOC");
    expect(placeWindow(home, BOTH, SIZE)).toMatchObject({ bounds: { x: 1920, y: -320, width: 1080, height: 720 }, maximized: true });
  });

  it("a place from before the monitor was kept works as it did, and is measured from its monitor while it is wholly on the screens", () => {
    const old: WindowPlace = { monitor: null, x: 2000, y: 100, width: 900, height: 1200, maximized: true, fullScreen: false, offEdge: false };
    expect(placeWindow(old, BOTH, SIZE)).toMatchObject({ bounds: { x: 2000, y: 100, width: 900, height: 1200 }, maximized: true, home: true });
    expect(measured(old, BOTH)).toMatchObject({ monitor: { label: "AOC" }, x: 80, y: 500, maximized: true });
    expect(measured(old, [MAIN])).toBeNull();
    expect(placeWindow(old, [MAIN], SIZE).home).toBe(false);
  });

  it("no monitor at all yet: still a size, and nothing to keep", () => {
    expect(placeWindow(null, [], SIZE).bounds).toEqual({ x: 0, y: 0, ...SIZE });
    expect(homeOf({ normal: MAIN.bounds, on: MAIN.bounds, maximized: false, fullScreen: false }, [])).toBeNull();
  });
});

describe("a screen unplugged, turned or rescaled (UX-153)", () => {
  it("leaves a window that is still wholly on the screens, even across two, or with its edges just over", () => {
    expect(rescueWindow({ x: 100, y: 100, width: 1100, height: 720 }, BOTH)).toBeNull();
    expect(rescueWindow({ x: 1500, y: 100, width: 1100, height: 720 }, BOTH)).toBeNull();
    expect(rescueWindow({ x: -7, y: -7, width: 1934, height: 1054 }, [MAIN])).toBeNull();
  });

  it("pulls a window partly off every screen back onto the screen holding most of it", () => {
    expect(rescueWindow({ x: 1500, y: 100, width: 1100, height: 720 }, [MAIN])).toEqual({ x: 820, y: 100, width: 1100, height: 720 });
    // The monitor turned to landscape: a tall window there is made to fit.
    const turned = monitor(2, "AOC", 1920, 0, 1920, 1080);
    expect(rescueWindow({ x: 2000, y: 100, width: 900, height: 1600 }, [MAIN, turned])).toEqual({ x: 2000, y: 0, width: 900, height: 1040 });
  });
});

describe("where the compact strip goes (D-03)", () => {
  it("its monitor away: the corner of the full window's screen, at the size it had; and never larger than the screen", () => {
    const home = left({ x: 2200, y: 100, width: 480, height: 300 });
    expect(stripPlace({ x: 0, y: 0, ...SIZE })(home, [MAIN])).toMatchObject({ bounds: { x: 1920 - 480 - 16, y: 16, width: 480, height: 300 }, home: false });
    expect(stripPlace(null)(null, [monitor(3, "", 0, 0, 500, 240)]).bounds).toEqual({ x: 0, y: 0, width: 500, height: 200 });
  });
});
