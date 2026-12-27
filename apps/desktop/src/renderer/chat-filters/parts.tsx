/** Pieces the chat filters' pages share (S-34 to S-36): a menu of choices, a list of words with a box to add to it, and one refused button's answer. Rows and switches are the shared SettingRow and Switch. */
import { useId, useRef, useState, type ReactElement } from "react";
import type { ChatFilterResult, TwitchFeature } from "@showsteward/protocol";
import { Button, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";

/** Moves focus when what had it has gone, and only then. */
export function refocus(find: () => HTMLElement | null | undefined): void {
  requestAnimationFrame(() => {
    if (document.activeElement === null || document.activeElement === document.body) find()?.focus();
  });
}

/** A menu of fixed choices. */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  disabled,
  onChange,
  className,
  ...names
}: {
  label?: string;
  value: T;
  options: readonly { value: T; label: string }[];
  disabled: boolean;
  onChange: (value: T) => void;
  className: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
}): ReactElement {
  return (
    <select
      className={`select ${className}`}
      aria-label={label}
      {...names}
      value={String(value)}
      disabled={disabled}
      onChange={(event) => {
        const chosen = options.find((o) => String(o.value) === event.currentTarget.value);
        if (chosen) onChange(chosen.value);
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** The sites, and the words never caught: each with its own Remove, and a box to add another. What was typed stays until it is saved. */
export function ChipList({
  items,
  placeholder,
  addLabel,
  listLabel,
  maxLength,
  most,
  disabled,
  onAdd,
  onRemove,
}: {
  items: readonly string[];
  placeholder: string;
  addLabel: string;
  listLabel: string;
  maxLength: number;
  most: number;
  disabled: boolean;
  /** Null when it was added, else why not. */
  onAdd: (text: string) => Promise<string | null>;
  onRemove: (item: string) => void;
}): ReactElement {
  const id = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const full = items.length >= most;

  const add = async (): Promise<void> => {
    const typed = text.trim();
    if (busy) return;
    if (typed === "") {
      box.current?.focus();
      return;
    }
    if (full) {
      setProblem(`That is the most there can be (${most}). Take one off first.`);
      return;
    }
    setBusy(true);
    const refused = await onAdd(typed);
    setBusy(false);
    setProblem(refused);
    // Typed on meanwhile: that stays.
    if (refused === null) setText((now) => (now.trim() === typed ? "" : now));
    box.current?.focus();
  };

  return (
    <>
      {items.length > 0 && (
        <ul className="row wrap cf-chips" aria-label={listLabel} ref={list}>
          {items.map((item, i) => (
            <li className="chip" key={item}>
              <span className="truncate" title={item}>
                {item}
              </span>
              <button
                type="button"
                className="cmd-chip-x hit"
                aria-label={`Remove ${item}`}
                disabled={disabled}
                onClick={() => {
                  onRemove(item);
                  refocus(() => {
                    const left = list.current?.querySelectorAll<HTMLElement>(".cmd-chip-x");
                    return left?.[Math.min(i, left.length - 1)] ?? box.current;
                  });
                }}
              >
                <Icon name="x" size="sm" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="field"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <div className="row cf-add">
          <input
            ref={box}
            className="input"
            placeholder={placeholder}
            aria-label={addLabel}
            autoComplete="off"
            spellCheck="false"
            maxLength={maxLength}
            value={text}
            aria-invalid={problem ? "true" : undefined}
            aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={(event) => {
              setText(event.currentTarget.value);
              setProblem(null);
            }}
          />
          <Button type="submit" label="Add" icon="plus" size="sm" busy={busy} disabled={disabled} />
        </div>
        {problem && (
          <span className="error" id={`${id}-problem`} role="alert">
            <Icon name="alert" size="sm" /> {problem}
          </span>
        )}
      </form>
    </>
  );
}

type AnswerMethod = "chatFilters.answer" | "chatFilters.setAutomod" | "blockedWords.add" | "blockedWords.remove";

/**
 * Presses a button Twitch can refuse. A missing permission is asked for, and the press made again once
 * it is there. Gives back what was done, or why not; null when the permission was not given.
 */
export function usePress(allow: (feature: TwitchFeature) => Promise<boolean>) {
  const bridge = useBridge();
  return async (method: AnswerMethod, params: Parameters<typeof bridge.request>[1]): Promise<ChatFilterResult | null> => {
    const press = async (): Promise<ChatFilterResult> => {
      try {
        return await (bridge.request as (m: AnswerMethod, p: unknown) => Promise<ChatFilterResult>)(method, params);
      } catch (err) {
        return { ok: false, reason: failureText(err, "change"), feature: null };
      }
    };
    const first = await press();
    if (first.ok || first.feature === null) return first;
    return (await allow(first.feature)) ? press() : null;
  };
}

/** Says why something was not done. */
export function useProblem(): (title: string, result: ChatFilterResult | null) => void {
  const toaster = useToaster();
  return (title, result) => {
    if (result && !result.ok) toaster.show({ kind: "problem", title, text: result.reason });
  };
}
