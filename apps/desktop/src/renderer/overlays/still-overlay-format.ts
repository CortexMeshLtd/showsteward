/** What Overlay layouts puts on its canvas (S-O02, decision 93; still-overlay.tsx), pure so it is tested alone. */
import {
  alertWidgetSettingsOf,
  ANIMATION_PLAY_LIMITS,
  isLookType,
  lookIsPlayed,
  type AlertSampleAsk,
  type CardSample,
  type LayoutDrawing,
  type PlayerLayout,
  type PlayerState,
} from "@showsteward/protocol";
import { isAlertsStage as isAlerts } from "./alerts-widget-format.js";

type Widget = PlayerLayout["widgets"][number];

/** Between one alert and the next while they play. */
export const ALERT_GAP_MS = 700;

/** Which of the drawing's alerts shows, where on its time line, and whether it goes on. \`turn\`: another each time it is put somewhere. */
export interface AlertShown {
  readonly index: number;
  readonly playing: boolean;
  readonly turn: number;
}

const FALLBACK_MS = 6_000;
export const alertLength = (drawing: LayoutDrawing, index: number): number => drawing.alerts[index]?.sample.play.durationMs ?? FALLBACK_MS;

/** Standing still, an alert is in the middle of its time on stream: all of it has come in and none of it is on its way out. */
const placeOf = (drawing: LayoutDrawing, { index, playing, turn }: AlertShown): Pick<CardSample, "at" | "playing" | "turn"> => ({
  at: playing ? 0 : Math.min(ANIMATION_PLAY_LIMITS.maxDurationMs, Math.round(alertLength(drawing, index) / 2)),
  playing,
  turn,
});

/**
 * What the player is given: the drawing, with every widget where it is on the page now. One that has been taken away since
 * the drawing was made isn't there, and one that has been added comes with the next.
 */
export function stillState(drawing: LayoutDrawing, widgets: readonly Widget[], shown: AlertShown): PlayerState {
  const alert = drawing.alerts[shown.index];
  // Without its id, so that another layout takes its place at once and doesn't fade in.
  const { id: _id, ...layout } = drawing.state.layout;
  return {
    ...drawing.state,
    layout: {
      ...layout,
      widgets: layout.widgets.flatMap((drawn) => {
        const now = widgets.find((w) => w.id === drawn.id);
        if (!now) return [];
        const { x, y, width, height, layer, visible } = now;
        const cardSample = alert && isAlerts(drawn) ? { cardSample: { ...alert.sample, ...placeOf(drawing, shown) } } : {};
        return [{ ...drawn, x, y, width, height, layer, visible, live: { ...drawn.live, cardLooks: undefined, ...cardSample } }];
      }),
    },
  };
}

/** One that is drawn with HTML of the streamer's own, in its closed frame: by the hidden page that makes pictures of it (look-preview.tsx). */
export interface OwnDrawn {
  readonly widget: Widget;
  readonly look: { readonly id: string; readonly hash: string };
  /** For the Alerts widget: the alert that shows. */
  readonly alert?: AlertSampleAsk;
}

export function ownDrawn(drawing: LayoutDrawing, widgets: readonly Widget[], shown: AlertShown): OwnDrawn[] {
  const alert = drawing.alerts[shown.index];
  return drawing.state.layout.widgets.flatMap((drawn): OwnDrawn[] => {
    const widget = widgets.find((w) => w.id === drawn.id && w.visible);
    if (!widget) return [];
    if (isAlerts(drawn)) {
      const frame = alert?.sample.look;
      if (!frame || !alert.sample.alert) return [];
      const ask: AlertSampleAsk = { kind: alert.sample.alert, id: alert.id, animation: alert.sample.play.animation, ...placeOf(drawing, shown) };
      return [{ widget, look: { id: frame.look, hash: frame.hash }, alert: ask }];
    }
    if (!drawn.lookFrame || !isLookType(drawn.type) || lookIsPlayed(drawn.type)) return [];
    return [{ widget, look: { id: drawn.lookFrame.look, hash: drawn.lookFrame.hash } }];
  });
}

/** What the drawing is made from in a layout: another place or size needs no new one, but for the Alerts widget's length. */
export const drawingKey = (layout: Pick<PlayerLayout, "id" | "canvas" | "widgets">): string =>
  JSON.stringify([
    layout.id,
    layout.canvas,
    layout.widgets.map(({ id, type, props, visible }) => [id, type, props, isAlerts({ type, props }) ? [visible, alertWidgetSettingsOf(props).durationMs] : 0]),
  ]);

/** What stands in a widget's box where even its sample is nothing to see; null for every other. */
export function emptyWords({ type, props }: Pick<Widget, "type" | "props">): string | null {
  if (type === "image" && !props.asset) return "No picture yet";
  if (type === "emote-wall" && props.on === false) return "Switched off";
  return null;
}
