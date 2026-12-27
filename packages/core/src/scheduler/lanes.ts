/**
 * The four lanes of S-18 and their limits, and the `scheduler` settings area that holds the
 * streamer's choices. The settings schema is protocol's `queueSettingsSchema`.
 *
 * - Alerts: one at a time (or together), a gap between alerts, a longest wait, approval.
 * - Full-screen effects: one at a time, at most three waiting (V1; architecture section 4).
 * - Sounds: together, up to "Sounds playing together".
 * - Chat messages: always in order, one at a time; the chat module paces them so Twitch drops none.
 */
import {
  defaultQueueSettings,
  parseQueueSettings,
  QUEUE_LANE_LABELS,
  QUEUE_LANES,
  QUEUE_LIMITS,
  type QueueLane,
  type QueueSettings,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export { QUEUE_LANES, type QueueLane, type QueueSettings };

export const SCHEDULER_SCHEMA_VERSION = 3;
/** The priority of a play from manual.fired (a dashboard, deck or hotkey button): ahead of viewer events. */
export const MANUAL_PRIORITY = 50;
/** Most plays kept while a lane is held. Past this they are still counted for the catch-up but do not play on their own. */
export const HOLD_LIMIT = 500;

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** What one lane does, worked out from the settings. */
export interface LaneLimits {
  id: QueueLane;
  label: string;
  /** How many play at once. */
  concurrency: number;
  /** How many may wait. Past this a new play is refused (the order is never changed). */
  maxQueued: number;
  /** How long a play may wait; null waits for ever (still bounded by maxQueued). */
  maxWaitMs: number | null;
  /** What happens to one that waited too long. */
  whenWaitedTooLong: QueueSettings["whenWaitedTooLong"];
  /** Wait this long after a real play ends before the next starts. */
  gapMs: number;
  /** The watchdog: a play longer than this is stopped and the lane moves on. */
  maxRunMs: number;
  approval: boolean;
}

/** Each lane's limits under the given settings. */
export function laneLimits(settings: QueueSettings): Record<QueueLane, LaneLimits> {
  const together = (mode: "one-at-a-time" | "together", n: number): number => (mode === "together" ? n : 1);
  return {
    alerts: {
      id: "alerts",
      label: QUEUE_LANE_LABELS.alerts,
      concurrency: together(settings.modes.alerts, QUEUE_LIMITS.togetherOnScreen),
      maxQueued: 50,
      maxWaitMs: settings.alertMaxWaitMs,
      whenWaitedTooLong: settings.whenWaitedTooLong,
      gapMs: settings.alertGapMs,
      maxRunMs: 2 * MINUTE,
      approval: settings.approveAlerts,
    },
    effects: {
      id: "effects",
      label: QUEUE_LANE_LABELS.effects,
      concurrency: together(settings.modes.effects, QUEUE_LIMITS.togetherOnScreen),
      maxQueued: 3,
      maxWaitMs: 2 * MINUTE,
      whenWaitedTooLong: "skip",
      gapMs: 0,
      maxRunMs: 2 * MINUTE,
      approval: false,
    },
    sounds: {
      id: "sounds",
      label: QUEUE_LANE_LABELS.sounds,
      concurrency: together(settings.modes.sounds, settings.soundsTogether),
      maxQueued: 20,
      maxWaitMs: 2 * MINUTE,
      whenWaitedTooLong: "skip",
      gapMs: 0,
      maxRunMs: 2 * MINUTE,
      approval: false,
    },
    chat: {
      id: "chat",
      label: QUEUE_LANE_LABELS.chat,
      concurrency: 1,
      maxQueued: 100,
      maxWaitMs: null,
      whenWaitedTooLong: "play",
      gapMs: 0,
      maxRunMs: 30 * SECOND,
      approval: false,
    },
  };
}

// ---- Migrations ----

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Version 1 to 2: the Alerts and Effects lanes no longer lower the music for every job; a play with
 * a sound does that itself, for as long as it plays. Version 1 saved them with ducks: true.
 */
export function stopLaneDucking(data: unknown): unknown {
  if (!isObj(data) || !Array.isArray(data.lanes)) return data;
  const lanes = (data.lanes as unknown[]).map((l) => (isObj(l) && (l.id === "alerts" || l.id === "effects") ? { ...l, ducks: false } : l));
  return { ...data, lanes };
}

/**
 * Version 2 to 3: version 2 kept a list of lanes (Alerts, Effects, Chat replies, Background) with
 * budgets and routes. Version 3 keeps S-18's choices. What carries over: the alert gap (the old
 * default of one second becomes S-18's two), the longest an alert may wait (none becomes "play it
 * anyway"), more than one at once becomes "Together", and approval of alerts. Budgets, routes and
 * the other lanes have no place in S-18 and are dropped.
 */
export function toQueueSettings(data: unknown): unknown {
  const next: Obj = {};
  if (!isObj(data) || !Array.isArray(data.lanes)) return next;
  const lanes = (data.lanes as unknown[]).filter(isObj);
  const alerts = lanes.find((l) => l.id === "alerts");
  const effects = lanes.find((l) => l.id === "effects");
  const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);
  const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
  const modes: Obj = {};
  if (alerts) {
    const gap = int(alerts.gapMs);
    if (gap !== null && gap !== SECOND) next.alertGapMs = clamp(gap, 0, QUEUE_LIMITS.maxGapMs);
    if (alerts.ttlMs === null) next.whenWaitedTooLong = "play";
    else if (int(alerts.ttlMs) !== null) next.alertMaxWaitMs = clamp(int(alerts.ttlMs) as number, QUEUE_LIMITS.minAlertWaitMs, QUEUE_LIMITS.maxAlertWaitMs);
    if ((int(alerts.concurrency) ?? 1) > 1) modes.alerts = "together";
    if (isObj(alerts.approval)) next.approveAlerts = true;
  }
  if (effects && (int(effects.concurrency) ?? 1) > 1) modes.effects = "together";
  if (Object.keys(modes).length > 0) next.modes = modes;
  return next;
}

/** The `scheduler` settings area: S-18's choices. Registered in app/areas.ts. */
export const schedulerArea = defineArea<QueueSettings>({
  name: "scheduler",
  version: SCHEDULER_SCHEMA_VERSION,
  defaults: defaultQueueSettings(),
  parse: (data) => parseQueueSettings(data),
  migrations: [
    { from: 1, migrate: stopLaneDucking },
    { from: 2, migrate: toQueueSettings },
  ],
});
