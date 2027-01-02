/** S-O71: an alert whose HTML couldn't show all of it, on that alert's page. First that the alert was seen, then what happened and what to do. */
import { useEffect, useRef, useState, type ReactElement } from "react";
import type { AlertCardFault, AlertLookState, AnyAlertKey, LookSummary } from "@showsteward/protocol";
import { Banner, Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useEditTheme } from "../overlays/edit-theme.js";
import { SlowCard } from "../overlays/widget-looks.js";
import { faultOf } from "./alert-look-routes.js";
import { causeWords, faultText, sawParts, showing, stillHidden } from "./alert-looks-format.js";
import { AlertStage } from "./alert-stage.js";
import { useAlertClock } from "./time-line.js";

export function AlertLookFailed({
  state,
  looks,
  alert,
  type,
  onTest,
}: {
  state: AlertLookState | null;
  looks: readonly LookSummary[];
  alert: string;
  type: AnyAlertKey;
  onTest: () => void;
}): ReactElement | null {
  const fault = faultOf(state, alert);
  return state && fault ? <Failed key={fault.id} state={state} looks={looks} fault={fault} alert={alert} type={type} onTest={onTest} /> : null;
}

function Failed({
  state,
  looks,
  fault,
  alert,
  type,
  onTest,
}: {
  state: AlertLookState;
  looks: readonly LookSummary[];
  fault: AlertCardFault;
  alert: string;
  type: AnyAlertKey;
  onTest: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [openEditor] = useEditTheme();
  const clock = useAlertClock();
  const edit = useRef<HTMLButtonElement>(null);
  const [trying, setTrying] = useState(false);
  const off = fault.lookIs.state === "off";
  /** The rest of the alerts still have the HTML: this kind has the built-in card. */
  const unseen = fault.how === "unseen";
  const { home } = fault;
  const of = state.alerts.find((a) => a.id === alert);

  // The keyboard starts on Edit, but is never taken from somebody who is typing further down.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const on = document.activeElement;
      if (!on || on === document.body || on.matches("h1, main")) edit.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // Read, and nothing is left to do about it: it isn't news any more once this page is left.
  const over = useRef(false);
  over.current = !off;
  useEffect(
    () => () => {
      if (over.current) bridge.request("alertLooks.seen", { id: fault.id }).catch(() => undefined);
    },
    [bridge, fault.id],
  );

  const again = async (): Promise<void> => {
    setTrying(true);
    try {
      const result = await bridge.request("widgetLooks.tryAgain", { id: fault.look });
      const still = result.ok && unseen ? stillHidden(result.hides ?? [], type) : null;
      if (still) toaster.show({ kind: "info", title: still });
      else if (result.ok) toaster.show({ kind: "info", title: "Your HTML is used from the next alert", text: "ShowSteward is watching how it does." });
      else toaster.show({ kind: "problem", title: "It wasn't tried again", text: result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "It wasn't tried again", text: failureText(err, "change") });
    } finally {
      setTrying(false);
    }
  };

  const parts = sawParts(fault);
  const cause = causeWords(fault);
  return (
    <section className="wl-failed al-failed" aria-label="Your HTML couldn't show all of it" data-fault={fault.how}>
      <div role="alert">
        <Banner tone="warn" title={fault.title} text={faultText(fault)} asWritten />
      </div>
      <div className="row wrap wl-failed-actions">
        {home && (
          <Button label="Edit its HTML" icon="edit" variant="primary" ref={edit} onClick={() => openEditor({ id: home.theme, name: "" }, home.place, "html")} />
        )}
        {home && (off || unseen) && <Button label="Try it again" icon="refresh" busy={trying} onClick={() => void again()} />}
        <Button label="Test in OBS" icon="tv" onClick={onTest} />
      </div>
      <div className="ovs-split">
        <div className="col">
          <h2 className="ovs-cap">What viewers saw</h2>
          <div className="al-saw">
            {parts.map((p) => (
              <div key={p.name} className={p.builtIn ? "is-built-in" : undefined} style={{ flexGrow: p.ms }}>
                <b>{p.name}</b>
                <span>{p.text}</span>
              </div>
            ))}
          </div>
          {fault.how === "slow" ? (
            <SlowCard
              name="your HTML"
              when="During the alert"
              fault={{ counts: fault.counts, fps: fault.fps ?? 0, smooth: fault.smooth ?? 0, likely: fault.likely }}
            />
          ) : (
            cause && (
              <div className="card wl-checks">
                <div className="wl-check">
                  <Icon name={fault.how === "broke" ? "x" : unseen ? "eyeoff" : "clock"} size="sm" className={fault.how === "broke" ? "wl-bad" : "wl-warn"} />
                  <div>
                    <b>{cause.title}</b>
                    <span>{cause.text}</span>
                  </div>
                </div>
              </div>
            )
          )}
        </div>
        <div className="col">
          <h2 className="ovs-cap">{off ? "Alerts use this now" : "The next alert uses this"}</h2>
          <AlertStage
            look={of && !unseen ? showing(looks, of.now, { type, variation: null }) : "built-in"}
            ask={{ kind: type, id: alert }}
            clock={clock}
            label="What the next alert looks like"
          />
        </div>
      </div>
    </section>
  );
}
