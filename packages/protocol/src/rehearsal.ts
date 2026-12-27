/**
 * Rehearsal (mock-up D-47; decision records 29 and 58): the show practised with a pretend audience.
 *
 * - The Core runs it. While it is on, nothing goes to Twitch or Discord: what would have gone is listed
 *   instead (`notSent`). What the pretend audience does plays and runs as on a real stream.
 * - What is pretend is decided by the event's own mark (`rehearsal`), carried into the runs, replies and alerts it
 *   sets going. Its changes to counters, goals, top lists, the event list and the latest follower are shown
 *   while it runs and never saved, so they are gone when it ends; what real people do meanwhile is real.
 * - It ends when the streamer ends it, when the show it started ends, at once when the stream goes live,
 *   and when ShowSteward closes. It never carries on after a restart.
 */
import { z } from "zod";
import { showIdSchema, showPartIdSchema } from "./shows.js";

/** How busy the pretend audience is. "stop": it does nothing by itself; the buttons still work. */
export const REHEARSAL_BUSY = ["quiet", "normal", "busy", "stop"] as const;
export const rehearsalBusySchema = z.enum(REHEARSAL_BUSY);
export type RehearsalBusy = z.output<typeof rehearsalBusySchema>;

/** What the question offers (D-47): "Stop" is only on the panel. */
export const REHEARSAL_START_BUSY = ["quiet", "normal", "busy"] as const;
export type RehearsalStartBusy = (typeof REHEARSAL_START_BUSY)[number];

/** D-47's words for each, under the question's choice. */
export const REHEARSAL_BUSY_WORDS: Readonly<Record<RehearsalStartBusy, string>> = {
  quiet: "A chat message now and then, and the odd follow.",
  normal: "A few chat messages a minute, a follow now and then, a sub or two and one raid.",
  busy: "Chat moving fast, with follows, subs, gifts, donations and one raid.",
};

/** D-47 "Make it happen now" and "Something goes wrong". */
export const REHEARSAL_MAKES = ["follow", "sub", "gift", "donation", "raid", "busy-chat", "mic-silent", "ad-break"] as const;
export const rehearsalMakeSchema = z.enum(REHEARSAL_MAKES);
export type RehearsalMake = z.output<typeof rehearsalMakeSchema>;

export const REHEARSAL_LIMITS = {
  /** The newest things not sent that the state carries. */
  notSent: 50,
  /** Lines in the summary. */
  lines: 12,
} as const;

/** Something that would have left the PC, in words: "A shoutout to madeup_max". */
export const rehearsalNotSentSchema = z.object({
  at: z.number().int().nonnegative(),
  what: z.string().max(300),
});
export type RehearsalNotSent = z.output<typeof rehearsalNotSentSchema>;

/** One line of "That was the rehearsal". `part`: "Change it" opens that part in the Studio. */
export const rehearsalLineSchema = z.object({
  tone: z.enum(["ok", "no"]),
  title: z.string().max(200),
  detail: z.string().max(300).nullable(),
  part: z.object({ show: showIdSchema, part: showPartIdSchema }).nullable(),
});
export type RehearsalLine = z.output<typeof rehearsalLineSchema>;

export const rehearsalSummarySchema = z.object({
  /** Whole minutes it ran. */
  minutes: z.number().int().min(0),
  /** Parts of the running order it went through; null when it ran without one. */
  parts: z.number().int().min(0).nullable(),
  /** "live": the stream went live, so it ended at once. */
  ended: z.enum(["done", "live"]),
  lines: z.array(rehearsalLineSchema).max(REHEARSAL_LIMITS.lines),
  /** Null: what the pretend audience did is gone. Otherwise what could not be put back (an older ShowSteward's record). */
  putBack: z.string().max(300).nullable(),
});
export type RehearsalSummary = z.output<typeof rehearsalSummarySchema>;

export const rehearsalStateSchema = z.object({
  on: z.boolean(),
  /** The show it rehearses; null without a running order. */
  show: showIdSchema.nullable(),
  busy: rehearsalBusySchema,
  startedAt: z.number().int().nonnegative().nullable(),
  /** Newest last. */
  notSent: z.array(rehearsalNotSentSchema).max(REHEARSAL_LIMITS.notSent),
  /** How many were not sent in all. */
  notSentCount: z.number().int().nonnegative(),
  /** The last rehearsal's summary, until Done is pressed. */
  summary: rehearsalSummarySchema.nullable(),
});
export type RehearsalState = z.output<typeof rehearsalStateSchema>;

export const rehearsalStartParamsSchema = z.object({
  /** The show the running order has picked; null to rehearse without one (the Test menu). */
  show: showIdSchema.nullable(),
  busy: z.enum(REHEARSAL_START_BUSY),
});
export const rehearsalBusyParamsSchema = z.object({ busy: rehearsalBusySchema });
export const rehearsalMakeParamsSchema = z.object({ what: rehearsalMakeSchema });

/** Every press answers with the state, or why it did nothing. */
export const rehearsalResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: rehearsalStateSchema }),
  z.object({ ok: z.literal(false), reason: z.string().max(300), state: rehearsalStateSchema }),
]);
export type RehearsalResult = z.output<typeof rehearsalResultSchema>;

/**
 * What an older ShowSteward took down when a rehearsal started, put back at the next start if it was left running
 * (the Core's rehearsal-now area). This version keeps nothing here: its rehearsal saves none of its changes.
 */
export const rehearsalKeptSchema = z.object({
  /** By settings area name: the whole value. */
  areas: z.record(z.string().max(32), z.unknown()),
  counters: z.array(z.object({ id: z.string().max(64), value: z.number(), last: z.unknown() })).max(1_000),
  goals: z.array(z.object({ layout: z.string().max(64), widget: z.string().max(64), current: z.number() })).max(1_000),
});
export type RehearsalKept = z.output<typeof rehearsalKeptSchema>;

export const rehearsalNowSchema = z.object({
  running: z
    .object({
      startedAt: z.number().int().nonnegative(),
      show: showIdSchema.nullable(),
      kept: rehearsalKeptSchema,
    })
    .nullable(),
});
export type RehearsalNow = z.output<typeof rehearsalNowSchema>;
