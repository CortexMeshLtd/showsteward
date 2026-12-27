/**
 * Where a window goes, from where the streamer left it (its home) and the monitors there are now, and what of a
 * window's place is kept as its home. Pure, so monitors can be made up. window/memory.ts moves the windows.
 *
 * A home is measured from its own monitor, so it still holds when Windows puts the screens another way round.
 */
import type { PlaceMonitor, WindowPlace } from "@showsteward/core";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What is used of Electron's Display. The main one is first in every list of them. */
export interface Monitor {
  id: number;
  /** Its own name; empty when it gives none, or not yet. */
  label: string;
  bounds: Rect;
  /** Without the taskbar. */
  workArea: Rect;
  scale: number;
}

export interface Placement {
  bounds: Rect;
  maximized: boolean;
  fullScreen: boolean;
  /** This is the window's home. False: it has none yet, or its monitor isn't there, so this is only for now. */
  home: boolean;
}

/** Where a window is now. */
export interface Reading {
  /** Its place when neither maximised nor full screen. */
  normal: Rect;
  /** Where it really is: maximised on another monitor than `normal`, say. */
  on: Rect;
  maximized: boolean;
  fullScreen: boolean;
}

export type Size = Pick<Rect, "width" | "height">;

/** Works out where a window goes: `sized` for most, `stripPlace` (compact.ts) for the strip. */
export type Placer = (home: WindowPlace | null, monitors: readonly Monitor[]) => Placement;

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The monitor holding most of it; null when it is on none. */
export function monitorAt(rect: Rect, monitors: readonly Monitor[], part: "bounds" | "workArea" = "bounds"): Monitor | null {
  let best: Monitor | null = null;
  let most = 0;
  for (const monitor of monitors) {
    const shared = overlap(rect, monitor[part]);
    if (shared > most) {
      best = monitor;
      most = shared;
    }
  }
  return best;
}

/** Windows draws a window's resize edges outside what it shows; this much off a screen still counts as on it. */
const EDGE_SLACK = 8;

function whollyOn(rect: Rect, areas: readonly Rect[]): boolean {
  const inner: Rect = {
    x: rect.x + EDGE_SLACK,
    y: rect.y + EDGE_SLACK,
    width: Math.max(1, rect.width - 2 * EDGE_SLACK),
    height: Math.max(1, rect.height - 2 * EDGE_SLACK),
  };
  return areas.reduce((sum, area) => sum + overlap(inner, area), 0) >= inner.width * inner.height;
}

/** Enough of the title bar shows to take hold of. */
const GRIP = { width: 100, height: 20 };
const reachable = (rect: Rect, areas: readonly Rect[]): boolean =>
  areas.some((area) => overlap({ ...rect, height: GRIP.height * 2 }, area) >= GRIP.width * GRIP.height);

/** Moved the least that puts it wholly in the area, and made smaller if it is larger than that. */
function fit(rect: Rect, area: Rect): Rect {
  const width = Math.min(rect.width, area.width);
  const height = Math.min(rect.height, area.height);
  return {
    x: Math.min(Math.max(rect.x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(rect.y, area.y), area.y + area.height - height),
    width,
    height,
  };
}

function centred(size: Size, area: Rect | undefined): Rect {
  if (!area) return { x: 0, y: 0, width: size.width, height: size.height };
  const width = Math.min(size.width, area.width);
  const height = Math.min(size.height, area.height);
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height };
}

const sameSize = (saved: PlaceMonitor, now: Monitor): boolean =>
  saved.width === now.bounds.width && saved.height === now.bounds.height && saved.scale === now.scale;

/**
 * The monitor a home is on, or null when it isn't there now. Electron's id tells monitors apart while the PC runs (the
 * same on a Mac), but on Windows it is made from numbers a restart hands out again, so the monitor's name counts, then
 * its size and scaling. Two of the same model are told apart by where they are. A monitor that has only just woken may
 * not have said its name yet: then its id, or its size and scaling, are enough.
 */
export function findMonitor(saved: PlaceMonitor, monitors: readonly Monitor[]): Monitor | null {
  const away = (m: Monitor): number => Math.abs(m.bounds.x - saved.x) + Math.abs(m.bounds.y - saved.y);
  const score = (m: Monitor): number => {
    const named = m.label !== "" && m.label === saved.label;
    const nameless = m.label === "" || saved.label === "";
    if (!named && !(nameless && (m.id === saved.id || sameSize(saved, m)))) return 0;
    return (m.id === saved.id ? 4 : 0) + (named ? 2 : 0) + (sameSize(saved, m) ? 1 : 0) + 1;
  };
  const [best] = monitors
    .map((monitor) => ({ monitor, score: score(monitor), away: away(monitor) }))
    .filter((found) => found.score > 0)
    .sort((a, b) => b.score - a.score || a.away - b.away);
  return best?.monitor ?? null;
}

/** Where a home is now, or null when its monitor isn't there. */
export function homeBounds(home: WindowPlace, monitors: readonly Monitor[]): Rect | null {
  const { monitor: saved, width, height } = home;
  const monitor = saved ? findMonitor(saved, monitors) : monitorAt(home, monitors, "workArea");
  if (!monitor) return null;
  const rect = saved ? { x: monitor.bounds.x + home.x, y: monitor.bounds.y + home.y, width, height } : { x: home.x, y: home.y, width, height };
  if (whollyOn(rect, [monitor.workArea])) return rect;
  // Across two monitors, or partly off the edge because the streamer put it so: as it was, while its monitor is too.
  const areas = monitors.map((m) => m.workArea);
  if ((!saved || sameSize(saved, monitor)) && (whollyOn(rect, areas) || (home.offEdge && reachable(rect, areas)))) return rect;
  return fit(rect, monitor.workArea);
}

/** Its home; or with none, or its monitor away, the middle of the main screen. */
export function placeWindow(home: WindowPlace | null, monitors: readonly Monitor[], size: Size): Placement {
  const bounds = home && homeBounds(home, monitors);
  if (home && bounds) return { bounds, maximized: home.maximized, fullScreen: home.fullScreen, home: true };
  // Not full screen: that is for the monitor it was on, not over whatever this one shows.
  return { bounds: centred(home ?? size, monitors[0]?.workArea), maximized: home?.maximized ?? false, fullScreen: false, home: false };
}

/** For a window that opens in the middle of the main screen at this size until the streamer moves it. */
export function sized(size: Size): Placer {
  return (home, monitors) => placeWindow(home, monitors, size);
}

/** What to keep of where a window is; null when no monitor is there to measure it from. */
export function homeOf(now: Reading, monitors: readonly Monitor[]): WindowPlace | null {
  // `on` says which monitor: that is where a maximised window comes back.
  const on = monitorAt(now.on, monitors) ?? monitorAt(now.normal, monitors) ?? monitors[0];
  if (!on) return null;
  const from = monitorAt(now.normal, monitors) ?? on;
  return {
    monitor: { id: on.id, label: on.label, x: on.bounds.x, y: on.bounds.y, width: on.bounds.width, height: on.bounds.height, scale: on.scale },
    x: now.normal.x - from.bounds.x,
    y: now.normal.y - from.bounds.y,
    width: now.normal.width,
    height: now.normal.height,
    maximized: now.maximized,
    fullScreen: now.fullScreen,
    offEdge: !whollyOn(
      now.normal,
      monitors.map((m) => m.workArea),
    ),
  };
}

/**
 * A home from before the monitor was kept, measured from the monitor it is on; null while it isn't wholly on the screens,
 * as they may not be the ones it was on.
 */
export function measured(home: WindowPlace, monitors: readonly Monitor[]): WindowPlace | null {
  const { x, y, width, height, maximized, fullScreen } = home;
  const rect = { x, y, width, height };
  const areas = monitors.map((m) => m.workArea);
  return whollyOn(rect, areas) ? homeOf({ normal: rect, on: rect, maximized, fullScreen }, monitors) : null;
}

/**
 * UX-153: after a screen is unplugged, turned or rescaled, where a window with no home there goes when it is now
 * partly or wholly off every screen; null when it is still wholly on them (one or several), so it is left where it is.
 * A window still partly on a screen is pulled back onto that screen (and made smaller to fit it); one on no screen at
 * all goes to the middle of the main screen.
 */
export function rescueWindow(bounds: Rect, monitors: readonly Monitor[]): Rect | null {
  const areas = monitors.map((m) => m.workArea);
  if (areas.length === 0 || whollyOn(bounds, areas)) return null;
  const on = monitorAt(bounds, monitors, "workArea");
  return on ? fit(bounds, on.workArea) : centred(bounds, areas[0]);
}
