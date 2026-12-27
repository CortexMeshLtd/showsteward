/**
 * A goal bar with a target of its own (S-O16 "Its own target", decision record 38): what it counts,
 * what it does once it is reached, and the "Goal reached" event a rule can start from.
 *
 * Saved in the goal widget's props (packages/player/src/widgets/goal.ts):
 *   counts       what moves the bar: one of GOAL_COUNTS. Absent: nothing does, the streamer moves it by
 *                hand (goal bars saved before decision 38's kinds, with "Count donations" off).
 *   counter      with `counts: "counter"`, the counter's id: the bar shows its value.
 *   currency     with `counts: "donations"`, the currency counted; donations in another are not
 *                (decision record 51: no conversion). A bar moved by hand may show money too.
 *   whenReached  one of GOAL_WHEN_REACHED; absent is "stay".
 *
 * The Core works out what the page shows (`goalShown`): "again" shows what is over the target, and
 * "hide" hides the bar while it is full. The page itself knows nothing of either.
 */
import { z } from "zod";
import { playerWidgetIdSchema } from "./overlay-player.js";

/** What moves an own-target goal bar, in S-O16's order. */
export const GOAL_COUNTS = ["donations", "bits", "subs", "gift-subs", "follows", "counter"] as const;
export type GoalCounts = (typeof GOAL_COUNTS)[number];

/** S-O16's "Counts" list. */
export const GOAL_COUNTS_WORDS: Readonly<Record<GoalCounts, string>> = {
  donations: "Donations",
  bits: "Bits",
  subs: "New subs",
  "gift-subs": "Gift subs",
  follows: "New followers",
  counter: "A counter",
};

/** S-O16's "When it's reached". */
export const GOAL_WHEN_REACHED = ["stay", "again", "hide"] as const;
export type GoalWhenReached = (typeof GOAL_WHEN_REACHED)[number];

export const GOAL_WHEN_REACHED_WORDS: Readonly<Record<GoalWhenReached, string>> = {
  stay: "Stay full",
  again: "Start again",
  hide: "Hide",
};

type Props = Readonly<Record<string, unknown>>;

/** What a goal bar counts; null when nothing does (moved by hand). */
export function goalCountsOf(props: Props): GoalCounts | null {
  return typeof props.counts === "string" && (GOAL_COUNTS as readonly string[]).includes(props.counts) ? (props.counts as GoalCounts) : null;
}

export function goalWhenReachedOf(props: Props): GoalWhenReached {
  return typeof props.whenReached === "string" && (GOAL_WHEN_REACHED as readonly string[]).includes(props.whenReached)
    ? (props.whenReached as GoalWhenReached)
    : "stay";
}

/** Whether a goal bar has a target of its own (not Twitch's goal or a charity campaign's). */
export const followsOwnTarget = (props: Props): boolean => props.follows !== "twitch" && props.follows !== "charity";

const CURRENCY = /^[A-Z]{3}$/;

/**
 * What moves a goal bar on from events, and so saves its So far: its currency for donations ("GBP"),
 * else what it counts ("bits"). Null for a bar that follows a counter, Twitch's goal or a charity, or
 * counts nothing (moved by hand), and for anything that is not a goal bar.
 */
export function goalCountKey(widget: { readonly type: string; readonly props: Props }): string | null {
  if (widget.type !== "goal" || !followsOwnTarget(widget.props)) return null;
  const counts = goalCountsOf(widget.props);
  if (counts === null || counts === "counter") return null;
  if (counts !== "donations") return counts;
  const { currency } = widget.props;
  return typeof currency === "string" && CURRENCY.test(currency) ? currency : null;
}

/** Amounts in hundredths, so £0.10 ten times makes £1.00 and "again" leaves no crumbs. */
const hundredths = (n: number): number => Math.round(n * 100) / 100;

/**
 * What the bar shows for a count of `value`: "again" what is over the last whole target (it starts
 * again at 0), "hide" nothing while it is full. `hidden` is the player's own prop.
 */
export function goalShown(value: number, target: number, when: GoalWhenReached): { current: number; hidden: boolean } {
  const n = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (!(target > 0)) return { current: n, hidden: false };
  if (when === "again") return { current: hundredths(n - Math.floor(hundredths(n / target)) * target), hidden: false };
  return { current: n, hidden: when === "hide" && n >= target };
}

/**
 * Whether going from `before` to `after` reaches the target: once as it fills, not again while it
 * stays full. A bar that starts again is reached each time it passes a whole target.
 */
export function goalReachedBetween(before: number, after: number, target: number, when: GoalWhenReached): boolean {
  if (!(target > 0) || !(after > before)) return false;
  if (when === "again") return Math.floor(hundredths(after / target)) > Math.floor(hundredths(Math.max(0, before) / target));
  return before < target && after >= target;
}

// ---------------------------------------------------------------- "Goal reached"

/** The event a rule can start from when an own-target goal bar is reached (S-O16, S-17). */
export const GOAL_REACHED_EVENT = "overlay.goal.reached";

/** "" for a count that is not money. */
const goalCurrencySchema = z.string().regex(/^([A-Z]{3})?$/, "currency must be a three-letter code such as GBP, or empty");

export const goalReachedPayloadSchema = z.object({
  /** The goal widget's id (a rule's "field equals" check picks one goal bar). */
  widget: playerWidgetIdSchema,
  /** Its name as shown on stream ("Nether fund"); may be empty. */
  name: z.string().max(60),
  counts: z.enum(GOAL_COUNTS),
  /** How far it had got when it was reached, in the goal's currency for donations. */
  amount: z.object({ value: z.number().min(0).max(1_000_000_000), currency: goalCurrencySchema }),
  target: z.number().positive().max(1_000_000_000),
});
export type GoalReachedPayload = z.output<typeof goalReachedPayloadSchema>;

export const GOAL_REACHED_SAMPLE: z.input<typeof goalReachedPayloadSchema> = {
  widget: "goal",
  name: "Nether fund",
  counts: "donations",
  amount: { value: 100, currency: "GBP" },
  target: 100,
};
