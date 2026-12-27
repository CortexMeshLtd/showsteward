/**
 * The one text box that takes variables (UX-122): a box that grows with its text, and under it the
 * first few "Click to insert" chips, then "N more". Every editor that inserts variables uses it, so a
 * change to how they look or behave is made here once.
 *
 *   <VarText label="Reply in chat" value={reply} onChange={setReply} values={chips} />
 *
 * A chip puts its value where the caret is (or over the selection), keeps the focus in the box and
 * leaves the caret after what it put in. `values` is each place's own list; `first` how many chips show
 * before "more" (default 5). `boxRef` reaches the box (to focus it, or for a caller that shares chips).
 * Any other textarea attribute (onBlur, onKeyDown, aria-describedby, maxLength, disabled) is passed on.
 */
import { useLayoutEffect, useRef, type ReactElement, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { InsertChips, mergeRefs, type InsertValue } from "@showsteward/ui";
import { insertAt } from "../commands/commands-format.js";

export interface VarTextProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "ref"> {
  value: string;
  onChange: (value: string) => void;
  /** The chips: each place's own variables. None: no chip row. */
  values: readonly InsertValue[];
  /** The box's spoken name, when no visible label is tied to it by id. */
  label?: string;
  /** Chips shown before "N more". Default 5. */
  first?: number;
  /** Rows the box starts with; it grows with its text. Default 2. */
  rows?: number;
  boxRef?: Ref<HTMLTextAreaElement>;
  /** More classes on the chip row. */
  chipsClassName?: string;
  /** Words before the chips. Default "Insert". */
  lead?: string;
  /** Shown between the box and the chips (an error line, a count). */
  between?: ReactNode;
  /** The chips greyed while the box is (a Read aloud step reading what they typed). */
  chipsDisabled?: boolean;
}

export function VarText({
  value,
  onChange,
  values,
  label,
  first = 5,
  rows = 2,
  boxRef,
  chipsClassName,
  lead = "Insert",
  between,
  chipsDisabled = false,
  className,
  disabled,
  ...rest
}: VarTextProps): ReactElement {
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  // After a chip, the caret goes after what it put in (the new value is drawn first).
  useLayoutEffect(() => {
    if (caret.current !== null && box.current) {
      box.current.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  });
  return (
    <div className="col var-text">
      <textarea
        ref={mergeRefs(box, boxRef)}
        className={["input var-text-box", className].filter(Boolean).join(" ")}
        rows={rows}
        spellCheck="true"
        aria-label={label}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        {...rest}
      />
      {between}
      {values.length > 0 && (
        // A chip's press does not take the focus, so the caret stays where it was in the box.
        <div onMouseDown={(event) => (event.target as Element).closest(".var") && event.preventDefault()}>
          <InsertChips
            className={chipsClassName}
            values={values}
            first={first}
            lead={lead}
            disabled={disabled || chipsDisabled}
            onInsert={(token) => {
              const el = box.current;
              const next = insertAt(value, el?.selectionStart ?? null, el?.selectionEnd ?? null, token);
              caret.current = next.caret;
              onChange(next.value);
              el?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}
