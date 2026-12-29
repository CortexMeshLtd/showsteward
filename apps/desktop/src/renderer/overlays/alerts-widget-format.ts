/**
 * The Alerts widget's settings in Overlay layouts (S-O03, the Alerts element): its words and its preview, pure so they
 * are tested alone. The preview is the real overlay player on the layout's canvas with just this widget, at
 * its place, playing a sample follow alert from the theme's set with the length and entrance this layout
 * gives an alert that has no time of its own (alertLengthMs), as the overlay in OBS would.
 */
import {
  ALERT_ENTRANCE_LABELS,
  ALERT_ENTRANCES,
  ANIMATION_FEED_EVENTS,
  alertLengthMs,
  alertWidgetSettingsOf,
  builtInAnimation,
  isEffects,
  type AlertEntrance,
  type AlertWidgetSettings,
  type AnimationPlayPayload,
  type PlayerState,
  type PlayerTheme,
  type PlayerWidget,
  type StreamEvent,
} from "@showsteward/protocol";

/** The Alerts element (alerts lane), not the effects' stage: the widget whose page this is. */
export const isAlertsStage = (widget: Pick<PlayerWidget, "type" | "props">): boolean => widget.type === "animation-stage" && !isEffects(widget);

/** The widget's length and entrance, with the defaults where it has none. */
export const alertsSettingsOf = (widget: Pick<PlayerWidget, "props">): AlertWidgetSettings => alertWidgetSettingsOf(widget.props);

/** "Where they enter from"'s choices, in their order. */
export const ENTRANCE_CHOICES: readonly { value: AlertEntrance; label: string }[] = ALERT_ENTRANCES.map((value) => ({
  value,
  label: ALERT_ENTRANCE_LABELS[value],
}));

/** "9 seconds", "1 second", "2.5 seconds". */
export function secondsWords(ms: number): string {
  const s = Math.round(ms / 100) / 10;
  return `${s.toLocaleString("en-GB")} ${s === 1 ? "second" : "seconds"}`;
}

/** How each entrance is said in a sentence. */
const ENTRANCE_WORDS: Readonly<Record<AlertEntrance, string>> = {
  animation: "comes in its animation's own way",
  left: "comes in from the left",
  right: "comes in from the right",
  top: "comes in from the top",
};

/** The help line under "How long they show". */
export function lengthHelp(settings: AlertWidgetSettings): string {
  return settings.durationMs === null
    ? "Each alert stays as long as its animation, or for the time set on its own page"
    : "For alerts without a time of their own. One with a time set on its own page keeps it";
}

/** The help line under "Where they enter from". */
export const entranceHelp = (entrance: AlertEntrance): string =>
  entrance === "animation" ? "Each alert comes in its animation's own way" : "The whole alert comes in from that side, then its animation plays";

/** The viewer the sample alert is for. */
export const SAMPLE_FOLLOWER = "mossy_owl";
const SAMPLE_CANVAS = { width: 1920, height: 1080 } as const;

/** The preview: the layout's canvas with just this widget at its place, in the theme's look. */
export function alertsPreviewState(widget: PlayerWidget, theme: PlayerTheme, canvas: { width: number; height: number } | null): PlayerState {
  const { locked: _locked, anchor: _anchor, ...rest } = widget;
  return {
    layout: {
      canvas: canvas ?? SAMPLE_CANVAS,
      widgets: [{ ...rest, layer: 1, visible: true, props: { ...widget.props, lane: "alerts" }, live: { look: theme.look } }],
    },
    theme,
  };
}

/** The sample: the theme's own follow card (Marquee's for a look that has none), and how long it stays. */
export interface SamplePlay {
  readonly event: StreamEvent;
  /** How long it stays, ms. */
  readonly lengthMs: number;
}

let plays = 0;

/** A sample follow alert as this layout would play one with no time of its own: the length by alertLengthMs, the entrance on the widget. */
export function samplePlay(look: string, settings: AlertWidgetSettings, at: number): SamplePlay {
  const entry = builtInAnimation(`${look}-follow`) ?? builtInAnimation("marquee-follow");
  const durationMs = entry ? alertLengthMs(null, settings.durationMs, entry) : null;
  const n = ++plays;
  const payload: AnimationPlayPayload = {
    id: `preview-alert-${n}`,
    animation: entry?.id ?? "marquee-follow",
    document: null,
    first: true,
    together: false,
    lane: "alerts",
    variables: { user: SAMPLE_FOLLOWER },
    countdownTo: null,
    text: {},
    durationMs,
    sound: null,
    test: false,
    tag: null,
    startAtMs: 0,
  };
  return {
    event: { id: `preview-alert-event-${n}`, type: ANIMATION_FEED_EVENTS.play, timestamp: at, source: "overlay", payload },
    lengthMs: durationMs ?? entry?.durationMs ?? 0,
  };
}

/** Takes a sample off its stage, so the next one plays at once instead of waiting its turn, as alerts on stream do. */
export const stopEvent = (playId: string, at: number): StreamEvent => ({
  ...{ id: `${playId}-stop`, type: ANIMATION_FEED_EVENTS.stop, timestamp: at, source: "overlay" },
  payload: { id: playId },
});

/** Under the preview: what the sample shows, in this layout's settings. */
export function previewWords(settings: AlertWidgetSettings, lengthMs: number): string {
  const stays = settings.durationMs === null ? `stays ${secondsWords(lengthMs)}, as long as its animation` : `stays ${secondsWords(lengthMs)}`;
  return `A sample follow alert: it ${ENTRANCE_WORDS[settings.entrance]} and ${stays}. Only you see the preview.`;
}
