/**
 * Rehearsal (D-47): the Rehearse button, its question, the stripe on every window, the rehearsal's buttons
 * and the summary at the end. The Core runs the rehearsal (packages/core/src/rehearsal); this draws it.
 * UX-043 (decision 62): the buttons are the dashboard stripe's second row, not a column beside the board.
 */
import { useId, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import {
  REHEARSAL_BUSY,
  REHEARSAL_BUSY_WORDS,
  REHEARSAL_START_BUSY,
  type AppContract,
  type MethodParamsInput,
  type RehearsalResult,
  type RehearsalStartBusy,
  type RehearsalState,
  type RehearsalSummary,
} from "@showsteward/protocol";
import { autofocus, Button, Dialog, Icon, Segmented, Tooltip, useBusy, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { useConnection } from "../connections/use-connection.js";
import { partRoute } from "../shows/shows-format.js";
import {
  BUSY_LABELS,
  GOES_WRONG,
  MAKE_NOW,
  PUT_BACK_WORDS,
  QUESTION_BODY,
  questionTitle,
  STRIPE_WORDS,
  summaryHead,
  summaryTitle,
  type MakeButton,
} from "./rehearsal-format.js";
import { whyNot } from "../shell/why-not.js";

type RehearsalMethod = "rehearsal.start" | "rehearsal.end" | "rehearsal.busy" | "rehearsal.make" | "rehearsal.done";

const NO_ANSWER = "ShowSteward's background service did not answer. Try again in a moment.";

/** The rehearsal as the Core has it; null until known or while this window is not connected. */
export function useRehearsal(): RehearsalState | null {
  const state = useTopic("rehearsal.state");
  return useConnection() === "connected" ? state : null;
}

export const useRehearsing = (): boolean => useRehearsal()?.on === true;

/**
 * Live, as the Core's rehearsal counts it: Twitch says so, or OBS is streaming before Twitch has said it.
 * Rehearse is offered only when this is false, so it is never offered and then refused.
 */
export function useLiveForRehearsal(): boolean {
  const twitch = useTopic("stream.live")?.live === true;
  const obs = useTopic("obs.state");
  return twitch || (obs?.status === "connected" && obs.readings?.streaming === true);
}

/** Asks the Core, and says in a toast when it did nothing. Resolves true when it was done. */
function usePress(): <M extends RehearsalMethod>(method: M, params: MethodParamsInput<AppContract, M>, failed: string) => Promise<boolean> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (method, params, failed) => {
    let result: RehearsalResult;
    try {
      result = await bridge.request(method, params);
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: whyNot(err, NO_ANSWER) });
      return false;
    }
    if (!result.ok) toaster.show({ kind: "problem", title: failed, text: result.reason });
    return result.ok;
  };
}

// ---------------------------------------------------------------- the question

interface Asked {
  show: string | null;
  name: string | null;
}
let asked: Asked | null = null;
const askedListeners = new Set<() => void>();
const onAsked = (listener: () => void): (() => void) => {
  askedListeners.add(listener);
  return () => void askedListeners.delete(listener);
};
function setAsked(next: Asked | null): void {
  asked = next;
  for (const listener of [...askedListeners]) listener();
}

/** Opens "Rehearse …?" in this window: from the running order (its picked show), or from the Test menu (none). */
export const askToRehearse = (show: string | null, name: string | null): void => setAsked({ show, name });

/** The Rehearse button beside Start show. Not there while live. */
export function RehearseButton({ show, name, disabled }: { show: string; name: string; disabled: boolean }): ReactElement {
  return (
    <button type="button" className="btn back" id="rehearse-button" disabled={disabled} onClick={() => askToRehearse(show, name)}>
      <Icon name="film" size="sm" />
      <span>Rehearse</span>
    </button>
  );
}

function Question({ ask, onClosed }: { ask: Asked; onClosed: () => void }): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const press = usePress();
  const [busy, setBusy] = useState<RehearsalStartBusy>("normal");
  return (
    <Dialog
      ref={dialog}
      question
      className="dialog reh-question"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-body`}
      onClose={(value) => {
        onClosed();
        if (value === "start") void press("rehearsal.start", { show: ask.show, busy }, "The rehearsal didn't start");
      }}
    >
      <h2 id={`${ids}-title`}>{questionTitle(ask.name)}</h2>
      <p id={`${ids}-body`}>{QUESTION_BODY}</p>
      <div className="col reh-busy">
        <span className="label" aria-hidden="true">
          How busy is the audience?
        </span>
        <Segmented
          label="How busy is the audience?"
          options={REHEARSAL_START_BUSY.map((b) => ({ label: BUSY_LABELS[b] }))}
          value={REHEARSAL_START_BUSY.indexOf(busy)}
          onChange={(i) => setBusy(REHEARSAL_START_BUSY[i] ?? "normal")}
        />
        <span className="small muted" id="reh-busy-words">
          {REHEARSAL_BUSY_WORDS[busy]}
        </span>
      </div>
      <div className="row end wrap reh-actions">
        <button type="button" className="btn" onClick={() => dialog.current?.close("no")}>
          Not now
        </button>
        <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("start")}>
          Start rehearsing
        </button>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- the stripe

/**
 * Under the title bar of every ShowSteward window while a rehearsal runs. In the dashboard (`controls`) it has a
 * second row with the rehearsal's buttons (UX-043, decision 62, mock-up audit/mockups/dashboard-rehearsal.html), so
 * the board keeps the width and shape it will have live; the Studio and the compact strip keep the plain stripe.
 */
export function RehearsalStripe({ controls = false }: { controls?: boolean }): ReactElement | null {
  const state = useRehearsal();
  const press = usePress();
  const [ending, run] = useBusy();
  if (!state?.on) return null;
  return (
    <div className={controls ? "rehbar with-controls" : "rehbar"} id="rehearsal-stripe">
      <div className="reh-first">
        <Icon name="film" />
        <div className="grow" role="status">
          <b>Rehearsal</b> <span>{STRIPE_WORDS}</span>
        </div>
        <Button label="End rehearsal" size="sm" busy={ending} onClick={() => void run(() => press("rehearsal.end", {}, "The rehearsal didn't end"))} />
      </div>
      {controls && <RehearsalControls state={state} />}
    </div>
  );
}

// ---------------------------------------------------------------- the stripe's buttons

/** Below this width the stripe's buttons are icons, each with its name as a tooltip (the mock-up's narrow form). */
const NARROW = "(max-width: 760px)";
const onNarrowChange = (listener: () => void): (() => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
const isNarrow = (): boolean => window.matchMedia(NARROW).matches;

/**
 * The stripe's second row in the dashboard: how busy the pretend audience is, things to make happen now and things to
 * go wrong, as small buttons. One row at 1920 px; they wrap in a narrower window, and below 760 px they are icons with
 * their names as tooltips.
 */
function RehearsalControls({ state }: { state: RehearsalState }): ReactElement {
  const press = usePress();
  const narrow = useSyncExternalStore(onNarrowChange, isNarrow);
  const make = (button: MakeButton): ReactElement => {
    const control = (
      <Button
        key={button.what}
        label={button.label}
        icon={button.icon}
        size="sm"
        iconOnly={narrow}
        onClick={() => void press("rehearsal.make", { what: button.what }, `${button.label} didn't happen`)}
      />
    );
    return narrow ? (
      <Tooltip key={button.what} text={button.label}>
        {control}
      </Tooltip>
    ) : (
      control
    );
  };
  return (
    <div className="reh-controls" id="rehearsal-controls">
      <div className="reh-set">
        <span className="reh-label reh-audience" aria-hidden="true">
          Audience
        </span>
        <Segmented
          label="How busy the pretend audience is"
          options={REHEARSAL_BUSY.map((b) => ({ label: BUSY_LABELS[b] }))}
          value={REHEARSAL_BUSY.indexOf(state.busy)}
          onChange={(i) => {
            const busy = REHEARSAL_BUSY[i];
            if (busy && busy !== state.busy) void press("rehearsal.busy", { busy }, "That didn't change");
          }}
        />
      </div>
      <div className="reh-set" role="group" aria-labelledby="reh-make-now">
        <span className="reh-label" id="reh-make-now">
          Make it happen now
        </span>
        {MAKE_NOW.map(make)}
      </div>
      <div className="reh-set" role="group" aria-labelledby="reh-goes-wrong">
        <span className="reh-label" id="reh-goes-wrong">
          Something goes wrong
        </span>
        {GOES_WRONG.map(make)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the summary

function Summary({ summary }: { summary: RehearsalSummary }): ReactElement {
  const ids = useId();
  const bridge = useBridge();
  const dialog = useRef<HTMLDialogElement>(null);
  const press = usePress();
  return (
    <Dialog
      ref={dialog}
      className="dialog reh-summary"
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-head`}
      onClose={() => void press("rehearsal.done", {}, "The summary didn't close")}
    >
      <h2 id={`${ids}-title`}>{summaryTitle(summary)}</h2>
      <p id={`${ids}-head`}>{summaryHead(summary)}</p>
      <ul className="reh-rows">
        {summary.lines.map((line, i) => (
          <li className={`reh-row ${line.tone}`} key={i}>
            <span className="st">
              <Icon name={line.tone === "ok" ? "check" : "alert"} size="sm" />
            </span>
            <div>
              <span className="sr-only">{line.tone === "ok" ? "Fine: " : "To look at: "}</span>
              {line.detail === null ? (
                line.title
              ) : (
                <>
                  <b>{line.title}</b>
                  <span className="s">{line.detail}</span>
                </>
              )}
            </div>
            {line.part && (
              <Button
                label="Change it"
                size="sm"
                aria-label={`Change it: ${line.title}`}
                onClick={() => {
                  const { show, part } = line.part!;
                  void bridge.windows.open("studio", partRoute(show, part));
                }}
              />
            )}
          </li>
        ))}
      </ul>
      <p className="small muted reh-put-back">{summary.putBack ?? PUT_BACK_WORDS}</p>
      <div className="row end">
        <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("done")}>
          Done
        </button>
      </div>
    </Dialog>
  );
}

/** The question alone: in an extra window (D-61) it is asked where Rehearse was pressed, and the summary is the dashboard's. */
export function RehearsalQuestion(): ReactElement | null {
  const state = useRehearsal();
  const ask = useSyncExternalStore(onAsked, () => asked);
  return ask && !state?.on ? <Question ask={ask} onClosed={() => setAsked(null)} /> : null;
}

/** The question and the summary, in the dashboard window. */
export function RehearsalDialogs(): ReactElement | null {
  const state = useRehearsal();
  const ask = useSyncExternalStore(onAsked, () => asked);
  if (ask && !state?.on) return <Question ask={ask} onClosed={() => setAsked(null)} />;
  if (state?.summary) return <Summary key={`${state.summary.minutes}-${state.summary.lines.length}`} summary={state.summary} />;
  return null;
}
