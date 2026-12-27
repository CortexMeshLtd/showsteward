/**
 * How dragging on the timeline snaps (mock-up S-A06 "Snap to: Markers and keyframes, Frames, Off"
 * and the frames per second beside it, in the timeline's bar at both heights). One setting
 * for the whole Studio window, kept between visits.
 *
 *   marks    things dragged click onto markers, other keyframes, the start or end of a layer, the
 *            playhead, and the start and end of the animation when they come within a few pixels
 *   frames   things dragged land on whole frames (30 or 60 a second)
 *   off      times move freely, to the thousandth of a second
 *
 * Holding Alt while dragging moves freely whatever the setting. The frames per second are also the
 * step of the Left and Right keys. Times are kept in milliseconds whatever is chosen.
 */
import { useSyncExternalStore } from "react";

export type SnapMode = "marks" | "frames" | "off";
export type Fps = 30 | 60;

export interface SnapSettings {
  readonly mode: SnapMode;
  readonly fps: Fps;
  /** The last mode that was on. */
  readonly lastOn: Exclude<SnapMode, "off">;
}

const KEY = "showsteward.animation-timeline.snap";
const DEFAULTS: SnapSettings = { mode: "marks", fps: 30, lastOn: "marks" };

function load(): SnapSettings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return DEFAULTS;
    const value = JSON.parse(raw) as Partial<SnapSettings>;
    const mode = value.mode === "frames" || value.mode === "off" ? value.mode : "marks";
    const lastOn = value.lastOn === "frames" ? "frames" : "marks";
    return { mode, fps: value.fps === 60 ? 60 : 30, lastOn };
  } catch {
    return DEFAULTS;
  }
}

let settings: SnapSettings | null = null;
const listeners = new Set<() => void>();

export const getSnap = (): SnapSettings => (settings ??= load());

export function setSnap(patch: Partial<Pick<SnapSettings, "mode" | "fps">>): void {
  const now = getSnap();
  const mode = patch.mode ?? now.mode;
  const next: SnapSettings = { mode, fps: patch.fps ?? now.fps, lastOn: mode === "off" ? now.lastOn : mode };
  if (next.mode === now.mode && next.fps === now.fps && next.lastOn === now.lastOn) return;
  settings = next;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Not kept: it still holds for this visit.
  }
  for (const listener of [...listeners]) listener();
}

export const subscribeSnap = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSnap = (): SnapSettings => useSyncExternalStore(subscribeSnap, getSnap);
