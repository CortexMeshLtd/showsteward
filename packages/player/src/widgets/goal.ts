/**
 * The goal bar widget (O-07): a goal's name, how far it has got ("£35 of £100") and a bar that
 * fills, on the look's card. A goal that counts donations is moved on by the Core as they arrive
 * (packages/core/src/overlay/latest.ts), which publishes the new `current`; the bar slides to it
 * with a CSS transition (no animation frames).
 *
 * Props:
 *   label      the goal's name, up to 60 characters, default none
 *   current    how far it has got, 0 or more, default 0
 *   target     the goal, more than 0
 *   currency   a three-letter code such as GBP to show amounts as money, or "" (default) for a plain number
 *   align      "left" (default), "center" or "right" for the text
 *   look       "marquee" (default), "clean", "neon" or "cosy"
 *
 * A bar that follows Twitch's goal (decision record 38, O-15) is filled in by the Core
 * (packages/core/src/stream-info/goals.ts), which also sets:
 *   unit          a word after the numbers, "subs" for a sub goal ("38 of 50 subs"), up to 20 characters
 *   reachedLabel  shown above the bar once it is full ("Goal reached"), up to 40 characters
 *   hidden        true while no goal is running on Twitch
 * and a bar that follows a charity campaign (donations/charity-goals.ts) also:
 *   noTarget      true when the campaign has no goal set: "£412 raised" and no bar; `target` is not shown
 */
import { fail, ok, type Result } from "@showsteward/protocol";
import { parseCardProps, type CardProps } from "./card.js";
import { settingsOnly, type RawProps, type WidgetDefinition } from "./types.js";

export interface GoalProps extends CardProps {
  readonly current: number;
  readonly target: number;
  readonly currency: string;
  readonly unit: string;
  readonly reachedLabel: string;
  readonly hidden: boolean;
  readonly noTarget: boolean;
}

/** The largest amount or target a goal holds. */
export const GOAL_MAX = 1_000_000_000;

const CURRENCY = /^[A-Z]{3}$/;

export function parseGoalProps(raw: RawProps): Result<GoalProps> {
  const card = parseCardProps(raw, { label: "", align: "left" });
  if (!card.ok) return card;
  const { current = 0, target, currency = "" } = raw;
  if (typeof current !== "number" || !Number.isFinite(current) || current < 0 || current > GOAL_MAX) return fail("current must be a number from 0 up");
  if (typeof target !== "number" || !Number.isFinite(target) || target <= 0 || target > GOAL_MAX) return fail("target must be a number above 0");
  if (typeof currency !== "string" || (currency !== "" && !CURRENCY.test(currency))) return fail("currency must be a three-letter code such as GBP, or empty");
  const { unit = "", reachedLabel = "", hidden = false, noTarget = false } = raw;
  if (typeof unit !== "string" || unit.length > 20) return fail("unit must be text of up to 20 characters");
  if (typeof reachedLabel !== "string" || reachedLabel.length > 40) return fail("reachedLabel must be text of up to 40 characters");
  if (typeof hidden !== "boolean") return fail("hidden must be true or false");
  if (typeof noTarget !== "boolean") return fail("noTarget must be true or false");
  return ok({ ...card.value, current, target, currency, unit, reachedLabel, hidden, noTarget });
}

/** "£35", "£35.50", "1,200": money without pence when there are none, as the approved design shows it. */
export function formatGoalAmount(value: number, currency: string): string {
  const whole = Number.isInteger(value);
  if (currency === "") return value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toLocaleString("en-GB", { maximumFractionDigits: 2 })} ${currency}`;
  }
}

export const goal: WidgetDefinition<GoalProps> = {
  type: "goal",
  props: parseGoalProps,
  mount: settingsOnly,
};
