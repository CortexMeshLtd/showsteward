/**
 * The panic button on the dashboard (mock-ups D-36 to D-39, decision record 45): the button at the
 * right end of the top bar and in compact mode's status row, and the red bar under them while panic
 * is on. The Core runs the steps and words them; this draws `panic.state` (panic-format.ts) and asks.
 *
 * The button is held for a second, by mouse, touch, Space or Enter (or clicked, when S-33 says so).
 * Letting go, moving off it, Esc, or the window losing focus before then does nothing. The second is
 * a timer here; the fill only shows it. Once it has set panic off, letting go is not also a click,
 * so the details don't open by themselves.
 *
 * Focus stays on the button while the steps run. When a button on the bar goes because it was
 * pressed, focus goes to the panic button rather than nowhere.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import { PANIC_HOLD_MS, panicHeldInAll, type PanicState, type TwitchFeature } from "@showsteward/protocol";
import { Button, Icon, useToaster } from "@showsteward/ui";
import type { BridgeMethod } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { useAllowOnTwitch } from "../chat/chat-tools.js";
import { useNow } from "../connections/use-now.js";
import { panicStepRoute } from "../panic/panic-format.js";
import {
  compactPanicHead,
  HOLD_TIP,
  PANIC_FOLD_MS,
  panicButtonLook,
  panicDoneLine,
  panicFailedRows,
  panicHead,
  panicSpoken,
  panicStepLines,
  panicUndoneLines,
  type PanicFailedRow,
  type PanicStepLine,
} from "./panic-format.js";

/** "Hold for a second to set it off" shows this long. */
const TIP_MS = 1_800;
const BUTTON_ID = "panic-button";

type PanicCall = Extract<BridgeMethod, `panic.${string}`>;

export interface PanicModel {
  /** Null until the Core has said. */
  state: PanicState | null;
  offline: boolean;
  /** D-38's details are open. */
  details: boolean;
  setDetails: (open: boolean) => void;
  press: () => void;
  undo: () => void;
  putBack: (id: string) => void;
  retry: (ids: readonly string[]) => void;
  setDropHeld: (on: boolean) => Promise<void>;
  close: () => void;
}

/** `panic.state`, and the things the button and its bar ask for. One for the window: the button opens the bar's details. */
export function usePanic(connected: boolean): PanicModel {
  const bridge = useBridge();
  const toaster = useToaster();
  const state = useTopic("panic.state");
  const [details, setDetails] = useState(false);
  const on = state?.phase === "on";
  // The next panic starts with its details closed.
  useEffect(() => {
    if (!on) setDetails(false);
  }, [on]);

  const failed = (title: string) => (err: unknown) => {
    const message = (err as { message?: unknown } | null)?.message;
    toaster.show({ kind: "problem", title, text: typeof message === "string" && message ? message : "The background service did not answer. Try again." });
  };
  const ask = <M extends PanicCall>(title: string, method: M, params: Parameters<typeof bridge.request<M>>[1]): Promise<void> =>
    bridge.request(method, params).then(() => undefined, failed(title));
  return {
    state,
    offline: !connected,
    details: details && on,
    setDetails,
    press: () => void ask("The panic button did not work", "panic.press", { from: "dashboard" }),
    undo: () => void ask("ShowSteward could not undo it", "panic.undo", { from: "dashboard" }),
    putBack: (id) => void ask("ShowSteward could not put it back", "panic.putBack", { id }),
    retry: (ids) => {
      for (const id of ids) void ask("ShowSteward could not try again", "panic.retry", { id });
    },
    setDropHeld: (value) => ask("ShowSteward could not change that", "panic.setDropHeld", { on: value }),
    close: () => void ask("ShowSteward could not close that", "panic.close", {}),
  };
}

/** After a button on the bar went away under it, focus goes to the panic button, or the bar when the button is not shown. */
function keepFocus(): void {
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    (document.getElementById(BUTTON_ID) ?? document.getElementById("panic-bar"))?.focus();
  });
}

// ---------------------------------------------------------------- the button

export function PanicButton({ panic, small = false }: { panic: PanicModel; small?: boolean }): ReactElement | null {
  const { state } = panic;
  const [holding, setHolding] = useState(false);
  const [tip, setTip] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const frame = useRef(0);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The press that is down now has done its work: letting go of it is not a click. */
  const spent = useRef(false);
  const latest = useRef(panic);
  latest.current = panic;

  const stop = useCallback((): boolean => {
    const was = timer.current !== undefined;
    clearTimeout(timer.current);
    cancelAnimationFrame(frame.current);
    timer.current = undefined;
    button.current?.style.setProperty("--v", "0%");
    setHolding(false);
    return was;
  }, []);
  const say = useCallback((text: string): void => {
    clearTimeout(tipTimer.current);
    setTip(text);
    tipTimer.current = setTimeout(() => setTip(null), TIP_MS);
  }, []);
  useEffect(() => {
    const drop = (): void => void stop();
    window.addEventListener("blur", drop);
    return () => {
      window.removeEventListener("blur", drop);
      stop();
      clearTimeout(tipTimer.current);
    };
  }, [stop]);

  const armed = usePressAgain(state);
  const look = state ? panicButtonLook(state) : null;
  const ready = look?.state === "ready";
  const toHold = ready && state?.settings.press === "hold";
  // Set off from somewhere else meanwhile, or S-33 changed: nothing is being held any more.
  useEffect(() => {
    if (!toHold) stop();
  }, [toHold, stop]);
  if (!state || !look || !state.settings.shown) return null;

  const start = (): void => {
    if (timer.current !== undefined) return;
    setTip(null);
    setHolding(true);
    const began = performance.now();
    const fill = (): void => {
      button.current?.style.setProperty("--v", `${Math.min(100, ((performance.now() - began) / PANIC_HOLD_MS) * 100)}%`);
      frame.current = requestAnimationFrame(fill);
    };
    frame.current = requestAnimationFrame(fill);
    timer.current = setTimeout(() => {
      stop();
      spent.current = true;
      latest.current.press();
    }, PANIC_HOLD_MS);
  };
  const letGo = (): void => {
    if (stop()) say(HOLD_TIP);
  };
  const onPointerDown = (event: PointerEvent): void => {
    spent.current = false;
    // A touch is tied to where it began: untie it, so that a finger sliding off the button is seen.
    const on = event.target as Element;
    if (on.hasPointerCapture(event.pointerId)) on.releasePointerCapture(event.pointerId);
    if (toHold && event.button === 0) start();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && timer.current !== undefined) {
      event.stopPropagation();
      stop();
      return;
    }
    if (event.key !== " " && event.key !== "Enter") return;
    // A key kept down repeats: only its first press counts, whatever the button has become since.
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    spent.current = false;
    if (!toHold) return;
    event.preventDefault();
    start();
  };
  const onClick = (): void => {
    if (spent.current) {
      spent.current = false;
      return;
    }
    if (look.state === "on") panic.setDetails(!panic.details);
    else if (look.state === "ready") {
      // A click alone, which some screen readers send: say what is wanted.
      if (toHold) {
        if (tip === null) say(HOLD_TIP);
      } else panic.press();
    }
  };

  const className = ["panic", small && "sm", look.state !== "ready" && look.state, holding && "holding"].filter(Boolean).join(" ");
  return (
    <span className="panic-wrap">
      {armed && !small && (
        <span className="chip bad" id="panic-press-again">
          <Icon name="keyboard" size="sm" /> {PRESS_AGAIN}
        </span>
      )}
      <button
        ref={button}
        type="button"
        id={BUTTON_ID}
        className={className}
        style={{ "--v": "0%" } as CSSProperties}
        title={look.title}
        aria-label={look.name}
        aria-disabled={look.state === "busy" ? "true" : undefined}
        aria-expanded={look.state === "on" ? panic.details : undefined}
        onPointerDown={onPointerDown}
        onPointerUp={letGo}
        onPointerLeave={letGo}
        onPointerCancel={letGo}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => {
          if (event.key === " " || event.key === "Enter") letGo();
        }}
        onBlur={() => void stop()}
        onClick={onClick}
      >
        <Icon name={look.state === "busy" ? "refresh" : "siren"} size="sm" />
        {/* AUD-1: the button is as wide as its widest label all the time, so "Keep holding" never moves it from under
            the pointer and lets go of the hold (lesson 175). The other label only takes up room, unseen. */}
        <span className="panic-label" data-a={look.text} data-b={toHold ? HOLDING : look.text}>
          <span>{holding ? HOLDING : look.text}</span>
        </span>
      </button>
      <span className="sr-only" role="status">
        {tip ?? (armed ? PRESS_AGAIN : "")}
      </span>
      {(tip || (armed && small)) && (
        <span className="holdtip" aria-hidden="true">
          {tip ?? PRESS_AGAIN}
        </span>
      )}
    </span>
  );
}

const PRESS_AGAIN = "Press again for panic";
const HOLDING = "Keep holding";

/** A hotkey was pressed once (S-33 "Twice within 2 seconds"): true until its two seconds are over. */
function usePressAgain(state: PanicState | null): boolean {
  const until = state?.pressAgainUntil ?? null;
  const [over, setOver] = useState<number | null>(null);
  useEffect(() => {
    if (until === null) return;
    const timer = setTimeout(() => setOver(until), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [until]);
  return until !== null && over !== until;
}

// ---------------------------------------------------------------- the bar

/** What is under the bar's head: the details, the steps as they land, or what wasn't done. */
export function PanicBar({ panic, compact = false }: { panic: PanicModel; compact?: boolean }): ReactElement | null {
  const { state, offline, details } = panic;
  const auth = useTopic("twitch.auth");
  const bridge = useBridge();
  const allowOnTwitch = useAllowOnTwitch();
  /** Asked to allow it: the row then offers Try again, for once Twitch's page is done. */
  const [asked, setAsked] = useState<ReadonlySet<TwitchFeature>>(new Set());
  /** The tick shows at once; the Core's answer then takes over. */
  const [drop, setDrop] = useState<boolean | null>(null);
  const fresh = useFresh(state);
  const now = useNow(state?.phase === "on" ? 10_000 : null);
  const said = useSpoken(state);
  if (!state || state.phase === "off") return <span className="sr-only" role="status" />;

  const head = compact ? compactPanicHead(state, now) : panicHead(state, now, details);
  const rows = panicFailedRows(state);
  const on = state.phase === "on";
  const held = panicHeldInAll(state);
  const undone = state.phase === "undone";
  const moving = state.phase === "running" || state.phase === "undoing";
  const body = on && details && !compact ? "details" : rows.length > 0 && !moving ? "failed" : undone ? "undone" : moving || fresh ? "steps" : null;

  const fix = (row: PanicFailedRow): ReactElement => {
    if (row.fix === "open-chat") {
      const login = auth?.broadcaster.account?.login;
      return (
        <Button
          size="sm"
          icon="external"
          label="Open Twitch chat"
          onClick={() => window.open(login ? `https://www.twitch.tv/popout/${encodeURIComponent(login)}/chat` : "https://www.twitch.tv/", "_blank", "noopener")}
        />
      );
    }
    if (row.fix === "choose-scene" || row.fix === "choose-step")
      return (
        <Button
          size="sm"
          label={row.fix === "choose-scene" ? "Choose a scene" : "Change the step"}
          onClick={() => void bridge.windows.open("studio", panicStepRoute(row.ids[0] ?? ""))}
        />
      );
    const feature = row.fix === "allow" ? row.feature : null;
    if (feature && !asked.has(feature))
      return (
        <Button
          size="sm"
          label="Allow it on Twitch"
          disabled={offline}
          onClick={() => {
            setAsked((before) => new Set(before).add(feature));
            void allowOnTwitch(feature);
          }}
        />
      );
    return (
      <Button
        size="sm"
        label="Try again"
        aria-label={`Try again: ${row.title.replace(/: not done$/, "")}`}
        disabled={offline}
        onClick={() => {
          panic.retry(row.ids);
          keepFocusAfter();
        }}
      />
    );
  };

  return (
    <section
      className={["panicbar", head.tone !== "on" && head.tone, compact && "compact"].filter(Boolean).join(" ")}
      id="panic-bar"
      aria-label="Panic button"
      tabIndex={-1}
      data-phase={state.phase}
    >
      <p className="sr-only" role="status">
        {said}
      </p>
      <div className="head">
        <span className="hi">
          <Icon name={head.icon} size="sm" />
        </span>
        <div className={compact ? "grow small" : "grow"} id="panic-head">
          <b>{head.title}</b> {head.sub && <span className="muted">{head.sub}</span>}
        </div>
        {on && !compact && (
          <button type="button" className="btn ghost sm" id="panic-details-button" aria-expanded={details} onClick={() => panic.setDetails(!details)}>
            <span>Details</span>
            <Icon name={details ? "up" : "down"} size="sm" />
          </button>
        )}
        {on && (
          <Button
            variant="primary"
            size="sm"
            icon="history"
            label="Undo"
            id="panic-undo"
            disabled={offline}
            onClick={() => {
              panic.undo();
              keepFocusAfter();
            }}
          />
        )}
        {undone && (
          <Button
            variant="ghost"
            size="sm"
            icon="x"
            iconOnly
            label="Close"
            title="Close"
            onClick={() => {
              panic.close();
              keepFocusAfter();
            }}
          />
        )}
      </div>
      {body === "details" && <Details state={state} offline={offline} fix={fix} rows={rows} onPutBack={panic.putBack} />}
      {body === "failed" && <Failed state={state} rows={rows} fix={fix} compact={compact} />}
      {body === "undone" && <Steps lines={panicUndoneLines(state)} className="psteps c1" />}
      {body === "steps" && !(compact && !moving) && <Steps lines={panicStepLines(state)} className={compact ? "psteps c2" : "psteps"} />}
      {on && held !== null && (
        <div className="pdrop" id="panic-drop">
          <label className="check">
            <input
              type="checkbox"
              className="box"
              checked={drop ?? state.dropHeld}
              disabled={offline}
              onChange={(event) => {
                setDrop(event.currentTarget.checked);
                void panic.setDropHeld(event.currentTarget.checked).then(() => setDrop(null));
              }}
            />
            <span>Drop everything held: alerts, read aloud, effects and commands</span>
          </label>
          <span className="chip" id="panic-held">
            {held} held
          </span>
          {!compact && (held > 0 || state.dropHeld) && (
            <span className="small muted">
              For spam. None of it plays after Undo; {state.heldCommands > 0 ? "alerts stay in Activity, commands in chat" : "it all stays in Activity"}.
            </span>
          )}
        </div>
      )}
    </section>
  );
}

/** The button pressed goes once the Core answers: focus then goes to the panic button, not nowhere. */
function keepFocusAfter(): void {
  const gone = document.activeElement;
  if (!gone || gone === document.body) return;
  const watch = new MutationObserver(() => {
    if (gone.isConnected) return;
    watch.disconnect();
    clearTimeout(giveUp);
    keepFocus();
  });
  watch.observe(document.body, { childList: true, subtree: true });
  const giveUp = setTimeout(() => watch.disconnect(), 5_000);
}

/** True while the steps run and for a few seconds after the last one lands, so they can be read before they fold away. */
function useFresh(state: PanicState | null): boolean {
  const [fresh, setFresh] = useState(false);
  const phase = state?.phase;
  useEffect(() => {
    if (phase === "running") setFresh(true);
    else if (phase === "on") {
      const timer = setTimeout(() => setFresh(false), PANIC_FOLD_MS);
      return () => clearTimeout(timer);
    } else setFresh(false);
    return undefined;
  }, [phase]);
  return fresh;
}

/** What a screen reader hears: kept until there is something new to say. */
function useSpoken(state: PanicState | null): string {
  const [said, setSaid] = useState("");
  const before = useRef<PanicState | null>(null);
  useEffect(() => {
    const words = state && panicSpoken(before.current, state);
    before.current = state;
    if (words) setSaid(words);
    else if (state?.phase === "off") setSaid("");
  }, [state]);
  return said;
}

const LOOK_ICON = { run: "refresh", done: "check", back: "check", same: "min", fail: "alert" } as const;

/** D-37's steps: numbered while they wait, then each with its result. */
function Steps({ lines, className }: { lines: readonly PanicStepLine[]; className: string }): ReactElement {
  return (
    <ol className={className} id="panic-steps">
      {lines.map((line, i) => (
        <li key={line.id} className={`pstep ${line.look}`} data-step={line.id}>
          <span className="st" aria-hidden="true">
            {line.look === "wait" ? i + 1 : <Icon name={LOOK_ICON[line.look]} size="sm" />}
          </span>
          <span title={line.text}>{line.text}</span>
        </li>
      ))}
    </ol>
  );
}

/** D-39: what was done on one line, then a row for each thing that stopped a step, with one thing to do about it. */
function Failed({
  state,
  rows,
  fix,
  compact,
}: {
  state: PanicState;
  rows: readonly PanicFailedRow[];
  fix: (row: PanicFailedRow) => ReactElement;
  compact: boolean;
}): ReactElement {
  const done = panicDoneLine(state);
  const left = state.phase === "undone" ? panicUndoneLines(state).filter((line) => line.look === "same") : [];
  return (
    <ul className="plist fails" id="panic-failed">
      {done && !compact && (
        <li className="prow">
          <span className="st">
            <Icon name="check" size="sm" />
          </span>
          <span>{done}</span>
          <span />
        </li>
      )}
      {!compact &&
        left.map((line) => (
          <li key={line.id} className="prow same">
            <span className="st">
              <Icon name="min" size="sm" />
            </span>
            <span>{line.text}</span>
            <span />
          </li>
        ))}
      {rows.map((row) => (
        <FailedRow key={row.ids.join()} row={row} fix={fix} />
      ))}
    </ul>
  );
}

function FailedRow({ row, fix }: { row: PanicFailedRow; fix: (row: PanicFailedRow) => ReactElement }): ReactElement {
  return (
    <li className="prow fail" data-step={row.ids.join(" ")}>
      <span className="st">
        <Icon name="alert" size="sm" />
      </span>
      <span>
        {row.title}
        <span className="s" title={row.reason}>
          {row.reason}
        </span>
      </span>
      {fix(row)}
    </li>
  );
}

/** D-38's details: what each step did, what Undo puts back, and Put back for one of them alone. */
function Details({
  state,
  rows,
  fix,
  offline,
  onPutBack,
}: {
  state: PanicState;
  rows: readonly PanicFailedRow[];
  fix: (row: PanicFailedRow) => ReactElement;
  offline: boolean;
  onPutBack: (id: string) => void;
}): ReactElement {
  const failed = new Set(rows.flatMap((row) => row.ids));
  return (
    <div id="panic-details">
      <div className="plist" role="table" aria-label="What the panic button did">
        <div className="prow headrow" role="row">
          <span aria-hidden="true" />
          <span role="columnheader">What it did</span>
          <span role="columnheader">Undo puts back</span>
          <span role="columnheader">
            <span className="sr-only">Put back now</span>
          </span>
        </div>
        {state.steps
          .filter((s) => !failed.has(s.id))
          .map((s) => {
            const back = s.undo === "done" || s.undo === "left";
            const same = s.status === "same" || s.undo === "left";
            return (
              <div key={s.id} className={same ? "prow same" : "prow"} role="row" data-step={s.id}>
                <span className="st" aria-hidden="true">
                  <Icon name={same ? "min" : s.undo === "running" || s.status === "running" ? "refresh" : "check"} size="sm" />
                </span>
                <span role="cell">
                  {s.did || s.title}
                  {s.detail && <span className="s">{s.detail}</span>}
                </span>
                <span role="cell" className={same || back ? "muted" : undefined}>
                  {back ? (s.undone ?? "Put back") : s.undo === "running" ? "Putting it back…" : s.putsBack}
                </span>
                <span role="cell">
                  {s.canPutBack && (
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Put back"
                      aria-label={`Put back: ${s.did}`}
                      disabled={offline}
                      onClick={() => {
                        onPutBack(s.id);
                        keepFocusAfter();
                      }}
                    />
                  )}
                </span>
              </div>
            );
          })}
      </div>
      {rows.length > 0 && (
        <ul className="plist fails">
          {rows.map((row) => (
            <FailedRow key={row.ids.join()} row={row} fix={fix} />
          ))}
        </ul>
      )}
    </div>
  );
}
