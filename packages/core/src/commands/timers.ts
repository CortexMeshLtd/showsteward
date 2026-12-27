/**
 * The timer runner (task 6.4): publishes `timer.fired` for every enabled rule with a timer trigger
 * when its interval comes round, and after the stream starts for rules that ask for that. The
 * engine then runs the rule whose id is `timerId`, checking its conditions (live, chat activity)
 * as for any other event. It serves timed messages and any timer rule from the rule editor alike.
 *
 * As in V1:
 * - when a new stream starts, every interval starts again from then (not when the last one is back
 *   after a drop, nor when ShowSteward finds it already running);
 * - a post that was skipped (offline, or chat too quiet) is looked at again a minute later rather
 *   than a whole interval later (`recheck`);
 * - "Post it now" starts the interval again from the post (`restart`).
 *
 * `refresh()` brings the timers in line with the rules after a change; rules whose interval did
 * not change keep their place in the cycle.
 *
 * Gap fixes 2026-12-22 (S-17-timers): a timer can also run at a time of day on chosen days, or
 * once at a date and time, by this PC's clock. Those wait in steps of at most an hour, so a clock
 * that is changed (or a PC that sleeps) is noticed; a time missed by more than a few minutes is
 * not made up. They are not started again by the stream starting, and a skipped one waits for its
 * next time rather than a minute.
 */
import type { EventBus, Rule, RuleSource } from "../engine/index.js";
import { streamStartOf, timerTrigger } from "../engine/index.js";
import type { Trigger } from "@showsteward/protocol";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";

/** V1: a skipped post is looked at again after a minute. */
export const RECHECK_MS = 60_000;
/** A timer at a time of day or date wakes at least this often to look at the clock again. */
export const CLOCK_STEP_MS = 60 * 60_000;
/** A time of day or date missed by more than this (the PC was asleep, or the clock moved on) is not made up. */
export const LATE_MS = 5 * 60_000;

export interface TimerRunnerDeps {
  rules: RuleSource;
  bus: Pick<EventBus, "publish" | "subscribe">;
  logger: Logger;
  clock: Clock;
  schedule?: Schedule;
}

export interface TimerRunner {
  start(): void;
  /** Cancels every timer. Nothing is published after this. */
  stop(): void;
  /** Call after rules change. Does nothing while stopped. */
  refresh(): void;
  /** Looks at a rule again in a minute (its last post was skipped). */
  recheck(ruleId: string): void;
  /** Starts a rule's interval again from now (it just posted). */
  restart(ruleId: string): void;
  /**
   * The panic button's "Pause timed messages": a timed message that comes due is looked at again a
   * minute later instead, for as long as this is on. Other timer rules run as ever.
   */
  setPaused(paused: boolean): void;
  /** When the rule is next due, or null when it has no timer running. */
  nextAt(ruleId: string): number | null;
  running(): boolean;
  /** How many timers are waiting (by interval, time of day or date). */
  count(): number;
}

interface Entry {
  /** What the timer is, so a refresh can tell a change: "every:600000", "daily:19:30:1,3,5", "once:2027-01-31T20:00". */
  key: string;
  /** 0 for a timer at a time of day or date. */
  intervalMs: number;
  dueAt: number;
  cancel: () => void;
}

type Timer = NonNullable<Trigger["timer"]>;

function timerKey(timer: Timer): string {
  if (timer.mode === "daily") return `daily:${timer.time}:${(timer.days ?? []).join(",")}`;
  if (timer.mode === "once") return `once:${timer.date}T${timer.time}`;
  return `every:${timer.intervalSeconds * 1000}`;
}

const clockParts = (time: string | undefined): [number, number] => {
  const [h, m] = (time ?? "").split(":").map(Number);
  return [h ?? 0, m ?? 0];
};

/** The next moment, after `from`, that a time-of-day or one-off timer is due; null when it never is again. */
export function nextClockTime(timer: Timer, from: number): number | null {
  const [h, m] = clockParts(timer.time);
  if (timer.mode === "once") {
    const [y, mo, d] = (timer.date ?? "").split("-").map(Number);
    if (!y || !mo || !d) return null;
    const at = new Date(y, mo - 1, d, h, m).getTime();
    return at > from ? at : null;
  }
  if (timer.mode !== "daily") return null;
  const days = new Set(timer.days ?? []);
  const base = new Date(from);
  for (let i = 0; i <= 7; i++) {
    const at = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, h, m);
    if (at.getTime() > from && days.has(at.getDay())) return at.getTime();
  }
  return null;
}

const timerRules = (rules: readonly Rule[]): Rule[] => rules.filter((r) => r.enabled && timerTrigger(r) !== undefined);

export function createTimerRunner(deps: TimerRunnerDeps): TimerRunner {
  const log = deps.logger.child("timers");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const timers = new Map<string, Entry>();
  const startPosts = new Set<{ cancel: () => void }>();
  let unsubscribe: (() => void) | null = null;
  let paused = false;

  const isPaused = (ruleId: string): boolean => paused && deps.rules.list().some((r) => r.id === ruleId && r.kind === "timer");

  function fire(ruleId: string, atStreamStart: boolean, test: boolean): void {
    const result = deps.bus.publish({ type: "timer.fired", source: "timer", payload: { timerId: ruleId, atStreamStart } }, { test });
    if (!result.ok) log.warn("a timer could not be published", { rule: ruleId, reason: result.error });
  }

  /** Arms a rule's timer: first after `firstMs`, then every interval. */
  function arm(ruleId: string, intervalMs: number, firstMs = intervalMs): void {
    timers.get(ruleId)?.cancel();
    const entry: Entry = { key: `every:${intervalMs}`, intervalMs, dueAt: now() + firstMs, cancel: () => undefined };
    const book = (ms: number): void => {
      entry.dueAt = now() + ms;
      entry.cancel = schedule(() => {
        // The next one is booked first, so a refresh or recheck caused by this event changes the right timer.
        const skip = isPaused(ruleId);
        book(skip ? Math.min(RECHECK_MS, intervalMs) : intervalMs);
        if (!skip) fire(ruleId, false, false);
      }, ms);
    };
    book(firstMs);
    timers.set(ruleId, entry);
  }

  /** Arms a time-of-day or one-off timer for its next time, looking at the clock at least hourly. */
  function armClock(ruleId: string, timer: Timer, after = now()): void {
    timers.get(ruleId)?.cancel();
    const dueAt = nextClockTime(timer, after);
    if (dueAt === null) {
      timers.delete(ruleId);
      return;
    }
    const entry: Entry = { key: timerKey(timer), intervalMs: 0, dueAt, cancel: () => undefined };
    const wake = (): void => {
      const at = now();
      if (at < entry.dueAt) {
        entry.cancel = schedule(wake, Math.min(entry.dueAt - at, CLOCK_STEP_MS));
        return;
      }
      // Booked first, as above. A one-off that has run is gone; a daily one waits for its next day.
      const late = at - entry.dueAt > LATE_MS;
      const due = entry.dueAt;
      if (timer.mode === "daily") armClock(ruleId, timer, Math.max(at, due));
      else timers.delete(ruleId);
      if (late) log.info("a timer's time was missed, so it did not run", { rule: ruleId });
      else if (!isPaused(ruleId)) fire(ruleId, false, false);
    };
    entry.cancel = schedule(wake, Math.min(Math.max(0, dueAt - after), CLOCK_STEP_MS));
    timers.set(ruleId, entry);
  }

  function wanted(): Map<string, Timer> {
    const out = new Map<string, Timer>();
    for (const rule of timerRules(deps.rules.list())) {
      const timer = timerTrigger(rule);
      if (timer) out.set(rule.id, timer);
    }
    return out;
  }

  const isClock = (timer: Timer): boolean => timer.mode === "daily" || timer.mode === "once";

  function refresh(): void {
    if (!unsubscribe) return;
    const want = wanted();
    for (const [id, entry] of timers) {
      const timer = want.get(id);
      if (!timer || timerKey(timer) !== entry.key) {
        entry.cancel();
        timers.delete(id);
      }
    }
    for (const [id, timer] of want) {
      if (timers.has(id)) continue;
      if (isClock(timer)) armClock(id, timer);
      else if (timer.intervalSeconds > 0) arm(id, timer.intervalSeconds * 1000);
    }
  }

  function onStreamStarted(test: boolean): void {
    if (!test) for (const [id, timer] of wanted()) if (!isClock(timer) && timer.intervalSeconds > 0) arm(id, timer.intervalSeconds * 1000);
    for (const rule of timerRules(deps.rules.list())) {
      const timer = timerTrigger(rule);
      if (!timer?.atStreamStart || isClock(timer)) continue;
      const post = { cancel: () => undefined as void };
      post.cancel = schedule(() => {
        startPosts.delete(post);
        if (!isPaused(rule.id)) fire(rule.id, true, test);
      }, timer.startDelaySeconds * 1000);
      startPosts.add(post);
    }
  }

  return {
    start() {
      if (unsubscribe) return;
      unsubscribe = deps.bus.subscribe(
        (event, meta) => {
          const { newStream, late } = streamStartOf(event);
          if (newStream && !late) onStreamStarted(meta.test);
        },
        { types: ["stream.started"] },
      );
      refresh();
      log.info("timers started", { timers: timers.size });
    },

    stop() {
      unsubscribe?.();
      unsubscribe = null;
      for (const entry of timers.values()) entry.cancel();
      timers.clear();
      for (const post of startPosts) post.cancel();
      startPosts.clear();
    },

    refresh,

    recheck(ruleId) {
      const entry = timers.get(ruleId);
      if (!unsubscribe || !entry || entry.intervalMs === 0) return;
      arm(ruleId, entry.intervalMs, Math.min(RECHECK_MS, entry.intervalMs));
    },

    restart(ruleId) {
      const entry = timers.get(ruleId);
      if (!unsubscribe || !entry || entry.intervalMs === 0) return;
      arm(ruleId, entry.intervalMs);
    },

    setPaused(next) {
      paused = next;
    },

    nextAt: (ruleId) => timers.get(ruleId)?.dueAt ?? null,
    running: () => unsubscribe !== null,
    count: () => timers.size,
  };
}
