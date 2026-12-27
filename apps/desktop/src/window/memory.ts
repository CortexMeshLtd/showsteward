/**
 * Every window comes back where the streamer left it: on its monitor, at its size, maximised or full screen as it was.
 *
 * A new window needs an id of its own (lower-case letters, digits, ":", "_" and "-") and this:
 *
 *   const first = sized({ width: 1100, height: 720 });
 *   const win = new BrowserWindow({ ...memory.opening("my-window", first).bounds, show: false, ... });
 *   const kept = memory.keep("my-window", win, first);
 *   win.once("ready-to-show", () => kept.show());
 *
 * Only what the streamer does is kept as the window's home. What we do (a place for now, because its monitor is away)
 * and what Windows does (monitors asleep, unplugged, turned or rescaled) never is, so a window goes home when its
 * monitor is back, unless the streamer has moved it since. How the two are told apart:
 * - "will-move" and "will-resize" come only from a hand on the window (Windows and Mac);
 * - anything else that changes it (Windows' own snapping and shortcuts, the maximise button) is the streamer's too,
 *   except while the screens are changing and just after, when it is Windows moving windows about.
 */
import type { WindowPlace } from "@showsteward/core";
import type { BrowserWindow, Screen } from "electron";
import { homeOf, measured, monitorAt, rescueWindow, type Monitor, type Placement, type Placer, type Reading, type Rect } from "./bounds.js";
import type { WindowPlaces } from "./places.js";

/** The streamer has stopped moving it. */
const SAVE_MS = 750;
/** A change of screens comes as several events: this long after the last, the windows are put right. */
const SCREENS_MS = 500;
/** Windows may still be moving windows about after that: this long after the last event they are put right once more. */
const SCREENS_DONE_MS = 3_000;
/** On a Mac and Linux a window gets to where it was put a little later, by itself. On Windows it is there at once. */
const OWN_MS = 1_000;
/** With scaling, a window is set to whole device pixels, a little off what was asked. */
const ROUNDING = 2;

/** What is used of a window. */
export type MemorableWindow = Pick<
  BrowserWindow,
  | "getBounds"
  | "getNormalBounds"
  | "setBounds"
  | "isDestroyed"
  | "isMinimized"
  | "isMaximized"
  | "isFullScreen"
  | "maximize"
  | "unmaximize"
  | "setFullScreen"
  | "show"
  | "on"
  | "once"
>;

export interface KeptWindow {
  /** Once its page has drawn: shows the window, maximised or full screen as it was. */
  show(): void;
  /** The same window becomes another one, with a place of its own (D-03: the strip, and back). `change` makes it so. */
  become(id: string, placer: Placer, change: () => void): void;
}

export interface WindowMemory {
  /** Where the window with this id opens. */
  opening(id: string, placer: Placer): Placement;
  /** Puts it there and remembers it from now on, until it closes. */
  keep(id: string, win: MemorableWindow, placer: Placer): KeptWindow;
  /** A monitor came, went, or was turned, moved or rescaled. */
  screensChanged(): void;
  stop(): void;
}

export interface WindowMemoryDeps {
  places: Pick<WindowPlaces, "home" | "keep">;
  /** The monitors now, the main one first. */
  monitors: () => Monitor[];
  /** Tests: windows are never shown. */
  hidden: boolean;
  platform?: NodeJS.Platform;
}

const near = (a: Rect, b: Rect, by: number): boolean =>
  Math.abs(a.x - b.x) <= by && Math.abs(a.y - b.y) <= by && Math.abs(a.width - b.width) <= by && Math.abs(a.height - b.height) <= by;

export function createWindowMemory(deps: WindowMemoryDeps): WindowMemory {
  const { places, monitors, hidden } = deps;
  const ownMs = (deps.platform ?? process.platform) === "win32" ? 0 : OWN_MS;
  const layout = (): string => JSON.stringify(monitors());
  /** The screens the windows were last put right for. */
  let settledFor = layout();
  let settling = false;
  let first: ReturnType<typeof setTimeout> | undefined;
  let last: ReturnType<typeof setTimeout> | undefined;
  const all = new Set<{ screensChanged(): void; settle(): void; stop(): void }>();

  const homeFor = (id: string): WindowPlace | null => {
    const home = places.home(id);
    if (!home || home.monitor || settling) return home;
    // From before the monitor was kept.
    const now = measured(home, monitors());
    if (now) places.keep(id, now);
    return now ?? home;
  };

  function screensChanged(): void {
    settling = true;
    for (const one of all) one.screensChanged();
    clearTimeout(first);
    clearTimeout(last);
    first = setTimeout(() => all.forEach((one) => one.settle()), SCREENS_MS);
    last = setTimeout(() => {
      settledFor = layout();
      settling = false;
      for (const one of all) one.settle();
    }, SCREENS_DONE_MS);
  }

  function keep(firstId: string, win: MemorableWindow, firstPlacer: Placer): KeptWindow {
    let id = firstId;
    let placer = firstPlacer;
    let shown = false;
    /** We are moving it now, or (Mac, Linux) it may still be on its way. */
    let ours = false;
    let arriving: ReturnType<typeof setTimeout> | undefined;
    let saving: ReturnType<typeof setTimeout> | undefined;
    /** Moved or resized by hand, not kept yet; and where that ended, measured on the screens there were then. */
    let byHand = false;
    let handPlace: ReturnType<typeof homeOf> = null;
    /** What to do once it is no longer minimised. */
    let whenBack: (() => void) | null = null;
    /** Minimised, a window says nothing true about where it is or whether it was maximised: what it was before counts. */
    let seen: Reading = { normal: win.getNormalBounds(), on: win.getBounds(), maximized: false, fullScreen: false };
    /** Where it was when nobody but us or Windows had touched it: what differs from this is the streamer's. */
    let at = seen;

    const look = (): Reading => {
      if (win.isMinimized()) return seen;
      const fullScreen = win.isFullScreen();
      // Full screen hides whether it was maximised before, and goes back to that.
      seen = { normal: win.getNormalBounds(), on: win.getBounds(), maximized: fullScreen ? seen.maximized : win.isMaximized(), fullScreen };
      return seen;
    };
    const same = (a: Reading, b: Reading): boolean =>
      near(a.normal, b.normal, 0) &&
      a.maximized === b.maximized &&
      a.fullScreen === b.fullScreen &&
      monitorAt(a.on, monitors())?.id === monitorAt(b.on, monitors())?.id;

    /** Where it is now is not the streamer's doing. */
    const rest = (): void => {
      clearTimeout(saving);
      byHand = false;
      handPlace = null;
      at = look();
    };
    const byUs = (move: () => void): void => {
      ours = true;
      try {
        move();
      } finally {
        ours = false;
      }
      rest();
      if (ownMs === 0) return;
      clearTimeout(arriving);
      arriving = setTimeout(() => {
        arriving = undefined;
        if (!win.isDestroyed() && !byHand) rest();
      }, ownMs);
    };

    /** Keeps where it is as its home, if the streamer put it there. */
    const commit = (): void => {
      clearTimeout(saving);
      const hand = byHand;
      const ended = handPlace;
      byHand = false;
      handPlace = null;
      if (win.isDestroyed()) return;
      // The screens changed and Electron has not said so yet.
      if (!settling && layout() !== settledFor) screensChanged();
      if (!hand && (settling || arriving !== undefined)) return;
      const now = look();
      if (same(now, at)) return;
      at = now;
      const place = (settling ? ended : null) ?? homeOf(now, monitors());
      if (place) places.keep(id, place);
    };
    const changed = (): void => {
      if (ours || win.isDestroyed()) return;
      look();
      if (!byHand && (settling || arriving !== undefined)) return;
      clearTimeout(saving);
      saving = setTimeout(commit, SAVE_MS);
    };
    const handMoves = (): void => {
      byHand = true;
      changed();
    };
    const handStops = (): void => {
      changed();
      if (byHand && !win.isDestroyed()) handPlace = homeOf(look(), monitors());
    };

    const put = (to: Pick<Placement, "bounds" | "maximized" | "fullScreen">): void => {
      if (win.isDestroyed()) return;
      if (win.isMinimized()) {
        whenBack = () => put(to);
        return;
      }
      whenBack = null;
      byUs(() => {
        if (win.isFullScreen()) win.setFullScreen(false);
        if (win.isFullScreen()) {
          // A Mac takes its time over leaving full screen, and moves nothing until then.
          win.once("leave-full-screen", () => put(to));
          return;
        }
        if (win.isMaximized()) win.unmaximize();
        win.setBounds(to.bounds);
        // Coming from a monitor with other scaling it gets the wrong size: asked again once it is there, it is right
        // (electron/electron#10862, #18622).
        if (!near(win.getBounds(), to.bounds, 0)) win.setBounds(to.bounds);
        if (!shown) return;
        if (to.maximized) win.maximize();
        if (to.fullScreen) win.setFullScreen(true);
      });
    };
    const isAt = (to: Placement): boolean => {
      const now = look();
      if (shown && (now.maximized !== to.maximized || now.fullScreen !== to.fullScreen)) return false;
      if (!now.maximized && !now.fullScreen) return near(now.normal, to.bounds, ROUNDING);
      return monitorAt(now.on, monitors())?.id === monitorAt(to.bounds, monitors())?.id;
    };

    const one = {
      /** What was done by hand before the screens changed is still the streamer's; anything else may be Windows'. */
      screensChanged(): void {
        if (handPlace) places.keep(id, handPlace);
        else if (byHand) return;
        clearTimeout(saving);
        byHand = false;
        handPlace = null;
      },
      /** The screens are as they will be: home, if its monitor is there; otherwise only back onto a screen. */
      settle(): void {
        // In the streamer's hand now: where they let go is where it stays.
        if (win.isDestroyed() || byHand) return;
        if (win.isMinimized()) {
          rest();
          whenBack = () => one.settle();
          return;
        }
        whenBack = null;
        const home = homeFor(id);
        const to = home && placer(home, monitors());
        if (to?.home) {
          if (isAt(to)) rest();
          else put(to);
          return;
        }
        const now = look();
        // Windows itself moves a maximised or full-screen window with its screen.
        const back = now.maximized || now.fullScreen ? null : rescueWindow(now.on, monitors());
        if (back) put({ bounds: back, maximized: false, fullScreen: false });
        else rest();
      },
      stop(): void {
        clearTimeout(saving);
        clearTimeout(arriving);
      },
    };
    all.add(one);

    win.on("will-move", handMoves);
    win.on("will-resize", handMoves);
    win.on("moved", handStops);
    win.on("resized", handStops);
    win.on("move", changed);
    win.on("resize", changed);
    win.on("maximize", changed);
    win.on("unmaximize", changed);
    win.on("enter-full-screen", changed);
    win.on("leave-full-screen", changed);
    // After the event: Windows is still restoring the window while it is told.
    win.on("restore", () => setTimeout(() => !win.isDestroyed() && !win.isMinimized() && whenBack?.(), 0));
    win.on("close", commit);
    win.on("closed", () => {
      one.stop();
      all.delete(one);
    });
    put(placer(homeFor(id), monitors()));

    return {
      show() {
        if (hidden || win.isDestroyed()) return;
        shown = true;
        const to = placer(homeFor(id), monitors());
        byUs(() => {
          if (to.maximized) win.maximize();
          win.show();
          if (to.fullScreen) win.setFullScreen(true);
        });
      },
      become(nextId, nextPlacer, change) {
        commit();
        id = nextId;
        placer = nextPlacer;
        byUs(change);
        put(placer(homeFor(id), monitors()));
      },
    };
  }

  return {
    opening: (id, placer) => placer(homeFor(id), monitors()),
    keep,
    screensChanged,
    stop() {
      clearTimeout(first);
      clearTimeout(last);
      for (const one of all) one.stop();
    },
  };
}

/** Electron's displays, the main one first. */
export function monitorsOf(screen: Pick<Screen, "getPrimaryDisplay" | "getAllDisplays">): Monitor[] {
  const main = screen.getPrimaryDisplay().id;
  return screen
    .getAllDisplays()
    .map(({ id, label, bounds, workArea, scaleFactor }) => ({ id, label, bounds, workArea, scale: scaleFactor }))
    .sort((a, b) => Number(b.id === main) - Number(a.id === main));
}

/** Tells of every change of the screens until the returned function is called. */
export function followScreens(screen: Pick<Screen, "on" | "off">, changed: () => void): () => void {
  screen.on("display-removed", changed);
  screen.on("display-added", changed);
  screen.on("display-metrics-changed", changed);
  return () => {
    screen.off("display-removed", changed);
    screen.off("display-added", changed);
    screen.off("display-metrics-changed", changed);
  };
}
