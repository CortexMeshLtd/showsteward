/**
 * A whole number that saves itself (S-50 "How viewers earn", S-51's limits and chances): a moment after typing
 * stops, on Enter and when focus leaves. A refused number stays as typed, with why under it.
 */
import type { ReactElement } from "react";
import { useSavedText } from "../shell/saved-text.js";
import { count, readWhole, wholeProblem } from "./points-format.js";

export function NumberBox({
  value,
  label,
  min,
  max,
  wide = false,
  bet = false,
  disabled,
  save,
  check,
}: {
  value: number;
  label: string;
  min: number;
  max: number;
  /** 64px, else 48px (the mock-up's narrower boxes for minutes and times). */
  wide?: boolean;
  /** 84px, for bets, which run into the thousands ("5,000"). */
  bet?: boolean;
  disabled: boolean;
  save: (n: number) => Promise<string | null>;
  /** Another reason the number can't be used ("The smallest bet can't be more than the largest."). */
  check?: (n: number) => string | null;
}): ReactElement {
  const box = useSavedText(
    count(value),
    (text) => {
      const problem = wholeProblem(text, min, max);
      if (problem) return Promise.resolve(problem);
      const n = readWhole(text)!;
      const other = check?.(n) ?? null;
      return other ? Promise.resolve(other) : save(n);
    },
    label.toLowerCase(),
  );
  return (
    <span className="pt-num">
      <input
        className={bet ? "input num pt-bet" : wide ? "input num" : "input num pt-narrow"}
        inputMode="numeric"
        aria-label={label}
        disabled={disabled}
        aria-invalid={box.error ? "true" : undefined}
        {...box.bind}
      />
      {box.error && (
        <span className="pt-num-error" role="alert">
          {box.error}
        </span>
      )}
    </span>
  );
}
