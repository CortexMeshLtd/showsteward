/**
 * What the O-07 widgets that follow the stream show (Core side): the latest follower, the latest
 * donation, and goal bars with a target of their own (S-O16).
 *
 * - The latest follower and donation are kept in the `overlay-latest` settings area, so they
 *   survive a restart. Just before the overlay state is published, `withLatestValues` puts them
 *   into the latest-follower and latest-donation widgets' props (`name`, and the donation's
 *   `amount` written as money), as counters do (counters/overlay.ts): a page that loads or
 *   reconnects shows them at once. They are never saved in the layout.
 * - The latest donation is the one made last, by its own time: one that arrives late, or whose alert
 *   waits its turn, does not push a newer one out.
 * - A goal bar with a target of its own moves on by what it counts (goal-counts.ts): donations in its
 *   currency (there is no conversion), bits, new subs, gift subs or new followers. Its `current` is
 *   saved in the layout, so the bar stays where it got to; one that starts again keeps what is over
 *   the target. A bar that follows a counter shows the counter's value and saves nothing.
 * - Reaching the target puts "Goal reached" (`overlay.goal.reached`) on the event bus for rules: once
 *   as the count brings it to the target, not again while it stays full, and again each time a bar
 *   that starts again fills. Changing So far or the target by hand never does.
 * - Only real events count. Tests (an alert's Test button, a rule's test) never reach the event
 *   bus, and anything on the bus marked as a test is left out, so a test never changes them.
 * - A rehearsal's pretend audience (D-47, events marked `rehearsal`) changes a copy that is shown while
 *   it runs and never saved; what it gives moves goal bars only on what is shown (`goalsOnTop`), and a
 *   bar it fills says "Goal reached" with the rehearsal's mark. Both go when it ends. A real follow or
 *   donation during a rehearsal counts as ever (rehearsal/pretend-copy.ts). So do counters (counters.ts).
 *
 * Only on-stream content (decision record 24): a follower's display name, a donor's name as they
 * gave it and the amount. Never a donation message, an email address or a Twitch login.
 *
 * Donations: the "donation.received" event alone. A membership, a shop order or a commission is not
 * a donation, so it is neither the latest one nor counted in a goal (decision record 51).
 */
import {
  donationReceivedPayloadSchema,
  followPayloadSchema,
  GOAL_REACHED_EVENT,
  goalCountsOf,
  goalReachedBetween,
  goalShown,
  goalWhenReachedOf,
  showsTheSame,
  withLive,
  type GoalReachedPayload,
  type Money,
  type PlayerState,
  type PlayerWidget,
  type StreamEvent,
} from "@showsteward/protocol";
import { countersArea, type Counters } from "../counters/index.js";
import type { DeliveryMeta, EventBus } from "../engine/index.js";
import { formatMoney } from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { createPretendCopy, type RehearsalSwitchView } from "../rehearsal/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import { addAmount, countedBy, GOAL_EVENT_TYPES, GOAL_MAX, goalCurrent, goalKey, goalTarget, isOwnGoal, withOwnGoals, type GoalsOnTop } from "./goal-counts.js";
import { everyLayout } from "./groups.js";
import type { Overlay } from "./overlay.js";

export { GOAL_WIDGET_TYPE, type GoalsOnTop } from "./goal-counts.js";

/** The widget types the player registers (packages/player/src/widgets/latest.ts and goal.ts). */
export const LATEST_WIDGET_TYPES = { follower: "latest-follower", donation: "latest-donation" } as const;

export interface OverlayLatest {
  readonly follower: { readonly name: string } | null;
  /** `at`: when it was made; absent in what an older version saved. */
  readonly donation: { readonly name: string; readonly amount: Money; readonly at?: number } | null;
}

const EMPTY: OverlayLatest = { follower: null, donation: null };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const NAME_MAX = 100;
const CURRENCY = /^[A-Z]{3}$/;

/** Checks the saved document; anything it cannot use is dropped rather than refusing the file. */
export function parseOverlayLatest(data: unknown): OverlayLatest {
  if (!isObj(data)) throw new Error("must be an object");
  const name = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.slice(0, NAME_MAX) : null);
  const follower = isObj(data.follower) ? name(data.follower.name) : null;
  let donation: OverlayLatest["donation"] = null;
  if (isObj(data.donation) && isObj(data.donation.amount)) {
    const who = name(data.donation.name);
    const { value, currency } = data.donation.amount;
    const { at } = data.donation;
    if (who && typeof value === "number" && Number.isFinite(value) && value >= 0 && typeof currency === "string" && CURRENCY.test(currency)) {
      donation = { name: who, amount: { value, currency }, ...(typeof at === "number" && Number.isSafeInteger(at) && at >= 0 ? { at } : {}) };
    }
  }
  return { follower: follower ? { name: follower } : null, donation };
}

export const overlayLatestArea = defineArea<OverlayLatest>({
  name: "overlay-latest",
  version: 1,
  defaults: EMPTY,
  parse: parseOverlayLatest,
});

/**
 * A copy of the state with the latest follower and donation in their widgets' props, and each goal bar
 * with a target of its own as the page shows it: a rehearsal's on top, its counter's value, started
 * again or hidden (goal-counts.ts). Other widgets are untouched.
 */
export function withLatestValues(
  state: PlayerState,
  latest: OverlayLatest,
  goalsOnTop: GoalsOnTop = {},
  counters: readonly { readonly id: string; readonly value: number }[] = [],
): PlayerState {
  const goals = withOwnGoals(state, goalsOnTop, counters);
  const { follower, donation } = latest;
  const followed = withLive(goals, LATEST_WIDGET_TYPES.follower, () => (follower ? { name: follower.name } : null));
  return withLive(followed, LATEST_WIDGET_TYPES.donation, () =>
    donation ? { name: donation.name, amount: formatMoney(donation.amount.value, donation.amount.currency) } : null,
  );
}

export interface OverlayLatestDeps {
  /** Must be open, with `overlayLatestArea` registered (and `countersArea`, with `counters`). */
  settings: Settings;
  /** What it counts comes from here; "Goal reached" goes onto it. */
  bus: Pick<EventBus, "subscribe" | "publish">;
  /** Goal bars are moved on through the overlay, which saves and publishes the layout. */
  overlay: Pick<Overlay, "saved" | "updateWidget">;
  /** For goal bars that follow a counter: when one is reached. */
  counters?: Pick<Counters, "list" | "subscribe">;
  /** Rehearsal (D-47): what its pretend audience changes is shown while it runs, and goes when it ends. */
  rehearsal?: RehearsalSwitchView;
  clock: Clock;
  logger: Logger;
}

export interface OverlayLatestTracker {
  start(): void;
  stop(): void;
  /** What is shown: a rehearsal's while one runs. */
  values(): OverlayLatest;
  /** What a rehearsal's audience adds to goal bars now, by what they count; empty when none runs. */
  goalsOnTop(): GoalsOnTop;
  /** Called after the latest follower or donation, or what a rehearsal adds to goal bars, changes. */
  subscribe(listener: (latest: OverlayLatest) => void): () => void;
}

const labelOf = (widget: PlayerWidget): string => (typeof widget.props.label === "string" ? widget.props.label.slice(0, 60) : "");

export function createOverlayLatest(deps: OverlayLatestDeps): OverlayLatestTracker {
  const log = deps.logger.child("overlay-latest");
  const stops: (() => void)[] = [];

  const kept = createPretendCopy({
    settings: deps.settings,
    area: overlayLatestArea,
    ...(deps.rehearsal ? { rehearsal: deps.rehearsal } : {}),
    onError: (err) => log.warn("a latest follower listener failed", { error: err }),
  });
  const change = (make: (now: OverlayLatest) => OverlayLatest, pretend: boolean) =>
    kept.change(make, pretend).catch((err: unknown) => log.warn("could not save the latest follower or donation", { error: err }));
  /** By `goalKey`: what the rehearsal running now has given. */
  let onTop: Record<string, number> = {};
  deps.rehearsal?.subscribe(() => {
    if (Object.keys(onTop).length === 0) return;
    onTop = {};
    kept.refresh();
  });

  /** Every own-target goal bar in any layout, also of a game not picked now (decision 77); one goal once (a goal in several layouts is one goal). */
  function ownGoals(): PlayerWidget[] {
    const found: PlayerWidget[] = [];
    for (const widget of everyLayout(deps.overlay.saved()).flatMap((l) => l.widgets))
      if (isOwnGoal(widget) && !found.some((w) => showsTheSame(w, widget))) found.push(widget);
    return found;
  }

  /** "Goal reached" for rules, with the rehearsal's mark when it was pretend. */
  function reached(widget: PlayerWidget, amount: number, how: { pretend: boolean; quiet: boolean }): void {
    const counts = goalCountsOf(widget.props);
    if (counts === null) return;
    const { currency } = widget.props;
    const payload: GoalReachedPayload = {
      widget: widget.id,
      name: labelOf(widget),
      counts,
      amount: { value: Math.min(GOAL_MAX, amount), currency: counts === "donations" && typeof currency === "string" ? currency : "" },
      target: goalTarget(widget),
    };
    const result = deps.bus.publish(
      { type: GOAL_REACHED_EVENT, source: "overlay", payload },
      { ...(how.pretend ? { rehearsal: true } : {}), ...(how.quiet ? { quiet: "everything" as const } : {}) },
    );
    if (!result.ok) log.warn("the goal reached event was refused", { widget: widget.id, reason: result.error });
    else log.info("a goal bar was reached", { widget: widget.id, pretend: how.pretend });
  }

  /** A rehearsal's count moves goal bars on only where they are shown. */
  function countPretend(key: string, n: number, quiet: boolean): void {
    if (deps.rehearsal?.active() !== true) return;
    const goals = ownGoals().filter((w) => goalKey(w) === key);
    if (goals.length === 0) return;
    const was = onTop[key] ?? 0;
    const now = addAmount(was, n);
    onTop = { ...onTop, [key]: now };
    for (const widget of goals) {
      const base = goalCurrent(widget);
      const after = addAmount(base, now);
      if (goalReachedBetween(addAmount(base, was), after, goalTarget(widget), goalWhenReachedOf(widget.props)))
        reached(widget, after, { pretend: true, quiet });
    }
    kept.refresh();
  }

  /** Moves on, and saves, every goal bar that counts this. */
  async function countReal(key: string, n: number, quiet: boolean): Promise<void> {
    const done: PlayerWidget[] = [];
    for (const { layout, id } of everyLayout(deps.overlay.saved()).flatMap((l) => l.widgets.map((w) => ({ layout: l.id, id: w.id })))) {
      // Read again for each goal: saving the one before may have let another change in.
      const widget = everyLayout(deps.overlay.saved())
        .find((l) => l.id === layout)
        ?.widgets.find((w) => w.id === id);
      if (!widget || goalKey(widget) !== key) continue;
      // One goal in several layouts is counted once: updateWidget gives them all the new amount.
      if (done.some((w) => showsTheSame(w, widget))) continue;
      done.push(widget);
      const before = goalCurrent(widget);
      const after = addAmount(before, n);
      const target = goalTarget(widget);
      const when = goalWhenReachedOf(widget.props);
      // One that starts again keeps only what is over the target.
      const current = when === "again" ? goalShown(after, target, when).current : after;
      try {
        await deps.overlay.updateWidget(widget.id, { props: { ...widget.props, current } }, layout);
      } catch (err) {
        log.warn("could not move a goal on", { widget: widget.id, error: err instanceof Error ? err.message : String(err) });
        continue;
      }
      if (goalReachedBetween(before, after, target, when)) reached(widget, after, { pretend: false, quiet });
    }
  }

  /** Each counter's value as last seen: saved, and as the overlay shows it (a rehearsal's). */
  let seen = new Map<string, { real: number; shown: number }>();
  function counterValues(shown: readonly { id: string; value: number }[]): Map<string, { real: number; shown: number }> {
    const real = new Map(deps.settings.get(countersArea).counters.map((c) => [c.id, c.value]));
    return new Map(shown.map((c) => [c.id, { real: real.get(c.id) ?? c.value, shown: c.value }]));
  }

  /** A goal bar that follows a counter is reached when the counter brings it to the target. */
  function countersMoved(shown: readonly { id: string; value: number }[]): void {
    const now = counterValues(shown);
    const before = seen;
    seen = now;
    for (const widget of ownGoals()) {
      const { counter } = widget.props;
      if (goalCountsOf(widget.props) !== "counter" || typeof counter !== "string") continue;
      const was = before.get(counter);
      const is = now.get(counter);
      if (!was || !is) continue;
      const target = goalTarget(widget);
      const when = goalWhenReachedOf(widget.props);
      if (goalReachedBetween(was.real, is.real, target, when)) reached(widget, is.real, { pretend: false, quiet: false });
      else if (deps.rehearsal?.active() === true && goalReachedBetween(was.shown, is.shown, target, when))
        reached(widget, is.shown, { pretend: true, quiet: false });
    }
  }

  const onEvent = (event: StreamEvent, meta: DeliveryMeta) => {
    if (meta.test) return;
    const pretend = meta.rehearsal === true;
    if (event.type === "twitch.follow") {
      const parsed = followPayloadSchema.safeParse(event.payload);
      if (parsed.success) void change((now) => ({ ...now, follower: { name: parsed.data.user.displayName.slice(0, NAME_MAX) } }), pretend);
    } else if (event.type === "donation.received") {
      const parsed = donationReceivedPayloadSchema.safeParse(event.payload);
      if (!parsed.success) return;
      const { donorName, amount } = parsed.data;
      void change((now) => {
        const shown = now.donation?.at ?? 0;
        // One in the future was saved while this PC's clock was wrong.
        const newer = shown > event.timestamp && shown <= deps.clock.now().getTime();
        return newer ? now : { ...now, donation: { name: donorName.slice(0, NAME_MAX), amount, at: event.timestamp } };
      }, pretend);
    }
    const counted = countedBy(event);
    if (!counted) return;
    // What it set going is held back as it was: a donation made while ShowSteward was closed starts no rule.
    const quiet = meta.quiet === "everything";
    if (pretend) return countPretend(counted.key, counted.n, quiet);
    return countReal(counted.key, counted.n, quiet);
  };

  return {
    start() {
      if (stops.length > 0) return;
      stops.push(deps.bus.subscribe(onEvent, { types: [...new Set(["twitch.follow", "donation.received", ...GOAL_EVENT_TYPES])] }));
      const counters = deps.counters;
      if (counters) {
        seen = counterValues(counters.list());
        stops.push(counters.subscribe(countersMoved));
      }
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
    },
    values: kept.shown,
    goalsOnTop: () => onTop,
    subscribe: kept.subscribe,
  };
}
