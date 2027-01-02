/**
 * Windows and monitors made up, with what the real ones do written in from Electron 45's and Chromium's own source:
 * "moved" and "resized" only after a drag, a minimised window that says it isn't maximised and gives another place, a
 * maximised window that is moved with its monitor, and the wrong size at first on a monitor with other scaling.
 */
import { EventEmitter } from "node:events";
import type { WindowPlace } from "@showsteward/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeOf, monitorAt, sized, type Monitor, type Rect } from "./bounds.js";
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

  it("each window by its own id, such as two mod views", () => {
    const { open } = start();
    open("mod-view:comedymonkey").win.drag(ON_SECOND);
    open("mod-view:somebody_else").win.drag({ ...CENTRE, x: 0 });
    settle();
    expect(open("mod-view:comedymonkey").win.getBounds()).toEqual(ON_SECOND);
  });

  it("a place from before the monitor was kept gets its monitor when its window opens", () => {
    homes.set("studio", { ...homeAt(ON_SECOND), monitor: null, x: ON_SECOND.x, y: ON_SECOND.y, maximized: true });
    const { open } = start();
    expect(open().win.getBounds()).toEqual(SECOND.workArea);
    expect(homes.get("studio")).toEqual(homeAt(ON_SECOND, { maximized: true }));
  });
});

describe("a monitor that isn't there", () => {
  it("opened while its monitor is away, and closed there: its home is kept", () => {
    const home = homeAt(ON_SECOND, { maximized: true });
    homes.set("studio", home);
    screens = [MAIN];
    const { win } = start().open();
    expect(win.getBounds()).toEqual(MAIN.workArea);
    settle();
    win.close();
    expect(homes.get("studio")).toEqual(home);
  });

  it("unplugged while it runs: the window is put wholly on a screen, and is home when it is back, wherever Windows left it", () => {
    const { open, change } = start();
    const { win } = open();
    win.drag(ON_SECOND);
    settle();
    // Windows may move the window before Electron says the screens changed.
    screens = [MAIN];
    win.shift({ ...ON_SECOND, x: 1500 });
    change([MAIN]);
    settle();
    expect(win.getBounds()).toEqual({ ...ON_SECOND, x: 720, y: 140 });
    change([MAIN, SECOND]);
    // Windows puts windows about once more after it said so.
    vi.advanceTimersByTime(1_500);
    win.shift({ ...ON_SECOND, x: 60 });
    settle();
    expect(win.getBounds()).toEqual(ON_SECOND);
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
    const { memory } = start();
    homes.set("studio", homeOf({ normal: ON_SECOND, on: ON_SECOND, maximized: false, fullScreen: false }, screens)!);
    // Made on the main monitor, as Electron does before it moves a window.
    const win = new FakeWindow(CENTRE);
    memory.keep("studio", win as unknown as MemorableWindow, FIRST).show();
    expect(win.getBounds()).toEqual(ON_SECOND);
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
