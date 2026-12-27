/**
 * The dashboard's compact mode (mock-up D-03): "a small always-on-top strip for single-monitor
 * streaming". Pure, so it is tested alone; window/compact-window.ts applies it to the window.
 *
 * The strip has a place of its own (COMPACT_ID) beside the full window's, so each comes back where it was, also after
 * a restart (the windows settings' `compactMode` says the dashboard was a strip when it closed).
 */
import { homeBounds, monitorAt, type Placer, type Rect } from "./bounds.js";

/** The strip's id among the remembered places. */
export const COMPACT_ID = "compact";
/** The strip's first size: the mock-up's 560 px wide, and tall enough for its rows with two chat lines, as drawn. */
export const COMPACT_SIZE = { width: 560, height: 250 } as const;
/** Smaller than this, the rows no longer fit side by side. */
export const COMPACT_MIN_SIZE = { width: 420, height: 200 } as const;
/** The first time, the strip goes this far in from the top right corner of the screen. */
const COMPACT_MARGIN = 16;

/**
 * Where the strip goes: where it was last time if its monitor is there, otherwise the top right corner of the screen
 * the full window is on (`from`), or of the main screen. Never maximised or full screen.
 */
export function stripPlace(from: Rect | null): Placer {
  return (home, monitors) => {
    const was = home && homeBounds(home, monitors);
    if (was) return { bounds: was, maximized: false, fullScreen: false, home: true };
    const size = home ? { width: home.width, height: home.height } : COMPACT_SIZE;
    const area = ((from && monitorAt(from, monitors, "workArea")) ?? monitors[0])?.workArea;
    if (!area) return { bounds: { x: 0, y: 0, ...size }, maximized: false, fullScreen: false, home: false };
    const width = Math.min(size.width, area.width);
    const height = Math.min(size.height, area.height);
    const bounds = { x: area.x + Math.max(0, area.width - width - COMPACT_MARGIN), y: area.y + Math.min(COMPACT_MARGIN, area.height - height), width, height };
    return { bounds, maximized: false, fullScreen: false, home: false };
  };
}
