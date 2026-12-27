/**
 * S-O16 "Its own target" (decision record 38): a goal bar's settings when it has a target of its own,
 * and its live preview. What it counts (donations, bits, new subs, gift subs, new followers or a
 * counter), the target (with its currency, for donations), so far, and what it does when it is
 * reached. The Core counts and saves (packages/core/src/overlay/latest.ts); reaching the target can
 * start a rule ("Goal reached").
 *
 * A bar saved before these kinds with "Count donations" off counts nothing: its Counts list says so
 * ("Nothing: you move it by hand") until another kind is picked, and its money stays as it was.
 */
import type { ReactElement } from "react";
import {
  GOAL_COUNTS,
  GOAL_COUNTS_WORDS,
  GOAL_WHEN_REACHED,
  GOAL_WHEN_REACHED_WORDS,
  goalCountsOf,
  goalShown,
  goalWhenReachedOf,
  type CounterView,
  type GoalCounts,
} from "@showsteward/protocol";
import { parseGoalProps } from "@showsteward/player";
import { SettingRow } from "@showsteward/ui";
import { AlignRow, ChoiceRow, NumberRow, TextRow } from "./widget-rows.js";

type Props = Readonly<Record<string, unknown>>;
type Save = (patch: Record<string, unknown>) => Promise<boolean>;
type Counters = readonly Pick<CounterView, "id" | "name" | "value">[];

/** Donations are counted in one currency (decision record 51: no conversion). */
const MONEY = ["GBP", "USD", "EUR", "CAD", "AUD"] as const;
/** A bar moved by hand may also show plain numbers. */
const BY_HAND_MONEY = ["", ...MONEY] as const;
/** What an older bar that counts nothing says in the Counts list. */
const BY_HAND = "Nothing: you move it by hand";
const GOAL_MAX = 1_000_000_000;

const CURRENCY = /^[A-Z]{3}$/;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** What the bar shows as money, and in which currency: "" for plain numbers. */
export function ownGoalCurrency(props: Props): string {
  const counts = goalCountsOf(props);
  return (counts === "donations" || counts === null) && CURRENCY.test(str(props.currency)) ? str(props.currency) : "";
}

/** How far it has got before "Start again" and "Hide": the counter's value for a bar that follows one; null when that counter is gone. */
export function ownGoalValue(props: Props, counters: Counters | null): number | null {
  if (goalCountsOf(props) !== "counter") {
    const parsed = parseGoalProps(props);
    return parsed.ok ? parsed.value.current : 0;
  }
  const found = counters?.find((c) => c.id === props.counter);
  return found ? Math.max(0, found.value) : null;
}

/** What changes with a new choice in Counts: a currency for donations, the first counter for a counter. */
export function countsPatch(next: GoalCounts, props: Props, counters: Counters | null): Record<string, unknown> {
  const patch: Record<string, unknown> = { counts: next };
  if (next === "donations" && !CURRENCY.test(str(props.currency))) patch.currency = "GBP";
  if (next === "counter" && !counters?.some((c) => c.id === props.counter) && counters?.[0]) patch.counter = counters[0].id;
  return patch;
}

export function OwnGoalSettings({
  props,
  counters,
  shared,
  disabled,
  save,
}: {
  props: Props;
  /** The streamer's counters; null while they load. */
  counters: Counters | null;
  /** Which other layouts' goal bars have this one's number; empty when none has. */
  shared: string;
  disabled: boolean;
  save: Save;
}): ReactElement {
  const parsed = parseGoalProps(props);
  const g = parsed.ok ? parsed.value : { label: str(props.label), current: 0, target: 100, align: "left" };
  const counts = goalCountsOf(props);
  const money = counts === "donations" || counts === null;
  const whole = !money;
  const currency = ownGoalCurrency(props);
  const counter = counts === "counter" ? (counters?.find((c) => c.id === props.counter) ?? null) : null;
  const value = ownGoalValue(props, counters);
  return (
    <>
      <TextRow title="Name" naming value={g.label} max={60} disabled={disabled} onCommit={(label) => void save({ label })} />
      <SettingRow
        title="Counts"
        text={counts === "counter" && counters?.length === 0 ? "You have no counters yet. Make one on the Counters page." : "What moves the bar"}
        control={(names) => (
          <>
            <select
              className="select ovs-goal-counts"
              {...names}
              value={counts ?? ""}
              disabled={disabled}
              onChange={(e) => {
                const next = e.currentTarget.value as GoalCounts;
                if ((GOAL_COUNTS as readonly string[]).includes(next)) void save(countsPatch(next, props, counters));
              }}
            >
              {counts === null && <option value="">{BY_HAND}</option>}
              {GOAL_COUNTS.map((c) => (
                <option key={c} value={c}>
                  {GOAL_COUNTS_WORDS[c]}
                </option>
              ))}
            </select>
            {counts === "counter" && (
              <select
                className="select ovs-goal-counter"
                aria-label="Which counter"
                value={counter?.id ?? ""}
                disabled={disabled || !counters || counters.length === 0}
                onChange={(e) => void save({ counter: e.currentTarget.value })}
              >
                {!counter && <option value="">{counters?.length ? "Pick a counter" : "No counters yet"}</option>}
                {counters?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
      />
      <NumberRow
        key={whole ? "whole" : "money"}
        title="Target"
        help=""
        value={g.target}
        min={whole ? 1 : 0.01}
        max={GOAL_MAX}
        whole={whole}
        disabled={disabled}
        onCommit={(target) => void save({ target })}
        after={
          money && (
            <select
              className="select ovs-currency"
              aria-label="Money"
              value={currency}
              disabled={disabled}
              onChange={(e) => void save({ currency: e.currentTarget.value })}
            >
              {(counts === "donations" ? MONEY : BY_HAND_MONEY).map((c) => (
                <option key={c} value={c}>
                  {c === "" ? "Plain number" : c}
                </option>
              ))}
            </select>
          )
        }
      />
      {counts === "counter" ? (
        <SettingRow
          title="So far"
          text="The counter's own number. Change it on the Counters page."
          control={(names) => <input className="input num-in ovs-num" {...names} value={value === null ? "" : String(value)} disabled readOnly />}
        />
      ) : (
        <NumberRow
          title="So far"
          help={shared ? <>{`Change it if some came in another way. ${shared}`}</> : "Change it if some came in another way"}
          value={g.current}
          min={0}
          max={GOAL_MAX}
          whole={whole}
          disabled={disabled}
          onCommit={(current) => void save({ current })}
        />
      )}
      <ChoiceRow
        title="When it's reached"
        value={goalWhenReachedOf(props)}
        choices={GOAL_WHEN_REACHED.map((w) => ({ value: w, label: GOAL_WHEN_REACHED_WORDS[w] }))}
        disabled={disabled}
        onChange={(when) => void save({ whenReached: when === "stay" ? undefined : when })}
      />
      <AlignRow value={g.align} disabled={disabled} save={save} help="Where the words sit on the card" />
    </>
  );
}

/** Over the live preview while a bar with its own target shows nothing on stream: why. */
export function OwnGoalHidden({ props, counters }: { props: Props; counters: Counters | null }): ReactElement | null {
  const parsed = parseGoalProps(props);
  const value = ownGoalValue(props, counters);
  if (value === null) return <span className="ovs-state-note">Hidden: pick a counter for it to follow</span>;
  if (!goalShown(value, parsed.ok ? parsed.value.target : 100, goalWhenReachedOf(props)).hidden) return null;
  return <span className="ovs-state-note">Hidden: the goal is reached. It shows again when So far is below the target.</span>;
}
