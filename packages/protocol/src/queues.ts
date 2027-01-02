/**
 * Queues and scheduling (mock-ups S-18 Taking turns and D-20 alert queue controls; architecture section
 * 4 "Scheduler"; roadmap 5.4). The Core's scheduler owns them; these schemas describe its settings
 * (the `scheduler` settings area), its state, and the `queues.*` methods.
 *
 * Each on-stream action waits in a lane, not the whole rule: the alert animation in Alerts, a big
 * command or reward animation in Full-screen effects, a sound on its own in Sounds, and every chat
 * message ShowSteward sends in Chat messages. So a command's chat reply never waits behind its
 * animation.
 */
import { z } from "zod";
import { catchUpPayloadSchema } from "./catch-up.js";
import { ruleKindSchema } from "./rules.js";

export const QUEUE_LANES = ["alerts", "effects", "sounds", "chat"] as const;
export const queueLaneSchema = z.enum(QUEUE_LANES);
export type QueueLane = z.output<typeof queueLaneSchema>;

/** S-18's lane names. */
export const QUEUE_LANE_LABELS: Readonly<Record<QueueLane, string>> = {
  alerts: "Alerts",
  effects: "Full-screen effects",
  sounds: "Sounds",
  chat: "Chat messages",
};

/** S-18 "How it runs". Chat messages have no choice: always in order. */
export const LANE_MODES = ["one-at-a-time", "together"] as const;
export const laneModeSchema = z.enum(LANE_MODES);
export type LaneMode = z.output<typeof laneModeSchema>;

/** S-18 "If one waits too long". */
export const WHEN_WAITED_TOO_LONG = ["skip", "short", "play"] as const;
/** S-18 "When you go offline". */
export const WHEN_OFFLINE = ["clear", "keep"] as const;
/**
 * S-18: how held alerts come back when you let them play (decision record 36). "catch-up": "Catch up
 * in one" is the main button once 3 or more are held, and a rule or hotkey set to "as set in Taking turns"
 * catches up; "one-by-one": "Play them one by one" always is.
 */
export const HELD_RELEASES = ["catch-up", "one-by-one"] as const;
export type HeldRelease = (typeof HELD_RELEASES)[number];
/** "Catch up in one" is the main button from this many held alerts (decision record 36). */
export const CATCH_UP_MAIN_FROM = 3;
/** S-18 "Donations that arrive while ShowSteward is closed". */
export const CLOSED_DONATIONS = ["list", "play-when-live"] as const;

export const QUEUE_LIMITS = {
  maxGapMs: 10_000,
  maxSoundsTogether: 10,
  minAlertWaitMs: 30_000,
  maxAlertWaitMs: 60 * 60 * 1000,
  /**
   * How many alerts or full-screen effects play at once when their lane is set to "Together".
   * S-18 gives a number only for Sounds; the architecture asks for a cap on simultaneous videos.
   */
  togetherOnScreen: 3,
  /** Outcomes a lane lists, newest first. */
  recent: 20,
  /** Besides those, plays viewers never saw that a lane still lists for Replay: no room, too long a wait, no overlay, or the panic button. */
  missed: 100,
} as const;

const modes = z.object({
  alerts: laneModeSchema.default("one-at-a-time"),
  effects: laneModeSchema.default("one-at-a-time"),
  sounds: laneModeSchema.default("together"),
});

/** The `scheduler` settings area (version 3). Every field has S-18's recommended value as its default ("Reset to recommended"). */
export const queueSettingsSchema = z.object({
  modes: modes.default({ alerts: "one-at-a-time", effects: "one-at-a-time", sounds: "together" }),
  /** S-18 "Gap between alerts": a breath so two alerts don't run into each other. */
  alertGapMs: z.number().int().min(0).max(QUEUE_LIMITS.maxGapMs).default(2000),
  /** S-18 "Sounds playing together": more than this and the extra ones wait. */
  soundsTogether: z.number().int().min(1).max(QUEUE_LIMITS.maxSoundsTogether).default(3),
  /** S-18 "Alerts and full-screen effects share the screen". Off: an effect waits until the alert has finished. */
  shareScreen: z.boolean().default(false),
  /**
   * Where "Lower music during alerts" was kept before it became a music setting
   * (`MusicSettings.duck`, decision record 50). Only read, so a choice saved before then is moved
   * across once; nothing writes or uses it.
   */
  duckMusicForAlerts: z.boolean().optional(),
  /** S-18 "Longest an alert may wait". */
  alertMaxWaitMs: z
    .number()
    .int()
    .min(QUEUE_LIMITS.minAlertWaitMs)
    .max(QUEUE_LIMITS.maxAlertWaitMs)
    .default(5 * 60 * 1000),
  /** S-18 "If one waits too long": skip it and note it, play a short version, or play it anyway. */
  whenWaitedTooLong: z.enum(WHEN_WAITED_TOO_LONG).default("skip"),
  /** S-18 "Bundle a burst of follows": five or more in ten seconds become one alert. */
  bundleFollows: z.boolean().default(true),
  /** S-18 "When you go offline": clear what's waiting, or keep it for next time. */
  whenOffline: z.enum(WHEN_OFFLINE).default("clear"),
  /** S-18: what happens to donations made while ShowSteward was closed, from every service (decision record 51; donations/donations.ts in the Core). */
  closedDonations: z.enum(CLOSED_DONATIONS).default("list"),
  /** D-20 "approve": each alert waits for the streamer to approve it (or until it has waited too long). */
  approveAlerts: z.boolean().default(false),
  /** S-18 "Letting held alerts play" (D-28): catch up in one when 3 or more are held, or play them one by one. */
  heldRelease: z.enum(HELD_RELEASES).default("catch-up"),
});
export type QueueSettings = z.output<typeof queueSettingsSchema>;
export type QueueSettingsInput = z.input<typeof queueSettingsSchema>;

/** S-18's recommended settings. */
export function defaultQueueSettings(): QueueSettings {
  return queueSettingsSchema.parse({});
}

/** `queues.saveSettings`: only the fields sent change (no defaults are filled in here). */
export const queueSettingsPatchSchema = z.object({
  modes: z.object({ alerts: laneModeSchema.optional(), effects: laneModeSchema.optional(), sounds: laneModeSchema.optional() }).optional(),
  alertGapMs: z.number().int().min(0).max(QUEUE_LIMITS.maxGapMs).optional(),
  soundsTogether: z.number().int().min(1).max(QUEUE_LIMITS.maxSoundsTogether).optional(),
  shareScreen: z.boolean().optional(),
  alertMaxWaitMs: z.number().int().min(QUEUE_LIMITS.minAlertWaitMs).max(QUEUE_LIMITS.maxAlertWaitMs).optional(),
  whenWaitedTooLong: z.enum(WHEN_WAITED_TOO_LONG).optional(),
  bundleFollows: z.boolean().optional(),
  whenOffline: z.enum(WHEN_OFFLINE).optional(),
  closedDonations: z.enum(CLOSED_DONATIONS).optional(),
  approveAlerts: z.boolean().optional(),
  heldRelease: z.enum(HELD_RELEASES).optional(),
});
export type QueueSettingsPatch = z.output<typeof queueSettingsPatchSchema>;

/** What a queue view may show about one play: names, types and ids, never the event's payload. */
export const queueItemSchema = z.object({
  jobId: z.string().max(64),
  ruleId: z.string().max(64),
  ruleName: z.string().max(100),
  ruleKind: ruleKindSchema,
  eventId: z.string().max(64),
  eventType: z.string().max(64),
  /** S-18 "Right now": "alexplays gifted 5", "!hype", "Airhorn", "!lurk reply". */
  label: z.string().max(120),
  /** A test run: shown as such. */
  test: z.boolean(),
  /** The streamer pressed Replay (`test` is true as well): shown as "Replay", and with no Test tag on stream. */
  replay: z.boolean().optional(),
  /** Why Replay can't play it again: a play that no rule made (a wheel's spin). Activity then offers the event's other plays. */
  noReplay: z.string().max(200).optional(),
  /**
   * D-54: what the viewer paid to play it, given back if it is taken out of the queue: "50 Coins", "500 points" (a
   * channel point reward). Left out when nothing was paid.
   */
  paid: z.string().max(60).optional(),
  priority: z.number().int(),
});
export type QueueItem = z.output<typeof queueItemSchema>;

export const queueOutcomeSchema = queueItemSchema.extend({
  /**
   * "caught-up": held, then counted in a catch-up alert instead of playing on its own (D-28); it can be replayed.
   * "not-shown": it had its turn, but no overlay page was open to show it; it can be replayed.
   */
  outcome: z.enum(["played", "dropped", "skipped", "timed-out", "bundled", "caught-up", "not-shown"]),
  /** Plain words for every outcome but "played". */
  reason: z.string().max(600).nullable(),
  at: z.number().int().nonnegative(),
  waitedMs: z.number().int().nonnegative(),
  ranMs: z.number().int().nonnegative().nullable(),
});
export type QueueOutcome = z.output<typeof queueOutcomeSchema>;

export const queueLaneStateSchema = z.object({
  id: queueLaneSchema,
  label: z.string().max(40),
  /** null for Chat messages, which are always in order. */
  mode: laneModeSchema.nullable(),
  paused: z.boolean(),
  held: z.boolean(),
  /** What is held, by event type (for the catch-up summary). Test plays are counted apart. */
  heldCounts: z.object({
    total: z.number().int().nonnegative(),
    byEventType: z.record(z.string(), z.number().int().nonnegative()),
    test: z.number().int().nonnegative(),
  }),
  /**
   * Who is holding it; null when not held. "panic": the panic button, until its Undo: nothing lets it
   * play before that, raids included. "after-panic": what arrived while panic was on, waiting for the
   * streamer to choose. Both count read aloud's, the effects' and the sounds' held plays in this lane's numbers too.
   */
  heldBy: z.enum(["you", "panic", "after-panic"]).nullable(),
  /** When the hold began; null when not held. */
  heldSince: z.number().int().nonnegative().nullable(),
  /**
   * While held (D-28): what "Catch up in one" would show so far, counting every real held event once,
   * those past the hold limit too; null when nothing held would go into a catch-up.
   */
  heldCatchUp: catchUpPayloadSchema.nullable(),
  /** Held plays that would still play on their own after a catch-up: rewards, commands, tests. */
  heldApart: z.number().int().nonnegative(),
  /** Real held plays past the hold limit: counted in a catch-up, but they cannot play one by one. */
  heldPastLimit: z.number().int().nonnegative(),
  /** The last catch-up (D-28 "After Catch up in one"): its event, when, how many it held, and what, in the window's words. */
  lastCatchUp: z
    .object({ eventId: z.string().max(64), at: z.number().int().nonnegative(), events: z.number().int().nonnegative(), summary: z.string().max(300) })
    .nullable(),
  running: z.array(queueItemSchema.extend({ startedAt: z.number().int().nonnegative(), runningMs: z.number().int().nonnegative() })).max(50),
  queued: z
    .array(
      queueItemSchema.extend({
        /** 1 is next. */
        position: z.number().int().min(1),
        ageMs: z.number().int().nonnegative(),
        awaitingApproval: z.boolean(),
        /** Waiting for the stream to go live again ("Keep it for next time"). */
        keptForNextStream: z.boolean(),
      }),
    )
    .max(1000),
  /** Newest first. After them, what viewers never saw, so Activity can still say so and replay it. */
  recent: z.array(queueOutcomeSchema).max(QUEUE_LIMITS.recent + QUEUE_LIMITS.missed),
});
export type QueueLaneState = z.output<typeof queueLaneStateSchema>;

export const queueStateSchema = z.object({
  at: z.number().int().nonnegative(),
  stopped: z.boolean(),
  /** null until ShowSteward knows. */
  live: z.boolean().nullable(),
  lanes: z.array(queueLaneStateSchema).max(QUEUE_LANES.length),
  /** Rules set off again while they still run, waiting their turn: nothing of theirs is in a lane yet, and Clear drops them too. */
  startsWaiting: z.number().int().nonnegative().optional(),
});
export type QueueState = z.output<typeof queueStateSchema>;

const laneTarget = z.object({ lane: queueLaneSchema.optional() });

export const queueParams = {
  /** No lane: every lane. */
  lane: laneTarget,
  skip: z.object({ lane: queueLaneSchema, jobId: z.string().max(64).optional() }),
  release: z.object({ lane: queueLaneSchema.optional(), mode: z.enum(["play", "summary"]).optional() }),
  job: z.object({ jobId: z.string().max(64) }),
  replay: z.object({ jobId: z.string().max(64), test: z.boolean().optional() }),
} as const;

export const queueReleaseResultSchema = z.object({
  lanes: z.array(queueLaneSchema),
  total: z.number().int().nonnegative(),
  byEventType: z.record(z.string(), z.number().int().nonnegative()),
  test: z.number().int().nonnegative(),
  /** Held events counted in a catch-up alert ("summary"); 0 when none was played. */
  caughtUp: z.number().int().nonnegative(),
  /** What the catch-up holds, in the window's words ("3 follows, 2 subs and 500 bits"); null when none was played. */
  summary: z.string().max(300).nullable(),
  /** Why a catch-up was not played, when one was asked for and the held alerts play one by one instead. */
  note: z.string().max(300).nullable(),
});
export type QueueReleaseResult = z.output<typeof queueReleaseResultSchema>;

/** Parses saved or sent settings, filling S-18's defaults. Throws an Error that says what is wrong. */
export function parseQueueSettings(value: unknown): QueueSettings {
  const parsed = queueSettingsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const first = parsed.error.issues[0];
  const where = first && first.path.length > 0 ? `${first.path.map(String).join(".")}: ` : "";
  throw new Error(`Queue settings: ${where}${first?.message ?? "not valid"}`);
}
