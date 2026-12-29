/**
 * The Alerts widget's own settings (S-O03, the Alerts element: an "animation-stage" widget on the
 * alerts lane), for the layout it is in. Each layout keeps its own, and S-O21's Copy to other layouts
 * copies them with the rest of the widget's settings.
 *
 * - `durationMs`: "How long they show", the layout's default length for an alert, in whole ms; null
 *   (or left out) for "As long as the animation". An alert that sets its own time on S-10 ("How long it
 *   stays: Set a time") keeps it: `alertLengthMs` is the one place that decides which length wins.
 *   The Core reads it from the layout on air when an alert's turn comes, and sends the length in the
 *   play, so the page and the Core's timing of the lane agree.
 * - `entrance`: "Where they enter from". "animation" plays the animation's own entrance only; "left",
 *   "right" and "top" bring the whole alert in from that side of its box first (the directions the
 *   animations' own slide and bounce entrances use), drawn by the overlay page (packages/player's
 *   animation stage) for ALERT_ENTRANCE_MS.
 *
 * The gap between alerts stays in Taking turns (S-18).
 */
import { ANIMATION_PLAY_LIMITS } from "./animation.js";
import { fail, ok, type Result } from "./validate.js";

/** S-O03 "Where they enter from", in the order the page offers them. */
export const ALERT_ENTRANCES = ["animation", "left", "right", "top"] as const;
export type AlertEntrance = (typeof ALERT_ENTRANCES)[number];

/** What S-O03 calls each. */
export const ALERT_ENTRANCE_LABELS: Readonly<Record<AlertEntrance, string>> = {
  animation: "As the animation",
  left: "Left",
  right: "Right",
  top: "Top",
};

/** How long the whole alert takes to come in from a side, ms (the overlay page's `--ss-anim-enter-ms`). */
export const ALERT_ENTRANCE_MS = 450;

export const ALERT_WIDGET_LIMITS = {
  /** The same range as S-10's "Set a time". */
  minDurationMs: ANIMATION_PLAY_LIMITS.minDurationMs,
  maxDurationMs: ANIMATION_PLAY_LIMITS.maxDurationMs,
  /** What "Set a time" starts at, as S-10's sample shows. */
  firstSetMs: 6000,
} as const;

export interface AlertWidgetSettings {
  /** The layout's default length, ms; null for the animation's own length. */
  readonly durationMs: number | null;
  readonly entrance: AlertEntrance;
}

export const ALERT_WIDGET_DEFAULTS: AlertWidgetSettings = { durationMs: null, entrance: "animation" };

/** Checks the two settings in a widget's props (other props are left to the widget). Left out means the default. */
export function parseAlertWidgetSettings(props: Readonly<Record<string, unknown>>): Result<AlertWidgetSettings> {
  const { minDurationMs: min, maxDurationMs: max } = ALERT_WIDGET_LIMITS;
  const durationMs = props.durationMs ?? null;
  if (durationMs !== null && (typeof durationMs !== "number" || !Number.isInteger(durationMs) || durationMs < min || durationMs > max)) {
    return fail(`how long they show must be from ${min / 1000} to ${max / 1000} seconds, or as long as the animation`);
  }
  const entrance = props.entrance ?? ALERT_WIDGET_DEFAULTS.entrance;
  if (typeof entrance !== "string" || !(ALERT_ENTRANCES as readonly string[]).includes(entrance)) {
    return fail(`where they enter from must be ${ALERT_ENTRANCES.join(", ")}`);
  }
  return ok({ durationMs: durationMs, entrance: entrance as AlertEntrance });
}

/** The same, where a wrong value (an older or hand-edited file) must not stop an alert: the defaults then. */
export function alertWidgetSettingsOf(props: Readonly<Record<string, unknown>>): AlertWidgetSettings {
  const parsed = parseAlertWidgetSettings(props);
  return parsed.ok ? parsed.value : ALERT_WIDGET_DEFAULTS;
}

/**
 * How long an alert stays, ms, and the one place that decides it: the alert's own time (S-10 "Set a
 * time"), else the layout's default (S-O03 "How long they show"), else the built-in default, which is
 * the animation's own length (null). The layout's default reaches only an animation that can change
 * its length (it has an exit marker) and that does not stay until it is hidden: the others always play
 * for their own length, as S-10 says of them.
 */
export function alertLengthMs(
  own: number | null,
  layout: number | null,
  animation: { readonly lengthAdjustable: boolean; readonly untilHidden?: boolean | undefined },
): number | null {
  if (own !== null) return own;
  if (layout !== null && animation.lengthAdjustable && animation.untilHidden !== true) return layout;
  return null;
}
