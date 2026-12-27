/**
 * How an alert looks, on the alert's own page: "How it looks" between Animation and Message (S-O77), and the preview with its
 * time line while the theme has HTML for it. That preview is the overlay's own page, which is sent nothing but made-up events
 * by name, so a viewer typed under it plays in "Test in OBS" and on the built-in card, and not here.
 */
import { useState, type ReactElement } from "react";
import type { Alert, AlertLookState, LookSummary } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { HowItLooks } from "../overlays/how-it-looks.js";
import { LookStage } from "../overlays/look-preview.js";
import { alertHtmlWords, alertPlace } from "../overlays/widget-html.js";
import { lookById, showing } from "./alert-looks-format.js";
import type { AlertClock } from "./alert-clock.js";
import { stillOf } from "./alert-view.js";
import { ALERT_WIDGET, AlertStage, usePlayOnce } from "./alert-stage.js";
import { TimeLine } from "./time-line.js";

export function AlertLooksCard({
  state,
  looks,
  alert,
  label,
  animation,
  disabled,
  before,
}: {
  state: AlertLookState;
  looks: readonly LookSummary[];
  alert: Pick<Alert, "id" | "type">;
  /** "Cheer". */
  label: string;
  /** The animation's name, for one with no card. */
  animation: string;
  disabled: boolean;
  /** Saves what waits in the form, which is left behind. */
  before: () => Promise<unknown>;
}): ReactElement | null {
  const of = state.alerts.find((a) => a.id === alert.id);
  if (!of) return null;
  const look = lookById(looks, of.now.look);
  if (!of.hasCard)
    return (
      <div className="sect">
        <HowItLooks
          theme={state.theme}
          at={null}
          text={`${animation} has no card for your theme to style, so it plays as it always has.${of.now.look === null ? "" : " Pick another animation to use your HTML again."}`}
        />
      </div>
    );
  return (
    <div className="sect" data-html={of.now.from}>
      <HowItLooks
        theme={state.theme}
        at={alertPlace(of.now, alert.id)}
        text={alertHtmlWords(state.theme, of.now)}
        disabled={disabled}
        before={before}
        picture={
          <LookStage
            widget={ALERT_WIDGET}
            look={showing(looks, of.now)}
            alert={stillOf({ kind: alert.type, id: alert.id })}
            label={`${label}, as it looks in ${state.theme.name}`}
            small
            className="al-wide"
          />
        }
      >
        {look && (look.held || !look.passes) && (
          <div className="small alerts-problem">
            <Icon name={look.held ? "eyeoff" : "alert"} size="sm" />{" "}
            {look.held ? "The built-in card is used until you have looked at this HTML." : "It doesn't pass the checks, so the built-in card is used."}
          </div>
        )}
      </HowItLooks>
    </div>
  );
}

/** The preview of an alert whose card is the streamer's own HTML, with the time line. */
export function LookedAlert({
  state,
  looks,
  alert,
  label,
  clock,
}: {
  state: AlertLookState;
  looks: readonly LookSummary[];
  alert: Pick<Alert, "id" | "type">;
  label: string;
  clock: AlertClock;
}): ReactElement | null {
  const [drawn, setDrawn] = useState(false);
  usePlayOnce(clock, drawn);
  const of = state.alerts.find((a) => a.id === alert.id);
  if (!of) return null;
  return (
    <>
      <AlertStage
        look={showing(looks, of.now)}
        ask={{ kind: alert.type, id: alert.id }}
        clock={clock}
        label={`${label}, as it looks in ${state.theme.name}`}
        onItem={(item) => setDrawn(Boolean(item?.drawn))}
      />
      <TimeLine clock={clock} />
    </>
  );
}
