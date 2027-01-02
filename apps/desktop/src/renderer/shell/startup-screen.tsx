/**
 * X-06 "Your settings are safe: we kept a copy": shown at start-up, before the dashboard, when a
 * settings file could not be read (after a crash or power cut while it was being saved). The Core
 * has already put each such part back from its newest good backup and kept the damaged file; here
 * the streamer keeps that (suggested) or starts those parts fresh, or picks another backup in the
 * Studio (X-14). Either way the damaged file and every backup stay.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { StartupReport } from "@showsteward/protocol";
import { Button, Chip, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { RESTORE_HASH } from "../app-pages/restore-format.js";
import { useBridge } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { backupWhen, startupDone, startupLook } from "./shell-format.js";

/**
 * The Core's start-up report while the streamer still has a choice to make; null otherwise. `known`:
 * the Core has answered, or could not.
 */
export function useStartupReport(connection: ConnectionState | null): [report: StartupReport | null, set: (next: StartupReport) => void, known: boolean] {
  const bridge = useBridge();
  const [report, setReport] = useState<StartupReport | null>(null);
  const [known, setKnown] = useState(false);
  useEffect(() => {
    if (connection !== "connected") return;
    let current = true;
    bridge.request("settings.startupReport", {}).then(
      (r) => {
        if (!current) return;
        setReport(r);
        setKnown(true);
      },
      () => current && setKnown(true),
    );
    return () => {
      current = false;
    };
  }, [bridge, connection]);
  // A backup chosen in the Studio meanwhile changes what is left to choose: asked again on coming back to this window.
  const waiting = report !== null && !report.settled && report.areas.length > 0;
  useEffect(() => {
    if (!waiting || connection !== "connected") return;
    const again = (): void => void bridge.request("settings.startupReport", {}).then(setReport, () => undefined);
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [bridge, connection, waiting]);
  return [waiting ? report : null, setReport, known];
}

export function StartupScreen({ report, onDone }: { report: StartupReport; onDone: (next: StartupReport) => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const look = startupLook(report);
  const [choice, setChoice] = useState<"keep" | "fresh">(look.restored ? "keep" : "fresh");
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const carryOn = async (): Promise<void> => {
    setBusy(true);
    try {
      const next = await bridge.request("settings.startupChoice", { choice });
      toaster.show({ kind: "done", title: startupDone(choice, next) });
      onDone(next);
    } catch (err) {
      const message = (err as { message?: unknown } | null)?.message;
      toaster.show({ kind: "problem", title: "That did not work", text: typeof message === "string" ? message : "Try again." });
    } finally {
      setBusy(false);
    }
  };

  /** The damaged file is kept there, with the folder of backups beside it. */
  const openFolder = (): void =>
    void bridge.appPages.open("settings").catch(() => toaster.show({ kind: "problem", title: "Could not open the folder", text: "Try again." }));

  return (
    <div className="startup-screen" role="main" aria-labelledby={`${ids}-title`}>
      <div className="startup-inner">
        <div className="row top">
          <Icon name="shield" size="xl" className="startup-icon" />
          <div className="col startup-head">
            <h1 id={`${ids}-title`} tabIndex={-1} ref={heading}>
              Your settings are safe: we kept a copy
            </h1>
            <p className="muted">
              ShowSteward could not read part of its settings ({look.parts}). This can happen if the computer lost power or closed while the file was being
              saved. ShowSteward keeps backups, so very little is lost.
            </p>
          </div>
        </div>
        {look.unaffected.length > 0 && (
          <div className="works">
            <b>Not affected:</b>
            {look.unaffected.map((label) => (
              <Chip key={label} tone="good" icon="check">
                {label}
              </Chip>
            ))}
          </div>
        )}
        <div role="radiogroup" aria-label="What to do" className="col startup-choices">
          {look.restored && (
            <label className={choice === "keep" ? "card pick on row" : "card pick row"}>
              <input className="radio" type="radio" name={`${ids}-choice`} checked={choice === "keep"} onChange={() => setChoice("keep")} />
              <div className="grow">
                <b>Restore the last good backup</b> <Chip tone="accent">Suggested</Chip>
                <div className="muted small">
                  {look.backupAt !== null ? `${backupWhen(look.backupAt, (ms) => timeOfDay(ms))}. ` : ""}Anything changed since then will need doing again.
                  {look.resetParts ? ` ${look.resetParts} had no good backup and start from the defaults.` : ""}
                </div>
              </div>
            </label>
          )}
          <label className={choice === "fresh" ? "card pick on row" : "card pick row"}>
            <input className="radio" type="radio" name={`${ids}-choice`} checked={choice === "fresh"} onChange={() => setChoice("fresh")} />
            <div className="grow">
              <b>Start fresh</b>
              <div className="muted small">
                {look.restored
                  ? "Those parts go back to how ShowSteward first set them up. "
                  : "There was no good backup, so those parts start from how ShowSteward first set them up. "}
                The damaged file and all backups are kept, so you can still restore later.
              </div>
            </div>
          </label>
        </div>
        <div className="row startup-actions">
          <Button label="Open the folder" icon="folder" variant="ghost" onClick={openFolder} />
          <Button label="Details" variant="ghost" size="sm" aria-expanded={details} onClick={() => setDetails(!details)} />
          <span className="spacer" />
          <Button
            label="Choose another backup"
            variant="ghost"
            onClick={() => {
              void bridge.windows.open("studio", RESTORE_HASH);
            }}
          />
          <Button label="Continue" variant="primary" busy={busy} onClick={() => void carryOn()} />
        </div>
        {details && (
          <pre className="details mono startup-details" aria-label="Details">
            {look.details}
          </pre>
        )}
      </div>
    </div>
  );
}
