/**
 * Read aloud, ShowSteward's text-to-speech (decision record 40; mock-ups S-31, S-32, the Read aloud
 * steps in S-10, S-13 and S-17, and the states X-18 and X-19).
 *
 * - Nothing is read until the streamer adds a "Read aloud" step to a command (S-13), a rule (S-17,
 *   any trigger) or an alert (S-10). Each step chooses its voice, speed, volume and what to read.
 * - The clean-up is set once, on the Read aloud page (S-31), and protects every step: links left
 *   out, long messages cut at the last whole word, blocked words never read, repeated emotes and
 *   letters shortened. Then numbers, dates, times and amounts are spelled out and names such as
 *   pixel_pete or PixelPete are read as two words.
 * - The Core makes the speech on this PC (no cloud service), a short piece at a time, levels it,
 *   and serves the WAV to the overlay under a one-off id at /assets/<id> (as instant replay does).
 *   The overlay in OBS plays it after any alert in front of it, at the Read aloud volume; alerts
 *   wait for the reading too. More than `maxWaiting` waiting, or the overlay away: the reading is
 *   skipped and listed (X-19).
 * - Voices come in three groups: "Comes with ShowSteward" (Pocket TTS copying clips recorded for
 *   ShowSteward; none until the owner records them), "On this PC" (Windows' own voices, or a Mac's)
 *   and "Your voices" (made from the streamer's own recording, S-32; kept on this PC only and never
 *   exported).
 */
import { z } from "zod";
import { AMOUNT_FIELDS } from "./rules.js";
import { fail, ok, type Result } from "./validate.js";

export const READ_ALOUD_LIMITS = {
  /** The words a step reads ("{user} says: {input}"), before variables are filled in. */
  maxTextLength: 500,
  /** S-31 "Cut long messages at": the setting's range and starting value. */
  minCutAt: 20,
  maxCutAt: 500,
  defaultCutAt: 200,
  /** S-31 "Most waiting at once". */
  minMaxWaiting: 1,
  maxMaxWaiting: 50,
  defaultMaxWaiting: 10,
  minSpeed: 0.5,
  maxSpeed: 2,
  /** A voice's name (S-32 "Name your voice"). */
  maxVoiceName: 40,
  /** Your voices, at most. */
  maxOwnVoices: 20,
  /** S-32: a take needs at least this much talking. */
  minSpeechSeconds: 10,
  /** S-32: Record stops by itself here. */
  maxRecordingSeconds: 40,
  /** S-32: the recording's sample rate is one of these. */
  sampleRates: [16000, 22050, 24000, 32000, 44100, 48000] as readonly number[],
  /** One `readAloud.takeAppend` chunk of base64 16-bit samples (the IPC message limit is 1 MB). */
  maxChunkBase64: 512 * 1024,
  /** A reading's longest audio. */
  maxReadingMs: 2 * 60 * 1000,
  /** Skipped readings kept for Activity. */
  maxActivity: 20,
} as const;

const L = READ_ALOUD_LIMITS;

/** The rule action that reads aloud (S-13, S-10, S-17 "Read aloud"). Params: readAloudParamsSchema. */
export const READ_ALOUD_ACTION = "read-aloud";
/** "Skip what is being read aloud" (S-22, S-20, rules): stops the reading now; waiting ones still play. */
export const READ_ALOUD_SKIP_ACTION = "read-aloud.skip";
/** The settings area that holds S-31's settings (never exported with a profile's own voices). */
export const READ_ALOUD_AREA = "read-aloud";

// ---- Voices ----

export const VOICE_GROUPS = ["bundled", "system", "own"] as const;
export type VoiceGroup = (typeof VOICE_GROUPS)[number];
export const VOICE_GROUP_LABELS: Readonly<Record<VoiceGroup, string>> = {
  bundled: "Comes with ShowSteward",
  system: "On this PC",
  own: "Your voices",
};

/**
 * A voice's id, which says where it comes from:
 *   "bundled:<clip>"  a clip that comes with ShowSteward, read by Pocket TTS
 *   "sapi:<name>"     a Windows voice (System.Speech)
 *   "onecore:<id>"    a Windows voice (Windows.Media.SpeechSynthesis)
 *   "mac:<name>"      a Mac's own voice (`say`)
 *   "own:<uuid>"      one of Your voices (S-32)
 *   "draft:<uuid>"    a voice being made in S-32, before "Save this voice"
 *   "fake:<name>"     the test engine's voices (tests only)
 */
export const voiceIdSchema = z
  .string()
  .min(3)
  .max(200)
  // No control characters in an id (it becomes part of a PowerShell request and a settings file).
  // eslint-disable-next-line no-control-regex
  .regex(/^(bundled|sapi|onecore|mac|own|draft|fake):[^\u0000-\u001f]{1,190}$/, "must be a voice id");
export type VoiceId = z.output<typeof voiceIdSchema>;

export const readAloudVoiceSchema = z.object({
  id: voiceIdSchema,
  /** "Stuart Bell", "Microsoft Hazel", "Late night me". */
  name: z.string().min(1).max(80),
  group: z.enum(VOICE_GROUPS),
  /** "English (UK)"; "" when unknown. */
  language: z.string().max(60),
  /** Your voices: when it was made, ms since the Unix epoch (S-31 "Made 18 Dec"). Null for the others. */
  madeAt: z.number().int().nonnegative().nullable(),
  /** False while it can't read (for example Pocket TTS could not start); the group says why. */
  available: z.boolean(),
});
export type ReadAloudVoice = z.output<typeof readAloudVoiceSchema>;

/** One group's state: whether its voices can be used, and if not, the plain reason (S-31, X-18). */
export const voiceGroupStateSchema = z.object({
  available: z.boolean(),
  reason: z.string().max(400).nullable(),
});
export type VoiceGroupState = z.output<typeof voiceGroupStateSchema>;

// ---- Settings (S-31) ----

export const readAloudSettingsSchema = z.object({
  /** "Read aloud volume", 0 to 1: for every step; each step can be quieter. */
  volume: z.number().min(0).max(1).default(0.8),
  /** "Lower the music while reading". */
  duckMusic: z.boolean().default(true),
  /** "Usual voice": a voice id, or null for the first voice there is (Comes with ShowSteward first). */
  usualVoice: voiceIdSchema.nullable().default(null),
  /** "Usual speed": 0.5 to 2. New steps start with this voice and speed. */
  usualSpeed: z.number().min(L.minSpeed).max(L.maxSpeed).default(1),
  /** "Leave out links". */
  leaveOutLinks: z.boolean().default(true),
  /** "Cut long messages at", characters, at the last whole word before it. */
  cutAt: z.number().int().min(L.minCutAt).max(L.maxCutAt).default(L.defaultCutAt),
  /** "Shorten repeated emotes and letters". */
  shortenRepeats: z.boolean().default(true),
  /** "Most waiting at once": any more are skipped, and Activity lists them. */
  maxWaiting: z.number().int().min(L.minMaxWaiting).max(L.maxMaxWaiting).default(L.defaultMaxWaiting),
  /** X-19's "Not for this scene": OBS scenes left without the overlay on purpose, so S-31 doesn't warn about them. */
  notForScenes: z.array(z.string().max(200)).max(200).default([]),
});
export type ReadAloudSettings = z.output<typeof readAloudSettingsSchema>;

/** `readAloud.saveSettings`: fields left out keep their saved value. */
export const readAloudSettingsPatchSchema = z.object({
  volume: z.number().min(0).max(1).optional(),
  duckMusic: z.boolean().optional(),
  usualVoice: voiceIdSchema.nullable().optional(),
  usualSpeed: z.number().min(L.minSpeed).max(L.maxSpeed).optional(),
  leaveOutLinks: z.boolean().optional(),
  cutAt: z.number().int().min(L.minCutAt).max(L.maxCutAt).optional(),
  shortenRepeats: z.boolean().optional(),
  maxWaiting: z.number().int().min(L.minMaxWaiting).max(L.maxMaxWaiting).optional(),
});
export type ReadAloudSettingsPatch = z.output<typeof readAloudSettingsPatchSchema>;

// ---- A Read aloud step (S-13, S-10, S-17) ----

export const READ_MODES = ["message", "words"] as const;
export type ReadMode = (typeof READ_MODES)[number];

/**
 * One Read aloud step, the same in commands, rules and alerts. These are also the rule action's
 * params (`READ_ALOUD_ACTION`), with `minAmount` for alerts.
 */
export const readAloudStepSchema = z.object({
  /** A voice id, or null for "Your usual voice", which follows S-31. */
  voice: voiceIdSchema.nullable(),
  /** 0.5 to 2. */
  speed: z.number().min(L.minSpeed).max(L.maxSpeed),
  /** 0 to 1, of the Read aloud volume (S-31). */
  volume: z.number().min(0).max(1),
  /**
   * "message": what the viewer wrote: a command's {input} (S-13 "What they typed"), otherwise
   * {message} (S-10, S-17 "Their message"); a cheer's cheermotes ("Cheer500") are never read.
   * "words": `text`, with variables filled in (S-13 "Words of my own").
   */
  read: z.enum(READ_MODES),
  text: z.string().max(L.maxTextLength),
});
export type ReadAloudStep = z.output<typeof readAloudStepSchema>;

/** S-10 "Only for at least N bits": an alert's reading only when the event's number is at least `min`. */
export const readAloudMinAmountSchema = z.object({ field: z.enum(AMOUNT_FIELDS), min: z.number().min(0).max(1_000_000_000) });
export type ReadAloudMinAmount = z.output<typeof readAloudMinAmountSchema>;

/** The rule action's params. Missing fields take the defaults: usual voice, speed 1, volume 1, their message. */
export const readAloudParamsSchema = readAloudStepSchema.extend({
  minAmount: readAloudMinAmountSchema.nullable().default(null),
});
export type ReadAloudParams = z.output<typeof readAloudParamsSchema>;

/** A step as a new one starts (S-13 ticking "Read aloud"): the usual voice and speed, full volume, their message. */
export function defaultReadAloudStep(settings?: Pick<ReadAloudSettings, "usualSpeed">): ReadAloudStep {
  return { voice: null, speed: settings?.usualSpeed ?? 1, volume: 1, read: "message", text: "" };
}

/** An alert's Read aloud section (S-10): the step, with "Only for at least N" for alerts with an amount. */
export const alertReadAloudSchema = readAloudStepSchema.extend({
  /** S-10 "Only for": the fewest bits, gifts or money that is read; null reads every one. */
  minAmount: z.number().min(0).max(1_000_000_000).nullable(),
});
export type AlertReadAloud = z.output<typeof alertReadAloudSchema>;

// ---- Where it is used, and what has gone wrong (S-31 "Used by", X-18, X-19) ----

export const readAloudUseSchema = z.object({
  /** The rule's id (a command's and an alert's id are their rule's id). */
  ruleId: z.string().max(64),
  /** "!tts", "Say it out loud", "Cheer alert". */
  name: z.string().max(120),
  kind: z.enum(["command", "alert", "rule"]),
  /** The step's voice (null: the usual voice). A rule with several steps is listed once per voice. */
  voice: voiceIdSchema.nullable(),
});
export type ReadAloudUse = z.output<typeof readAloudUseSchema>;

/** X-18 "A voice that has gone": a voice on this PC a step uses is no longer there; those steps read with the usual voice. */
export const goneVoiceSchema = z.object({
  id: voiceIdSchema,
  name: z.string().max(80),
  uses: z.array(readAloudUseSchema).max(500),
});
export type GoneVoice = z.output<typeof goneVoiceSchema>;

/** X-19: can viewers hear Read aloud? */
export const readAloudOverlayStateSchema = z.object({
  /** An overlay page is connected to ShowSteward (OBS has the browser source loaded). */
  connected: z.boolean(),
  /** "ShowSteward Overlay" is muted in OBS's mixer; null when OBS isn't connected. */
  muted: z.boolean().nullable(),
  /** The scene on stream now, and whether the overlay is in it (`hidden`: but its eye is off in OBS); null when OBS isn't connected. */
  onAir: z.object({ scene: z.string().max(200), hasOverlay: z.boolean(), hidden: z.boolean().optional() }).nullable(),
  /** "Leave it muted": the muted warning is off until the next time the stream goes live. */
  mutedWarningOff: z.boolean(),
  /** "Not for this scene" was chosen for the scene on stream now, so S-31 doesn't warn that the overlay isn't in it. */
  sceneWarningOff: z.boolean(),
});
export type ReadAloudOverlayState = z.output<typeof readAloudOverlayStateSchema>;

export const READ_ALOUD_SKIP_REASONS = ["too-many", "overlay-away", "overlay-hidden", "no-voices", "nothing-left", "failed"] as const;
export type ReadAloudSkipReason = (typeof READ_ALOUD_SKIP_REASONS)[number];

/** X-18 "What Activity shows": "Didn't read !tts from alexplays: no voices". */
export const readAloudActivitySchema = z.object({
  id: z.string().max(64),
  at: z.number().int().nonnegative(),
  reason: z.enum(READ_ALOUD_SKIP_REASONS),
  /** The whole line, ready to show. */
  text: z.string().max(300),
});
export type ReadAloudActivity = z.output<typeof readAloudActivitySchema>;

/** `readAloud.get` and the `readAloud.state` topic: everything S-31 and the dashboard show. */
export const readAloudStateSchema = z.object({
  settings: readAloudSettingsSchema,
  /** Every voice, in S-31's order: Comes with ShowSteward, On this PC, Your voices. */
  voices: z.array(readAloudVoiceSchema).max(500),
  groups: z.object({ bundled: voiceGroupStateSchema, system: voiceGroupStateSchema, own: voiceGroupStateSchema }),
  /** The voice "Your usual voice" reads with now (the setting, or the first voice there is); null with no voices. */
  usualVoice: readAloudVoiceSchema.nullable(),
  /** Voices are being looked for (start-up, "Look again"). */
  looking: z.boolean(),
  /** S-31 "Used by". */
  uses: z.array(readAloudUseSchema).max(1000),
  /** X-18: voices on this PC that steps use and that have gone, shown once each. */
  gone: z.array(goneVoiceSchema).max(50),
  overlay: readAloudOverlayStateSchema,
  /** What is being read on stream now ("!tts · alexplays"), or null. */
  reading: z.object({ label: z.string().max(200), test: z.boolean() }).nullable(),
  /** Readings waiting for their turn. */
  waiting: z.number().int().nonnegative(),
  /**
   * Read aloud is paused (the dashboard, a deck or hotkey, or a mod): nothing is read until it is resumed, and a reading
   * cut off by the pause is read again from the start. Not kept across a restart. Older Cores send none.
   */
  paused: z.boolean().optional(),
  /** Skipped readings, newest first (X-18, X-19 "Activity lists them"). */
  activity: z.array(readAloudActivitySchema).max(L.maxActivity),
});
export type ReadAloudState = z.output<typeof readAloudStateSchema>;

/** `readAloud.pause`'s params and answer: paused or not. A `type`, not an interface, for the contract's size (lessons 199, 235). */
export type ReadAloudPause = { paused: boolean };
export const readAloudPauseSchema: z.ZodType<ReadAloudPause, ReadAloudPause> = z.object({ paused: z.boolean() });

// ---- Hearing it (S-31 Test, Listen, Test in OBS; S-13 and S-10 Listen) ----

/** `readAloud.cleanUp` (S-31 "Try it", the "Read as:" lines): the text as it would be read. Makes no sound. */
export const readAloudCleanUpParamsSchema = z.object({
  text: z.string().max(4000),
  /** Leave out a cheer's cheermotes ("Cheer500"), as an alert reading a cheer does. */
  cheer: z.boolean().optional(),
});
export const readAloudCleanUpResultSchema = z.object({
  /** After the clean-up the streamer sees ("soo good!! PogChamp PogChamp PogChamp check"); "" when nothing is left. */
  said: z.string().max(4000),
});

/**
 * `readAloud.say`: reads a line with a voice.
 * - "here": made on this PC and served at /assets/<asset> for the window to play once (Test, Listen). Never on stream.
 * - "obs": read on the overlay in OBS as a test, after any alert in front of it (Test in OBS).
 */
export const readAloudSayParamsSchema = z.object({
  text: z.string().min(1).max(4000),
  /** A voice id (a draft from S-32 too), or null for the usual voice. */
  voice: voiceIdSchema.nullable(),
  /** Null: the usual speed. */
  speed: z.number().min(L.minSpeed).max(L.maxSpeed).nullable(),
  where: z.enum(["here", "obs"]),
  /** 0 to 1 of the Read aloud volume, as a step's. Default 1. */
  volume: z.number().min(0).max(1).optional(),
  /** Clean up first, as every step does. Default true; a voice sample reads as it is. */
  clean: z.boolean().optional(),
});
export const readAloudSayResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** "here": the one-off id to play from /assets/<asset>; null for "obs". */
    asset: z.string().max(80).nullable(),
    /** What was read, after the clean-up. */
    said: z.string().max(4000),
    /** The audio's length. */
    seconds: z.number().nonnegative(),
    /** How long making it took, ms. */
    ms: z.number().int().nonnegative(),
  }),
  z.object({ ok: z.literal(false), reason: z.string().max(600) }),
]);
export type ReadAloudSayResult = z.output<typeof readAloudSayResultSchema>;

// ---- Making your own voice (S-32) ----

/** The ids the Core uses for a recording being made. */
export const takeIdSchema = z.string().regex(/^take-[0-9a-f-]{36}$/, "must be a take id");

export const readAloudTakeBeginParamsSchema = z.object({
  sampleRate: z
    .number()
    .int()
    .refine((r) => L.sampleRates.includes(r), "must be a usual sample rate"),
});
export const readAloudTakeAppendParamsSchema = z.object({
  take: takeIdSchema,
  /** 16-bit little-endian mono samples, base64. */
  pcm: z.string().max(L.maxChunkBase64),
});

/** S-32's checks on a take: loud enough, at least 10 seconds of talking, not much noise behind it. */
export const takeCheckSchema = z.object({
  /** The whole take. */
  seconds: z.number().nonnegative(),
  /** Time with talking in it. */
  speechSeconds: z.number().nonnegative(),
  loudEnough: z.boolean(),
  longEnough: z.boolean(),
  quietBehind: z.boolean(),
  /** The first problem, in S-32's order (too quiet, too short, too noisy), or null for "Ready to use". */
  problem: z.enum(["quiet", "short", "noisy"]).nullable(),
});
export type TakeCheck = z.output<typeof takeCheckSchema>;

export const readAloudVoiceMakeResultSchema = z.discriminatedUnion("ok", [
  /** `voice` is a draft ("draft:<uuid>"), usable in readAloud.say until saved or discarded. */
  z.object({ ok: z.literal(true), voice: voiceIdSchema, ms: z.number().int().nonnegative() }),
  z.object({ ok: z.literal(false), reason: z.string().max(600) }),
]);

export const voiceNameSchema = z.string().max(L.maxVoiceName * 4);
export const readAloudVoiceSaveParamsSchema = z.object({ voice: voiceIdSchema, name: voiceNameSchema });
export const readAloudVoiceTargetSchema = z.object({ voice: voiceIdSchema });

// ---- On the overlay ----

export const READ_ALOUD_FEED_EVENTS = {
  /** Plays a reading: payload readAloudPlayPayloadSchema. */
  play: "overlay.read_aloud.play",
  /** Ends the reading with this id now (Skip). Payload `{ id }`. */
  stop: "overlay.read_aloud.stop",
} as const;

/** The ids the Core serves a reading under, at /assets/<id>. Never a path. */
export const READ_ALOUD_ASSET_ID = /^tts-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const readAloudPlayPayloadSchema = z.strictObject({
  id: z.string().min(1).max(64),
  /** The WAV on the overlay server (/assets/<asset>). */
  asset: z.string().regex(READ_ALOUD_ASSET_ID, "must be a reading id"),
  durationMs: z.number().int().min(1).max(L.maxReadingMs),
  /** Already the Read aloud volume times the step's, 0 to 1. The page's master volume still applies. */
  volume: z.number().min(0).max(1),
  test: z.boolean().default(false),
  /** Decision 61: carried on from another layout's page when the scene changed, from this far in, ms. */
  startAtMs: z.number().int().min(0).max(L.maxReadingMs).optional(),
});
export type ReadAloudPlayPayload = z.output<typeof readAloudPlayPayloadSchema>;

export function parseReadAloudPlay(raw: unknown): Result<ReadAloudPlayPayload> {
  const parsed = readAloudPlayPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data) : fail(`read aloud play: ${parsed.error.issues[0]?.message ?? "not valid"}`);
}

export function parseReadAloudStop(raw: unknown): Result<string> {
  const parsed = z.strictObject({ id: z.string().min(1).max(64) }).safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail("read aloud stop: needs the reading's id");
}
