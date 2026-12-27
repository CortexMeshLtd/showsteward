/**
 * The deck's controls: a key (`.key-btn`, K-02), a key held down (Hold to lower music), the touch
 * slider (`.tslider`, K-03 and K-04), and the ask-first sheet (K-02's bottom sheet on phones,
 * K-03's dialog on tablets). Keys are real buttons with names; the slider is a `role="slider"`
 * that arrows, Page Up and Down, Home and End move too.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { autofocus, Dialog, Icon, type IconName } from "@showsteward/ui";
import type { DeckColour, DeckForm } from "@showsteward/protocol";
import { levelAt } from "./deck-format.js";

/** A key's feedback after a press: waiting for the PC, done for a moment, or could not do it, each with its words (K-02: "Saving…", "Added"). */
export type KeyPhase = { phase: "pressed"; note?: string } | { phase: "done"; note?: string } | { phase: "warn"; note: string };

export interface KeyProps {
  icon: IconName;
  label: string;
  /** The small line under the label ("On · 10s", "Live now", "12"). */
  note: string | null;
  lit: boolean;
  /** D-45's Warnings key while something is wrong: red. */
  alarm?: boolean;
  /** A toggle says pressed or not to screen readers too. */
  toggle: boolean;
  colour?: DeckColour;
  feedback?: KeyPhase | undefined;
  onPress?: () => void;
  /** A hold key: true when pressed, false when let go. */
  onHold?: (down: boolean) => void;
  /** A stable hook for tests (`data-key`). */
  id: string;
}

/** The keys that press a button. */
export const isPressKey = (key: string): boolean => key === " " || key === "Enter";

/**
 * A control held down by finger, mouse or keyboard: `onHold(true)` once when it is pressed and
 * `onHold(false)` once when it ends, however it ends: let go, the pointer lost, focus gone, or the
 * control itself taken away (another page, a changed layout, the lost-link screen).
 */
function useHoldProps(onHold: ((down: boolean) => void) | undefined): ButtonHTMLAttributes<HTMLButtonElement> {
  const held = useRef(false);
  const latest = useRef(onHold);
  latest.current = onHold;
  const up = useCallback((): void => {
    if (!held.current) return;
    held.current = false;
    latest.current?.(false);
  }, []);
  useEffect(() => up, [up]);
  if (!onHold) return {};
  const down = (): void => {
    if (held.current) return;
    held.current = true;
    onHold(true);
  };
  return {
    onPointerDown: (e) => {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      down();
    },
    onPointerUp: up,
    onPointerCancel: up,
    onLostPointerCapture: up,
    onKeyDown: (e) => {
      if (!isPressKey(e.key) || e.repeat) return;
      e.preventDefault();
      down();
    },
    onKeyUp: (e) => {
      if (isPressKey(e.key)) up();
    },
    onBlur: up,
    onContextMenu: (e) => e.preventDefault(),
  };
}

export function Key({ icon, label, note, lit, alarm, toggle, colour, feedback, onPress, onHold, id }: KeyProps): ReactElement {
  const holdProps = useHoldProps(onHold);
  const phase = feedback?.phase;
  const small = phase === "warn" ? feedback!.note : phase === "done" ? (feedback!.note ?? "Done") : phase === "pressed" ? (feedback!.note ?? note) : note;
  const cls = ["key-btn", lit && "on", alarm && "warnkey", phase, colour && colour !== "plain" && `c-${colour}`].filter(Boolean).join(" ");
  const shownIcon: IconName = phase === "warn" ? "alert" : phase === "done" ? "check" : icon;

  return (
    <button
      type="button"
      className={cls}
      data-key={id}
      aria-label={small ? `${label}, ${small}` : label}
      aria-pressed={toggle ? lit : undefined}
      aria-busy={phase === "pressed" || undefined}
      onClick={onHold ? undefined : onPress}
      {...holdProps}
    >
      <Icon name={shownIcon} />
      <span className="kl">{label}</span>
      {small && <small>{small}</small>}
    </button>
  );
}

/** Hold to lower music (K-04): lowered while it is held, back when it is let go. */
export function HoldButton({ lowered, onHold }: { lowered: boolean; onHold: (down: boolean) => void }): ReactElement {
  const holdProps = useHoldProps(onHold);
  return (
    <button type="button" className={`btn hold${lowered ? " on" : ""}`} data-control="music.lower" aria-pressed={lowered} {...holdProps}>
      <Icon name="mic" /> {lowered ? "Lowered. Let go to restore" : "Hold to lower music"}
    </button>
  );
}

const SEND_EVERY_MS = 150;
const KEEP_LOCAL_MS = 1500;

export interface SliderProps {
  icon: IconName;
  label: string;
  /** Its name for a screen reader, where the page around it says more than the label. */
  spoken?: string;
  /** The level the PC says, 0 to 100. */
  value: number;
  /** One of the mixer's sounds is muted: it says so, and its level can still be set. */
  muted?: boolean;
  /** Sends a level; `last` on release (always sent). Sends in between are throttled. */
  onLevel: (value: number, last: boolean) => void;
  id: string;
}

/** A wide touch slider (`.tslider`): drag along it, or tap where you want it. */
export function DeckSlider({ icon, label, spoken, value, muted = false, onLevel, id }: SliderProps): ReactElement {
  const [local, setLocal] = useState<{ value: number; until: number } | null>(null);
  const dragging = useRef(false);
  const lastSent = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = local && (dragging.current || Date.now() < local.until) ? local.value : Math.round(value);

  // Back to the PC's level once the local one has had its moment.
  useEffect(() => {
    if (!local) return;
    const t = setTimeout(() => setLocal(null), Math.max(0, local.until - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [local]);
  useEffect(() => () => void (pending.current && clearTimeout(pending.current)), []);

  const send = (level: number, last: boolean): void => {
    setLocal({ value: level, until: Date.now() + KEEP_LOCAL_MS });
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
    const wait = SEND_EVERY_MS - (Date.now() - lastSent.current);
    if (last || wait <= 0) {
      lastSent.current = Date.now();
      onLevel(level, last);
    } else {
      pending.current = setTimeout(() => {
        lastSent.current = Date.now();
        onLevel(level, false);
      }, wait);
    }
  };
  const fromPointer = (e: PointerEvent<HTMLDivElement>): number => {
    const box = e.currentTarget.getBoundingClientRect();
    return levelAt(e.clientX, box.left, box.width);
  };
  const keys: Record<string, (v: number) => number> = {
    ArrowRight: (v) => v + 5,
    ArrowUp: (v) => v + 5,
    ArrowLeft: (v) => v - 5,
    ArrowDown: (v) => v - 5,
    PageUp: (v) => v + 10,
    PageDown: (v) => v - 10,
    Home: () => 0,
    End: () => 100,
  };

  return (
    <div
      className={muted ? "tslider muted-sound" : "tslider"}
      role="slider"
      tabIndex={0}
      data-slider={id}
      aria-label={spoken ?? label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown}
      aria-valuetext={muted ? `${shown}%, muted` : `${shown}%`}
      style={{ "--v": `${shown}%` } as CSSProperties}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragging.current = true;
        send(fromPointer(e), false);
      }}
      onPointerMove={(e) => {
        if (dragging.current) send(fromPointer(e), false);
      }}
      onPointerUp={(e) => {
        if (!dragging.current) return;
        dragging.current = false;
        send(fromPointer(e), true);
      }}
      onPointerCancel={() => {
        if (!dragging.current) return;
        dragging.current = false;
        if (local) send(local.value, true);
      }}
      onKeyDown={(e) => {
        const step = keys[e.key];
        if (!step) return;
        e.preventDefault();
        send(Math.min(100, Math.max(0, step(shown))), true);
      }}
    >
      <Icon name={icon} />
      <span>{label}</span>
      <span className="spacer" />
      <span className="num">{muted ? "Muted" : `${shown}%`}</span>
    </div>
  );
}

/** Ask-first (K-02, K-03): a bottom sheet on phones, a dialog on tablets. Cancel has focus; Esc cancels. */
export function ConfirmSheet({
  form,
  title,
  body,
  run,
  onDone,
}: {
  form: DeckForm;
  title: string;
  body: string | null;
  run: string;
  onDone: (confirmed: boolean) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = (value: string) => () => dialog.current?.close(value);
  // A tap on the scrim around the sheet is a Cancel.
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const onClick = (e: MouseEvent): void => {
      if (e.target === el) el.close("cancel");
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, []);
  const runButton: ReactNode = (
    <button type="button" className={`btn primary${form === "tablet" ? " lg" : ""}`} data-confirm="run" onClick={close("run")}>
      {run}
    </button>
  );
  const cancelButton: ReactNode = (
    <button type="button" className={`btn${form === "tablet" ? " lg" : ""}`} data-confirm="cancel" ref={autofocus} onClick={close("cancel")}>
      Cancel
    </button>
  );
  return (
    <Dialog
      ref={dialog}
      question
      className={form === "phone" ? "sheet" : "dialog"}
      labelledBy={`sheet-title-${id}`}
      describedBy={body ? `sheet-body-${id}` : undefined}
      onClose={(value) => onDone(value === "run")}
    >
      <h2 id={`sheet-title-${id}`}>{title}</h2>
      {body && <p id={`sheet-body-${id}`}>{body}</p>}
      {form === "phone" ? (
        <>
          {runButton}
          {cancelButton}
        </>
      ) : (
        <div className="row end">
          {cancelButton}
          {runButton}
        </div>
      )}
    </Dialog>
  );
}
