/**
 * The pre-show check inside the running order panel (D-41) and in "Not quite ready" (D-43), mock-up
 * docs/v2/mockups/dashboard.html. The Core looks, and words every line (packages/core/src/preshow); this
 * draws them. Its settings are S-39's page (preshow-screen.tsx).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { PreshowLine } from "@showsteward/protocol";
import { Button, Icon } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { useNow } from "../connections/use-now.js";
import { MeterBar } from "./meter-bar.js";
import { checkFor, checkLook, lineIcon, nothingToCheck, othersFine, problemLines } from "./preshow-format.js";
import { useLineFixes, useMicrophoneLevel, usePreshow, type LineFixes } from "./use-preshow.js";

export { PreshowScreen } from "./preshow-screen.js";

/** D-41: the verdict with its lines, then the reminders. `showId`: the show that is picked; null when there is none. */
export function PreshowCard({ connection, showId }: { connection: ConnectionState | null; showId: string | null }): ReactElement {
  const bridge = useBridge();
  const { state, tick, check: start, stop } = usePreshow();
  const main = useRef<HTMLButtonElement>(null);
  const fixes = useLineFixes(() => main.current);
  const now = useNow(30_000);
  const [open, setOpen] = useState(false);
  const okId = useId();
  const offline = connection !== "connected" || state === null;
  const check = checkFor(state?.check ?? null, showId);
  const look = checkLook(check, state?.settings ?? null, now);
  const running = look.kind === "running";
  const idle = look.kind === "idle";
  const ready = look.kind === "ready";
  const lines = check?.lines ?? [];
  const fine = lines.filter((l) => l.level === "ok");
  const nothing = state !== null && nothingToCheck(check, state.settings);

  // Another check starts folded.
  useEffect(() => {
    if (running) setOpen(false);
  }, [running]);

  const button = nothing
    ? { label: "Choose in the Studio", press: () => void bridge.windows.open("studio", "#running-order/check") }
    : running
      ? { label: "Stop", press: () => void stop() }
      : { label: idle ? "Check everything" : "Check again", press: () => void start() };
  const toggle = { "aria-expanded": open, "aria-controls": okId, onClick: () => setOpen((o) => !o) };

  return (
    <div className="ck-card" data-check={look.kind}>
      <div className={`ck-verdict ${look.kind}`}>
        <span className="ck-big">
          <Icon name={look.icon} />
        </span>
        <div className="grow">
          <b role="status">{look.title}</b>
          <span className="small muted">{connection !== "connected" ? "Waiting for ShowSteward's background service" : look.text}</span>
        </div>
        {ready && (
          <button className="btn ghost sm" type="button" {...toggle}>
            {open ? "Hide" : "Details"}
          </button>
        )}
        {/* One button through every state, so the keyboard stays on it while it becomes Stop and Check again. */}
        <span className={idle ? "ck-first" : undefined}>
          <button
            ref={main}
            className={`btn${idle ? "" : " sm"}${ready ? " ghost icon" : running ? " ghost" : ""}`}
            type="button"
            disabled={offline}
            aria-label={button.label}
            title={ready ? button.label : undefined}
            onClick={button.press}
          >
            {!idle && !running && <Icon name="refresh" size="sm" />}
            {!ready && button.label}
          </button>
        </span>
      </div>
      {running && <Lines lines={lines} fixes={fixes} offline={offline} />}
      {(look.kind === "look" || look.kind === "not-ready") && (
        <>
          <Lines lines={problemLines(lines)} fixes={fixes} offline={offline} />
          {fine.length > 0 && (
            <button className="ck-fold" type="button" {...toggle}>
              <span className="ck-st ok">
                <Icon name="check" size="sm" />
              </span>
              <span className="muted">{othersFine(fine.length)}</span>
              <Icon name={open ? "up" : "down"} size="sm" />
            </button>
          )}
        </>
      )}
      {!idle && !running && <div id={okId}>{open && <Lines lines={fine} fixes={fixes} offline={offline} />}</div>}
      {state && state.settings.reminders.length > 0 && (
        <fieldset className="ck-rems" disabled={offline}>
          <legend>Your reminders</legend>
          {state.settings.reminders.map(({ id, text }) => {
            const on = state.ticked.includes(id);
            return (
              <label key={id} className={on ? "check done" : "check"}>
                <input className="box" type="checkbox" checked={on} onChange={(e) => void tick(id, e.currentTarget.checked)} />
                <span>{text}</span>
              </label>
            );
          })}
        </fieldset>
      )}
      {fixes.dialogs}
    </div>
  );
}

/** D-43 "Not quite ready": only the lines that are red or amber, with their buttons. */
export function PreshowProblems({ connection }: { connection: ConnectionState | null }): ReactElement | null {
  const { state } = usePreshow();
  const box = useRef<HTMLDivElement>(null);
  const fixes = useLineFixes(() => box.current?.querySelector("button") ?? box.current);
  const all = state?.check?.lines ?? [];
  // One that is being listened to again stays until it is known.
  const lines = [...all.filter((l) => l.level === "listening"), ...problemLines(all)];
  if (!state?.check) return null;
  return (
    <div className="panel ck-card ck-asked" ref={box} tabIndex={-1} aria-label="What the check found" role="group">
      {lines.length > 0 ? (
        <Lines lines={lines} fixes={fixes} offline={connection !== "connected"} />
      ) : (
        <div className="ck-line" role="status">
          <span className="ck-st ok">
            <Icon name="check" size="sm" />
          </span>
          Everything is fine now
        </div>
      )}
      {fixes.dialogs}
    </div>
  );
}

function Lines({ lines, fixes, offline }: { lines: readonly PreshowLine[]; fixes: LineFixes; offline: boolean }): ReactElement {
  return (
    <ul className="ck-lines">
      {lines.map((line) => {
        const wrong = line.level === "bad" || line.level === "look";
        return (
          <li key={line.id} className="ck-line" data-line={line.id} data-level={line.level}>
            <span className={`ck-st ${line.level}`}>
              <Icon name={lineIcon(line)} size="sm" />
            </span>
            <div className={line.level === "waiting" ? "muted" : undefined}>
              {wrong ? <b>{line.title}</b> : line.title}
              {wrong && <span className="sr-only">{line.level === "bad" ? " (to fix)" : " (worth a look)"}</span>}
              {line.detail !== null && <span className="ck-why">{line.detail}</span>}
              {line.level === "listening" && <CheckMeter />}
            </div>
            {line.fix && (
              <Button
                label={line.fix.label}
                asWritten
                size="sm"
                busy={fixes.busy === line.id}
                disabled={offline && line.fix.do !== "studio"}
                onClick={() => void fixes.press(line)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function CheckMeter(): ReactElement {
  return <MeterBar level={useMicrophoneLevel(true)?.level ?? 0} />;
}
