/** The streamer's own alerts that a layout can be shown with, by the demo in OBS (decision 90) and by its drawing (decision 93). */
import { ALERT_LOOK_KINDS, alertWidgetSettingsOf, type AnyAlertKey, type PlayerWidget } from "@showsteward/protocol";
import type { Alerts } from "../alerts/index.js";

export interface SampleAlert {
  readonly id: string;
  readonly kind: AnyAlertKey;
  readonly name: string;
}

/** Those switched on, in the streamer's order. */
export const sampleAlerts = (alerts: Pick<Alerts, "list">): SampleAlert[] =>
  alerts.list().alerts.flatMap(({ id, type, name, enabled }) => (enabled && Object.hasOwn(ALERT_LOOK_KINDS, type) ? [{ id, kind: type, name }] : []));

/** How long they stay up on this layout; null is each one's own length. */
export function alertLengthOn(widgets: readonly Pick<PlayerWidget, "type" | "visible" | "props">[]): number | null {
  const stage = widgets.find((w) => w.type === "animation-stage" && w.visible && (w.props.lane ?? "alerts") === "alerts");
  return alertWidgetSettingsOf(stage?.props ?? {}).durationMs;
}
