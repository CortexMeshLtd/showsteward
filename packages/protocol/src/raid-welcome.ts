/**
 * Raid welcome (D-46, S-43, O-27; decision record 58). A raid's alert plays by itself, as before. The rest
 * waits for one press of "Welcome them" on the raid's line in Activity (or the hotkey, deck button or rule
 * action "Welcome the last raid"), so somebody raiding to cause trouble gets nothing:
 * - a shoutout, which waits its turn when Twitch says so (one every 2 minutes, the same channel once an hour);
 * - a hello in chat, from the streamer's words with {raider}, {category} and {viewers} filled in;
 * - one of the raider's clips (the most watched from the last 30 days, or of all time), in its own OBS
 *   source, while music dips and alerts wait; panic stops it at once;
 * - everyone may chat for a while: followers-only and subs-only go off, then back exactly as they were.
 *
 * The Core words every line (core/src/raid-welcome); windows draw `RaidWelcomeState` as it comes.
 */
import { z } from "zod";

/**
 * The raider's clip plays through a small page on showsteward.com (Twitch's player needs a page with a secure
 * address), and the website is not online yet. Until it is, no window shows anything about clips. Turning
 * them on is this one line.
 */
export const RAID_CLIPS_ONLINE = false;

/** The clip page (site/clip/index.html). Told which clip to play in the part of the address after #, which never leaves OBS. */
export const RAID_CLIP_PAGE = "https://showsteward.com/clip/";
/** ShowSteward's own OBS source for the clip, in every scene, hidden until a clip plays. */
export const RAID_CLIP_SOURCE_NAME = "ShowSteward Clip";

export const RAID_WELCOME_LIMITS = {
  /** The hello as typed. Twitch takes 500 characters; a 25-letter name and a long category still fit. */
  hello: 400,
  /** What is said in chat once the details are filled in. */
  said: 500,
  chatMinutes: { min: 1, max: 60 },
  /** Twitch's clips are at most 60 seconds. */
  clipSeconds: { min: 5, max: 60 },
  volumePercent: { min: 0, max: 100 },
  minViewers: { min: 1, max: 100_000 },
  offerMinutes: { min: 1, max: 60 },
  /** O-27: a clip that hasn't started by then goes, and the dashboard says so. */
  clipStartMs: 8_000,
  /** Raids offered at once. */
  offers: 20,
} as const;

/** What "Add a detail" offers for the hello. */
export const RAID_HELLO_DETAILS = [
  { token: "{raider}", label: "Their name" },
  { token: "{category}", label: "What they were playing" },
  { token: "{viewers}", label: "How many came" },
] as const;

const { chatMinutes, clipSeconds, volumePercent, minViewers, offerMinutes } = RAID_WELCOME_LIMITS;
const between = (range: { min: number; max: number }) => z.number().int().min(range.min).max(range.max);

/** S-43. The hello's words may be empty only while the hello is off. */
export const raidWelcomeSettingsSchema = z
  .object({
    shoutout: z.boolean(),
    hello: z.boolean(),
    helloText: z.string().trim().max(RAID_WELCOME_LIMITS.hello),
    /** Wanted; it is offered only once clips are online and their source is in OBS. */
    clip: z.boolean(),
    chatOpen: z.boolean(),
    chatMinutes: between(chatMinutes),
    clipMaxSeconds: between(clipSeconds),
    clipVolumePercent: between(volumePercent),
    minViewers: between(minViewers),
    offerMinutes: between(offerMinutes),
  })
  .superRefine((s, ctx) => {
    if (s.hello && s.helloText === "") ctx.addIssue({ code: "custom", path: ["helloText"], message: "Say something in the hello, or switch it off." });
  });
export type RaidWelcomeSettings = z.output<typeof raidWelcomeSettingsSchema>;

/** S-43's starting values: all on, the clip joining once its source is in OBS. */
export const RAID_WELCOME_DEFAULTS: RaidWelcomeSettings = {
  shoutout: true,
  hello: true,
  helloText: "Welcome raiders! Go and follow {raider}, who was playing {category}.",
  clip: true,
  chatOpen: true,
  chatMinutes: 10,
  clipMaxSeconds: 30,
  clipVolumePercent: 60,
  minViewers: 1,
  offerMinutes: 10,
};

/** A Twitch user id. */
const twitchIdSchema = z.string().regex(/^\d{1,20}$/);
/**
 * Rehearsal's pretend audience has ids like "rehearsal-3" (core/src/rehearsal/audience.ts), which no Twitch id is.
 * Their raids are offered too, so the welcome can be practised; they are kept in memory only, never saved.
 */
export const PRETEND_RAIDER_ID = /^rehearsal-\d{1,3}$/;

export const raiderSchema = z.object({
  id: z.union([twitchIdSchema, z.string().regex(PRETEND_RAIDER_ID)]),
  login: z.string().max(64),
  /** Their display name. */
  name: z.string().max(64),
});
export type Raider = z.output<typeof raiderSchema>;

/** One of the raider's clips, as Twitch lists it. */
export const raidClipSchema = z.object({
  /** Twitch's clip id (the "slug" in its address). */
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  title: z.string().max(140),
  seconds: z.number().min(0).max(120),
  views: z.number().int().nonnegative(),
  /** When it was made, milliseconds since the Unix epoch. */
  madeAt: z.number().int().nonnegative(),
});
export type RaidClip = z.output<typeof raidClipSchema>;

/** A raid whose line in Activity has a Welcome them button, until `until`. */
export const raidOfferSchema = z.object({
  eventId: z.string().min(1).max(64),
  raider: raiderSchema,
  /** The signed-in channel it raided ("" for a rehearsal's): offered only while that channel is signed in. */
  channel: z.union([twitchIdSchema, z.literal("")]).default(""),
  viewers: z.number().int().nonnegative(),
  at: z.number().int().nonnegative(),
  until: z.number().int().nonnegative(),
  /** Pressed already: the button has gone. */
  welcomed: z.boolean(),
});
export type RaidOffer = z.output<typeof raidOfferSchema>;

export const RAID_STEPS = ["shoutout", "hello", "clip", "chatOpen"] as const;
export type RaidStep = (typeof RAID_STEPS)[number];

/** D-46's four ticks. */
export const raidTicksSchema = z.object({ shoutout: z.boolean(), hello: z.boolean(), clip: z.boolean(), chatOpen: z.boolean() });
export type RaidTicks = z.output<typeof raidTicksSchema>;

/** D-46 "Press it: what will happen, each with a tick". */
export const raidQuestionSchema = z.object({
  eventId: z.string().min(1).max(64),
  raider: raiderSchema,
  viewers: z.number().int().nonnegative(),
  /** The hello as it would be said. */
  hello: z.string().max(RAID_WELCOME_LIMITS.said),
  /** Clips are online: the clip line is drawn. */
  clipsOffered: z.boolean(),
  clip: raidClipSchema.nullable(),
  /** Why there is no clip to play ("Kettle_Kat has none"); null when there is one, or clips aren't offered. */
  noClip: z.string().max(200).nullable(),
  /** "Followers-only is on now"; "Everyone can chat already". */
  chat: z.string().max(200),
  /** Something would be opened: false greys the tick out. */
  chatNeeded: z.boolean(),
  chatMinutes: between(chatMinutes),
  /** As set in the Studio, and off for what can't be done. A change counts for this raid only. */
  ticks: raidTicksSchema,
});
export type RaidQuestion = z.output<typeof raidQuestionSchema>;

export const RAID_STEP_STATUSES = ["working", "waiting", "done", "failed", "skipped", "stopped"] as const;
export type RaidStepStatus = (typeof RAID_STEP_STATUSES)[number];

/** D-46 "While it happens": one line for each tick that was on. */
export const raidStepViewSchema = z.object({
  kind: z.enum(RAID_STEPS),
  status: z.enum(RAID_STEP_STATUSES),
  /** "Shouted out", "The shoutout goes out in", "Playing The chicken heist", "The message wasn't sent". */
  title: z.string().max(300),
  detail: z.string().max(300).nullable(),
  /** "waiting": when it goes; the window counts down to it. */
  waitUntil: z.number().int().nonnegative().nullable(),
  /** The clip playing: the window draws "0:09 of 0:24" from these. */
  playing: z.object({ startedAt: z.number().int().nonnegative(), seconds: z.number().min(0).max(120) }).nullable(),
  /** "Try again" does the step again. */
  retry: z.boolean(),
  /** The clip is held for, or on stream: Stop it takes it off. */
  stoppable: z.boolean().default(false),
});
export type RaidStepView = z.output<typeof raidStepViewSchema>;

export const raidWelcomeRunSchema = z.object({
  id: z.string().max(64),
  eventId: z.string().max(64),
  raider: raiderSchema,
  at: z.number().int().nonnegative(),
  steps: z.array(raidStepViewSchema).max(RAID_STEPS.length),
  /** Nothing is working or waiting. */
  finished: z.boolean(),
});
export type RaidWelcomeRun = z.output<typeof raidWelcomeRunSchema>;

/** Whether "ShowSteward Clip" is in OBS (S-43 "Where it plays"). */
export const RAID_CLIP_SOURCE_STATUSES = ["in-obs", "missing", "not-everywhere", "name-taken", "no-obs", "unknown"] as const;
export type RaidClipSourceStatus = (typeof RAID_CLIP_SOURCE_STATUSES)[number];

export const raidWelcomeStateSchema = z.object({
  settings: raidWelcomeSettingsSchema,
  clips: z.object({
    /** Clips are online (RAID_CLIPS_ONLINE): only then is anything about them drawn. */
    offered: z.boolean(),
    source: z.enum(RAID_CLIP_SOURCE_STATUSES),
    /** Why it isn't in OBS, in plain words; null when it is. */
    problem: z.string().max(500).nullable(),
  }),
  /** Raids with a Welcome them button, newest first. */
  offers: z.array(raidOfferSchema).max(RAID_WELCOME_LIMITS.offers),
  /** The welcome going on, or the last one until it is closed. */
  run: raidWelcomeRunSchema.nullable(),
  /** Shoutouts of earlier welcomes still waiting their turn, oldest first. The run's own is on its shoutout line. */
  shoutouts: z
    .array(z.object({ eventId: z.string().max(64), raider: raiderSchema, waitUntil: z.number().int().nonnegative() }))
    .max(RAID_WELCOME_LIMITS.offers)
    .default([]),
});
export type RaidWelcomeState = z.output<typeof raidWelcomeStateSchema>;

export const raidPrepareParamsSchema = z.object({ eventId: z.string().min(1).max(64) });
export const raidPrepareResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), question: raidQuestionSchema }),
  z.object({ ok: z.literal(false), reason: z.string().max(300) }),
]);
export type RaidPrepareResult = z.output<typeof raidPrepareResultSchema>;

export const raidWelcomeParamsSchema = z.object({ eventId: z.string().min(1).max(64), ticks: raidTicksSchema });
export const raidRetryParamsSchema = z.object({ kind: z.enum(RAID_STEPS) });
/** Cancel on a shoutout waiting its turn: that raid's shoutout doesn't go. */
export const raidCancelShoutoutParamsSchema = z.object({ eventId: z.string().min(1).max(64) });

/** Never fails as a call: a refusal says why. */
export const raidResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), done: z.string().max(300) }),
  z.object({ ok: z.literal(false), reason: z.string().max(500) }),
]);
export type RaidResult = z.output<typeof raidResultSchema>;

export const raidSaveSettingsParamsSchema = z.object({ settings: raidWelcomeSettingsSchema });

// ---------------------------------------------------------------- kept on this PC (core/src/raid-welcome/area.ts)

const minutesSchema = z.number().int().min(0).max(129_600).nullable();

/**
 * What "Let everyone chat" changed, written before it changes it (lesson 7), so the modes go back exactly as they
 * were, also after a restart. Only the two modes it switched off, and only on this channel. No viewer's name.
 */
export const raidChatSchema = z.object({
  channel: z.string().regex(/^\d{1,20}$/),
  /** Followers-only as it was (its minutes); null when it wasn't on, so it isn't put back. */
  followersMinutes: minutesSchema,
  /** Subs-only was on, so it goes back on. */
  subscribersOnly: z.boolean(),
  /** When they go back, milliseconds since the Unix epoch. */
  until: z.number().int().nonnegative(),
  /** Tries to put them back that failed in a row. */
  tries: z.number().int().nonnegative(),
});
export type RaidChat = z.output<typeof raidChatSchema>;

export const raidWelcomeNowSchema = z.object({
  chat: raidChatSchema.nullable(),
  /** "ShowSteward Clip"'s OBS UUID in each scene collection, the last used first. */
  clipSources: z.array(z.string().min(1).max(64)).max(50),
  /** Real raids with a Welcome them button, so it is still there after a restart. Raiders' names: never in a set-up file or a support bundle. */
  offers: z
    .array(raidOfferSchema.extend({ raider: raiderSchema.extend({ id: twitchIdSchema }) }))
    .max(RAID_WELCOME_LIMITS.offers)
    .default([]),
});
export type RaidWelcomeNow = z.output<typeof raidWelcomeNowSchema>;

/** The hello as said: each detail filled in, once (what is filled in is never read again for details). */
export function raidHello(text: string, details: { raider: string; category: string | null; viewers: number }): string {
  const values: Record<string, string> = {
    "{raider}": details.raider,
    "{category}": details.category ?? "something",
    "{viewers}": String(details.viewers),
  };
  return text.replace(/\{raider\}|\{category\}|\{viewers\}/g, (token) => values[token] ?? token).slice(0, RAID_WELCOME_LIMITS.said);
}

/** "0:24", "1:05": a clip's length or how far it has got. */
export function clipTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
