/**
 * The scheduler (task 5.4, mock-ups S-18 and D-20) and the scheduler half of test mode (task 5.5).
 *
 * The engine decides what should happen for an event; the scheduler decides when each thing
 * appears on stream. It schedules plays, not whole rules: each on-stream action asks for a place
 * in its lane (`request`) and holds it while it plays. So a command's animation waits in
 * Full-screen effects while its chat reply goes straight to Chat messages (architecture section 4).
 *
 * Lanes (S-18): Alerts, Full-screen effects, Sounds, Chat messages. The streamer can pause, skip,
 * clear, hold and release, approve or turn down alerts, replay a recent one, and a panic stop
 * cancels everything at once. The S-18 settings apply: gap between alerts, sounds together, alerts
 * and effects sharing the screen, lowering the music, the longest wait and what then, bundling a
 * burst of follows, and what happens to waiting alerts when the stream goes offline.
 *
 * Test plays go through the same lanes and are marked in every view, but never start a gap and
 * are never bundled or kept for the next stream.
 *
 * The state view shows rule names, event types and ids only, never event payloads.
 */
import {
  buildCatchUp,
  catchUpKindOf,
  catchUpSummary,
  defaultQueueSettings,
  paidWithRealMoney,
  parseQueueSettings,
  QUEUE_LANES,
  QUEUE_LIMITS,
  type QueueItem,
  type QueueLane,
  type QueueOutcome,
  type CatchUpPayload,
  type QueueLaneState,
  type QueueSettings,
  type QueueState,
  type StreamEvent,
  SOUNDS_PLAY_EVENT,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { ENGINE_EVENTS, eventVariables, type Again, type AgainHow, type RuleOutcome, type RunRuleRef } from "../engine/index.js";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { HOLD_LIMIT, laneLimits, MANUAL_PRIORITY, type LaneLimits } from "./lanes.js";

/** Outcomes kept per lane for the state view (and for replay). */
export const RECENT_OUTCOMES = QUEUE_LIMITS.recent;
/** Watchdog stops this recent make health "degraded". */
const TIMEOUT_WINDOW_MS = 5 * 60 * 1000;
/** S-18 "Five or more in ten seconds become one alert". */
export const FOLLOW_BURST = { count: 5, windowMs: 10_000 } as const;
/** Most names a bundled follow alert keeps. */
const MAX_BUNDLE_NAMES = 50;
const FOLLOW_EVENT = "twitch.follow";
/** Raids are never held: they always play on their own, straight away (decision record 36). */
const RAID_EVENT = "twitch.raid";
/** Held events kept for the catch-up, past the hold limit too. Past this they are only counted by type. */
const MAX_HELD_EVENTS = 10_000;
/** An alert's own reading (PlayRequest.follows) goes ahead of everything else waiting. */
const FOLLOWS_PRIORITY = MANUAL_PRIORITY + 10;
/** Runs whose last play's outcome is kept for runOutcome(). */
const MAX_RUN_OUTCOMES = 500;
/** After "Catch up in one", the rest of what was held waits this long at most for the catch-up to start first. */
export const CATCH_UP_FIRST_MS = 3000;

/** "not-shown": it had its turn, but no overlay page was open to show it (OBS closed, or the source gone). It can be replayed. */
export type PlayOutcomeKind = "played" | "dropped" | "skipped" | "timed-out" | "bundled" | "caught-up" | "not-shown";

/** A play asking for its turn. */
export interface PlayRequest {
  lane: QueueLane;
  rule: RunRuleRef;
  event: StreamEvent;
  /** The engine run it belongs to. */
  runId: string;
  test: boolean;
  /** The streamer pressed Replay (decision record 46): `test` is true as well, but nothing on stream says so. */
  replay?: boolean;
  /** What the queue view shows: "Follow · alexplays", "!hype". No event payload beyond a name. */
  label: string;
  /** Aborted when the run is cancelled: a waiting play leaves the queue, a playing one is released. */
  signal?: AbortSignal;
  /**
   * Longest it may keep its turn, when that is longer than the lane's own watchdog limit: an
   * animation that stays until it is hidden (up to an hour, then its way out). Default: the lane's.
   */
  maxRunMs?: number;
  /** Never waits for approval (S-18 "Approve alerts"): a Read aloud reading (decision record 40). */
  skipApproval?: boolean;
  /**
   * Why Replay can't play it again, for a play that no rule made (a wheel's spin, whose `rule` is
   * made up). Replay then says this, and Activity offers the event's other plays instead.
   */
  noReplay?: string;
  /** How Replay does it again, for a play whose `rule` is no rule: a step of the running order, or a deck's button (lesson 147). */
  again?: Again;
  /** D-54: what the viewer paid to play it, given back if it is taken out ("50 Coins", "500 points"). Shown in the queue. */
  paid?: string;
  /**
   * Set going by a rehearsal (D-47, lesson 138): the mark its event or run carried. When the rehearsal ends, a play
   * with it still waiting is left out (`endRehearsal`), held or kept for the next stream too, so it never plays afterwards.
   */
  rehearsal?: boolean;
  /**
   * Carries on from the play its run has just finished in this lane: an alert's own reading (S-10
   * "Reads after the animation, before the next alert"). It goes first in the lane, waits for no
   * approval and no gap between alerts. With a gap of 0 the next alert may already have started
   * when it asks; it then waits behind that one only.
   */
  follows?: boolean;
  /**
   * An effect alerts may play in front of while it plays, with the screen not shared (an instant
   * replay, O-14: "alerts have their own lane and still play in front of it"). It still waits for
   * an alert on screen before it starts, as any effect does.
   */
  alertsInFront?: boolean;
}

/** How one play ended, for the parts of ShowSteward that follow an event's plays to the end. */
export interface PlayOutcome {
  lane: QueueLane;
  eventId: string;
  eventType: string;
  test: boolean;
  outcome: PlayOutcomeKind;
  /** It had its turn, however that ended. */
  ran: boolean;
  /** An alert of its own (an alert rule's play, not the reading after it), for the recap's count (S-01). */
  alert?: boolean;
  /** Cleared from the queue because the stream ended or dropped (S-18 "When you go offline"). */
  offline?: true;
}

/** The turn, once given. */
export interface PlayGrant {
  jobId: string;
  lane: QueueLane;
  /** It waited longer than the lane allows and S-18 says "Play a short version". */
  short: boolean;
  /** Lower the music while it plays, if it has a sound (S-18 "Lower music during alerts"). */
  duck: boolean;
  /** Its lane is "Together" (S-18): others may play at the same time, so the overlay plays it on top of them. */
  together: boolean;
  /** Several follows bundled into this one (S-18 "Bundle a burst of follows"). */
  bundle: { count: number; names: string[] } | null;
  /** Aborted when the streamer skips it, the panic button is pressed or the watchdog stops it. */
  signal: AbortSignal;
  /** Ends the turn. Call it once the play has finished, however it finished: with why, when nothing showed. */
  release(notShown?: string): void;
}

export type PlayAnswer = { ok: true; grant: PlayGrant } | { ok: false; outcome: Exclude<PlayOutcomeKind, "played">; reason: string };

/** The port an on-stream action uses to wait for its turn. The scheduler's `request` fits. */
export type RequestPlay = (play: PlayRequest) => Promise<PlayAnswer>;

/** One held play, for the catch-up builder. Carries the event, so it never goes to the state view. */
export interface HeldJob {
  lane: QueueLane;
  jobId: string;
  rule: RunRuleRef;
  event: StreamEvent;
  test: boolean;
}

export interface HeldSummary {
  lanes: QueueLane[];
  /** Real (not test) plays held, including any past the hold limit. */
  total: number;
  byEventType: Record<string, number>;
  test: number;
  /** The held plays still kept, oldest first. Plays past the hold limit are counted but not listed. */
  jobs: HeldJob[];
  /**
   * "summary": the catch-up alert's payload, from every real held event of a kind it counts (each
   * once, those past the hold limit too); null when nothing held goes into one. Always null for "play".
   */
  catchUp: CatchUpPayload | null;
  /** "summary": held plays counted in the catch-up instead of playing on their own. */
  caughtUp: number;
}

export type ReleaseMode =
  /** Held plays go back to the queue and play, however long that takes and however many they are. */
  | "play"
  /**
   * "Catch up in one" (D-28): real held plays of the kinds a catch-up counts (follows, subs, resubs,
   * gifts, cheers, donations) are marked "caught-up" instead of playing, and stay replayable; the
   * caller publishes one catch-up event with `catchUp`. Everything else held (rewards, commands,
   * tests) plays on its own after it.
   */
  | "summary";

export interface ReleaseOptions {
  mode?: ReleaseMode;
  /**
   * "summary": the id of the catch-up event the caller is about to publish. Its play goes first;
   * the rest of what was held waits for it to start, for CATCH_UP_FIRST_MS at most.
   */
  catchUpEventId?: string;
}

export interface ClearResult {
  cleared: number;
  /** Left waiting, as real money was paid for it. */
  kept: number;
  /** The runs whose plays were dropped, with nothing of theirs left playing or waiting. */
  runs: { runId: string; ruleId: string }[];
}

export type ReplayResult = { ok: true; runId: string } | { ok: false; reason: string };

export interface SchedulerDeps {
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** Default: S-18's recommended settings. */
  settings?: QueueSettings;
  /** Runs a rule again with an event. The engine's runRule fits. Needed only for replay(). */
  rerun?: (ruleId: string, event: StreamEvent, options: AgainHow & { now?: boolean }) => RuleOutcome;
  /** A rehearsal runs now: a pretend play replayed in it is part of it (D-47). */
  rehearsing?: () => boolean;
  newId?: () => string;
  /** Rule starts waiting their turn, for the queue view (QueueState.startsWaiting). */
  startsWaiting?: () => number;
  /** S-M12 "Lower music during alerts" (the music setting). On when left out. */
  duckForAlerts?: () => boolean;
}

export interface Scheduler {
  /** Asks for a turn in a lane. Resolves when it may play, or with why it will not. Never rejects. Safe to pass on alone. */
  request: RequestPlay;
  /**
   * Pauses one lane, or all. Waiting plays keep their usual limits. `owner` says whose pause it is ("you" when left
   * out): a lane stays paused while anyone has it paused, so a raider's clip ending never resumes the streamer's pause.
   */
  pause(lane?: QueueLane, owner?: string): void;
  /** Ends `owner`'s pause; with no owner (the streamer's Resume), every pause on the lane. */
  resume(lane?: QueueLane, owner?: string): void;
  /** Stops what is playing in a lane, or one play (playing or waiting) by id. Returns how many. */
  skip(lane: QueueLane, jobId?: string): number;
  /**
   * The streamer's Clear (decision record 70): drops what is waiting in one lane, or all, but for what a viewer paid real
   * money for. The runs it left with nothing playing or waiting are named, for the engine to stop (they were waiting too).
   */
  clear(lane?: QueueLane): ClearResult;
  /**
   * Holds one lane, or all: everything waits, with no time limit, and is counted by event type.
   * Raids are never held: they play on their own, straight away.
   */
  hold(lane?: QueueLane): void;
  /** Ends a hold and returns what was held. */
  release(lane?: QueueLane, options?: ReleaseOptions): HeldSummary;
  /** Stops every play and drops every waiting one. Pause and hold stay as they are. */
  panicStop(): { cancelled: number; dropped: number };
  /**
   * A rehearsal is ending (D-47, lesson 139): every play marked `rehearsal` still waiting, held or kept for the next
   * stream is left out, in every lane, saying so, and what it added to the held counts and "Catch up in one" is taken
   * off. Called before the runs are cancelled, so each says why. Returns how many were left out that play on
   * stream (alerts, effects and sounds; chat lines are left out but not counted).
   */
  endRehearsal(): number;
  /**
   * Holds everything that goes on stream until panicLetGo: alerts, effects and sounds, raids too.
   * Nothing else lets it play before that (a hold of the streamer's own, or a rule's release, is
   * kept for afterwards). Chat messages are not held.
   */
  panicHold(): void;
  /**
   * The panic button's Undo. With something held, it stays held for the streamer to let play
   * ("after-panic"), unless `drop`: then it is all dropped, and stays in the recent list for Replay.
   * Returns how many were held (read aloud's too), and whether a hold from before panic is still on.
   */
  panicLetGo(options: { drop: boolean }): { held: number; stillHeld: boolean };
  /** How many plays the panic button's hold is keeping, or kept until the streamer chooses; null when it isn't holding. */
  panicHeld(): number | null;
  approve(jobId: string): boolean;
  reject(jobId: string): boolean;
  /**
   * Runs a recent, playing or waiting play's rule again with the same event. It looks like the real
   * thing and sends nothing outside a second time (decision record 46). `test: false` runs it for real.
   */
  replay(jobId: string, options?: { test?: boolean }): ReplayResult;
  /** Where a play that can still be replayed is or was, and the rule that asked for it; null for any other. */
  sourceOf(jobId: string): { lane: QueueLane; ruleId: string } | null;
  /** Applies new settings (from the `scheduler` settings area). Plays carry on. */
  configure(settings: QueueSettings): void;
  settings(): QueueSettings;
  /** Live or offline (S-18 "When you go offline"). */
  setLive(live: boolean | null): void;
  state(): QueueState;
  /** Called after every change with the new state. Returns a function that unsubscribes. */
  subscribe(listener: (state: QueueState) => void): () => void;
  /** Called once for every play that ends, before `subscribe`'s listeners hear of it. Returns a function that unsubscribes. */
  onOutcome(listener: (outcome: PlayOutcome) => void): () => void;
  /** The lane is held; with none named, any lane. */
  holding(lane?: QueueLane): boolean;
  health(): HealthStatus;
  /** Stops everything for good: plays are stopped, waiting ones dropped, later ones refused at once. */
  stop(): void;
  /**
   * How a run's last play in a lane ended ("played", "caught-up", ...), or null when it has none
   * there (yet). An alert's reading asks it, so an alert counted in a catch-up is not read (S-10).
   */
  runOutcome(runId: string, lane: QueueLane): PlayOutcomeKind | null;
  /**
   * How a run's last play in each lane ended, once none of its plays waits or plays any more (at once when it has none):
   * a rule may carry on without waiting for them. One skipped before its turn came is "dropped" here, as nobody saw it.
   * Never told once the scheduler has stopped.
   */
  runPlayed(runId: string): Promise<PlayOutcomeKind[]>;
}

interface Entry {
  jobId: string;
  play: PlayRequest;
  priority: number;
  seq: number;
  arrivedAt: number;
  /** The longest wait counts from here (steady time): arrival, approval, release or going live again. */
  readyAt: number;
  /** It was held, or kept for this stream, so it plays however long that takes and however many wait. */
  noLimit: boolean;
  approval: "none" | "pending" | "approved";
  short: boolean;
  /** Waiting for the stream to go live again (S-18 "Keep it for next time"). */
  kept: boolean;
  /** The events it stands for, and their people's names. */
  bundle: { events: Map<string, StreamEvent>; names: string[] } | null;
  /** A raid: it plays even while its lane is held. */
  passesHold: boolean;
  resolve: (answer: PlayAnswer) => void;
  onAbort: (() => void) | null;
}

interface Run {
  entry: Entry;
  controller: AbortController;
  startedAt: number;
  cancelWatchdog: () => void;
  finished: boolean;
}

interface StoredOutcome {
  view: QueueOutcome;
  play: PlayRequest;
}

interface Lane {
  limits: LaneLimits;
  /** Priority high to low, then arrival order. */
  queue: Entry[];
  running: Map<string, Run>;
  paused: boolean;
  /** Whose pauses: `paused` is true while this has anyone in it. */
  pausedBy: Set<string>;
  held: boolean;
  /** Why: the streamer (or their rule), the panic button until its Undo, or what is left to decide after it. */
  heldBy: "you" | "panic" | "after-panic" | null;
  /** It was held before the panic button went off, so Undo leaves that hold on. */
  heldBeforePanic: boolean;
  heldSince: number | null;
  heldByType: Map<string, number>;
  heldTest: number;
  /** Real held events by id, past the hold limit too (up to MAX_HELD_EVENTS), for the catch-up. */
  heldEvents: Map<string, StreamEvent>;
  /** Real held plays refused past the hold limit. */
  heldPastLimit: number;
  /** The ones of those that real money was paid for: Clear leaves them counted. */
  heldPastPaid: Entry[];
  /** What a rehearsal's plays added to the counts above, taken off again when it ends (endRehearsal). */
  heldPretend: { events: StreamEvent[]; pastLimit: boolean }[];
  /** The catch-up the held events make, worked out when asked for after a change. */
  heldCatchUp: { value: CatchUpPayload | null } | null;
  /** After "Catch up in one": only this event's play may start, until it has or the wait is over. */
  waitFor: { eventId: string; cancel: () => void } | null;
  /** The last catch-up's plays, kept for replay (Activity shows each one "In the catch-up"). */
  caughtUp: StoredOutcome[];
  /** What viewers didn't get to see, newest first, kept for replay past the recent list: see record. */
  missed: StoredOutcome[];
  /** The panic button is stopping or dropping now, or the lane is full: what ends goes into `missed`. */
  keeping: boolean;
  lastCatchUp: QueueLaneState["lastCatchUp"];
  /** Steady time. */
  lastEndAt: number | null;
  recent: StoredOutcome[];
}

// ---- Words the streamer reads ----

function duration(ms: number): string {
  const unit = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (ms < 60_000 || (ms < 120_000 && ms % 60_000 !== 0)) return unit(Math.max(1, Math.round(ms / 1000)), "second");
  if (ms < 3_600_000) return unit(Math.round(ms / 60_000), "minute");
  return unit(Math.round(ms / 3_600_000), "hour");
}

const REASONS = {
  stopped: "ShowSteward was shutting down, so this did not play.",
  panic: "Stopped by the panic button.",
  panicDropped: "It arrived while the panic button was on, so it was dropped. You can replay it.",
  cleared: "Cleared from the queue by the streamer.",
  skipped: "Skipped by the streamer.",
  cancelled: "Its rule was stopped before it played.",
  rehearsalEnded: "Left from the rehearsal: it ended before this had its turn, so it won't play.",
  rejected: "Turned down by the streamer.",
  summary: "Counted in the catch-up alert instead of playing on its own. You can replay it from here.",
  offline: "You went offline, so what was waiting was cleared.",
  bundled: "Played together with other follows in one alert.",
  waited: (l: LaneLimits, ms: number) => `It waited longer than ${duration(ms)} in ${l.label}, so it was skipped. You can replay it from Activity.`,
  approvalTimeout: (ms: number) => `Nobody approved it within ${duration(ms)}, so it did not play.`,
  full: (l: LaneLimits) => `${l.label} already had ${l.maxQueued} waiting, so this did not play.`,
  holdFull: (counted: boolean) =>
    counted
      ? `ShowSteward was already holding ${HOLD_LIMIT} alerts, so this one cannot play on its own. It still counts in "Catch up in one".`
      : `ShowSteward was already holding ${HOLD_LIMIT} alerts, so this one did not play.`,
  watchdog: (ms: number) => `It played longer than ${duration(ms)}, so ShowSteward stopped it and moved on.`,
};

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1] ?? ""}`;
}

const SCREEN_LANES: readonly QueueLane[] = ["alerts", "effects"];
/** What the panic button holds: everything that goes on stream. */
const PANIC_LANES: readonly QueueLane[] = ["alerts", "effects", "sounds"];

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const log = deps.logger.child("scheduler");
  const schedule = deps.schedule ?? systemSchedule;
  /** For what the views show. */
  const now = (): number => deps.clock.now().getTime();
  /** For gaps, waits and everything else that is measured. */
  const steady = steadyNow(deps.clock);
  let idCount = 0;
  const duckForAlerts = deps.duckForAlerts ?? (() => true);
  const newId = deps.newId ?? (() => `play-${now().toString(36)}-${(++idCount).toString(36)}`);

  let current = deps.settings ? parseQueueSettings(deps.settings) : defaultQueueSettings();
  let limits = laneLimits(current);
  const lanes = new Map<QueueLane, Lane>();
  /** "<lane>:<runId>" -> how that run's last play there ended (runOutcome), and whether it had its turn. */
  const runOutcomes = new Map<string, { outcome: PlayOutcomeKind; ran: boolean }>();
  /** Those waiting to hear that a run's plays are over (runPlayed), by the run. */
  const runsFollowed = new Map<string, ((outcomes: PlayOutcomeKind[]) => void)[]>();
  for (const id of QUEUE_LANES) {
    lanes.set(id, {
      limits: limits[id],
      queue: [],
      running: new Map(),
      paused: false,
      pausedBy: new Set(),
      held: false,
      heldBy: null,
      heldBeforePanic: false,
      heldSince: null,
      heldByType: new Map(),
      heldTest: 0,
      heldEvents: new Map(),
      heldPastLimit: 0,
      heldPastPaid: [],
      heldPretend: [],
      heldCatchUp: null,
      waitFor: null,
      caughtUp: [],
      missed: [],
      keeping: false,
      lastCatchUp: null,
      lastEndAt: null,
      recent: [],
    });
  }
  const listeners = new Set<(state: QueueState) => void>();
  const outcomeListeners = new Set<(outcome: PlayOutcome) => void>();
  /** Outcomes the listeners have not heard of yet. */
  let ended: PlayOutcome[] = [];
  const timeouts: { at: number; label: string }[] = [];
  /** Each real follow once, however many rules and steps play something for it. */
  const followTimes: { at: number; eventId: string }[] = [];
  let live: boolean | null = null;
  let seq = 0;
  let stopped = false;
  let depth = 0;
  let dirty = false;
  let cancelWake: (() => void) | null = null;
  let wakeAt: number | null = null;

  const laneOf = (id: QueueLane): Lane => lanes.get(id) as Lane;

  // ---- Batching: subscribers hear once per outside call, timer or play end ----

  function notify(): void {
    if (listeners.size === 0) return;
    const snapshot = scheduler.state();
    for (const listener of [...listeners]) {
      try {
        listener(snapshot);
      } catch (err) {
        log.warn("a scheduler subscriber failed", { error: errorText(err) });
      }
    }
  }

  function tellEnded(): void {
    const outcomes = ended;
    ended = [];
    for (const outcome of outcomes) {
      for (const listener of [...outcomeListeners]) {
        try {
          listener(outcome);
        } catch (err) {
          log.warn("a scheduler subscriber failed", { error: errorText(err) });
        }
      }
    }
  }

  function tellPlayed(): void {
    if (stopped) return;
    for (const [runId, listeners] of [...runsFollowed]) {
      const has = (entry: Entry): boolean => entry.play.runId === runId;
      if ([...lanes.values()].some((lane) => lane.queue.some(has) || [...lane.running.values()].some((run) => has(run.entry)))) continue;
      runsFollowed.delete(runId);
      const outcomes = QUEUE_LANES.flatMap((lane) => {
        const last = runOutcomes.get(`${lane}:${runId}`);
        return last ? [last.outcome === "skipped" && !last.ran ? "dropped" : last.outcome] : [];
      });
      for (const listener of listeners) listener(outcomes);
    }
  }

  function batch<T>(fn: () => T): T {
    depth++;
    try {
      return fn();
    } finally {
      depth--;
      if (depth === 0) {
        pumpAll();
        tellEnded();
        tellPlayed();
        if (dirty) {
          dirty = false;
          notify();
        }
      }
    }
  }

  const changed = (): void => void (dirty = true);

  // ---- Views ----

  function itemView(entry: Entry): QueueItem {
    const { play } = entry;
    return {
      jobId: entry.jobId,
      ruleId: play.rule.id,
      ruleName: play.rule.name.slice(0, 100),
      ruleKind: play.rule.kind,
      eventId: play.event.id.slice(0, 64),
      eventType: play.event.type,
      label: (entry.bundle ? `${entry.bundle.events.size} follows` : play.label).slice(0, 120),
      test: play.test,
      ...(play.replay ? { replay: true } : {}),
      ...(play.noReplay ? { noReplay: play.noReplay.slice(0, 200) } : {}),
      ...(play.paid ? { paid: play.paid.slice(0, 60) } : {}),
      priority: entry.priority,
    };
  }

  function record(lane: Lane, entry: Entry, outcome: PlayOutcomeKind, reason: string | null, startedAt: number | null): StoredOutcome {
    const t = now();
    const stored: StoredOutcome = {
      view: {
        ...itemView(entry),
        outcome,
        // A play that can't be replayed doesn't say it can.
        reason: reason && entry.play.noReplay ? reason.replace(/ You can replay it[^.]*\./, "") : reason,
        at: t,
        waitedMs: Math.max(0, (startedAt ?? t) - entry.arrivedAt),
        ranMs: startedAt === null ? null : Math.max(0, t - startedAt),
      },
      play: entry.play,
    };
    lane.recent.unshift(stored);
    // After a busy spell the recent list has only what came last, and it is the ones nobody saw that the streamer looks for.
    const neverShown = outcome === "not-shown" || (outcome === "timed-out" && startedAt === null);
    if ((lane.keeping || neverShown) && !entry.play.test) {
      lane.missed.unshift(stored);
      if (lane.missed.length > QUEUE_LIMITS.missed) lane.missed.length = QUEUE_LIMITS.missed;
    }
    if (lane.recent.length > RECENT_OUTCOMES) lane.recent.length = RECENT_OUTCOMES;
    const key = `${lane.limits.id}:${entry.play.runId}`;
    runOutcomes.delete(key);
    runOutcomes.set(key, { outcome, ran: startedAt !== null });
    while (runOutcomes.size > MAX_RUN_OUTCOMES) runOutcomes.delete(runOutcomes.keys().next().value as string);
    if (outcomeListeners.size > 0) {
      const { event, test } = entry.play;
      ended.push({
        lane: lane.limits.id,
        eventId: event.id,
        eventType: event.type,
        test,
        outcome,
        ran: startedAt !== null,
        alert: entry.play.rule.kind === "alert" && !isReading(entry),
        ...(reason === REASONS.offline ? { offline: true as const } : {}),
      });
    }
    changed();
    return stored;
  }

  // ---- Queue ----

  function insert(lane: Lane, entry: Entry): void {
    const at = lane.queue.findIndex((e) => e.priority < entry.priority);
    if (at === -1) lane.queue.push(entry);
    else lane.queue.splice(at, 0, entry);
    changed();
  }

  function unqueue(lane: Lane, entry: Entry): boolean {
    const at = lane.queue.indexOf(entry);
    if (at === -1) return false;
    lane.queue.splice(at, 1);
    if (entry.onAbort) entry.play.signal?.removeEventListener("abort", entry.onAbort);
    changed();
    return true;
  }

  function dropEntry(lane: Lane, entry: Entry, outcome: Exclude<PlayOutcomeKind, "played">, reason: string): void {
    if (!unqueue(lane, entry)) return;
    entry.resolve({ ok: false, outcome, reason });
    record(lane, entry, outcome, reason, null);
    log.debug("play dropped", { lane: lane.limits.id, rule: entry.play.rule.id, test: entry.play.test, reason });
  }

  /** Held by the panic button, or still waiting after its Undo: nothing passes the hold, raids included. */
  const isPanicHold = (lane: Lane): boolean => lane.heldBy === "panic" || lane.heldBy === "after-panic";
  /** The hold keeps this one. A raid passes the streamer's own hold (decision record 36), never the panic button's. */
  const keptBack = (lane: Lane, entry: Entry): boolean => lane.held && (isPanicHold(lane) || !entry.passesHold);

  /** A Read aloud reading (decision record 40): never counted, folded or bundled as an alert of its own. */
  const isReading = (entry: Entry): boolean => entry.play.skipApproval === true || entry.play.follows === true;

  /** Clear leaves it: a viewer paid real money for it (decision record 70). A test or a replay paid nothing. */
  const keptByClear = (entry: Entry): boolean => !entry.play.test && paidWithRealMoney(entry.play.event);

  /** What it plays for: one event, or every follow in its bundle. */
  const eventsOf = (entry: Entry): StreamEvent[] => (entry.bundle ? [...entry.bundle.events.values()] : [entry.play.event]);

  function countHeld(lane: Lane, entry: Entry, pastLimit = false): void {
    if ((entry.passesHold && !isPanicHold(lane)) || isReading(entry)) return;
    if (entry.play.test) lane.heldTest++;
    else {
      if (entry.play.rehearsal === true) lane.heldPretend.push({ events: eventsOf(entry), pastLimit });
      for (const event of eventsOf(entry)) {
        lane.heldByType.set(event.type, (lane.heldByType.get(event.type) ?? 0) + 1);
        if (lane.heldEvents.size < MAX_HELD_EVENTS || lane.heldEvents.has(event.id)) {
          lane.heldEvents.set(event.id, event);
          lane.heldCatchUp = null;
        }
      }
    }
    changed();
  }

  /** Takes what a held play added to the counts and the catch-up off again. */
  function uncount(lane: Lane, events: readonly StreamEvent[]): void {
    for (const event of events) {
      const left = (lane.heldByType.get(event.type) ?? 0) - 1;
      if (left > 0) lane.heldByType.set(event.type, left);
      else lane.heldByType.delete(event.type);
      lane.heldEvents.delete(event.id);
    }
    lane.heldCatchUp = null;
  }

  /** The streamer refused it or took it out while it was held: it is not in "Catch up in one" either (REL-16). */
  function takeOut(lane: Lane, entry: Entry, outcome: "skipped" | "dropped", reason: string): void {
    if (lane.held && !(entry.passesHold && !isPanicHold(lane)) && !isReading(entry)) {
      if (entry.play.test) lane.heldTest = Math.max(0, lane.heldTest - 1);
      else {
        const events = eventsOf(entry);
        uncount(lane, events);
        lane.heldPretend = lane.heldPretend.filter((held) => held.pastLimit || !held.events.some((event) => events.includes(event)));
      }
    }
    dropEntry(lane, entry, outcome, reason);
  }

  /** Refused past the hold limit, and still counted in the catch-up. */
  function countPastLimit(lane: Lane, entry: Entry): void {
    countHeld(lane, entry, !entry.play.test);
    if (entry.play.test) return;
    lane.heldPastLimit++;
    if (keptByClear(entry) && lane.heldPastPaid.length < MAX_HELD_EVENTS) lane.heldPastPaid.push(entry);
  }

  /** A rehearsal ended: what its plays added to the held counts and the catch-up is taken off again. */
  function unholdPretend(lane: Lane): void {
    // A pretend giveaway's wheel is a test as well as the rehearsal's.
    if (lane.held) lane.heldTest = lane.queue.filter((e) => e.play.test && !isReading(e)).length;
    if (lane.heldPretend.length === 0) return;
    for (const held of lane.heldPretend) {
      uncount(lane, held.events);
      if (held.pastLimit) lane.heldPastLimit = Math.max(0, lane.heldPastLimit - 1);
    }
    lane.heldPretend = [];
    lane.heldPastPaid = lane.heldPastPaid.filter((e) => e.play.rehearsal !== true);
    lane.heldCatchUp = null;
    changed();
  }

  /** Whether a held play goes into "Catch up in one": a real follow, sub, resub, gift, cheer or donation. */
  const folds = (lane: Lane, entry: Entry): boolean =>
    !entry.play.test && keptBack(lane, entry) && !isReading(entry) && catchUpKindOf(entry.play.event.type, entry.play.event.payload) !== null;

  /** The catch-up the held events make (worked out once after each change). */
  function heldCatchUpOf(lane: Lane): CatchUpPayload | null {
    if (lane.heldEvents.size === 0) return null;
    lane.heldCatchUp ??= { value: buildCatchUp([...lane.heldEvents.values()]) };
    return lane.heldCatchUp.value;
  }

  function heldCounts(lane: Lane): { total: number; byEventType: Record<string, number>; test: number } {
    const byEventType: Record<string, number> = {};
    let total = 0;
    for (const [type, n] of lane.heldByType) {
      byEventType[type] = n;
      total += n;
    }
    return { total, byEventType, test: lane.heldTest };
  }

  function resetHeld(lane: Lane): void {
    lane.heldByType.clear();
    lane.heldTest = 0;
    lane.heldEvents.clear();
    lane.heldPastLimit = 0;
    lane.heldPastPaid = [];
    lane.heldPretend = [];
    lane.heldCatchUp = null;
    changed();
  }

  function startHold(lane: Lane, by: "you" | "panic"): void {
    const already = lane.held;
    lane.held = true;
    lane.heldBy = by;
    if (!already || by === "panic") lane.heldSince = now();
    // Counted afresh: what a hold keeps depends on whose it is.
    resetHeld(lane);
    for (const entry of lane.queue) countHeld(lane, entry);
    changed();
  }

  function endHold(lane: Lane): void {
    lane.held = false;
    lane.heldBy = null;
    lane.heldBeforePanic = false;
    lane.heldSince = null;
    resetHeld(lane);
  }

  /** The panic button's hold ends with nothing to choose about; the streamer's own from before it goes on. */
  function endPanicHold(lane: Lane): void {
    if (!lane.heldBeforePanic) return endHold(lane);
    lane.heldBy = "you";
    changed();
  }

  /** Every play a hold is keeping: readings and tests too, and those refused past the limit. */
  const heldPlays = (lane: Lane): number => lane.queue.filter((e) => keptBack(lane, e)).length + lane.heldPastLimit;

  function joinCounts(counts: readonly ReturnType<typeof heldCounts>[]): ReturnType<typeof heldCounts> {
    const all = { total: 0, byEventType: {} as Record<string, number>, test: 0 };
    for (const c of counts) {
      all.total += c.total;
      all.test += c.test;
      for (const [type, n] of Object.entries(c.byEventType)) all.byEventType[type] = (all.byEventType[type] ?? 0) + n;
    }
    return all;
  }

  /** Runs a stop or a drop, and keeps what it ended for Replay: the recent list is too short for a flood of spam. */
  function keepForReplay<T>(lane: Lane, stop: () => T): T {
    lane.keeping = true;
    try {
      return stop();
    } finally {
      lane.keeping = false;
    }
  }

  function stopWaitingForCatchUp(lane: Lane): void {
    if (!lane.waitFor) return;
    lane.waitFor.cancel();
    lane.waitFor = null;
    changed();
  }

  // ---- Bundling (S-18 "Bundle a burst of follows") ----

  function bundleFollows(lane: Lane, entry: Entry): void {
    // Held follows stay one by one: each is counted in a catch-up and can be replayed on its own.
    if (!current.bundleFollows || lane.held || lane.limits.id !== "alerts" || entry.play.test || isReading(entry) || entry.play.event.type !== FOLLOW_EVENT)
      return;
    const t = steady();
    const eventId = entry.play.event.id;
    while (followTimes[0] && followTimes[0].at <= t - FOLLOW_BURST.windowMs) followTimes.shift();
    if (!followTimes.some((f) => f.eventId === eventId)) followTimes.push({ at: t, eventId });
    if (followTimes.length < FOLLOW_BURST.count) return;
    const follows = lane.queue
      .filter((e) => e.play.event.type === FOLLOW_EVENT && !e.play.test && !isReading(e) && e.approval !== "pending" && !e.kept)
      .sort((a, b) => a.seq - b.seq);
    // Each rule's follows become one play of that rule: another rule shows something else. A rehearsal's are never
    // joined with real ones, so the rehearsal's end can leave its own out (endRehearsal).
    const byRule = new Map<string, Entry[]>();
    for (const e of follows) {
      const key = `${e.play.rehearsal === true ? "r" : "-"}:${e.play.rule.id}`;
      byRule.set(key, [...(byRule.get(key) ?? []), e]);
    }
    for (const own of byRule.values()) bundleInto(lane, own);
  }

  /** One rule's waiting follows, oldest first, into the first. What else it plays for that same follow stays. */
  function bundleInto(lane: Lane, follows: readonly Entry[]): void {
    const leader = follows[0];
    const others = follows.filter((e) => e.play.event.id !== leader?.play.event.id);
    if (!leader || others.length === 0) return;
    const namesOf = (e: Entry): string[] => e.bundle?.names ?? [eventVariables(e.play.event).user ?? ""].filter(Boolean);
    const bundle = (leader.bundle ??= { events: new Map([[leader.play.event.id, leader.play.event]]), names: namesOf(leader) });
    for (const other of others) {
      const events = eventsOf(other);
      if (events.some((e) => !bundle.events.has(e.id))) bundle.names.push(...namesOf(other).slice(0, Math.max(0, MAX_BUNDLE_NAMES - bundle.names.length)));
      for (const e of events) bundle.events.set(e.id, e);
      dropEntry(lane, other, "bundled", REASONS.bundled);
    }
    changed();
  }

  // ---- Playing ----

  /** Alerts and full-screen effects share the screen only when S-18 says so; otherwise one waits for the other. */
  function screenFree(lane: Lane): boolean {
    if (current.shareScreen || !SCREEN_LANES.includes(lane.limits.id)) return true;
    const other = laneOf(lane.limits.id === "alerts" ? "effects" : "alerts");
    // An instant replay lets alerts play in front of it (O-14); nothing lets an effect over an alert.
    for (const run of other.running.values()) if (lane.limits.id === "effects" || run.entry.play.alertsInFront !== true) return false;
    // An alert that could start now goes before an effect.
    if (lane.limits.id === "effects" && !other.paused && !other.held && other.queue.some((e) => startable(other, e))) return false;
    return true;
  }

  function startable(lane: Lane, entry: Entry): boolean {
    return (
      entry.approval !== "pending" &&
      !entry.kept &&
      (entry.play.follows === true || !(lane.limits.id === "alerts" && lane.lastEndAt !== null && steady() < lane.lastEndAt + lane.limits.gapMs))
    );
  }

  function startEntry(lane: Lane, entry: Entry): void {
    unqueue(lane, entry);
    if (lane.waitFor?.eventId === entry.play.event.id) stopWaitingForCatchUp(lane);
    const controller = new AbortController();
    const run: Run = { entry, controller, startedAt: now(), cancelWatchdog: () => undefined, finished: false };
    lane.running.set(entry.jobId, run);
    changed();
    const limit = Math.max(lane.limits.maxRunMs, entry.play.maxRunMs ?? 0);
    run.cancelWatchdog = schedule(
      () =>
        batch(() => {
          if (run.finished) return;
          log.warn("a play ran too long and was stopped", { lane: lane.limits.id, rule: entry.play.rule.id, limitMs: limit });
          timeouts.push({ at: steady(), label: lane.limits.label });
          while (timeouts.length > 50) timeouts.shift();
          stopRun(lane, run, "timed-out", REASONS.watchdog(limit));
        }),
      limit,
    );
    const onRunAbort = (): void => batch(() => stopRun(lane, run, "skipped", REASONS.cancelled));
    entry.play.signal?.addEventListener("abort", onRunAbort, { once: true });
    controller.signal.addEventListener("abort", () => entry.play.signal?.removeEventListener("abort", onRunAbort), { once: true });
    entry.resolve({
      ok: true,
      grant: {
        jobId: entry.jobId,
        lane: lane.limits.id,
        short: entry.short,
        duck: lane.limits.id !== "alerts" || duckForAlerts(),
        together: lane.limits.concurrency > 1,
        bundle: entry.bundle ? { count: entry.bundle.events.size, names: [...entry.bundle.names] } : null,
        signal: controller.signal,
        release: (notShown) => {
          entry.play.signal?.removeEventListener("abort", onRunAbort);
          batch(() => finish(lane, run, notShown === undefined ? "played" : "not-shown", notShown ?? null));
        },
      },
    });
  }

  /** Ends a play once, however it ends: frees the place and records the outcome. */
  function finish(lane: Lane, run: Run, outcome: PlayOutcomeKind, reason: string | null): void {
    if (run.finished) return;
    run.finished = true;
    run.cancelWatchdog();
    lane.running.delete(run.entry.jobId);
    // Nothing was on screen, so the next one needs no gap after it.
    if (!run.entry.play.test && outcome !== "not-shown") lane.lastEndAt = steady();
    record(lane, run.entry, outcome, reason, run.startedAt);
  }

  function stopRun(lane: Lane, run: Run, outcome: PlayOutcomeKind, reason: string): void {
    run.controller.abort();
    finish(lane, run, outcome, reason);
  }

  /** Whether the lane's longest wait counts for this one now. Asking for approval always runs out, held before or not. */
  const waitLimited = (entry: Entry): boolean => !entry.kept && (!entry.noLimit || entry.approval === "pending");

  /** Deals with what has waited too long, then starts what may start. `t` is steady time. */
  function pump(lane: Lane, t: number): void {
    if (stopped) return;
    const l = lane.limits;
    if (!lane.held) {
      for (const entry of [...lane.queue]) {
        if (!waitLimited(entry) || l.maxWaitMs === null || t - entry.readyAt < l.maxWaitMs) continue;
        if (entry.approval === "pending") dropEntry(lane, entry, "timed-out", REASONS.approvalTimeout(l.maxWaitMs));
        else if (l.whenWaitedTooLong === "skip") dropEntry(lane, entry, "timed-out", REASONS.waited(l, l.maxWaitMs));
        else if (l.whenWaitedTooLong === "short" && !entry.short) {
          entry.short = true;
          changed();
        }
      }
    }
    // While held only a raid may start (none while the panic button holds); just after "Catch up in one", only the catch-up.
    const mayStart = (e: Entry): boolean => startable(lane, e) && !keptBack(lane, e) && (!lane.waitFor || e.play.event.id === lane.waitFor.eventId);
    while (!lane.paused && !stopped && lane.running.size < l.concurrency && screenFree(lane)) {
      const next = lane.queue.find(mayStart);
      if (!next) break;
      startEntry(lane, next);
    }
  }

  function pumpAll(): void {
    const t = steady();
    for (const id of QUEUE_LANES) pump(laneOf(id), t);
    setWake(t);
  }

  /** One timer for the next thing due in any lane: a wait running out or a gap ending. */
  function setWake(t: number): void {
    let at = Infinity;
    if (!stopped) {
      for (const lane of lanes.values()) {
        if (lane.held) continue;
        const l = lane.limits;
        for (const entry of lane.queue) {
          if (!waitLimited(entry) || l.maxWaitMs === null) continue;
          const due = entry.approval === "pending" || l.whenWaitedTooLong === "skip" || (l.whenWaitedTooLong === "short" && !entry.short);
          if (due) at = Math.min(at, entry.readyAt + l.maxWaitMs);
        }
        if (l.id === "alerts" && lane.lastEndAt !== null && lane.queue.length > 0 && !lane.paused) {
          const gapEnd = lane.lastEndAt + l.gapMs;
          if (gapEnd > t) at = Math.min(at, gapEnd);
        }
      }
    }
    if (at === wakeAt) return;
    cancelWake?.();
    cancelWake = null;
    wakeAt = null;
    if (at === Infinity) return;
    wakeAt = at;
    cancelWake = schedule(
      () =>
        batch(() => {
          cancelWake = null;
          wakeAt = null;
          changed();
        }),
      Math.max(1, at - t),
    );
  }

  // ---- Lookups ----

  const targets = (id: QueueLane | undefined): Lane[] => (id === undefined ? [...lanes.values()] : [laneOf(id)]);

  /** The same, with the other lanes the panic button holds when it is about the alerts: they are let go and cleared together. */
  const withPanicLanes = (id: QueueLane | undefined): Lane[] => (id === "alerts" && isPanicHold(laneOf(id)) ? PANIC_LANES.map(laneOf) : targets(id));

  function findQueued(jobId: string): { lane: Lane; entry: Entry } | null {
    for (const lane of lanes.values()) {
      const entry = lane.queue.find((e) => e.jobId === jobId);
      if (entry) return { lane, entry };
    }
    return null;
  }

  function dropAllQueued(
    lane: Lane,
    reason: string,
    outcome: Exclude<PlayOutcomeKind, "played"> = "dropped",
    which: (e: Entry) => boolean = () => true,
  ): number {
    const entries = lane.queue.filter(which);
    for (const entry of entries) dropEntry(lane, entry, outcome, reason);
    return entries.length;
  }

  // ---- The public surface ----

  /** The rule and event of a play that is playing, waiting or still listed. */
  function sourceOf(jobId: string): { lane: QueueLane; play: PlayRequest } | null {
    for (const [id, lane] of lanes) {
      const entry = lane.running.get(jobId)?.entry ?? lane.queue.find((e) => e.jobId === jobId);
      if (entry) return { lane: id, play: entry.play };
      const recent = [...lane.recent, ...lane.caughtUp, ...lane.missed].find((o) => o.view.jobId === jobId);
      if (recent) return { lane: id, play: recent.play };
    }
    return null;
  }

  const scheduler: Scheduler = {
    runOutcome: (runId, lane) => runOutcomes.get(`${lane}:${runId}`)?.outcome ?? null,
    runPlayed: (runId) => new Promise((resolve) => batch(() => runsFollowed.set(runId, [...(runsFollowed.get(runId) ?? []), resolve]))),
    request(play) {
      return new Promise<PlayAnswer>((resolve) =>
        batch(() => {
          if (stopped) {
            resolve({ ok: false, outcome: "dropped", reason: REASONS.stopped });
            return;
          }
          if (play.signal?.aborted) {
            resolve({ ok: false, outcome: "skipped", reason: REASONS.cancelled });
            return;
          }
          const lane = laneOf(play.lane);
          const entry: Entry = {
            jobId: newId(),
            play,
            priority: play.follows ? FOLLOWS_PRIORITY : play.event.type === ENGINE_EVENTS.manualFired ? MANUAL_PRIORITY : 0,
            seq: ++seq,
            arrivedAt: now(),
            readyAt: steady(),
            noLimit: false,
            approval: lane.limits.approval && !play.test && !play.skipApproval && !play.follows ? "pending" : "none",
            short: false,
            kept: false,
            bundle: null,
            passesHold: play.event.type === RAID_EVENT,
            resolve,
            onAbort: null,
          };
          // The catch-up goes before the rest of what was held.
          if (lane.waitFor?.eventId === play.event.id) entry.priority = MANUAL_PRIORITY + 1;
          const holding = keptBack(lane, entry);
          const cap = holding ? HOLD_LIMIT : lane.limits.maxQueued;
          // While held, held plays and raids are counted apart. What was held before takes nobody's place.
          const ahead = lane.queue.filter((e) => (lane.held ? keptBack(lane, e) === holding : !e.noLimit)).length;
          const mustWait = lane.held || lane.paused || lane.queue.length > 0 || lane.running.size >= lane.limits.concurrency || entry.approval === "pending";
          if (mustWait && ahead >= cap) {
            if (holding) {
              countPastLimit(lane, entry);
            }
            const reason = holding ? REASONS.holdFull(folds(lane, entry)) : REASONS.full(lane.limits);
            resolve({ ok: false, outcome: "dropped", reason });
            keepForReplay(lane, () => record(lane, entry, "dropped", reason, null));
            return;
          }
          entry.onAbort = () => batch(() => dropEntry(lane, entry, "skipped", REASONS.cancelled));
          play.signal?.addEventListener("abort", entry.onAbort, { once: true });
          insert(lane, entry);
          if (lane.held) countHeld(lane, entry);
          bundleFollows(lane, entry);
        }),
      );
    },

    pause(id, owner = "you") {
      batch(() => {
        for (const lane of targets(id)) {
          lane.pausedBy.add(owner);
          if (lane.paused) continue;
          lane.paused = true;
          changed();
        }
      });
      log.info("paused", { lane: id ?? "all" });
    },

    resume(id, owner) {
      batch(() => {
        for (const lane of targets(id)) {
          if (owner === undefined) lane.pausedBy.clear();
          else lane.pausedBy.delete(owner);
          if (!lane.paused || lane.pausedBy.size > 0) continue;
          lane.paused = false;
          changed();
        }
      });
      log.info("resumed", { lane: id ?? "all" });
    },

    skip(id, jobId) {
      const lane = laneOf(id);
      return batch(() => {
        if (jobId !== undefined) {
          const run = lane.running.get(jobId);
          if (run) {
            stopRun(lane, run, "skipped", REASONS.skipped);
            return 1;
          }
          const entry = lane.queue.find((e) => e.jobId === jobId);
          if (!entry) return 0;
          takeOut(lane, entry, "skipped", REASONS.skipped);
          return 1;
        }
        const runs = [...lane.running.values()];
        for (const run of runs) stopRun(lane, run, "skipped", REASONS.skipped);
        return runs.length;
      });
    },

    clear(id) {
      const result = batch(() => {
        const result: ClearResult = { cleared: 0, kept: 0, runs: [] };
        const dropped = new Map<string, string>();
        const cleared = withPanicLanes(id);
        for (const lane of cleared) {
          for (const e of lane.queue) if (!keptByClear(e)) dropped.set(e.play.runId, e.play.rule.id);
          result.cleared += dropAllQueued(lane, REASONS.cleared, "dropped", (e) => !keptByClear(e));
          result.kept += lane.queue.length;
          if (!lane.held) continue;
          // Counted afresh with what is left.
          const past = lane.heldPastPaid;
          resetHeld(lane);
          for (const entry of lane.queue) countHeld(lane, entry);
          for (const entry of past) countPastLimit(lane, entry);
        }
        // The lanes share one choice after panic: with nothing left in any of them, there is nothing to choose about.
        const choosing = cleared.filter((lane) => lane.heldBy === "after-panic");
        if (choosing.every((lane) => heldPlays(lane) === 0)) for (const lane of choosing) endHold(lane);
        for (const lane of lanes.values()) {
          for (const run of lane.running.values()) dropped.delete(run.entry.play.runId);
          for (const entry of lane.queue) dropped.delete(entry.play.runId);
        }
        result.runs = [...dropped].map(([runId, ruleId]) => ({ runId, ruleId }));
        return result;
      });
      log.info("queue cleared", { lane: id ?? "all", dropped: result.cleared, kept: result.kept });
      return result;
    },

    hold(id) {
      batch(() => {
        for (const lane of targets(id)) {
          // Asked for while the panic button holds: it goes on being held after Undo.
          if (lane.heldBy === "panic") lane.heldBeforePanic = true;
          if (lane.held) continue;
          startHold(lane, "you");
        }
      });
      log.info("holding", { lane: id ?? "all" });
    },

    release(id, options = {}) {
      const mode = options.mode ?? "play";
      const summary: HeldSummary = { lanes: [], total: 0, byEventType: {}, test: 0, jobs: [], catchUp: null, caughtUp: 0 };
      batch(() => {
        const t = now();
        // Not before the panic button's Undo. After it, the alerts' choice lets go of everything it held.
        for (const lane of withPanicLanes(id)) if (lane.heldBy === "panic") lane.heldBeforePanic = false;
        const released = withPanicLanes(id).filter((lane) => lane.held && lane.heldBy !== "panic");
        // Every real held event once, across the lanes released, those past the hold limit too.
        const events = new Map<string, StreamEvent>();
        for (const lane of released) for (const [eventId, event] of lane.heldEvents) events.set(eventId, event);
        const catchUp = mode === "summary" ? buildCatchUp([...events.values()]) : null;
        summary.catchUp = catchUp;
        for (const lane of released) {
          const counts = heldCounts(lane);
          summary.lanes.push(lane.limits.id);
          summary.total += counts.total;
          summary.test += counts.test;
          for (const [type, n] of Object.entries(counts.byEventType)) summary.byEventType[type] = (summary.byEventType[type] ?? 0) + n;
          const held = [...lane.queue].filter((e) => keptBack(lane, e)).sort((a, b) => a.seq - b.seq);
          for (const e of held) summary.jobs.push({ lane: lane.limits.id, jobId: e.jobId, rule: e.play.rule, event: e.play.event, test: e.play.test });
          // Worked out while the hold is still on: what it kept back depends on whose hold it is.
          const caught = catchUp ? held.filter((e) => folds(lane, e)) : [];
          endHold(lane);
          if (caught.length > 0) {
            // Each is marked "In the catch-up" and kept for replay; the catch-up plays first.
            lane.caughtUp = [];
            for (const entry of caught) {
              if (!unqueue(lane, entry)) continue;
              entry.resolve({ ok: false, outcome: "caught-up", reason: REASONS.summary });
              lane.caughtUp.push(record(lane, entry, "caught-up", REASONS.summary, null));
            }
            summary.caughtUp += caught.reduce((n, entry) => n + eventsOf(entry).length, 0);
            lane.lastCatchUp = {
              eventId: options.catchUpEventId ?? "",
              at: t,
              events: catchUp?.events ?? 0,
              summary: catchUpSummary(catchUp?.kinds ?? [], "window").slice(0, 300),
            };
            if (options.catchUpEventId !== undefined) {
              stopWaitingForCatchUp(lane);
              const waited = lane;
              waited.waitFor = {
                eventId: options.catchUpEventId,
                cancel: schedule(() => batch(() => stopWaitingForCatchUp(waited)), CATCH_UP_FIRST_MS),
              };
            }
          }
          // Nothing held is lost for having waited, nor for being one of many.
          for (const e of lane.queue) {
            e.readyAt = steady();
            if (held.includes(e)) e.noLimit = true;
          }
        }
      });
      log.info("released", { lane: id ?? "all", mode, held: summary.total, caughtUp: summary.caughtUp });
      return summary;
    },

    panicStop() {
      const result = batch(() => {
        let cancelled = 0;
        let dropped = 0;
        for (const lane of lanes.values()) {
          dropped += keepForReplay(lane, () => dropAllQueued(lane, REASONS.panic, "skipped"));
          resetHeld(lane);
          stopWaitingForCatchUp(lane);
          keepForReplay(lane, () => {
            for (const run of [...lane.running.values()]) {
              stopRun(lane, run, "skipped", REASONS.panic);
              cancelled++;
            }
            return cancelled;
          });
        }
        return { cancelled, dropped };
      });
      log.warn("panic stop", result);
      return result;
    },

    endRehearsal() {
      const left = batch(() => {
        let n = 0;
        for (const lane of lanes.values()) {
          const dropped = dropAllQueued(lane, REASONS.rehearsalEnded, "dropped", (e) => e.play.rehearsal === true);
          // Chat lines are left out too, but only what plays on stream is counted.
          if (lane.limits.id !== "chat") n += dropped;
          unholdPretend(lane);
        }
        // Panic was tried and undone in the rehearsal: with nothing real held, nobody has anything to choose about. The
        // lanes share one choice, so something real in any of them keeps them all.
        const choosing = PANIC_LANES.map(laneOf).filter((lane) => lane.heldBy === "after-panic");
        if (choosing.every((lane) => heldPlays(lane) === 0 && heldCounts(lane).total === 0 && lane.heldTest === 0)) {
          for (const lane of choosing) endPanicHold(lane);
        }
        return n;
      });
      if (left > 0) log.info("plays left from a rehearsal were dropped", { left });
      return left;
    },

    panicHold() {
      batch(() => {
        for (const id of PANIC_LANES) {
          const lane = laneOf(id);
          if (lane.heldBy === "panic") continue;
          lane.heldBeforePanic = lane.heldBy === "you";
          stopWaitingForCatchUp(lane);
          startHold(lane, "panic");
        }
      });
      log.warn("held by the panic button");
    },

    panicLetGo({ drop }) {
      const result = batch(() => {
        const mine = PANIC_LANES.map(laneOf).filter((lane) => lane.heldBy === "panic");
        const held = mine.reduce((n, lane) => n + heldPlays(lane), 0);
        if (drop) for (const lane of mine) keepForReplay(lane, () => dropAllQueued(lane, REASONS.panicDropped, "skipped"));
        const choose = !drop && held > 0;
        for (const lane of mine) {
          if (drop) resetHeld(lane);
          if (choose) {
            lane.heldBy = "after-panic";
            changed();
          } else endPanicHold(lane);
        }
        return { held, stillHeld: !choose && laneOf("alerts").held };
      });
      log.warn("let go by the panic button", { ...result, drop });
      return result;
    },

    panicHeld() {
      const mine = PANIC_LANES.map(laneOf).filter(isPanicHold);
      return mine.length === 0 ? null : mine.reduce((n, lane) => n + heldPlays(lane), 0);
    },

    approve(jobId) {
      const found = findQueued(jobId);
      if (!found || found.entry.approval !== "pending") return false;
      batch(() => {
        found.entry.approval = "approved";
        found.entry.readyAt = steady();
        changed();
      });
      return true;
    },

    reject(jobId) {
      const found = findQueued(jobId);
      if (!found || found.entry.approval !== "pending") return false;
      batch(() => takeOut(found.lane, found.entry, "dropped", REASONS.rejected));
      return true;
    },

    sourceOf(jobId) {
      const source = sourceOf(jobId);
      return source && { lane: source.lane, ruleId: source.play.rule.id };
    },

    replay(jobId, options = {}) {
      if (!deps.rerun) return { ok: false, reason: "Replaying is not available in this copy of ShowSteward." };
      const source = sourceOf(jobId);
      if (!source) return { ok: false, reason: "That play is no longer in the recent list, so it cannot be replayed." };
      const { play } = source;
      if (play.noReplay) return { ok: false, reason: play.noReplay };
      const real = options.test === false;
      let how: AgainHow = { test: !real, ...(real ? {} : { replay: true }) };
      // What a rehearsal's pretend audience did is never shown again as if it were real: while one runs it is part of
      // it, and afterwards it is a test, which says so on stream (lesson 138).
      if (play.rehearsal) how = deps.rehearsing?.() ? { ...how, rehearsal: true } : { test: true };
      const outcome = play.again ? play.again(how) : deps.rerun(play.rule.id, play.event, { ...how, now: true });
      return outcome.fired ? { ok: true, runId: outcome.runId } : { ok: false, reason: outcome.reason };
    },

    configure(input) {
      const next = parseQueueSettings(input); // throws before anything changes
      batch(() => {
        current = next;
        limits = laneLimits(next);
        for (const id of QUEUE_LANES) laneOf(id).limits = limits[id];
        changed();
      });
      log.info("queue settings applied");
    },

    settings: () => current,

    setLive(value) {
      const was = live;
      live = value;
      if (value === was) return;
      batch(() => {
        changed();
        if (value === false) {
          const onStream = (e: Entry): boolean => !e.play.test;
          for (const id of ["alerts", "effects", "sounds"] as const) {
            const lane = laneOf(id);
            // What is held stays held: nothing held is lost.
            if (current.whenOffline === "clear") dropAllQueued(lane, REASONS.offline, "dropped", (e) => onStream(e) && !lane.held);
            else
              for (const e of lane.queue) {
                if (onStream(e)) e.kept = true;
              }
          }
        } else if (value === true) {
          for (const lane of lanes.values())
            for (const e of lane.queue) {
              if (!e.kept) continue;
              e.kept = false;
              e.readyAt = steady();
              e.noLimit = true;
            }
        }
      });
    },

    state() {
      const t = now();
      return {
        at: t,
        stopped,
        live,
        ...(deps.startsWaiting ? { startsWaiting: deps.startsWaiting() } : {}),
        lanes: QUEUE_LANES.map((id) => {
          const lane = laneOf(id);
          // After a panic the alerts speak for the effects and sounds it held too: one choice lets them all play.
          const heldLanes = id === "alerts" && isPanicHold(lane) ? PANIC_LANES.map(laneOf) : [lane];
          return {
            id,
            label: lane.limits.label,
            mode: id === "chat" ? null : current.modes[id],
            paused: lane.paused,
            held: lane.held,
            heldCounts: joinCounts(heldLanes.map(heldCounts)),
            heldBy: lane.heldBy,
            heldSince: lane.heldSince,
            heldCatchUp: lane.held ? heldCatchUpOf(lane) : null,
            // Held sounds are dropped by a catch-up (decision 66), so they don't play on their own after it.
            heldApart: heldLanes.reduce(
              (n, l) => n + l.queue.filter((e) => keptBack(l, e) && !folds(l, e) && e.play.event.type !== SOUNDS_PLAY_EVENT).length,
              0,
            ),
            heldPastLimit: lane.heldPastLimit,
            lastCatchUp: lane.lastCatchUp,
            running: [...lane.running.values()].map((r) => ({ ...itemView(r.entry), startedAt: r.startedAt, runningMs: Math.max(0, t - r.startedAt) })),
            queued: lane.queue.map((e, i) => ({
              ...itemView(e),
              position: i + 1,
              ageMs: Math.max(0, t - e.arrivedAt),
              awaitingApproval: e.approval === "pending",
              keptForNextStream: e.kept,
            })),
            recent: [...lane.recent, ...lane.missed.filter((o) => !lane.recent.includes(o)).slice(0, QUEUE_LIMITS.missed)].map((o) => ({
              ...o.view,
            })),
          };
        }),
      };
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    onOutcome(listener) {
      outcomeListeners.add(listener);
      return () => void outcomeListeners.delete(listener);
    },

    holding: (id) => targets(id).some((l) => l.held),

    health() {
      if (stopped) return { state: "degraded", reason: "The scheduler is stopped, so alerts and effects will not play." };
      const t = steady();
      const recent = timeouts.filter((x) => x.at >= t - TIMEOUT_WINDOW_MS);
      const latest = recent[recent.length - 1];
      if (latest) {
        const what = recent.length === 1 ? "Something played" : `${recent.length} plays ran`;
        return { state: "degraded", reason: `${what} too long in the last five minutes and ShowSteward stopped it. The latest was in ${latest.label}.` };
      }
      const all = [...lanes.values()];
      const held = all.filter((l) => l.held).map((l) => l.limits.label);
      if (held.length > 0) {
        const verb = held.length === 1 ? "is" : "are";
        return { state: "degraded", reason: `${joinLabels(held)} ${verb} on hold. Nothing there plays until you release it.` };
      }
      const paused = all.filter((l) => l.paused).map((l) => l.limits.label);
      if (paused.length > 0) return { state: "degraded", reason: `${joinLabels(paused)} ${paused.length === 1 ? "is" : "are"} paused.` };
      return { state: "ok" };
    },

    stop() {
      if (stopped) return;
      batch(() => {
        for (const lane of lanes.values()) {
          dropAllQueued(lane, REASONS.stopped);
          stopWaitingForCatchUp(lane);
          for (const run of [...lane.running.values()]) stopRun(lane, run, "skipped", REASONS.stopped);
        }
        stopped = true;
        cancelWake?.();
        cancelWake = null;
        wakeAt = null;
        changed();
      });
      log.info("scheduler stopped");
    },
  };
  return scheduler;
}
