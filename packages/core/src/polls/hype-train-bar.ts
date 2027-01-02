/**
 * The hype train bar (decision record 40; O-19, S-O18), Core side: the train running now, from
 * Twitch's channel.hype_train.* events (version 2) as the twitch-events module publishes them.
 *
 * - Just before the overlay state is published, `withHypeTrain` puts the train into each Hype
 *   train bar widget's `train` prop (level, progress to the next level, Twitch's end time, the top
 *   cheerer and gifter, who it is shared with, its kind, and when the last level was reached), so a
 *   page that loads or reconnects shows it at once. No train: no prop, and the bar takes no room.
 * - Level-ups play no alert of their own (decision record 40); the bar shows them.
 * - When the train ends the bar goes, and the end alert (the Hype Train row in Alerts) plays.
 * - Test runs are left out; "Test in OBS" (S-O18) runs a 30-second sample train with a level-up.
 * - Held in memory only. A train Twitch never ends is dropped a minute after its end time, which is
 *   also why it is not read again after the connection was away: a missed end clears itself.
 * - An end is final: a begin or progress that arrives after it does not bring the train back.
 */
import {
  HYPE_TRAIN_WIDGET,
  hypeTrainBeginPayloadSchema,
  hypeTrainProgressPayloadSchema,
  withLive,
  type HypeTrainOnStream,
  type PlayerState,
  type StreamEvent,
} from "@showsteward/protocol";
import type { DeliveryMeta, EventBus } from "../engine/index.js";
import { scheduleAt, type Clock, type Logger, type Schedule } from "../ports/index.js";

export const HYPE_TRAIN_EVENTS = ["twitch.hype_train.begin", "twitch.hype_train.progress", "twitch.hype_train.level_up", "twitch.hype_train.end"];

/** "Test in OBS": the sample train's length, and when in it the level-up comes. */
export const HYPE_TEST_MS = 30_000;
const HYPE_TEST_LEVEL_UP_MS = 12_000;
/** A train whose end never came is dropped this long after its end time. */
const STALE_MS = 60_000;
/** Ended trains remembered, so a late event cannot bring one back. */
const MAX_ENDED = 20;

export interface HypeTrainBarDeps {
  bus: Pick<EventBus, "subscribe">;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface HypeTrainBar {
  start(): () => void;
  /** Another channel signed in: its overlay shows no train of the last one's. */
  clear(): void;
  /** The train on stream now (a real one, else a running test), or null. */
  current(): HypeTrainOnStream | null;
  /** Called after every change. */
  subscribe(listener: () => void): () => void;
  withHypeTrain(state: PlayerState): PlayerState;
  /** S-O18 "Test in OBS". */
  test(): { ok: true; done: string };
}

/** The sample train at `elapsed` ms into the test: level 3 at 62%, then level 4 from 12 seconds. */
export function sampleTrain(startedAt: number, elapsed: number): HypeTrainOnStream {
  const up = elapsed >= HYPE_TEST_LEVEL_UP_MS;
  return {
    id: "test-train",
    level: up ? 4 : 3,
    progress: up ? 120 : 1240,
    goal: up ? 2000 : 2000,
    endsAt: up ? startedAt + HYPE_TEST_LEVEL_UP_MS + 298_000 : startedAt + 222_000,
    topBits: "tin_can_tom",
    topSubs: "alexplays",
    sharedWith: [],
    kind: "regular",
    levelUpAt: up ? startedAt + HYPE_TEST_LEVEL_UP_MS : null,
    test: true,
  };
}

export function createHypeTrainBar(deps: HypeTrainBarDeps): HypeTrainBar {
  const log = deps.logger.child("hype-train-bar");
  const listeners = new Set<() => void>();
  const now = (): number => deps.clock.now().getTime();
  let train: HypeTrainOnStream | null = null;
  let testStartedAt: number | null = null;
  const ended = new Set<string>();
  const timers: (() => void)[] = [];
  /** One "drop it if Twitch never says it ended" timer, moved on by each progress. */
  let staleTimer: (() => void) | null = null;

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        log.error("a hype train listener failed", { error: err });
      }
    }
  };

  /** Calls notify again when `at` comes, so the overlay shows the sample's new level, or drops it. */
  const wakeAt = (at: number): void => {
    timers.push(scheduleAt(deps.schedule, now, at, notify));
  };

  function onEvent(event: StreamEvent, meta: DeliveryMeta): void {
    if (meta.test) return;
    const t = now();
    if (event.type === "twitch.hype_train.end") {
      const id = (event.payload as { trainId?: unknown } | null)?.trainId;
      if (typeof id === "string") {
        ended.add(id);
        if (ended.size > MAX_ENDED) ended.delete(ended.keys().next().value!);
      }
      if (train && train.id === id) {
        train = null;
        notify();
      }
      return;
    }
    const parsed =
      event.type === "twitch.hype_train.begin" ? hypeTrainBeginPayloadSchema.safeParse(event.payload) : hypeTrainProgressPayloadSchema.safeParse(event.payload);
    if (!parsed.success) return;
    const p = parsed.data;
    if (ended.has(p.trainId)) return;
    const same = train?.id === p.trainId ? train : null;
    // Twitch does not promise the order: an older progress after a newer one is not a step back.
    if (same && p.level < same.level) return;
    const levelUp = (same !== null && p.level > same.level) || event.type === "twitch.hype_train.level_up";
    train = {
      id: p.trainId,
      level: p.level,
      progress: p.progress,
      goal: p.goal,
      endsAt: p.endsAt ?? same?.endsAt ?? null,
      topBits: p.topBits ?? same?.topBits ?? null,
      topSubs: p.topSubs ?? same?.topSubs ?? null,
      sharedWith: p.sharedWith ?? same?.sharedWith ?? [],
      kind: p.trainType,
      levelUpAt: levelUp ? t : (same?.levelUpAt ?? null),
    };
    staleTimer?.();
    staleTimer = null;
    if (train.endsAt !== null) {
      const id = train.id;
      staleTimer = scheduleAt(deps.schedule, now, train.endsAt + STALE_MS, () => {
        staleTimer = null;
        if (train?.id !== id) return;
        train = null;
        log.info("a hype train was dropped: Twitch never said it ended");
        notify();
      });
    }
    notify();
  }

  function current(): HypeTrainOnStream | null {
    if (train) return train;
    if (testStartedAt === null) return null;
    const elapsed = now() - testStartedAt;
    if (elapsed >= HYPE_TEST_MS || elapsed < 0) return null;
    return sampleTrain(testStartedAt, elapsed);
  }

  return {
    start() {
      const stop = deps.bus.subscribe(onEvent, { types: HYPE_TRAIN_EVENTS });
      return () => {
        stop();
        staleTimer?.();
        staleTimer = null;
        for (const cancel of timers.splice(0)) cancel();
      };
    },
    clear() {
      staleTimer?.();
      staleTimer = null;
      if (!train) return;
      train = null;
      notify();
    },
    current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    withHypeTrain(state) {
      const shown = current();
      return withLive(state, HYPE_TRAIN_WIDGET, () => (shown ? { train: shown } : null));
    },
    test() {
      // Nothing is started: a sample must not turn up on stream as the real one ends.
      if (train) return { ok: true, done: "A real hype train is running, so it shows instead of the sample." };
      testStartedAt = now();
      wakeAt(testStartedAt + HYPE_TEST_LEVEL_UP_MS);
      wakeAt(testStartedAt + HYPE_TEST_MS);
      notify();
      return { ok: true, done: `A sample hype train is running on your overlay for ${HYPE_TEST_MS / 1000} seconds` };
    },
  };
}
