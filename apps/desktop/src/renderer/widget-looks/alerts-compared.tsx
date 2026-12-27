/** S-O69: an alert as it is now and as an assistant suggests it, on one time line. */
import { useState, type ReactElement, type ReactNode } from "react";
import type { LookPlace, PlayerTheme } from "@showsteward/protocol";
import { whereUsed } from "../alert-looks/alert-looks-format.js";
import { AlertStage, DONATION, TryAs, usePlayOnce, useTry } from "../alert-looks/alert-stage.js";
import type { AlertTry } from "../alert-looks/alert-view.js";
import { TimeLine, useAlertClock } from "../alert-looks/time-line.js";
import { useTopic } from "../bridge.js";
import type { PreviewedItem, PreviewedLook } from "../overlays/look-preview.js";

export function AlertsCompared({
  place,
  now,
  suggested,
  name,
  nowTitle,
  theme,
  onDrawn,
  children,
}: {
  /** One alert or variation is tried as itself. */
  place: LookPlace;
  now: PreviewedLook;
  suggested: { readonly id: string; readonly hash: string };
  name: string;
  nowTitle: string;
  theme: PlayerTheme | undefined;
  /** How the suggested one draws, as every kind of alert. */
  onDrawn: (drawn: PreviewedItem["drawn"]) => void;
  /** Beside the time line: what the checks say. */
  children: ReactNode;
}): ReactElement {
  const state = useTopic("alertLooks.state");
  const clock = useAlertClock();
  const [asked, setAsk] = useTry(clock, DONATION);
  const [picked, setPicked] = useState(false);
  const [drawn, setDrawn] = useState(false);
  usePlayOnce(clock, drawn && state !== null);
  const own = place.kind === "alert" ? state?.alerts.find((a) => a.id === place.alert) : undefined;
  const mine: AlertTry | null =
    own && place.kind === "alert"
      ? { kind: own.type, id: own.id, ...(place.variation === null ? {} : { variation: place.variation }) }
      : whereUsed(state, typeof now === "object" ? now.id : null);
  const ask = picked ? asked : (mine ?? DONATION);
  return (
    <>
      <div className="look-cmp">
        <div className="col">
          <h3 className="ovs-cap">{nowTitle}</h3>
          <AlertStage
            look={now}
            ask={ask}
            clock={clock}
            leads={false}
            view="close"
            className="al-wide"
            theme={theme}
            label={`${name}, ${nowTitle.toLowerCase()}`}
          />
        </div>
        <div className="col">
          <h3 className="ovs-cap">Suggested</h3>
          <AlertStage
            look={suggested}
            ask={ask}
            clock={clock}
            view="close"
            className="al-wide"
            theme={theme}
            label={`${name}, as suggested`}
            measure
            onItem={(item) => {
              setDrawn(Boolean(item?.drawn));
              onDrawn(item?.drawn?.hash === suggested.hash ? item.drawn : null);
            }}
          />
        </div>
      </div>
      <div className="row wrap look-try al-compare">
        <div className="grow">
          <TimeLine clock={clock} />
        </div>
        <TryAs
          state={state}
          ask={ask}
          moneyFirst
          label="Which alert to try on both"
          onChange={(next) => {
            setPicked(true);
            setAsk(next);
          }}
        />
        {children}
      </div>
    </>
  );
}
