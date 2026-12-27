/**
 * The pieces S-20 Hotkeys and S-28's "Hotkeys and deck buttons" share: the hotkeys' state (the
 * `hotkeys.state` topic), key caps, a status chip, and "press the keys you want".
 *
 * While keys are being pressed for a hotkey, the Core is told (`hotkeys.capture`) so the window
 * process lets every global hotkey go: otherwise pressing keys that are already a hotkey would run
 * that hotkey instead of reaching this window.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { HOTKEY_LIMITS, type HotkeyRow, type HotkeysState, type HotkeyStatus } from "@showsteward/protocol";
import { Button, Chip, SettingRow, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { keyCaps, needsChange, readPress, statusChip, typesNote } from "./hotkeys-format.js";

/** The hotkeys as the Core has them, kept up to date. */
export function useHotkeys(): HotkeysState | null {
  return useTopic("hotkeys.state");
}

/** A shortcut's key caps, "Ctrl Alt P"; warn-coloured when the shortcut is not working. */
export function KeyCaps({ caps, warn }: { caps: readonly string[]; warn?: boolean }): ReactElement {
  return (
    <span className="hk-caps">
      {caps.map((cap, i) => (
        <span key={i} className={warn ? "kbd hk-warn" : "kbd"}>
          {cap}
        </span>
      ))}
    </span>
  );
}

/** "Ctrl Alt P", "Not set". */
export function Shortcut({ keys, warn }: { keys: string | null; warn?: boolean }): ReactElement {
  return keys === null ? <span className="dim">Not set</span> : <KeyCaps caps={keyCaps(keys)} warn={warn} />;
}

export function StatusChip({ status, sameAs }: { status: HotkeyStatus; sameAs: string | null }): ReactElement | null {
  const look = statusChip(status, sameAs);
  if (!look) return null;
  return (
    <Chip tone={look.tone} icon={look.icon}>
      <>{look.text}</>
    </Chip>
  );
}

const heldOf = (e: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string[] =>
  [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win"].filter((m): m is string => Boolean(m));

/** What keys are being pressed for: its name, and what to do with the keys. */
export interface CaptureTarget {
  /** Which row, so the page can show the capture in its place. */
  key: string;
  /** "Skip this alert". */
  name: string;
  /** Saves the keys; a refusal is shown and the capture stays open. */
  save: (keys: string) => Promise<void>;
  /** Pressing keys for the second half straight after (the volume row's "down"). */
  then?: CaptureTarget;
}

/** One capture at a time for the page: start(target), and the target being captured. */
export function useCapture(): { target: CaptureTarget | null; start: (target: CaptureTarget) => void; stop: () => void } {
  const [target, setTarget] = useState<CaptureTarget | null>(null);
  return { target, start: setTarget, stop: () => setTarget(null) };
}

/**
 * "Press the keys for Skip this alert": takes focus, shows the modifiers held so far, and saves the
 * first whole shortcut. Keys that also type a character on this keyboard layout (Alt Gr is Ctrl + Alt to
 * Windows) are asked for twice. Esc, clicking away or a minute without keys closes it. Give it
 * `key={target.key}`: the volume row captures one target straight after another, each from the start.
 */
export function KeyCapture({ target, onDone }: { target: CaptureTarget; onDone: (next: CaptureTarget | null) => void }): ReactElement {
  const bridge = useBridge();
  const box = useRef<HTMLButtonElement>(null);
  const [held, setHeld] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Keys that type something, pressed once. */
  const [unsure, setUnsure] = useState<string | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    box.current?.focus();
    void bridge.request("hotkeys.capture", { on: true }).catch(() => undefined);
    const timer = window.setTimeout(() => done.current(null), HOTKEY_LIMITS.captureMs);
    return () => {
      window.clearTimeout(timer);
      void bridge.request("hotkeys.capture", { on: false }).catch(() => undefined);
    };
  }, [bridge, target]);

  const keyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    // Tab still moves on, so the keyboard is never trapped here.
    if (e.code === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (saving || e.repeat) return;
    const step = readPress({
      code: e.code,
      key: e.key,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey,
      altGraph: e.getModifierState("AltGraph"),
    });
    if (step.kind === "modifiers") {
      setHeld(step.held);
      return;
    }
    if (step.kind === "cancel") {
      onDone(null);
      return;
    }
    if (step.kind === "problem") {
      setProblem(step.reason);
      setHeld([]);
      return;
    }
    if (step.types !== null && unsure !== step.keys) {
      setUnsure(step.keys);
      setProblem(typesNote(step.keys, step.types));
      setHeld([]);
      return;
    }
    setSaving(true);
    target
      .save(step.keys)
      .then(() => onDone(target.then ?? null))
      .catch((err: unknown) => {
        setProblem(failureText(err, "change"));
        setSaving(false);
        setHeld([]);
      });
  };

  return (
    <span className="hk-capture-wrap">
      <button
        ref={box}
        type="button"
        className="hk-capture"
        aria-label={`Press the keys for ${target.name}. Esc to cancel.`}
        aria-describedby={problem ? `${target.key}-capture-problem` : undefined}
        onKeyDown={keyDown}
        onKeyUp={(e) => setHeld(heldOf(e))}
        onBlur={() => {
          if (!saving) onDone(null);
        }}
      >
        {held.length > 0 ? (
          <>
            <KeyCaps caps={held} /> <span className="dim">+ …</span>
          </>
        ) : (
          <span className="hk-capture-hint">Press the keys for {target.name}</span>
        )}
      </button>
      <span className="hk-capture-note small" role="status" id={`${target.key}-capture-problem`}>
        {problem ?? "Esc to cancel"}
      </span>
    </span>
  );
}

/** Sends `hotkeys.set` for a row by its id, as a capture's save. */
export function useSetKeys(): (id: string, keys: string | null) => Promise<void> {
  const bridge = useBridge();
  return async (id, keys) => {
    await bridge.request("hotkeys.set", { id, keys });
  };
}

/** Shows a refusal from the Core as a toast. */
export function useProblemToast(): (title: string, err: unknown) => void {
  const toaster = useToaster();
  return (title, err) => {
    toaster.show({ kind: "problem", title, text: failureText(err, "change") });
  };
}

/** S-20's rows for a page's own hotkeys, set there too (S-33, S-37). */
export function HotkeySettings({
  lines,
  offline,
}: {
  lines: readonly { row: HotkeyRow | undefined; name: string; text?: string }[];
  offline: boolean;
}): ReactElement {
  const capture = useCapture();
  const setKeys = useSetKeys();
  return (
    <>
      {lines.map(({ row, name, text }) => {
        const warn = row !== undefined && needsChange(row.status);
        const word = row?.keys ? "Change" : "Set";
        const capturing = row !== undefined && capture.target?.key === row.id ? capture.target : null;
        return (
          <SettingRow
            key={name}
            data-hotkey={row?.action}
            title={name}
            text={text || undefined}
            control={
              <>
                {capturing ? (
                  <KeyCapture target={capturing} onDone={(next) => (next ? capture.start(next) : capture.stop())} />
                ) : (
                  <Shortcut keys={row?.keys ?? null} warn={warn} />
                )}
                {row && <StatusChip status={row.status} sameAs={row.sameAs} />}
                <Button
                  label={word}
                  variant={warn ? undefined : "ghost"}
                  size="sm"
                  aria-label={`${word} the hotkey for ${name}`}
                  disabled={offline || !row || capturing !== null}
                  onClick={() => row && capture.start({ key: row.id, name, save: (keys) => setKeys(row.id, keys) })}
                />
              </>
            }
          />
        );
      })}
    </>
  );
}
