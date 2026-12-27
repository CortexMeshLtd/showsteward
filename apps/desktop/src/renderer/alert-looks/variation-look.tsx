/** S-O77 on a variation's line: how it looks, and the way to the HTML it has in the theme. Left alone, it is the same as its alert. */
import type { ReactElement } from "react";
import type { AlertLookState, AnyAlertKey, LookSummary } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { useEditTheme } from "../overlays/edit-theme.js";
import { LookStage } from "../overlays/look-preview.js";
import { alertPlace, lineHtmlWords } from "../overlays/widget-html.js";
import { showing } from "./alert-looks-format.js";
import { ALERT_WIDGET } from "./alert-stage.js";
import { stillOf } from "./alert-view.js";

export function VariationLook({
  state,
  looks,
  alert,
  line,
  disabled,
  before,
}: {
  state: AlertLookState;
  looks: readonly LookSummary[];
  alert: { readonly id: string; readonly type: AnyAlertKey };
  /** `number`: the variation's own, which a line has from when it is first saved. */
  line: { readonly n: number; readonly number: number | undefined };
  disabled: boolean;
  /** Saves the list, which is left behind. */
  before: () => Promise<boolean>;
}): ReactElement | null {
  const [edit, dialog] = useEditTheme();
  const of = state.alerts.find((a) => a.id === alert.id);
  if (!of) return null;
  const mine = of.variations.find((v) => v.number === line.number);
  const { now, hasCard } = mine ?? { now: of.now, hasCard: true };
  const words = hasCard ? lineHtmlWords(now, of.label) : "No card";
  return (
    <>
      <button
        type="button"
        className="al-var-look"
        aria-label={`How line ${line.n} looks: ${words}. ${hasCard ? `Edit in ${state.theme.name}` : "Its animation plays as it is"}`}
        disabled={disabled || !hasCard}
        onClick={() => void before().then((ok) => ok && edit(state.theme, alertPlace(now, alert.id, line.number ?? null)))}
      >
        {hasCard ? (
          <LookStage
            widget={ALERT_WIDGET}
            look={showing(looks, now)}
            alert={stillOf({ kind: alert.type, id: alert.id, ...(mine ? { variation: mine.number } : {}) })}
            label={words}
            small
            className="al-tiny"
          />
        ) : (
          <span className="stage al-tiny al-off">
            <Icon name="video" size="sm" />
          </span>
        )}
        <span className="wl-words">
          <b>{words}</b>
          <span className="s">{hasCard ? `Edit in ${state.theme.name}` : "Its animation plays as it is"}</span>
        </span>
        <Icon name="edit" size="sm" />
      </button>
      {dialog}
    </>
  );
}
