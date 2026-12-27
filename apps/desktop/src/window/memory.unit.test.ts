/**
 * Windows and monitors made up, with what the real ones do written in from Electron 45's and Chromium's own source:
 * "moved" and "resized" only after a drag, a minimised window that says it isn't maximised and gives another place, a
 * maximised window that is moved with its monitor, and the wrong size at first on a monitor with other scaling.
 */
import { EventEmitter } from "node:events";
import type { WindowPlace } from "@showsteward/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeOf, monitorAt, sized, type Monitor, type Rect } from "./bounds.js";
import { COMPACT_ID, COMPACT_SIZE, stripPlace } from "./compact.js";
import { createWindowMemory, type MemorableWindow } from "./memory.js";

function monitor(id: number, label: string, x: number, y: number, width: number, height: number, scale = 1): Monitor {
  return { id, label, bounds: { x, y, width, height }, workArea: { x, y, width, height: height - 40 }, scale };
}
const MAIN = monitor(1, "DELL", 0, 0, 1920, 1080);
const SECOND = monitor(2, "AOC", 1920, 0, 2560, 1440);
const SIZE = { width: 1100, height: 720 };
const FIRST = sized(SIZE);
const CENTRE: Rect = { x: 410, y: 160, ...SIZE };
const ON_SECOND: Rect = { x: 2100, y: 200, width: 1200, height: 900 };

let screens: Monitor[];
let homes: Map<string, WindowPlace>;
let kept: string[];

class FakeWindow extends EventEmitter {
  normal: Rect;
  maximized = false;
  fullScreen = false;
  minimized = false;
  visible = false;
  destroyed = false;
  /** The scaling its size is worked out by. */
  private scale: number;

  constructor(bounds: Rect) {
    super();
    this.normal = bounds;
    this.scale = this.screen().scale;
  }
  private screen = (): Monitor => monitorAt(this.normal, screens) ?? screens[0]!;
  getNormalBounds = (): Rect => (this.minimized ? { ...this.normal, x: this.normal.x + 13 } : this.normal);
  getBounds = (): Rect => {
    if (this.minimized) return { x: -32000, y: -32000, width: 160, height: 28 };
    if (this.fullScreen) return this.screen().bounds;
    return this.maximized ? this.screen().workArea : this.normal;
  };
  setBounds = (to: Rect): void => {
    const scale = (monitorAt(to, screens) ?? screens[0]!).scale;
    const off = this.scale / scale;
    this.scale = scale;
    this.normal = { ...to, width: Math.round(to.width * off), height: Math.round(to.height * off) };
    this.emit("move");
    this.emit("resize");
  };
  isDestroyed = (): boolean => this.destroyed;
  isMinimized = (): boolean => this.minimized;
  isMaximized = (): boolean => this.maximized && !this.minimized && !this.fullScreen;
  isFullScreen = (): boolean => this.fullScreen;
  maximize = (): void => {
    this.maximized = true;
    this.emit("maximize");
  };
  unmaximize = (): void => {
    this.maximized = false;
    this.emit("unmaximize");
  };
  setFullScreen = (on: boolean): void => {
    this.fullScreen = on;
    this.emit(on ? "enter-full-screen" : "leave-full-screen");
  };
  show = (): void => {
    this.visible = true;
  };

  drag(to: Rect): void {
    this.emit("will-move");
    this.normal = to;
    this.emit("move");
    this.emit("moved");
  }
  /** Windows, or Win and an arrow key: no "moved". */
  shift(to: Rect): void {
    this.normal = to;
    this.emit("move");
  }
  minimize(): void {
    this.minimized = true;
    this.emit("move");
    this.emit("minimize");
  }
  restore(): void {
    this.minimized = false;
    this.emit("restore");
    this.emit("move");
  }
  close(): void {
    this.emit("close");
    this.destroyed = true;
    this.emit("closed");
  }
}

function start(platform: NodeJS.Platform = "win32", hidden = false) {
  const memory = createWindowMemory({
    places: {
      home: (id) => homes.get(id) ?? null,
      keep: (id, place) => {
        homes.set(id, place);
        kept.push(id);
      },
    },
    monitors: () => screens,
    hidden,
    platform,
  });
  const open = (id = "studio", placer = FIRST) => {
    const win = new FakeWindow(memory.opening(id, placer).bounds);
    const one = memory.keep(id, win as unknown as MemorableWindow, placer);
    one.show();
    return { win, one };
  };
  const change = (now: Monitor[]): void => {
    screens = now;
    memory.screensChanged();
  };
  return { memory, open, change };
}
const settle = (): void => void vi.advanceTimersByTime(4_000);
const homeAt = (normal: Rect, more: Partial<WindowPlace> = {}): WindowPlace => ({
  ...homeOf({ normal, on: normal, maximized: false, fullScreen: false }, [MAIN, SECOND])!,
  ...more,
});

beforeEach(() => {
  vi.useFakeTimers();
  screens = [MAIN, SECOND];
  homes = new Map();
  kept = [];
});
afterEach(() => vi.useRealTimers());

describe("what is kept", () => {
  it("nothing until the streamer does something; then where it was dragged, once it rests", () => {
    const { open } = start();
    const { win } = open();
    expect(win.visible).toBe(true);
    expect(win.getBounds()).toEqual(CENTRE);
    settle();
    win.close();
    expect(kept).toEqual([]);

    const again = open().win;
    again.drag({ ...ON_SECOND, x: 2050 });
    again.drag(ON_SECOND);
    expect(kept).toEqual([]);
    settle();
    expect(kept).toEqual(["studio"]);
    again.close();
    expect(open().win.getBounds()).toEqual(ON_SECOND);
    expect(kept).toEqual(["studio"]);
  });

  it("Windows' own shortcuts and the maximise button count, and so does a move just before it closes", () => {
    const { open } = start();
    const { win } = open();
    win.shift(ON_SECOND);
    settle();
    win.maximize();
    win.close();
    expect(homes.get("studio")).toMatchObject({ monitor: { label: "AOC" }, x: 180, y: 200, maximized: true });
    const back = open().win;
    expect(back.isMaximized()).toBe(true);
    expect(back.getBounds()).toEqual(SECOND.workArea);
    back.unmaximize();
    expect(back.getBounds()).toEqual(ON_SECOND);
  });

  it("minimised and closed so: it comes back maximised, or full screen, or where it was, never as it was minimised", () => {
    const { open } = start();
    const first = open().win;
    first.drag(ON_SECOND);
    first.maximize();
    settle();
    first.minimize();
    settle();
    first.close();
    expect(homes.get("studio")).toEqual(homeAt(ON_SECOND, { maximized: true }));

    const second = open().win;
    second.setFullScreen(true);
    second.minimize();
    second.close();
    const third = open().win;
    expect(third.isFullScreen()).toBe(true);
    // Out of full screen, it is maximised as it was before.
    third.setFullScreen(false);
    expect(third.isMaximized()).toBe(true);
    third.unmaximize();
    settle();
    expect(homes.get("studio")).toEqual(homeAt(ON_SECOND));
  });

  it("each window by its own id", () => {
    const { open } = start();
    const a = open("mod-view:comedymonkey").win;
    const b = open("mod-view:somebody_else").win;
    a.drag(ON_SECOND);
    b.drag({ ...CENTRE, x: 0 });
    settle();
    a.close();
    b.close();
    expect(open("mod-view:comedymonkey").win.getBounds()).toEqual(ON_SECOND);
    expect(open("mod-view:somebody_else").win.getBounds()).toEqual({ ...CENTRE, x: 0 });
  });

  it("a place from before the monitor was kept gets its monitor when its window opens", () => {
    homes.set("studio", { ...homeAt(ON_SECOND), monitor: null, x: ON_SECOND.x, y: ON_SECOND.y, maximized: true });
    const { open } = start();
    expect(open().win.getBounds()).toEqual(SECOND.workArea);
    expect(homes.get("studio")).toEqual(homeAt(ON_SECOND, { maximized: true }));
  });
});

describe("a monitor that isn't there", () => {
  it("at the start: the window opens on a screen, closing it keeps its home, and it goes home when the monitor wakes", () => {
    const home = homeAt(ON_SECOND, { maximized: true });
    homes.set("studio", home);
    screens = [MAIN];
    const { open, change } = start();
    const away = open().win;
    expect(away.getBounds()).toEqual(MAIN.workArea);
    settle();
    away.close();
    expect(homes.get("studio")).toEqual(home);

    const { win } = open();
    change([MAIN, { ...SECOND, id: 40 }]);
    settle();
    expect(win.getBounds()).toEqual(SECOND.workArea);
    expect(win.isMaximized()).toBe(true);
    win.close();
    expect(kept).toEqual([]);
  });

  it("unplugged while it runs: Windows moves the window and it is put wholly on a screen, then home when it is back", () => {
    const { open, change } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    settle();
    const home = homes.get("studio");
    // Windows may move the window before Electron says the screens changed.
    screens = [MAIN];
    win.shift({ ...ON_SECOND, x: 1500 });
    change([MAIN]);
    settle();
    expect(win.getBounds()).toEqual({ ...ON_SECOND, x: 720, y: 140 });
    win.shift({ ...ON_SECOND, x: 720, y: 140 });
    settle();
    expect(homes.get("studio")).toEqual(home);
    change([MAIN, SECOND]);
    // Windows puts windows about once more after it said so.
    vi.advanceTimersByTime(1_500);
    win.shift({ ...ON_SECOND, x: 60 });
    settle();
    expect(win.getBounds()).toEqual(ON_SECOND);
    expect(kept).toEqual(["studio"]);
  });

  it("the streamer moved it meanwhile: that is its home now, and it stays there", () => {
    const { open, change } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    settle();
    change([MAIN]);
    settle();
    const chosen = { x: 30, y: 40, width: 1200, height: 900 };
    win.drag(chosen);
    settle();
    change([MAIN, SECOND]);
    settle();
    expect(win.getBounds()).toEqual(chosen);
    expect(homes.get("studio")).toEqual(homeAt(chosen));
  });

  it("dragged by hand just before, or while, the screens change: still the streamer's", () => {
    const { open, change } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    change([MAIN]);
    win.shift({ ...ON_SECOND, x: 100 });
    settle();
    expect(homes.get("studio")).toEqual(homeAt(ON_SECOND));
    change([MAIN, SECOND]);
    vi.advanceTimersByTime(600);
    win.drag(CENTRE);
    settle();
    expect(win.getBounds()).toEqual(CENTRE);
    expect(homes.get("studio")).toEqual(homeAt(CENTRE));
  });

  it("closed at once after Windows moved it, before anything was said about the screens: its home is kept", () => {
    const { open } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    settle();
    screens = [MAIN];
    win.shift({ ...ON_SECOND, x: 100 });
    win.close();
    expect(homes.get("studio")).toEqual(homeAt(ON_SECOND));
  });

  it("minimised while its monitor goes and comes: it goes home once it is brought back", () => {
    const { open, change } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    settle();
    win.minimize();
    change([MAIN]);
    settle();
    win.normal = { ...ON_SECOND, x: 100 };
    change([MAIN, SECOND]);
    settle();
    win.restore();
    settle();
    expect(win.getBounds()).toEqual(ON_SECOND);
    expect(kept).toEqual(["studio"]);
  });

  it("maximised and moved to another screen by Windows: home again, maximised, with its smaller place as it was", () => {
    const { open, change } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    win.maximize();
    settle();
    screens = [MAIN];
    win.normal = { ...ON_SECOND, x: 180 };
    win.emit("move");
    change([MAIN]);
    settle();
    expect(win.getBounds()).toEqual(MAIN.workArea);
    change([MAIN, SECOND]);
    settle();
    expect(win.getBounds()).toEqual(SECOND.workArea);
    win.unmaximize();
    expect(win.getBounds()).toEqual(ON_SECOND);
  });
});

describe("other screens than before", () => {
  it("another main monitor, or another arrangement: the window goes with its monitor", () => {
    const { open, change } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    settle();
    change([monitor(2, "AOC", 0, 0, 2560, 1440), monitor(1, "DELL", -1920, 0, 1920, 1080)]);
    settle();
    expect(win.getBounds()).toEqual({ ...ON_SECOND, x: 180 });
    win.close();
    screens = [MAIN, SECOND];
    expect(open().win.getBounds()).toEqual(ON_SECOND);
    expect(kept).toEqual(["studio"]);
  });

  it("other scaling on the window's monitor: it still gets the size it had", () => {
    screens = [MAIN, monitor(2, "AOC", 1920, 0, 2560, 1440, 1.5)];
    const { memory, open, change } = start();
    homes.set("studio", homeOf({ normal: ON_SECOND, on: ON_SECOND, maximized: false, fullScreen: false }, screens)!);
    // Made on the main monitor, as Electron does before it moves a window.
    const win = new FakeWindow(CENTRE);
    memory.keep("studio", win as unknown as MemorableWindow, FIRST).show();
    expect(win.getBounds()).toEqual(ON_SECOND);
    win.close();
    const again = open().win;
    change([MAIN]);
    settle();
    change([MAIN, monitor(2, "AOC", 1920, 0, 2560, 1440, 1.5)]);
    settle();
    expect(again.getBounds()).toEqual(ON_SECOND);
    expect(kept).toEqual([]);
  });

  it("a window with no home of its own is only pulled back when it is off the screens", () => {
    const { open, change } = start();
    const { win } = open();
    change([MAIN]);
    settle();
    expect(win.getBounds()).toEqual(CENTRE);
    change([monitor(1, "DELL", 0, 0, 1280, 720)]);
    settle();
    expect(win.getBounds()).toEqual({ x: 180, y: 0, width: 1100, height: 680 });
    expect(kept).toEqual([]);
  });
});

describe("the compact strip (D-03)", () => {
  it("has a place of its own; the full window comes back where it was, maximised as it was", () => {
    const { open } = start();
    const { win, one } = open("dashboard");
    win.drag(ON_SECOND);
    win.maximize();
    // At once: what was just done is kept first.
    one.become(COMPACT_ID, stripPlace(win.getNormalBounds()), () => win.unmaximize());
    expect(win.getBounds()).toEqual({ x: 1920 + 2560 - 560 - 16, y: 16, ...COMPACT_SIZE });
    const moved = { x: 40, y: 30, width: 600, height: 300 };
    win.drag(moved);
    one.become("dashboard", FIRST, () => undefined);
    expect(win.isMaximized()).toBe(true);
    expect(win.getBounds()).toEqual(SECOND.workArea);
    settle();
    expect(homes.get("dashboard")).toEqual(homeAt(ON_SECOND, { maximized: true }));
    one.become(COMPACT_ID, stripPlace(null), () => win.unmaximize());
    expect(win.getBounds()).toEqual(moved);
    settle();
    expect(homes.get(COMPACT_ID)).toEqual(homeAt(moved));
    expect(kept).toEqual(["dashboard", COMPACT_ID]);
  });
});

describe("other platforms, and tests", () => {
  it("on a Mac, a window that gets there by itself a little later was not moved by the streamer", () => {
    homes.set("studio", homeAt(ON_SECOND));
    const { open } = start("darwin");
    const { win } = open();
    vi.advanceTimersByTime(300);
    win.shift({ ...ON_SECOND, x: 2101 });
    settle();
    expect(kept).toEqual([]);
    win.shift(CENTRE);
    settle();
    expect(kept).toEqual(["studio"]);
  });

  it("a hidden test window is placed but never shown, and its state is kept as it was", () => {
    const home = homeAt(ON_SECOND, { maximized: true });
    homes.set("studio", home);
    const { open } = start("win32", true);
    const { win } = open();
    expect(win.getBounds()).toEqual(ON_SECOND);
    settle();
    win.close();
    expect(win.visible).toBe(false);
    expect(homes.get("studio")).toEqual(home);
  });
});
