/**
 * How the Timeline view shares its room (UX-022, UX-023), kept between visits for the whole Studio
 * window:
 *
 *   namesWidth   the timeline's names column, which is the layer list: 240 px, 160 to 480
 *   split        the share of the height above the handle between the stage and the timeline
 *                (null: worked out from the window, so the timeline shows about nine rows)
 *   helpSeen     "How the timeline works" was shown open once; after that it starts folded
 */
import { useSyncExternalStore } from "react";

export const NAMES_W = { min: 160, start: 240, max: 480 } as const;
/** The stage's share of the height, at most and at least, when the handle is dragged. */
export const SPLIT = { min: 0.2, max: 0.8 } as const;

export interface TimelineLayout {
  readonly namesWidth: number;
  readonly split: number | null;
  readonly helpSeen: boolean;
}

const KEY = "showsteward.animation-timeline.layout";
const DEFAULTS: TimelineLayout = { namesWidth: NAMES_W.start, split: null, helpSeen: false };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** What was kept, made safe. */
export function readLayout(raw: string | null | undefined): TimelineLayout {
  if (!raw) return DEFAULTS;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof TimelineLayout, unknown>>;
    const width =
      typeof value.namesWidth === "number" && Number.isFinite(value.namesWidth) ? clamp(Math.round(value.namesWidth), NAMES_W.min, NAMES_W.max) : NAMES_W.start;
    const split = typeof value.split === "number" && Number.isFinite(value.split) ? clamp(value.split, SPLIT.min, SPLIT.max) : null;
    return { namesWidth: width, split, helpSeen: value.helpSeen === true };
  } catch {
    return DEFAULTS;
  }
}

let layout: TimelineLayout | null = null;
const listeners = new Set<() => void>();

const load = (): TimelineLayout => {
  try {
    return readLayout(globalThis.localStorage?.getItem(KEY));
  } catch {
    return DEFAULTS;
  }
};

export const getLayout = (): TimelineLayout => (layout ??= load());

export function setLayout(patch: Partial<TimelineLayout>): void {
  const now = getLayout();
  const next: TimelineLayout = {
    namesWidth: patch.namesWidth === undefined ? now.namesWidth : clamp(Math.round(patch.namesWidth), NAMES_W.min, NAMES_W.max),
    split: patch.split === undefined ? now.split : patch.split === null ? null : clamp(patch.split, SPLIT.min, SPLIT.max),
    helpSeen: patch.helpSeen ?? now.helpSeen,
  };
  if (next.namesWidth === now.namesWidth && next.split === now.split && next.helpSeen === now.helpSeen) return;
  layout = next;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Not kept: it still holds for this visit.
  }
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useTimelineLayout = (): TimelineLayout => useSyncExternalStore(subscribe, getLayout);

/**
 * The stage's share of the height when the streamer has not dragged the handle: the timeline gets
 * room for its bar, ruler, marker rows and about nine rows, or 44% of the height when that is more,
 * and the stage the rest, between 40% and 60%.
 */
export function defaultSplit(height: number, timelineNeeds: number): number {
  if (height <= 0) return 0.5;
  const timeline = Math.max(timelineNeeds, height * 0.44);
  return clamp((height - timeline) / height, 0.4, 0.6);
}
