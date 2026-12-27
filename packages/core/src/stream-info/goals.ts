/**
 * Twitch's creator goals (decision record 38, O-15, S-O16): the goals running on the channel, kept
 * current from Twitch, for a goal bar that follows Twitch's goal instead of a target of its own.
 *
 * - Get Creator Goals, GET /helix/goals?broadcaster_id (channel:read:goals), when Twitch connects
 *   or reconnects (a goal that ended meanwhile is kept as one that ended) and when a window asks. Its goal type says "follower" where EventSub says "follow".
 * - EventSub channel.goal.begin / progress / end (twitch-events map.ts) keep it current: a goal
 *   begins or moves on, or ends and leaves the list.
 * - `withTwitchGoals` puts the goal into each goal bar saved with `follows: "twitch"` just before
 *   the overlay state is published: its name (Twitch's description, or the bar's own label),
 *   amount and target, "subs" after a sub goal's numbers, and "Goal reached" once it is full. With
 *   no goal running the bar is hidden, or keeps the last one when `whenNone: "keep"`.
 * - The last goal of each kind to end is kept in the `twitch-goals` settings area, with the
 *   channel it ended on, so "Keep the last one" still shows it after a restart: Twitch lists only
 *   goals that are running.
 *
 * Goals are made and ended on Twitch; Twitch does not let other apps create them.
 */
import {
  goalMatches,
  TWITCH_GOAL_CHOICES,
  TWITCH_GOAL_EVENTS,
  twitchGoalType,
  twitchGoalSchema,
  withLive,
  type GoalBarPick,
  type PlayerState,
  type StreamEvent,
  type TwitchGoal,
  type TwitchGoalChoice,
  type TwitchGoalsState,
  type WidgetLive,
} from "@showsteward/protocol";
import { payloadOf, type DeliveryMeta, type EventBus } from "../engine/index.js";
import type { HelixClient } from "../helix/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";

/** The goal widget's type (packages/player/src/widgets/goal.ts). */
const GOAL_WIDGET = "goal";
const MAX_GOALS = 20;

/** The last goal of each kind that ended, kept across restarts for bars set to "Keep the last one". */
export interface EndedTwitchGoals {
  /** The channel they ended on (the streamer's Twitch user id), so another channel's goal never shows. */
  channel: string | null;
  /** One for each kind at most, the one that ended last at the end. */
  ended: TwitchGoal[];
}

const choiceOfType = (goal: TwitchGoal): TwitchGoalChoice => TWITCH_GOAL_CHOICES.find((c) => goalMatches(c, goal.type)) ?? "follow";

/** Checks the saved document; anything it cannot use is dropped rather than refusing the file. */
export function parseEndedTwitchGoals(data: unknown): EndedTwitchGoals {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("must be an object");
  const raw = data as { channel?: unknown; ended?: unknown };
  const byKind = new Map<TwitchGoalChoice, TwitchGoal>();
  for (const item of Array.isArray(raw.ended) ? raw.ended : []) {
    const goal = twitchGoalSchema.safeParse(item);
    if (!goal.success) continue;
    const choice = choiceOfType(goal.data);
    byKind.delete(choice);
    byKind.set(choice, goal.data);
  }
  const channel = typeof raw.channel === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.channel) ? raw.channel : null;
  return { channel, ended: [...byKind.values()] };
}

export const twitchGoalsArea = defineArea<EndedTwitchGoals>({
  name: "twitch-goals",
  version: 1,
  defaults: { channel: null, ended: [] },
  parse: parseEndedTwitchGoals,
});

export interface TwitchGoalsDeps {
  helix: Pick<HelixClient, "request">;
  broadcasterId: () => string | null;
  /** Whether the channel account may read goals. */
  permitted: () => boolean;
  bus: Pick<EventBus, "subscribe">;
  /** Keeps the last goal of each kind that ended (`twitchGoalsArea`); without it they are kept until the app closes. */
  settings?: Pick<Settings, "get" | "set" | "subscribe">;
  clock: Clock;
  logger: Logger;
}

export interface TwitchGoals {
  state(): TwitchGoalsState;
  /** The goal a bar shows: the newest running of the kind it picks; else the last one that ended, when it keeps it. */
  pick(pick: GoalBarPick, keepLast: boolean): TwitchGoal | null;
  /** Asks Twitch for the goals running now. Never throws. */
  refresh(): Promise<void>;
  /** Called after every change. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Starts following goal events. Returns a function that stops. */
  start(): () => void;
}

interface RawGoal {
  id?: unknown;
  type?: unknown;
  description?: unknown;
  current_amount?: unknown;
  target_amount?: unknown;
  created_at?: unknown;
}

const amount = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? Math.min(v, 1_000_000_000) : 0);

export function createTwitchGoals(deps: TwitchGoalsDeps): TwitchGoals {
  const log = deps.logger.child("twitch-goals");
  const listeners = new Set<() => void>();
  let goals: TwitchGoal[] = [];
  let known = false;
  /** The channel `goals` belong to: another channel's never show. */
  let owner: string | null = null;
  /** Goes up with every goal event, so an answer asked for before one is not put over it. */
  let events = 0;
  /** The last goal of each kind that ended, for bars that keep it; with no settings, kept here. */
  let unsaved: EndedTwitchGoals = { channel: null, ended: [] };
  const endedGoals = (): EndedTwitchGoals => (deps.settings ? deps.settings.get(twitchGoalsArea) : unsaved);
  /** The kept goals of the channel signed in now. */
  function ended(): TwitchGoal[] {
    const saved = endedGoals();
    const channel = deps.broadcasterId();
    return saved.channel !== null && channel !== null && saved.channel !== channel ? [] : saved.ended;
  }
  function keepEnded(over: readonly TwitchGoal[]): void {
    if (over.length === 0) return;
    const channel = deps.broadcasterId();
    const byKind = new Map(ended().map((g) => [choiceOfType(g), g]));
    for (const goal of over) {
      byKind.delete(choiceOfType(goal));
      byKind.set(choiceOfType(goal), goal);
    }
    const next: EndedTwitchGoals = { channel, ended: [...byKind.values()] };
    if (!deps.settings) {
      unsaved = next;
      return;
    }
    deps.settings
      .set(twitchGoalsArea, next)
      .catch((err: unknown) => log.warn("could not keep the goal that ended", { error: err instanceof Error ? err.message : String(err) }));
  }

  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  /** Whether another channel has signed in since the goals were read. */
  function moved(): boolean {
    const channel = deps.broadcasterId();
    return channel !== null && owner !== null && channel !== owner;
  }
  function claim(): void {
    if (moved()) {
      goals = [];
      known = false;
    }
    owner = deps.broadcasterId() ?? owner;
  }
  const mine = (): TwitchGoal[] => (moved() ? [] : goals);

  function onEvent(event: StreamEvent): void {
    const p = payloadOf(event);
    const type = twitchGoalType(p.goalType);
    if (typeof p.goalId !== "string" || !type) return;
    claim();
    events++;
    const before = goals.find((g) => g.id === p.goalId);
    const goal: TwitchGoal = {
      id: p.goalId.slice(0, 64),
      type,
      description: typeof p.description === "string" ? p.description.slice(0, 200) : "",
      current: amount(p.current),
      target: amount(p.target),
      startedAt: before?.startedAt ?? (event.type === "twitch.goal.begin" ? event.timestamp : null),
    };
    if (event.type === "twitch.goal.end") {
      goals = goals.filter((g) => g.id !== goal.id);
      keepEnded([goal]);
    } else {
      goals = [...goals.filter((g) => g.id !== goal.id), goal].slice(-MAX_GOALS);
    }
    known = true;
    notify();
  }

  const service: TwitchGoals = {
    state: () => ({ permitted: deps.permitted(), known: known && !moved(), goals: mine().map((g) => ({ ...g })) }),

    pick(pick, keepLast) {
      const running = mine().filter((g) => pick === "newest" || goalMatches(pick, g.type));
      const newest = running.reduce<TwitchGoal | null>((best, g) => (best === null || (g.startedAt ?? 0) >= (best.startedAt ?? 0) ? g : best), null);
      if (newest) return newest;
      if (!keepLast) return null;
      const kept = ended();
      const last = pick === "newest" ? kept.at(-1) : kept.find((g) => choiceOfType(g) === pick);
      return last ?? null;
    },

    async refresh() {
      const id = deps.broadcasterId();
      if (moved()) {
        claim();
        notify();
      }
      if (!id || !deps.permitted()) return;
      claim();
      try {
        const ask = (): Promise<{ body: { data?: RawGoal[] } | null }> =>
          deps.helix.request<{ data?: RawGoal[] } | null>("broadcaster", { path: "goals", query: { broadcaster_id: id }, feature: "goals" });
        let asked = events;
        let { body } = await ask();
        if (asked !== events) {
          asked = events;
          ({ body } = await ask());
        }
        if (deps.broadcasterId() !== id || asked !== events) return;
        const before = goals;
        goals = (body?.data ?? []).slice(0, MAX_GOALS).flatMap((g): TwitchGoal[] => {
          const type = twitchGoalType(g.type);
          if (typeof g.id !== "string" || !type) return [];
          const started = typeof g.created_at === "string" ? Date.parse(g.created_at) : NaN;
          return [
            {
              id: g.id.slice(0, 64),
              type,
              description: typeof g.description === "string" ? g.description.slice(0, 200) : "",
              current: amount(g.current_amount),
              target: amount(g.target_amount),
              startedAt: Number.isFinite(started) && started >= 0 ? started : null,
            },
          ];
        });
        known = true;
        // It ended while nothing was listening.
        const ids = new Set(goals.map((g) => g.id));
        keepEnded(before.filter((g) => !ids.has(g.id)));
        notify();
      } catch (err) {
        log.debug("could not read the channel's creator goals", { error: err instanceof Error ? err.message : String(err) });
      }
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      const stops = [
        deps.bus.subscribe(
          (event: StreamEvent, meta: DeliveryMeta) => {
            if (!meta.test) onEvent(event);
          },
          { types: [...TWITCH_GOAL_EVENTS] },
        ),
        deps.settings?.subscribe(twitchGoalsArea, notify),
      ];
      return () => {
        for (const stop of stops) stop?.();
      };
    },
  };
  return service;
}

/** The props a goal bar following Twitch is given (packages/player/src/widgets/goal.ts). */
export function twitchGoalProps(goal: TwitchGoal | null, own: Readonly<Record<string, unknown>>): WidgetLive<"goal"> {
  if (!goal) return { hidden: true };
  const subs = goal.type === "subscription" || goal.type === "subscription_count" || goal.type === "new_subscription" || goal.type === "new_subscription_count";
  const label =
    own.nameFrom === "own" && typeof own.label === "string" ? own.label : goal.description.slice(0, 60) || (typeof own.label === "string" ? own.label : "");
  return {
    label,
    current: goal.current,
    // The widget needs a target above 0; a goal of 0 shows as full.
    target: Math.max(goal.target, 1),
    currency: "",
    unit: subs ? "subs" : "",
    reachedLabel: "Goal reached",
    hidden: false,
  };
}

const PICKS: readonly string[] = ["newest", ...TWITCH_GOAL_CHOICES];

/** A copy of the state with Twitch's goal in each goal bar that follows it. Other widgets are untouched. */
export function withTwitchGoals(state: PlayerState, goals: Pick<TwitchGoals, "pick">): PlayerState {
  return withLive(state, GOAL_WIDGET, ({ props }) => {
    if (props.follows !== "twitch") return null;
    const pick = typeof props.pick === "string" && PICKS.includes(props.pick) ? (props.pick as GoalBarPick) : "newest";
    return twitchGoalProps(goals.pick(pick, props.whenNone === "keep"), props);
  });
}
