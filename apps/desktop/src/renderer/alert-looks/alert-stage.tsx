/** An alert with a look, playing on a clock of its screen's (S-O62 to S-O71), and what goes with it: which alert to try it as. */
import { useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { AlertLookState, AlertSetId, LookTrial, PlayerTheme } from "@showsteward/protocol";
import { lessMotion } from "../less-motion.js";
import { LookStage, type PreviewedItem, type PreviewedLook } from "../overlays/look-preview.js";
import type { AlertClock } from "./alert-clock.js";
import { inSet, tryAs, tryKey, tryOptions } from "./alert-looks-format.js";
import { alertNow, tellClock, type AlertTry, type AlertView } from "./alert-view.js";
import { useClockCommand } from "./time-line.js";

/** An alert's picture is as big as the stage it plays on, whatever this says (look-preview.tsx). */
export const ALERT_WIDGET = { type: "alert", width: 1920, height: 1080 } as const;
/** What a look is tried as until another is chosen. */
export const CHEER: AlertTry = { kind: "cheer" };
/** And what one somebody else made is tried as first: the alert that matters most. */
export const DONATION: AlertTry = { kind: "donation" };

export function AlertStage({
  look,
  ask,
  clock,
  label,
  view = "whole",
  className,
  layout,
  measure,
  theme,
  trial,
  set = null,
  leads = true,
  onItem,
  children,
}: {
  look: PreviewedLook;
  ask: AlertTry;
  clock: AlertClock;
  label: string;
  view?: AlertView;
  className?: string;
  layout?: string | undefined;
  measure?: boolean;
  theme?: PlayerTheme | undefined;
  trial?: LookTrial;
  /** For a theme that isn't on stream: the set the alert will be of, in place of the animation it has now. */
  set?: AlertSetId | null;
  /** False for the second of two on one clock: the first says how long the alert is. */
  leads?: boolean;
  onItem?: (item: PreviewedItem | null) => void;
  children?: ReactNode;
}): ReactElement {
  const command = useClockCommand(clock);
  return (
    <LookStage
      widget={ALERT_WIDGET}
      look={look}
      alert={{ ...ask, ...(set && inSet(ask, set)), ...command }}
      view={view}
      label={label}
      layout={layout}
      theme={theme}
      {...(measure ? { measure } : {})}
      {...(trial ? { trial } : {})}
      className={["al-stage", className].filter(Boolean).join(" ")}
      onItem={(item) => {
        if (leads) tellClock(clock, alertNow(item?.props));
        onItem?.(item);
      }}
    >
      {children}
    </LookStage>
  );
}

/** Plays it once as the screen opens, when there is something to see, and never with less movement asked for. */
export function usePlayOnce(clock: AlertClock, drawn: boolean): void {
  const done = useRef(false);
  useEffect(() => {
    if (!drawn || done.current) return;
    done.current = true;
    if (!lessMotion()) clock.again();
  }, [clock, drawn]);
}

/** "Try it as": every alert there is. */
export function TryAs({
  state,
  ask,
  onChange,
  label = "Which alert to try",
  words,
  moneyFirst = false,
}: {
  state: AlertLookState | null;
  ask: AlertTry;
  onChange: (next: AlertTry) => void;
  label?: string;
  /** Seen before it: "Try it as". */
  words?: string;
  moneyFirst?: boolean;
}): ReactElement {
  const id = useId();
  const options = useMemo(() => tryOptions(state, moneyFirst), [state, moneyFirst]);
  const select = (
    <select
      className="select al-try"
      {...(words ? { id } : { "aria-label": label })}
      value={tryKey(ask, options)}
      onChange={(event) => {
        const chosen = options.find((o) => o.key === event.currentTarget.value);
        if (chosen) onChange(tryAs(ask, chosen.is));
      }}
    >
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          {o.label}
        </option>
      ))}
    </select>
  );
  return words ? (
    <label className="al-try-as" htmlFor={id}>
      {words} {select}
    </label>
  ) : (
    select
  );
}

/** Which alert a preview is tried as, played from the start whenever that changes. */
export function useTry(clock: AlertClock, first: AlertTry = CHEER): [ask: AlertTry, change: (next: AlertTry) => void] {
  const [ask, setAsk] = useState(first);
  return [
    ask,
    (next) => {
      setAsk(next);
      clock.again();
    },
  ];
}
