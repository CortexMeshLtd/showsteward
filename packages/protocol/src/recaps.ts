/**
 * Recaps (S-45; decision record 58): what each stream was, kept on the streamer's PC. Nothing here is
 * shown to viewers.
 *
 * - The Core keeps the stream under way (settings area "recap-now") and, when it ends, the recap
 *   ("recaps"). A stream that drops and comes back within 10 minutes is one recap.
 * - Moments: chat going wild (measured against the stream's own last 10 minutes, by how many people
 *   chat, so one person sending a lot doesn't count), raids, and markers the streamer pressed. When
 *   chat goes wild a marker is put in the past stream on Twitch, at most one in 5 minutes.
 * - Private donations have no name here either. Rehearsals keep nothing.
 */
import { z } from "zod";
import { END_CREDITS_LIMITS } from "./end-credits.js";

export const RECAP_LIMITS = {
  /** Past recaps kept at most, whatever "Keep recaps for" says. */
  recaps: 2_000,
  moments: 60,
  /** People to thank kept in a recap; S-45 shows five and "and N more". */
  thank: 100,
  /** Quotes from chat for one wild moment. */
  quotes: 2,
  quote: 60,
  /** A marker's words, as Twitch takes them. */
  marker: 140,
  title: 280,
  category: 200,
  name: END_CREDITS_LIMITS.name,
  parts: 40,
  segments: 20,
} as const;

/** "Wild": how many more people chat in a minute than in the stream's last 10, and at least how many. */
export const RECAP_WILD = {
  /** The minute just gone is compared with the 10 before it. */
  windowMs: 60_000,
  baselineMs: 10 * 60_000,
  /** At least this many times as many people as usual. */
  times: 3,
  /** And at least this many different people in the minute, so two friends talking is not "wild". */
  people: 4,
  /** One moment, and one marker, in this long at most. */
  apartMs: 5 * 60_000,
} as const;

/** S-45 "Keep recaps for", in its order. */
export const RECAP_KEEP = ["year", "forever", "quarter"] as const;
export const recapKeepSchema = z.enum(RECAP_KEEP);
export type RecapKeep = z.output<typeof recapKeepSchema>;
export const RECAP_KEEP_WORDS: Readonly<Record<RecapKeep, string>> = { year: "A year", forever: "For ever", quarter: "3 months" };
/** How long each keeps a recap, in days; null for ever. */
export const RECAP_KEEP_DAYS: Readonly<Record<RecapKeep, number | null>> = { year: 365, forever: null, quarter: 91 };

/** Whether "Keep recaps for" lets a recap go now, counted from when the stream ended. The Core and the page's question both use this. */
export function recapTooOld(recap: { readonly endedAt: number }, keep: RecapKeep, now: number): boolean {
  const days = RECAP_KEEP_DAYS[keep];
  return days !== null && recap.endedAt < now - days * 86_400_000;
}

/** Settings area "recap-settings". */
export const recapSettingsSchema = z.strictObject({
  /** "Put a marker when chat goes wild". */
  wildMarker: z.boolean(),
  keep: recapKeepSchema,
});
export type RecapSettings = z.output<typeof recapSettingsSchema>;
export const RECAP_SETTINGS_DEFAULTS: RecapSettings = { wildMarker: true, keep: "year" };

const time = z.number().int().nonnegative();
const whole = z.number().int().nonnegative();
const name = z.string().min(1).max(RECAP_LIMITS.name);
export const recapIdSchema = z.string().regex(/^rc-[a-z0-9]{6,20}$/, "not a recap id");

/** One moment, at a time since the Unix epoch. */
export const recapMomentSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("wild"),
    at: time,
    /** What most people were saying, up to two short lines. */
    quotes: z.array(z.string().min(1).max(RECAP_LIMITS.quote)).max(RECAP_LIMITS.quotes),
    /** How many times busier than usual, rounded down. */
    times: z.number().int().min(1).max(10_000),
  }),
  z.strictObject({
    kind: z.literal("raid"),
    at: time,
    name,
    viewers: whole,
    /** The streamer pressed Welcome them (raid welcome). */
    welcomed: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("marker"), at: time, note: z.string().max(RECAP_LIMITS.marker) }),
]);
export type RecapMoment = z.output<typeof recapMomentSchema>;

/** Who to thank, and for what, in words with the amount: "5 gift subs", "£20.00", "Microphone arm" (a wishlist gift), "raid of 42", "800 bits". */
export const RECAP_THANK_KINDS = ["gift", "donation", "wishlist", "raid", "bits"] as const;
export const recapThankSchema = z.strictObject({
  kind: z.enum(RECAP_THANK_KINDS),
  name,
  words: z.string().max(60),
});
export type RecapThank = z.output<typeof recapThankSchema>;

export const recapPartSchema = z.strictObject({
  name: z.string().min(1).max(60),
  /** Null: the part has no clock. */
  plannedMinutes: z.number().int().min(1).max(1_440).nullable(),
  doneMinutes: whole,
});
export type RecapPart = z.output<typeof recapPartSchema>;

/** One part of the stream, from going live to ending; a stream that dropped has two or more. */
export const recapSegmentSchema = z.strictObject({
  startedAt: time,
  endedAt: time.nullable(),
  /** Its past stream on Twitch, once known; null while not known or with past streams switched off. */
  video: z.string().max(40).nullable(),
  /** Twitch has deleted that past stream. Absent: not that ShowSteward knows. */
  gone: z.boolean().optional(),
});

export const recapSchema = z.strictObject({
  id: recapIdSchema,
  channel: z.string().min(1).max(64),
  /** When it first went live. */
  startedAt: time,
  endedAt: time,
  /** Its time on air in minutes, the drops left out. */
  minutes: whole,
  title: z.string().max(RECAP_LIMITS.title),
  category: z.string().max(RECAP_LIMITS.category),
  viewers: z.strictObject({ most: whole.nullable(), average: whole.nullable() }),
  followers: whole,
  subs: whole,
  /** Of `subs`, how many were gifts. */
  gifted: whole,
  /** Money given, each currency on its own: ShowSteward has no exchange rates. */
  money: z.array(z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), value: z.number().nonnegative().max(1e12) })).max(10),
  bits: whole,
  moments: z.array(recapMomentSchema).max(RECAP_LIMITS.moments),
  thank: z.array(recapThankSchema).max(RECAP_LIMITS.thank),
  /** How many more there were to thank than `thank` holds. */
  thankMore: whole,
  /** The running order's parts, as planned and as done; empty when no show ran. */
  parts: z.array(recapPartSchema).max(RECAP_LIMITS.parts),
  segments: z.array(recapSegmentSchema).min(1).max(RECAP_LIMITS.segments),
  /** Twitch had no past stream for any part of it once it ended (past streams switched off, most likely): the times alone. */
  noPastStreams: z.boolean(),
  /** Twitch has deleted its past stream; of a stream that dropped, all of them (`pastStreamGoneAt` says it for one moment). */
  pastStreamGone: z.boolean(),
  /** When Discord took its post (by itself or from Post to Discord); null when it hasn't been posted. Recaps kept before this was added have none. */
  postedAt: time.nullable().default(null),
  /**
   * Alerts that played on stream (S-01's last stream line), and the streamer's own commands used in chat. Absent or
   * null: not counted (a recap kept before these were, or a stream already under way when they began to be).
   */
  alerts: whole.nullable().optional(),
  commands: whole.nullable().optional(),
});
export type Recap = z.output<typeof recapSchema>;

/** The part of the stream a moment was in: the last to begin by then. */
export function recapSegmentAt<S extends { readonly startedAt: number }>(recap: { readonly segments: readonly S[] }, at: number): S {
  return recap.segments.findLast((s) => s.startedAt <= at) ?? recap.segments[0]!;
}

/**
 * Whether Twitch has deleted the past stream a moment is in. A stream that dropped has more than one, and one can be deleted
 * without the others. A recap kept before each said it for itself has only `pastStreamGone`, which is sure for a single one.
 */
export function pastStreamGoneAt(recap: Pick<Recap, "segments" | "pastStreamGone">, at: number): boolean {
  return recapSegmentAt(recap, at).gone === true || (recap.pastStreamGone && recap.segments.length === 1);
}

/** A recap in the list on the left of S-45. `endedAt` tells one end of a stream from the next, after it came back. */
export const recapEntrySchema = z.strictObject({
  id: recapIdSchema,
  startedAt: time,
  endedAt: time,
  minutes: whole,
  followers: whole,
  /** As the recap's: absent or null when not counted. */
  alerts: whole.nullable().optional(),
  commands: whole.nullable().optional(),
});
export type RecapEntry = z.output<typeof recapEntrySchema>;

/** What windows draw: the list, the message when one is ready, and the settings. */
export const recapsStateSchema = z.strictObject({
  /** Newest first. */
  recaps: z.array(recapEntrySchema).max(RECAP_LIMITS.recaps),
  /** "Your recap is ready", until it is opened or closed. */
  ready: recapEntrySchema.nullable(),
  /** A stream is being recapped now. */
  live: z.boolean(),
  settings: recapSettingsSchema,
  /** Post to Discord can be pressed: Discord is set up. */
  discord: z.boolean(),
  /** Recaps on their way to Discord now, by id: Post to Discord waits for them. */
  sending: z.array(recapIdSchema).max(100),
  /** The recaps could not be read: nothing is saved over them, and the page says so. */
  unreadable: z.boolean(),
  /** The recaps were saved by a newer ShowSteward: this one can't save over them, and the page says so. */
  newer: z.boolean(),
});
export type RecapsState = z.output<typeof recapsStateSchema>;

export const recapIdParamsSchema = z.object({ id: recapIdSchema });
/** Post to Discord. `again`: the streamer was asked, and wants a recap that was posted already posted a second time. */
export const recapPostParamsSchema = z.object({ id: recapIdSchema, again: z.boolean().optional() });
export const recapReadResultSchema = z.object({ recap: recapSchema.nullable() });
export const recapSettingsParamsSchema = recapSettingsSchema.partial();
/** Watch on Twitch: the moment by its time. */
export const recapWatchParamsSchema = z.object({ id: recapIdSchema, at: time });

/** Every change answers with the state, or why not in words. */
export const recapsResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: recapsStateSchema }),
  z.object({ ok: z.literal(false), state: recapsStateSchema, reason: z.string().max(300) }),
]);
export type RecapsResult = z.output<typeof recapsResultSchema>;

export const recapWatchResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), url: z.string().url().max(300) }),
  z.object({ ok: z.literal(false), reason: z.string().max(300), gone: z.boolean() }),
]);
export type RecapWatchResult = z.output<typeof recapWatchResultSchema>;

/** What Discord's recap post is made of (decision record 58, S-47): names only. */
export interface RecapForDiscord {
  readonly title: string;
  readonly category: string;
  readonly durationMinutes: number;
  readonly newFollowers: number;
  readonly thanks: string[];
}

// ---------------------------------------------------------------- words, for the windows and Copy as text

/** "3 h 12 min", "48 min", "2 h". */
export function recapLength(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")} min`;
}

/** "0:42:10": a moment's place in the stream, from when it first went live. */
export function recapClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${Math.floor(total / 3600)}:${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
}

// ---------------------------------------------------------------- what the Core keeps (settings areas "recaps" and "recap-now")

/** Settings area "recaps": the past recaps, newest first, and the one "Your recap is ready" is about. */
export const recapsKeptSchema = z.strictObject({
  recaps: z.array(recapSchema).max(RECAP_LIMITS.recaps),
  ready: recapIdSchema.nullable(),
});
export type RecapsKept = z.output<typeof recapsKeptSchema>;

/** A person in the end credits, known by their Twitch id ("u:") or, for a donor, their name ("d:"). */
const creditKeptSchema = z.strictObject({
  key: z.string().min(1).max(120),
  name: z.string().min(1).max(END_CREDITS_LIMITS.name),
  detail: z.string().max(END_CREDITS_LIMITS.detail),
});
export type CreditKept = z.output<typeof creditKeptSchema>;
const credits = (max: number) => z.array(creditKeptSchema).max(max);

const moneySum = z.array(z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), value: z.number().nonnegative().max(1e12) })).max(10);

/** Someone to thank, as counted so far: gift subs, wishlist gifts, raiders or bits in `count`; money in `money`. */
const thankKeptSchema = z.strictObject({
  key: z.string().min(1).max(120),
  kind: z.enum(RECAP_THANK_KINDS),
  name,
  count: whole,
  money: moneySum,
  /** The first of their wishlist gifts. */
  item: z.string().max(60).optional(),
});
export type ThankKept = z.output<typeof thankKeptSchema>;

/** The stream under way, or the last one until the next starts: its recap so far, and who is in its end credits. */
export const recapNowSchema = z.strictObject({
  id: recapIdSchema,
  channel: z.string().min(1).max(64),
  since: time,
  segments: z.array(recapSegmentSchema).min(1).max(RECAP_LIMITS.segments),
  /** When it was last known to be on, for an end that was never heard. */
  seenAt: time,
  title: z.string().max(RECAP_LIMITS.title),
  category: z.string().max(RECAP_LIMITS.category),
  viewers: z.strictObject({ most: whole.nullable(), sum: whole, count: whole }),
  followers: whole,
  subs: whole,
  gifted: whole,
  bits: whole,
  money: moneySum,
  moments: z.array(recapMomentSchema).max(RECAP_LIMITS.moments),
  thank: z.array(thankKeptSchema).max(1_000),
  parts: z
    .array(
      z.strictObject({ id: z.string().max(40), name: z.string().min(1).max(60), plannedMinutes: z.number().int().min(1).max(1_440).nullable(), ms: whole }),
    )
    .max(RECAP_LIMITS.parts),
  /** The running order's part it is in, and since when it counts. */
  part: z.strictObject({ id: z.string().max(40), since: time }).nullable(),
  credits: z.strictObject({
    followers: credits(END_CREDITS_LIMITS.perGroup),
    subscribers: credits(END_CREDITS_LIMITS.perGroup),
    gifted: credits(END_CREDITS_LIMITS.perGroup),
    supporters: credits(END_CREDITS_LIMITS.perGroup),
    raids: credits(END_CREDITS_LIMITS.perGroup),
    mods: credits(END_CREDITS_LIMITS.perGroup),
    music: credits(END_CREDITS_LIMITS.perGroup),
    chatters: credits(END_CREDITS_LIMITS.chatters),
  }),
  /** People banned this stream, by their key: never named again in it. */
  banned: z.array(z.string().max(120)).max(1_000),
  /** When chat last went wild: the next moment waits RECAP_WILD.apartMs. */
  lastWildAt: time.nullable(),
  noPastStreams: z.boolean(),
  /** Its recap is in the list as it was when it last ended. A recap deleted after that is not put back. */
  archived: z.boolean(),
  /** Discord has been told (onFinished): 10 minutes after it ended, or when the next stream began. */
  finished: z.boolean(),
  /** "Your recap is ready" has been said for its last end. Records kept before this was added say no. */
  told: z.boolean().default(false),
  /** Alerts played on stream and commands used, from the stream's start; null in a record kept before they were counted. */
  alerts: whole.nullable().default(null),
  commands: whole.nullable().default(null),
});
export type RecapNow = z.output<typeof recapNowSchema>;

export const recapNowKeptSchema = z.strictObject({ now: recapNowSchema.nullable() });
export type RecapNowKept = z.output<typeof recapNowKeptSchema>;
