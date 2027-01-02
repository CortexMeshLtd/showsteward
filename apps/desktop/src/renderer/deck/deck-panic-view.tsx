/**
 * K-06 on the page: the panic key pinned above the tabs, the result card at the top of every page,
 * and what this device has asked for (`usePanic`). Its words and the hold itself are deck-panic.ts's.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { Icon, type IconName } from "@showsteward/ui";
import { panicIsOn, panicIsSetOff, type DeckPanic, type RemotePanic } from "@showsteward/protocol";
import type { PressOutcome } from "./deck-connection.js";
import { formatClock } from "./deck-format.js";
import { isPressKey } from "./deck-keys.js";
import { createPanicHold, panicCard, panicSaid, type PanicCardWords, type PanicHold, type PanicKeyLook, type PanicLine } from "./deck-panic.js";
import { createLatest } from "./deck-senders.js";

/** How long "Hold for a second to set it off" stays. */
const HINT_MS = 1_800;
/** How long the words for something that didn't work stay, as for the other keys. */
const PROBLEM_MS = 10_000;
/** After an answer, how long the feed has to show it before the key goes back to what the feed says. */
const SETTLE_MS = 2_000;
const BUZZ_MS = 200;

export interface PanicControls {
  /** What was asked for and the feed hasn't shown yet. */
  sent: "press" | "undo" | null;
  /** What the box was just changed to, until the feed says the same. */
  dropSent: boolean | null;
  problem: { title: string; reason: string } | null;
  press: () => void;
  undo: () => void;
  drop: (on: boolean) => void;
}

/** What this device asks of the panic button: one press or Undo at a time, and the box's newest value. */
export function usePanic(panic: RemotePanic | null, send: (what: DeckPanic) => Promise<PressOutcome>, say: (words: string) => void): PanicControls {
  const phase = panic?.phase ?? null;
  const [sent, setSent] = useState<"press" | "undo" | null>(null);
  const [dropSent, setDropSent] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<PanicControls["problem"]>(null);
  const waiting = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ panic, send, say });
  latest.current = { panic, send, say };

  const failed = useCallback((title: string, reason: string): void => {
    setProblem({ title, reason });
    latest.current.say(`${title}. ${reason}`);
  }, []);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), PROBLEM_MS);
    return () => clearTimeout(timer);
  }, [problem]);
  useEffect(() => () => clearTimeout(settle.current), []);

  // The feed has the last word: once it moves, what was asked for has happened, or no longer matters.
  useEffect(() => {
    setSent(null);
    setDropSent(null);
    // "Undone" closing by itself is no answer to anything.
    if (phase !== "off") setProblem(null);
  }, [phase]);
  const dropHeld = panic?.dropHeld ?? null;
  useEffect(() => {
    if (dropSent === dropHeld) setDropSent(null);
  }, [dropSent, dropHeld]);

  // The result is read out when it lands, not when the deck opens on a panic already on.
  const was = useRef(phase);
  useEffect(() => {
    const before = was.current;
    was.current = phase;
    if (before === null || before === phase || (phase !== "on" && phase !== "undone")) return;
    const card = panicCard(latest.current.panic, true, formatClock);
    if (card) latest.current.say(panicSaid(card));
  }, [phase]);

  const ask = useCallback(
    async (what: "press" | "undo"): Promise<void> => {
      if (waiting.current) return;
      waiting.current = true;
      clearTimeout(settle.current);
      setProblem(null);
      setSent(what);
      const out = await latest.current.send({ do: what });
      waiting.current = false;
      if (out.kind === "done") {
        settle.current = setTimeout(() => setSent(null), SETTLE_MS);
        return;
      }
      setSent(null);
      // No answer in time, but the feed may show that it happened all the same.
      const now = latest.current.panic;
      const happened = now !== null && (what === "press" ? panicIsSetOff(now) : now.phase === "undoing" || !panicIsOn(now));
      if (!happened) failed(what === "press" ? "The panic button did not work" : "Undo did not work", out.reason);
    },
    [failed],
  );

  const [sendDrop] = useState(() =>
    createLatest<boolean>(async (on) => {
      const out = await latest.current.send({ do: "drop", on });
      if (out.kind === "done") return;
      setDropSent(null);
      failed("Drop everything held was not changed", out.reason);
    }),
  );

  return {
    sent,
    dropSent,
    problem,
    press: () => void ask("press"),
    undo: () => void ask("undo"),
    drop: (on) => {
      setDropSent(on);
      sendDrop(on);
    },
  };
}

// ---------------------------------------------------------------- the key

/** Held for a second by a finger, the mouse, Space or Enter. Letting go early says so; whatever else ends it is quiet. */
function HoldKey({ text, label, onFire, onTooSoon }: { text: string; label: string; onFire: () => void; onTooSoon: () => void }): ReactElement {
  const key = useRef<HTMLButtonElement>(null);
  const [holding, setHolding] = useState(false);
  const latest = useRef({ onFire, onTooSoon });
  latest.current = { onFire, onTooSoon };
  const [hold] = useState<PanicHold>(() =>
    createPanicHold({
      now: () => performance.now(),
      nextFrame: (then) => {
        const id = requestAnimationFrame(then);
        return () => cancelAnimationFrame(id);
      },
      show: (filled01) => {
        setHolding(filled01 !== null);
        key.current?.style.setProperty("--v", `${(filled01 ?? 0) * 100}%`);
      },
      fire: () => latest.current.onFire(),
      tooSoon: () => latest.current.onTooSoon(),
    }),
  );

  useEffect(() => {
    const el = key.current;
    const cancel = (): void => hold.cancel();
    const onHidden = (): void => {
      if (document.visibilityState !== "visible") cancel();
    };
    // Neither scrolls, selects, magnifies nor opens the long-press menu. React's own listener can't refuse a touch.
    const onTouch = (e: TouchEvent): void => e.preventDefault();
    el?.addEventListener("touchstart", onTouch, { passive: false });
    // A finger is heard here before the key begins its hold, so this only ever ends one: a second finger, anywhere.
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("pagehide", cancel);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      // Taken away while it is held: the link was lost, or panic was set off somewhere else.
      cancel();
      el?.removeEventListener("touchstart", onTouch);
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("pagehide", cancel);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [hold]);

  return (
    <button
      type="button"
      ref={key}
      className="pkey"
      data-panic="ready"
      data-holding={holding || undefined}
      aria-label={label}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        // A touch is tied to where it began, which may be the words on the key: untie it, so that sliding off the key is seen.
        const on = e.target as Element;
        if (on.hasPointerCapture(e.pointerId)) on.releasePointerCapture(e.pointerId);
        hold.start(`pointer ${e.pointerId}`);
      }}
      onPointerUp={(e) => hold.end(`pointer ${e.pointerId}`)}
      onPointerCancel={() => hold.cancel()}
      onPointerLeave={(e) => hold.end(`pointer ${e.pointerId}`)}
      onKeyDown={(e) => {
        if (!isPressKey(e.key)) return;
        e.preventDefault();
        if (!e.repeat) hold.start(e.key);
      }}
      onKeyUp={(e) => {
        if (!isPressKey(e.key)) return;
        e.preventDefault();
        hold.end(e.key);
      }}
      onBlur={() => hold.cancel()}
      onClick={(e) => {
        // A screen reader's or a switch's press comes as a click alone: say what to do instead.
        if (e.detail === 0) onTooSoon();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon name="siren" />
      <span>{holding ? "Keep holding…" : text}</span>
    </button>
  );
}

/** The wide key above the tabs, in the same place on every page. */
export function PanicKey({ look, onPress, onUndo }: { look: PanicKeyLook; onPress: () => void; onUndo: () => void }): ReactElement {
  const wrap = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const [hint, setHint] = useState(0);
  useEffect(() => {
    if (hint === 0) return;
    const timer = setTimeout(() => setHint(0), HINT_MS);
    return () => clearTimeout(timer);
  }, [hint]);

  // When the button that had the focus is replaced, the focus stays here, but on nothing that a key
  // still held down could press: an Enter that set panic off must not go on to press Undo.
  const shown = `${look.kind} ${look.kind === "on" && look.undo}`;
  useLayoutEffect(() => {
    if (focused.current && !wrap.current?.contains(document.activeElement)) wrap.current?.focus({ preventScroll: true });
  }, [shown]);

  const fire = (): void => {
    setHint(0);
    // An iPhone can't buzz from a page.
    if ("vibrate" in navigator) navigator.vibrate(BUZZ_MS);
    onPress();
  };

  return (
    <div
      className="pkey-wrap"
      ref={wrap}
      role="group"
      aria-label="Panic button"
      tabIndex={-1}
      onFocus={() => (focused.current = true)}
      onBlur={(e) => {
        // A browser may say this as the button is taken away, when the focus belongs here still.
        if (e.target.isConnected) focused.current = false;
      }}
    >
      {look.kind === "off" ? (
        <button type="button" className="pkey off" data-panic="off" aria-disabled="true" aria-label={look.label}>
          <Icon name="siren" />
          <span>{look.text}</span>
        </button>
      ) : look.kind === "on" ? (
        <div className="pkey on" data-panic="on">
          <Icon name="siren" />
          <span>{look.text}</span>
          {look.undo && (
            <button
              type="button"
              className="btn"
              aria-label="Undo the panic button"
              onClick={(e) => {
                // The second tap of a double tap that set it off is not an Undo.
                if (e.detail < 2) onUndo();
              }}
            >
              <Icon name="history" size="sm" /> Undo
            </button>
          )}
        </div>
      ) : look.press === "click" ? (
        // The second tap of a double tap on Undo is not a press.
        <button type="button" className="pkey" data-panic="ready" aria-label={look.label} onClick={(e) => e.detail < 2 && fire()}>
          <Icon name="siren" />
          <span>{look.text}</span>
        </button>
      ) : (
        <HoldKey text={look.text} label={look.label} onFire={fire} onTooSoon={() => setHint(Date.now())} />
      )}
      <div role="status">
        {hint !== 0 && look.kind === "ready" && (
          <span className="holdtip" data-panic-hint>
            Hold for a second to set it off
          </span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the card

const MARKS: Readonly<Record<PanicLine["mark"], IconName>> = { done: "check", running: "refresh", waiting: "clock", failed: "alert", back: "history" };

/** The result, at the top of every page. Without `onDrop`, this device may only look. */
export function PanicCard({ card, dropSent, onDrop }: { card: PanicCardWords; dropSent: boolean | null; onDrop?: (on: boolean) => void }): ReactElement {
  const undone = card.tone === "undone";
  return (
    <>
      <div className={`pdone${undone ? " undone" : ""}`} data-panic-card>
        <div className="row pdone-head">
          <Icon name={undone ? "history" : "siren"} className={undone ? "tone-dim" : "tone-bad"} />
          <div className="grow">
            <b>{card.title}</b>
            {undone && card.line && <span className="muted"> {card.line}</span>}
          </div>
        </div>
        {!undone && card.line && <div className="small muted">{card.line}</div>}
        {card.lines.length > 0 && (
          <div className="plines">
            {card.lines.map((line) => (
              <span key={line.id} className={line.mark}>
                <Icon name={MARKS[line.mark]} size="sm" />
                <span>{line.text}</span>
              </span>
            ))}
          </div>
        )}
        {card.drop && onDrop && (
          <label className="check small">
            <input type="checkbox" className="box" checked={dropSent ?? card.drop.on} onChange={(e) => onDrop(e.currentTarget.checked)} />
            <span className="grow">Drop everything held: alerts, read aloud, effects, commands</span>
            <span className="chip">
              {card.drop.held}
              <span className="sr-only"> held</span>
            </span>
          </label>
        )}
      </div>
      {card.notes.map((note) => (
        <PanicBanner key={note.title} title={note.title} text={note.text} />
      ))}
    </>
  );
}

export function PanicBanner({ title, text }: PanicNoteProps): ReactElement {
  return (
    <div className="banner warn dk-pbanner" data-panic-note>
      <Icon name="alert" />
      <div className="grow">
        <b>{title}</b>
        <span>{text}</span>
      </div>
    </div>
  );
}

interface PanicNoteProps {
  title: string;
  text: string;
}
