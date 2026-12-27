/**
 * One chat line (S-51 "What it says in chat", S-50 "Change what they say"): its label, the text, a "Changed"
 * chip and a put-back button when it isn't the ready-made one, and the words it can use as buttons that insert
 * at the cursor.
 *
 * Decision 62: only the line being edited is tinted and shows its words (UX-128); a changed line keeps its
 * "Changed" chip and put-back button on the page's own background. The words are the shared "Insert" chips,
 * the first five and then "N more" (UX-122).
 */
import { useRef, useState, type FocusEvent, type KeyboardEvent, type ReactElement } from "react";
import { GAME_WORD_HELP, POINTS_LIMITS } from "@showsteward/protocol";
import { Icon, InsertChips } from "@showsteward/ui";
import { insertWord } from "./points-format.js";

export interface LineBoxProps {
  label: string;
  value: string;
  ready: string;
  words: readonly string[];
  /** As typed or inserted. */
  onChange: (text: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  error?: string | null;
  disabled?: boolean;
  /** Help for a word that isn't one of the games' (the price line's {price}). */
  help?: Readonly<Record<string, string>>;
  /** A short line under the label (S-63 "Twitch's promotion line is in it"). */
  note?: string;
  /** The longest a line can be; the games' by default. */
  max?: number;
}

export function LineBox({
  label,
  value,
  ready,
  words,
  onChange,
  onFocus,
  onBlur,
  error,
  disabled = false,
  help = {},
  note,
  max = POINTS_LIMITS.line,
}: LineBoxProps): ReactElement {
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<{ start: number; end: number } | null>(null);
  const [inside, setInside] = useState(false);
  const changed = value !== ready;
  const remember = (): void => {
    const el = box.current;
    if (el) caret.current = { start: el.selectionStart, end: el.selectionEnd };
  };
  const insert = (word: string): void => {
    const at = caret.current;
    const next = insertWord(value, word, at?.start ?? null, at?.end ?? null);
    onChange(next.text.slice(0, max));
    caret.current = { start: next.cursor, end: next.cursor };
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.cursor, next.cursor);
    });
  };
  const leave = (event: FocusEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget)) setInside(false);
  };
  // A chat line is one message: Enter doesn't start a new line.
  const noNewLine = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter") event.preventDefault();
  };
  const rows = Math.min(3, Math.max(1, Math.ceil(value.length / 60)));
  return (
    <div className={inside ? "lin edit" : "lin"} onFocus={() => setInside(true)} onBlur={leave}>
      <div>
        <b>{label}</b>
        {note && <span className="s">{note}</span>}
        {changed && <span className="chip warn pt-changed">Changed</span>}
      </div>
      <div className="col pt-line-col">
        <textarea
          ref={box}
          className="input"
          rows={rows}
          aria-label={label}
          maxLength={max}
          value={value}
          disabled={disabled}
          aria-invalid={error ? "true" : undefined}
          onChange={(e) => onChange(e.currentTarget.value)}
          onSelect={remember}
          onKeyDown={noNewLine}
          onFocus={onFocus}
          onBlur={() => {
            remember();
            onBlur?.();
          }}
        />
        {error && (
          <span className="small pt-error" role="alert">
            {error}
          </span>
        )}
        {inside && words.length > 0 && (
          // A press on a chip keeps the focus in the line, so the chips stay open.
          <div onMouseDown={(e) => (e.target as HTMLElement).closest(".var") && e.preventDefault()}>
            <InsertChips
              className="pt-words"
              first={5}
              lead="Insert"
              values={words.map((w) => ({ token: `{${w}}`, help: help[w] ?? GAME_WORD_HELP[w] ?? w }))}
              disabled={disabled}
              onInsert={(token) => insert(token.slice(1, -1))}
            />
          </div>
        )}
      </div>
      {changed ? (
        <button
          type="button"
          className="btn ghost icon sm"
          title="Put back the ready-made line"
          aria-label={`Put back the ready-made line: ${label}`}
          disabled={disabled}
          onClick={() => onChange(ready)}
        >
          <Icon name="refresh" size="sm" />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}
