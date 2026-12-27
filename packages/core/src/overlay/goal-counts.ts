/**
 * Goal bars with a target of their own (S-O16 "Its own target", decision record 38): what each event
 * adds to them, and what the overlay page is shown. The tracker that saves the counts and says when a
 * bar is reached is in latest.ts.
 *
 * - Donations: the amount, in the goal's currency only (decision record 51: no conversion).
 * - Bits: the bits cheered. New subs: each `twitch.sub` that is not a gifted one (Twitch sends resubs
 *   as their own event). Gift subs: one for a gift of one, the count for a gift of several (the gift
 *   matcher sends one or the other for each gift, never both). New followers: each follow.
 * - A counter: the bar shows that counter's value as the overlay shows it (a rehearsal's included).
 * - A bar saved with no `counts` counts nothing: it is moved by hand, as before decision 38's kinds.
 *
 * What the page is shown (`withOwnGoals`): the saved amount with what a rehearsal's pretend audience
 * adds on top, or the counter's value, then "Start again" and "Hide" (goal-bar.ts `goalShown`).
 */
import {
  cheerPayloadSchema,
  donationReceivedPayloadSchema,
  followPayloadSchema,
  followsOwnTarget,
  giftBatchPayloadSchema,
  giftSinglePayloadSchema,
  goalCountKey,
  goalCountsOf,
  goalShown,
  goalWhenReachedOf,
  subPayloadSchema,
  withLive,
  type GoalCounts,
  type PlayerState,
  type PlayerWidget,
  type StreamEvent,
} from "@showsteward/protocol";

/** The widget type the player registers (packages/player/src/widgets/goal.ts). */
export const GOAL_WIDGET_TYPE = "goal";
/** The largest amount or target a goal holds (the player's GOAL_MAX). */
export const GOAL_MAX = 1_000_000_000;

/** What a rehearsal's pretend audience adds to goal bars, by `goalKey`: shown, never saved. */
export type GoalsOnTop = Readonly<Record<string, number>>;

/** The kinds moved on by events; a counter moves by itself. */
export type EventCounts = Exclude<GoalCounts, "counter">;

interface Counted {
  readonly n: number;
  /** Donations' currency; "" for the rest. */
  readonly currency: string;
}

const one: Counted = { n: 1, currency: "" };

/** For each kind: the events that move it on, and by how much. A new kind must be added here or the build fails. */
const COUNTED: { readonly [K in EventCounts]: { readonly types: readonly string[]; count(event: StreamEvent): Counted | null } } = {
  donations: {
    types: ["donation.received"],
    count: (event) => {
      const p = donationReceivedPayloadSchema.safeParse(event.payload);
      return p.success ? { n: p.data.amount.value, currency: p.data.amount.currency } : null;
    },
  },
  bits: {
    types: ["twitch.cheer"],
    count: (event) => {
      const p = cheerPayloadSchema.safeParse(event.payload);
      return p.success ? { n: p.data.bits, currency: "" } : null;
    },
  },
  subs: {
    types: ["twitch.sub"],
    count: (event) => {
      const p = subPayloadSchema.safeParse(event.payload);
      return p.success && !p.data.isGift ? one : null;
    },
  },
  "gift-subs": {
    types: ["twitch.gift.single", "twitch.gift.batch"],
    count: (event) => {
      if (event.type === "twitch.gift.single") return giftSinglePayloadSchema.safeParse(event.payload).success ? one : null;
      const p = giftBatchPayloadSchema.safeParse(event.payload);
      return p.success ? { n: p.data.count, currency: "" } : null;
    },
  },
  follows: {
    types: ["twitch.follow"],
    count: (event) => (followPayloadSchema.safeParse(event.payload).success ? one : null),
  },
};

/** Every event that can move a goal bar on. */
export const GOAL_EVENT_TYPES: readonly string[] = [...new Set(Object.values(COUNTED).flatMap((c) => c.types))];

const keyOf = (counts: EventCounts, currency: string): string => (counts === "donations" ? currency : counts);

/** What an event adds, and to the goal bars of which `goalKey`; null when it moves none. */
export function countedBy(event: StreamEvent): { key: string; n: number } | null {
  for (const [counts, kind] of Object.entries(COUNTED) as [EventCounts, (typeof COUNTED)[EventCounts]][]) {
    if (!kind.types.includes(event.type)) continue;
    const got = kind.count(event);
    if (got && got.n > 0) return { key: keyOf(counts, got.currency), n: got.n };
  }
  return null;
}

/** What moves this goal bar on from events, or null (protocol's `goalCountKey`, which put-back.ts uses too). */
export const goalKey = (widget: Pick<PlayerWidget, "type" | "props">): string | null => goalCountKey(widget);

/** A goal bar with a target of its own, whatever moves it. */
export const isOwnGoal = (widget: Pick<PlayerWidget, "type" | "props">): boolean => widget.type === GOAL_WIDGET_TYPE && followsOwnTarget(widget.props);

const numberOr = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
/** The saved amount: 0 when there is none. */
export const goalCurrent = (widget: Pick<PlayerWidget, "props">): number => Math.max(0, numberOr(widget.props.current, 0));
/** The target: 0 when it can't be used (the page refuses such a bar). */
export const goalTarget = (widget: Pick<PlayerWidget, "props">): number => Math.max(0, numberOr(widget.props.target, 0));

/** Amounts in hundredths, so adding £0.10 ten times makes £1.00. */
export const addAmount = (a: number, b: number): number => Math.min(GOAL_MAX, Math.round((a + b) * 100) / 100);

/**
 * How far an own-target bar has got before "Start again" and "Hide": a counter's value, or the saved
 * amount with a rehearsal's on top. Null for a bar whose counter is gone.
 */
export function ownGoalValue(widget: Pick<PlayerWidget, "type" | "props">, onTop: GoalsOnTop, counters: ReadonlyMap<string, number>): number | null {
  if (goalCountsOf(widget.props) === "counter") {
    const { counter } = widget.props;
    const value = typeof counter === "string" ? counters.get(counter) : undefined;
    return value === undefined ? null : Math.max(0, Math.min(GOAL_MAX, value));
  }
  const key = goalKey(widget);
  const add = key === null ? undefined : onTop[key];
  return add === undefined ? goalCurrent(widget) : addAmount(goalCurrent(widget), add);
}

/**
 * A copy of the state with each own-target goal bar as the page shows it: its counter's value or a
 * rehearsal's amount on top, what is over the target when it starts again, hidden while full when it
 * hides, and hidden when its counter is gone. Other widgets are untouched.
 */
export function withOwnGoals(state: PlayerState, onTop: GoalsOnTop, counters: readonly { readonly id: string; readonly value: number }[]): PlayerState {
  const values = new Map(counters.map((c) => [c.id, c.value]));
  return withLive(state, GOAL_WIDGET_TYPE, (widget) => {
    if (!isOwnGoal(widget)) return null;
    const value = ownGoalValue(widget, onTop, values);
    if (value === null) return { current: 0, hidden: true };
    const shown = goalShown(value, goalTarget(widget), goalWhenReachedOf(widget.props));
    // Only donations are money: a bar that counts followers, bits, subs or a counter shows plain numbers,
    // whatever currency it was given before its Counts changed.
    const counts = goalCountsOf(widget.props);
    const plain = counts !== null && counts !== "donations" ? { currency: "" } : {};
    return { ...plain, current: shown.current, ...(shown.hidden ? { hidden: true } : {}) };
  });
}
