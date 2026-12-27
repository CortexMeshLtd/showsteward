/**
 * The dashboard's Alerts strip, for Read aloud (decision record 40): what is being read on stream
 * now, with Skip (`readAloud.skip`: the reading stops; waiting ones still play) and Pause
 * (`readAloud.pause`: what is heard stops, and nothing is read until Resume, when the one cut off is
 * read again from the start), and the readings that were skipped (X-18 "What Activity shows":
 * "Didn't read !tts from alexplays: no voices"). The Activity panel (D-19) lists the skipped ones in
 * its own feed, so it asks for the reading only (`skipped={false}`).
 */
import { useState, type ReactElement } from "react";
import { Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { timeOfDay } from "../clock.js";
import { failureText } from "../commands/commands-format.js";
import { useReadAloud } from "./read-aloud-step.js";

export function ReadAloudStrip({ connected, max = 4, skipped = true }: { connected: boolean; max?: number; skipped?: boolean }): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useReadAloud();
  const [busy, setBusy] = useState<"skip" | "pause" | null>(null);
  if (!state) return null;
  const lines = skipped ? state.activity.slice(0, max) : [];
  // While the background service is gone, what it last read is not being read now, nor is it known to be paused.
  const reading = connected ? state.reading : null;
  const paused = connected && state.paused === true;
  if (!reading && !paused && lines.length === 0) return null;
  const skip = (): void => {
    setBusy("skip");
    bridge
      .request("readAloud.skip", {})
      .then(
        (r) => toaster.show({ kind: "done", title: r.skipped > 0 ? "Reading skipped" : "Nothing was being read" }),
        (err: unknown) => toaster.show({ kind: "problem", title: "Not skipped", text: failureText(err, "change") }),
      )
      .finally(() => setBusy(null));
  };
  const pause = (on: boolean): void => {
    setBusy("pause");
    bridge
      .request("readAloud.pause", { paused: on })
      .then(
        (r) => toaster.show({ kind: "done", title: r.paused ? "Read aloud paused" : "Read aloud resumed" }),
        (err: unknown) => toaster.show({ kind: "problem", title: on ? "Not paused" : "Not resumed", text: failureText(err, "change") }),
      )
      .finally(() => setBusy(null));
  };
  const waiting = state.waiting > 0 ? <span className="muted small">{` · ${state.waiting} waiting`}</span> : null;
  return (
    <div className="panel-body flush ra-strip" role="group" aria-label="Read aloud">
      {paused ? (
        <div className="alert-queue-item ra-reading" role="status" data-testid="read-aloud-paused">
          <Icon name="pause" size="sm" />
          <span className="grow">
            <b>Read aloud is paused.</b> Nothing is read until you resume it.
            {waiting}
          </span>
          <Button label="Resume" icon="play" size="sm" variant="ghost" aria-label="Resume read aloud" busy={busy === "pause"} onClick={() => pause(false)} />
        </div>
      ) : (
        reading && (
          <div className="alert-queue-item ra-reading" role="status">
            <Icon name="mic" size="sm" />
            <span className="grow">
              <b>Reading aloud{reading.test ? " (test)" : ""}:</b> {reading.label}
              {waiting}
            </span>
            <Button label="Skip" icon="skip" size="sm" variant="ghost" aria-label="Skip what is being read aloud" busy={busy === "skip"} onClick={skip} />
            <Button label="Pause" icon="pause" size="sm" variant="ghost" aria-label="Pause read aloud" busy={busy === "pause"} onClick={() => pause(true)} />
          </div>
        )
      )}
      {lines.length > 0 && (
        <ul className="alert-queue-list ra-activity" aria-label="Skipped readings">
          {lines.map((line) => (
            <li key={line.id} className="alert-queue-item small">
              <time className="num">{timeOfDay(line.at)}</time>
              <Icon name="micoff" size="sm" />
              <span className="grow">{line.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
