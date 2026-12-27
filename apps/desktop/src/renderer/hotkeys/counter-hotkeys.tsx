/**
 * S-28's hotkeys for one counter (Add 1, Take 1 away, Reset to 0), each with its status and
 * Change or Set and Clear, as on S-20 Hotkeys: the same rows, kept by the Core under the action
 * list's counters.add, counters.subtract and counters.reset with the counter as the target.
 *
 * UX-018: each row wraps instead of being clipped by the panel. The status is a dot and its word,
 * Change and Clear sit together at the end, and under 560 px of panel the row is two lines: the
 * name and keys, then the status and the buttons (docs/v2/audit/mockups/alerts-counter-editor.html).
 */
import type { ReactElement } from "react";
import { Button } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { KeyCapture, Shortcut, useCapture, useHotkeys, useProblemToast, type CaptureTarget } from "./hotkey-parts.js";
import { COUNTER_HOTKEY_ACTIONS, counterRow, needsChange, statusChip, type CounterHotkeyAction } from "./hotkeys-format.js";

export function CounterHotkeys({
  counterId,
  labels,
  disabled,
}: {
  /** null for a counter not made yet: the rows wait for a name. */
  counterId: string | null;
  labels: Readonly<Record<CounterHotkeyAction, string>>;
  disabled: boolean;
}): ReactElement {
  const bridge = useBridge();
  const state = useHotkeys();
  const capture = useCapture();
  const problem = useProblemToast();

  const target = (action: CounterHotkeyAction): CaptureTarget => ({
    key: `counter-${action}`,
    name: labels[action],
    save: async (keys) => {
      if (counterId === null) return;
      await bridge.request("hotkeys.set", { action, input: { target: counterId }, keys });
    },
  });

  const clear = (action: CounterHotkeyAction): void => {
    if (counterId === null) return;
    void bridge
      .request("hotkeys.set", { action, input: { target: counterId }, keys: null })
      .catch((err: unknown) => problem("Could not clear that hotkey", err));
  };

  return (
    <div className="panel ctr-hk-panel">
      <ul className="ctr-hk" aria-label="Hotkeys">
        {COUNTER_HOTKEY_ACTIONS.map((action) => {
          const row = counterId === null ? null : counterRow(state, counterId, action);
          const keys = row?.keys ?? null;
          const warn = row !== null && needsChange(row.status);
          const capturing = capture.target?.key === `counter-${action}`;
          const what = labels[action];
          const look = row ? statusChip(row.status, row.sameAs) : null;
          return (
            <li key={action} className="ctr-hk-row" data-hotkey={action}>
              <b className="ctr-hk-name">{what}</b>
              <div className="ctr-hk-keys">
                {capturing && capture.target ? (
                  <KeyCapture key={capture.target.key} target={capture.target} onDone={(next) => (next ? capture.start(next) : capture.stop())} />
                ) : (
                  <Shortcut keys={keys} warn={warn} />
                )}
              </div>
              {/* A dot and its word (UX-018): the word is also the dot's title, and screen readers read it. */}
              {look && (
                <span className={["ctr-hk-stat", look.tone].filter(Boolean).join(" ")} title={look.text}>
                  <span className={["dot", look.tone].filter(Boolean).join(" ")} aria-hidden="true" />
                  {look.text}
                </span>
              )}
              <div className="ctr-hk-acts">
                <Button
                  label={keys === null ? "Set" : "Change"}
                  variant={warn ? undefined : "ghost"}
                  size="sm"
                  disabled={disabled || state === null || capturing}
                  aria-label={`${keys === null ? "Set" : "Change"} the ${what} hotkey`}
                  onClick={() => capture.start(target(action))}
                />
                {keys !== null && (
                  <Button
                    label={`Clear the ${what} hotkey`}
                    asWritten
                    title="Clear"
                    icon="x"
                    iconOnly
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => clear(action)}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
