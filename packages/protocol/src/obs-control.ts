/**
 * More OBS control (decision record 38): filters, recording and instant replay.
 *
 * - Filters: the filters on one OBS source, for the rule editor's lists (S-17).
 * - Recording (D-31): a rule that starts or stops OBS recording asks in the dashboard first. The
 *   questions wait in a line, oldest first; the first one shows, with 60 seconds to answer. No
 *   answer, Esc or "Not now" means it is not done. A press of the streamer's own (the dashboard,
 *   a deck button, a hotkey) does not ask. What happened is listed as recording activity.
 * - Instant replay (O-14): the overlay plays the replay OBS just saved, full screen, on the
 *   effects stage. The Core serves the one saved file at /assets/<id> (the id is a random one it
 *   made for that file); the page never sees a path.
 */
import { z } from "zod";
import { fail, ok, type Result } from "./validate.js";

const text = (max: number) => z.string().max(max);

/** How long a recording question waits once it shows. */
export const OBS_RECORDING_ASK_MS = 60_000;
/** Questions that may wait in the line at once; past this a rule's question is refused with the reason. */
export const OBS_RECORDING_MAX_QUESTIONS = 5;
/** Recording activity entries kept, newest first. */
export const OBS_RECORDING_ACTIVITY_MAX = 20;

// ---- Filters ----

export const obsFilterSchema = z.object({
  name: text(256),
  enabled: z.boolean(),
  /** OBS's kind, for example "color_filter_v2". */
  kind: text(128),
});
export type ObsFilterInfo = z.output<typeof obsFilterSchema>;

export const obsGetSourceFiltersSchema = z.object({ sourceName: text(256).min(1) });

// ---- Recording (D-31) ----

/** A rule's question, as every dashboard shows it. */
export const obsRecordingQuestionSchema = z.object({
  id: text(64),
  /** true: start recording; false: stop. */
  start: z.boolean(),
  ruleName: text(200),
  /** "runs when the stream starts", from the rule's trigger. */
  ruleWhen: text(300),
  /** While stopping: how long OBS has been recording, ms; null when not known. */
  recordingForMs: z.number().int().nonnegative().nullable(),
  askedAt: z.number().int().nonnegative(),
  /** When it stops waiting; null while it waits behind another question. */
  expiresAt: z.number().int().nonnegative().nullable(),
});
export type ObsRecordingQuestion = z.output<typeof obsRecordingQuestionSchema>;

/** One line of recording and replay activity (D-31 "What Activity shows afterwards"). */
export const obsRecordingActivitySchema = z.object({
  id: text(64),
  at: z.number().int().nonnegative(),
  kind: z.enum(["recording", "chapter", "replay"]),
  /** "done": it happened; "not-done": nothing happened (Not now, no answer, already so); "failed": OBS refused. */
  outcome: z.enum(["done", "not-done", "failed"]),
  /** The words, bold part first: "Recording started" + " · you allowed "Going live"". */
  title: text(300),
  detail: text(500).nullable(),
  /** The button the line offers: "start" (Start recording) or "stop" (Stop recording). */
  offer: z.enum(["start", "stop"]).nullable(),
});
export type ObsRecordingActivity = z.output<typeof obsRecordingActivitySchema>;

export const obsRecordingStateSchema = z.object({
  /** Waiting for an answer, oldest first; the first is the one shown. */
  questions: z.array(obsRecordingQuestionSchema).max(OBS_RECORDING_MAX_QUESTIONS),
  /** Newest first. */
  activity: z.array(obsRecordingActivitySchema).max(OBS_RECORDING_ACTIVITY_MAX),
});
export type ObsRecordingState = z.output<typeof obsRecordingStateSchema>;

export const obsAnswerRecordingSchema = z.object({ question: text(64).min(1), allow: z.boolean() });
export const obsAnswerRecordingResultSchema = z.object({ ok: z.boolean(), message: text(300) });

/** The streamer's own press (the dashboard, a deck button, a hotkey): never asks. */
export const obsSetRecordingSchema = z.object({ recording: z.boolean() });

// ---- Instant replay on the overlay (O-14) ----

export const REPLAY_FEED_EVENTS = {
  /** Plays a saved replay full screen on the effects stage. Payload: replayPlayPayloadSchema. */
  play: "overlay.replay.play",
  /** Ends the replay with this id now (wipes it off). Payload `{ id }`. */
  stop: "overlay.replay.stop",
} as const;

/** Longest a replay plays on stream. OBS's replay buffer is usually 20 to 30 seconds. */
export const REPLAY_MAX_MS = 2 * 60 * 1000;
/** How long the wipe in and the wipe out each take (O-14: 0.5 s). */
export const REPLAY_WIPE_MS = 500;
/** The ids the Core serves a saved replay under, at /assets/<id>. Never a path. */
export const REPLAY_ASSET_ID = /^replay-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const replayPlayPayloadSchema = z.strictObject({
  id: z.string().min(1).max(64),
  /** The replay's id on the overlay server (/assets/<asset>). */
  asset: z.string().regex(REPLAY_ASSET_ID, "must be a replay id"),
  /** How long the clip plays, ms (without the wipes). */
  durationMs: z.number().int().min(500).max(REPLAY_MAX_MS),
  /** Play the clip's own sound (off by default: the live game sound carries on underneath). */
  sound: z.boolean().default(false),
  test: z.boolean().default(false),
});
export type ReplayPlayPayload = z.output<typeof replayPlayPayloadSchema>;

export function parseReplayPlay(raw: unknown): Result<ReplayPlayPayload> {
  const parsed = replayPlayPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data) : fail(`replay play: ${parsed.error.issues[0]?.message ?? "not valid"}`);
}

export function parseReplayStop(raw: unknown): Result<string> {
  const parsed = z.strictObject({ id: z.string().min(1).max(64) }).safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail("replay stop: needs the replay's id");
}
