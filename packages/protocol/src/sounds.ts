/**
 * Sounds (S-56 to S-59, O-30, O-31, D-54, SP-01 and SP-02; decision record 66): sounds and short videos viewers
 * play by typing `#name` at the start of a chat message.
 *
 * - Everyone in chat can play every sound; each sound has its own wait between plays. A sound can have a Coins
 *   price (taken only when it goes into the queue) and a channel point reward ShowSteward makes, which plays it
 *   whatever the wait and is refunded when it can't play.
 * - Sounds wait their turn in the Alerts lane with follows and subs, with a small alert "{user} played {sound}"
 *   (O-30). A video's picture shows only in a Sounds widget in the layout on air (O-31); its sound always plays.
 * - A play turned away (waiting between plays, too many waiting, off stream) gets no reply in chat. Only a price
 *   that can't be paid is answered, as for commands.
 * - `#sounds` answers with the link to a read-only page the relay carries (SP-01), listing the sounds that are
 *   on, free and played by typing #. The relay keeps one copy of that list.
 *
 * Settings: the sounds and their settings are the `sounds` area (no viewer's name in it). How often each was
 * played and by whom last is `sound-plays`, and the list page's switch is `sounds-page`; neither leaves this PC
 * in a set-up file, and `sound-plays` stays out of support bundles.
 */
import { z } from "zod";
import { assetIdSchema } from "./animation.js";
import { currencyIdSchema } from "./points.js";
import { SOUND_NAME, SOUNDS_PAGE_LIMITS } from "./relay.js";

export const SOUNDS_LIMITS = {
  /** The most sounds of the streamer's own (S-56 "Up to 500 sounds"). */
  sounds: SOUNDS_PAGE_LIMITS.sounds,
  /** A name: letters, numbers and dashes, up to 25. */
  name: 25,
  /** A sound plays up to 30 seconds, a video up to 15. */
  soundMs: 30_000,
  videoMs: 15_000,
  /** A sound file up to 10 MB, a video up to 50 MB. */
  soundBytes: 10 * 1024 * 1024,
  videoBytes: 50 * 1024 * 1024,
  /** Videos up to 1920 x 1080. */
  videoWidth: 1920,
  videoHeight: 1080,
  /** The longest wait between plays: a day. */
  waitSeconds: SOUNDS_PAGE_LIMITS.waitSeconds,
  /** The small alert's words (S-57 "21 of 80 characters"), and #sounds' answer. */
  alertText: 80,
  answer: 300,
  /** Most sounds waiting at once (S-58). */
  queue: 20,
  /** A Coins price. */
  price: 1_000_000_000,
  /** Twitch's own limits on a reward. */
  rewardTitle: 45,
  rewardCost: 1_000_000_000,
  /** The shortest part a sound may play, ms. */
  minPartMs: 100,
  /** Chat marks kept for the dashboard (D-54). */
  marks: 200,
  /** The file's name as shown under the sound's name. */
  fileName: 120,
} as const;

/** S-59's groups, in the order they are shown. A starter sound has one; once added it is an ordinary sound with none. */
export const SOUND_STARTER_GROUPS = ["Reactions", "Funny", "Game", "Animals", "Music", "Spooky", "Things"] as const;
export type SoundStarterGroup = (typeof SOUND_STARTER_GROUPS)[number];

export const soundNameSchema = z.string().regex(SOUND_NAME, "Use letters, numbers and dashes, up to 25.");
/** ShowSteward's own word: "#sounds" answers with the link to the list page. */
export const SOUNDS_WORD = "sounds";
/** The id of one sound. */
export const soundIdSchema = z.string().regex(/^[a-z0-9]{6,32}$/, "not a sound id");

/** S-58 "Where it shows": the small alert's corner in the Alerts element of the layout on air. */
export const SOUND_ALERT_PLACES = ["top-left", "top", "top-right", "bottom-left", "bottom-right"] as const;
export type SoundAlertPlace = (typeof SOUND_ALERT_PLACES)[number];

/** The small alert: as long as the sound, at least 3 seconds and at most 8 (S-58 "How long it stays"). */
export const SOUND_ALERT_MS = { min: 3000, max: 8000 } as const;
/** The small alert's words: {user}, {sound} (with its #) and {count}. */
export const SOUND_ALERT_WORDS = ["user", "sound", "count"] as const;
/** #sounds' answer: {link} (the sounds' names while the list page is off), {user} and {count}. */
export const SOUND_ANSWER_WORDS = ["link", "user", "count"] as const;

// ---------------------------------------------------------------- one sound

const whole = (min: number, max: number, what: string) =>
  z
    .number()
    .int(`${what}: write a whole number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`)
    .min(min, `${what}: write a whole number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`)
    .max(max, `${what}: write a whole number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`);

const soundPriceShape = z.strictObject({
  on: z.boolean(),
  amount: whole(1, SOUNDS_LIMITS.price, "The price"),
  currency: currencyIdSchema,
});
export type SoundPrice = z.output<typeof soundPriceShape>;

/** S-57 "A channel point reward for it". `id`: the reward ShowSteward made on Twitch; null until Done sends it. */
const soundRewardShape = z.strictObject({
  on: z.boolean(),
  id: z.string().min(1).max(64).nullable(),
  title: z.string().max(SOUNDS_LIMITS.rewardTitle, `A reward's name can be up to ${SOUNDS_LIMITS.rewardTitle} characters.`),
  cost: whole(1, SOUNDS_LIMITS.rewardCost, "The cost"),
});
export type SoundReward = z.output<typeof soundRewardShape>;

/** Where a sound came from, for the line under its name: its file, "Starter sound", or "was !rimshot". */
const soundOriginShape = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("own") }),
  z.strictObject({ kind: z.literal("starter"), name: soundNameSchema }),
  z.strictObject({ kind: z.literal("command"), word: z.string().regex(/^[a-z0-9_]{1,50}$/) }),
]);
export type SoundOrigin = z.output<typeof soundOriginShape>;

const soundShape = z.strictObject({
  id: soundIdSchema,
  name: soundNameSchema,
  on: z.boolean(),
  /** The file: one of the streamer's in the media library, or a built-in starter sound. */
  asset: assetIdSchema,
  /** The file's name as shown: "airhorn.wav". */
  fileName: z.string().max(SOUNDS_LIMITS.fileName),
  kind: z.enum(["sound", "video"]),
  /** The file's length, ms. */
  fileMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 60 * 1000),
  /** "The part that plays": from and to, ms into the file. */
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(1),
  /** Its own volume, then the dashboard's Alert sounds volume. */
  volumePercent: whole(0, 100, "The volume"),
  /** Wait between plays, for everyone. */
  waitSeconds: whole(0, SOUNDS_LIMITS.waitSeconds, "The wait"),
  /** "Play it by typing #name": off, only its reward plays it, and it isn't on the list page. */
  chat: z.boolean(),
  price: soundPriceShape,
  reward: soundRewardShape,
  /** "Show the small alert" and its words. */
  alert: z.strictObject({
    on: z.boolean(),
    text: z.string().max(SOUNDS_LIMITS.alertText, `The small alert's words can be up to ${SOUNDS_LIMITS.alertText} characters.`),
  }),
  origin: soundOriginShape,
  /** When it was added, ms since the Unix epoch. */
  addedAt: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface Sound extends z.output<typeof soundShape> {}
export const soundSchema: z.ZodType<Sound, Sound> = soundShape;

// ---------------------------------------------------------------- the settings (S-58)

const soundsSettingsShape = z.strictObject({
  /** Sounds' own switch: off, a #name does nothing, #sounds gets no answer and the sounds' rewards are paused. */
  on: z.boolean(),
  /** "Wait for a new sound". */
  waitSeconds: whole(0, SOUNDS_LIMITS.waitSeconds, "The wait"),
  /** "Only while I'm live". */
  liveOnly: z.boolean(),
  /** "Most sounds waiting at once": counts sounds from chat only. */
  queueMost: whole(1, SOUNDS_LIMITS.queue, "Most sounds waiting"),
  /** "Lower the music while a sound plays" (by the music's own dip, the same as alerts'). */
  duckMusic: z.boolean(),
  /** The small alert for a new sound, and where it shows. */
  alert: z.strictObject({
    on: z.boolean(),
    text: z.string().max(SOUNDS_LIMITS.alertText, `The small alert's words can be up to ${SOUNDS_LIMITS.alertText} characters.`),
    place: z.enum(SOUND_ALERT_PLACES),
  }),
  /** "#sounds answers" and "Wait between answers". */
  answer: z.strictObject({
    text: z.string().max(SOUNDS_LIMITS.answer, `The answer can be up to ${SOUNDS_LIMITS.answer} characters.`),
    waitSeconds: whole(0, SOUNDS_LIMITS.waitSeconds, "The wait"),
  }),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface SoundsSettings extends z.output<typeof soundsSettingsShape> {}
export const soundsSettingsSchema: z.ZodType<SoundsSettings, SoundsSettings> = soundsSettingsShape;

/** As drawn in S-58: on, 30 seconds, only while live, at most 3 waiting, the music lowered, the small alert top left. */
export const SOUNDS_STARTING_SETTINGS: SoundsSettings = {
  on: true,
  waitSeconds: 30,
  liveOnly: true,
  queueMost: 3,
  duckMusic: true,
  alert: { on: true, text: "{user} played {sound}", place: "top-left" },
  answer: { text: "Sounds you can play: {link}", waitSeconds: 30 },
};

/** The words a new reward is called and costs (S-57: "named after the sound ("#airhorn") and costing 500 until changed"). */
export const SOUND_REWARD_COST = 500;
export const soundRewardTitle = (name: string): string => `#${name}`;

/** The line a price that can't be paid gets, as for commands: {user} {price} {currency} {balance}. */
export const soundPriceLine = (name: string): string => `@{user} #${name} costs {price} {currency} and you have {balance}.`;

// ---------------------------------------------------------------- the state windows see

/** One sound as S-56 lists it. */
const soundViewShape = z.object({
  sound: soundSchema,
  /** S-56 Plays: every time it went into the queue, from chat, a reward or Replay. Tests are not counted. */
  plays: z.number().int().nonnegative(),
  /** S-57 "Last by mossy_owl at 20:38"; null when never played. */
  last: z.object({ by: z.string().max(100), at: z.number().int().nonnegative() }).nullable(),
  /** Why it can't be played now, for the row; null when it can. ("The file is no longer in your media library.") */
  problem: z.string().max(300).nullable(),
  /** Whether its reward is on Twitch as saved; false: "Not on Twitch yet" (Done sends it). */
  rewardSent: z.boolean(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface SoundView extends z.output<typeof soundViewShape> {}
export const soundViewSchema: z.ZodType<SoundView, SoundView> = soundViewShape;

/** S-56-moved: what the one-time move of commands that only played a sound did, until Got it. */
const soundsMovedShape = z.object({
  at: z.number().int().nonnegative(),
  moved: z
    .array(
      z.object({
        word: z.string().max(50),
        name: soundNameSchema,
        /** "Same wait, 30 s. Free." or "Was for Subs; sounds are for everyone. It was off, so it stays off." */
        note: z.string().max(200),
        /** The note is a warning (amber): who could use it changed. */
        warn: z.boolean(),
      }),
    )
    .max(SOUNDS_LIMITS.sounds),
});
export type SoundsMoved = z.output<typeof soundsMovedShape>;

/** The list page (S-58, SP-01). */
const soundsPageShape = z.object({
  /** "A page listing your sounds" is switched on. */
  on: z.boolean(),
  /** Whether the relay is online, so the switch can be used ("Works once ShowSteward's relay is online"). */
  available: z.boolean(),
  /** "showsteward.com/sounds/comedymonkey"; null with no channel signed in. */
  address: z.string().max(200).nullable(),
  /** How many sounds the page lists: on, free and played by typing #. */
  listed: z.number().int().nonnegative(),
  /** "Your list page may be out of date": the relay isn't answering; null when it is up to date. */
  problem: z.string().max(300).nullable(),
});
export type SoundsPage = z.output<typeof soundsPageShape>;

/** S-57 "Where the video shows" and S-58 "Videos": each layout, whether it has a Sounds widget and where, and whether it is on air. */
const soundsLayoutShape = z.object({
  id: z.string().max(64),
  name: z.string().max(100),
  /** "bottom right"; null when it has no Sounds widget. */
  widget: z.string().max(40).nullable(),
  onAir: z.boolean(),
});

const soundsStateShape = z.object({
  settings: soundsSettingsSchema,
  sounds: z.array(soundViewSchema).max(SOUNDS_LIMITS.sounds),
  page: soundsPageShape,
  moved: soundsMovedShape.nullable(),
  layouts: z.array(soundsLayoutShape).max(50),
  /** How many of the starter sounds are added (S-58 "11 added"), and how many there are. */
  starters: z.object({ added: z.number().int().nonnegative(), all: z.number().int().nonnegative() }),
  /** The channel's live state, for "Only while I'm live". Null when not known. */
  live: z.boolean().nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface SoundsState extends z.output<typeof soundsStateShape> {}
export const soundsStateSchema: z.ZodType<SoundsState, SoundsState> = soundsStateShape;

// ---------------------------------------------------------------- methods

/**
 * `sounds.save`: a new sound (no id) or a change to one. `fromCommand`: S-13's "Make it a sound": the command
 * (its rule id) is deleted once the sound is saved. The reward is not sent to Twitch here: `sounds.sendReward` does
 * that when Done is pressed.
 */
const soundsSaveParamsShape = z.object({
  sound: soundShape.omit({ id: true, addedAt: true }).extend({ id: soundIdSchema.optional() }),
  fromCommand: z.string().min(1).max(64).optional(),
});
export type SoundInput = Omit<Sound, "id" | "addedAt"> & { id?: string | undefined };
export type SoundsSaveParams = { sound: SoundInput; fromCommand?: string | undefined };
export const soundsSaveParamsSchema: z.ZodType<SoundsSaveParams, SoundsSaveParams> = soundsSaveParamsShape;

export type SoundsTargetParams = { id: string };
export const soundsTargetParamsSchema: z.ZodType<SoundsTargetParams, SoundsTargetParams> = z.object({ id: soundIdSchema });
export type SoundsSwitchParams = { id: string; on: boolean };
export const soundsSwitchParamsSchema: z.ZodType<SoundsSwitchParams, SoundsSwitchParams> = z.object({ id: soundIdSchema, on: z.boolean() });
export type SoundsSaveSettingsParams = { settings: SoundsSettings };
export const soundsSaveSettingsParamsSchema: z.ZodType<SoundsSaveSettingsParams, SoundsSaveSettingsParams> = z.object({ settings: soundsSettingsSchema });
export type SoundsPageParams = { on: boolean };
export const soundsPageParamsSchema: z.ZodType<SoundsPageParams, SoundsPageParams> = z.object({ on: z.boolean() });

/** `id`: the sound added or changed; null for the others. */
export type SoundsResult = { ok: true; state: SoundsState; id: string | null; message: string } | { ok: false; state: SoundsState; reason: string };
export const soundsResultSchema: z.ZodType<SoundsResult, SoundsResult> = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: soundsStateSchema, id: soundIdSchema.nullable(), message: z.string().max(300) }),
  z.object({ ok: z.literal(false), state: soundsStateSchema, reason: z.string().max(600) }),
]);

/**
 * `sounds.checkName`: why a name can't be used, as S-57 words it; null when it can. `id`: the sound being changed.
 * `command`: the command (its rule id) being made into this sound (S-13 "Make it a sound"), whose own word doesn't count.
 */
export type SoundsNameParams = { name: string; id?: string | undefined; command?: string | undefined };
export const soundsNameParamsSchema: z.ZodType<SoundsNameParams, SoundsNameParams> = z.object({
  name: z.string().max(200),
  id: soundIdSchema.optional(),
  command: z.string().min(1).max(64).optional(),
});
/** `clash`: another sound's id when that is the reason ("open #airhorn"); `command`: the command's rule id ("rename !hype"). */
export type SoundsNameCheck = { problem: string | null; clash: string | null; command: string | null; suggest: string | null };
export const soundsNameCheckSchema: z.ZodType<SoundsNameCheck, SoundsNameCheck> = z.object({
  problem: z.string().max(300).nullable(),
  clash: soundIdSchema.nullable(),
  command: z.string().max(64).nullable(),
  suggest: soundNameSchema.nullable(),
});

/** `sounds.fileFacts`: what S-57 says about a file before it is used, from the media library. */
export type SoundsFileParams = { asset: string };
export const soundsFileParamsSchema: z.ZodType<SoundsFileParams, SoundsFileParams> = z.object({ asset: assetIdSchema });
const soundFileFactsShape = z.object({
  asset: assetIdSchema,
  fileName: z.string().max(SOUNDS_LIMITS.fileName),
  kind: z.enum(["sound", "video"]).nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  bytes: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  /** Too big, not a sound or a video, no sound in it: it can't be used ("This video is too big to use: 180 MB"). */
  refused: z.object({ title: z.string().max(200), text: z.string().max(400) }).nullable(),
  /** Longer than it may play: the first part is chosen ("This video is 42 seconds long"). */
  trimmed: z.object({ title: z.string().max(200), text: z.string().max(400) }).nullable(),
  /** A name made from the file's name: Air Horn (2).wav becomes air-horn-2, with a number if it is taken. */
  name: soundNameSchema,
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface SoundFileFacts extends z.output<typeof soundFileFactsShape> {}
export const soundFileFactsSchema: z.ZodType<SoundFileFacts, SoundFileFacts> = soundFileFactsShape;

/** One starter sound, as S-59 lists it. */
const soundStarterShape = z.object({
  name: soundNameSchema,
  group: z.enum(SOUND_STARTER_GROUPS),
  asset: assetIdSchema,
  durationMs: z.number().int().nonnegative(),
  /** Already added (one of the streamer's sounds came from it): "Added". */
  added: z.boolean(),
  /** The name it would get, when the streamer has a sound or command of its name ("#airhorn-2"); null when its own. */
  addedAs: soundNameSchema.nullable(),
});
export type SoundStarter = z.output<typeof soundStarterShape>;
export type SoundStarters = { starters: SoundStarter[] };
export const soundStartersSchema: z.ZodType<SoundStarters, SoundStarters> = z.object({ starters: z.array(soundStarterShape).max(200) });
export type SoundsAddStartersParams = { names: string[] };
export const soundsAddStartersParamsSchema: z.ZodType<SoundsAddStartersParams, SoundsAddStartersParams> = z.object({
  names: z.array(soundNameSchema).min(1).max(200),
});

/** `sounds.test`: plays now on the overlay, skipping the queue and the wait, costing nothing. No id: the most played (D-21 "A sound"). */
export type SoundsTestParams = { id?: string | undefined };
export const soundsTestParamsSchema: z.ZodType<SoundsTestParams, SoundsTestParams> = z.object({ id: soundIdSchema.optional() });
export type SoundsTestResult = { ok: boolean; message: string };
export const soundsTestResultSchema: z.ZodType<SoundsTestResult, SoundsTestResult> = z.object({ ok: z.boolean(), message: z.string().max(600) });

// ---------------------------------------------------------------- chat marks (D-54)

/**
 * The marks the dashboard's chat panel shows beside a message that named a sound: played, in the queue (with
 * its place), waiting between plays (seconds left), or turned away (why). Never in Twitch's chat. A # with no
 * sound of that name gets no mark.
 */
const soundMarkShape = z.object({
  messageId: z.string().min(1).max(64),
  name: soundNameSchema,
  mark: z.enum(["played", "queued", "waiting", "away"]),
  /** "queued": its place in the queue, 1 for next. */
  place: z.number().int().positive().nullable(),
  /** "waiting": seconds of its wait left. */
  seconds: z.number().int().nonnegative().nullable(),
  /** "away": why ("queue full", "off stream", "costs 100 Coins"). */
  why: z.string().max(100).nullable(),
});
export type SoundMark = z.output<typeof soundMarkShape>;
export type SoundMarks = { marks: SoundMark[] };
export const soundMarksSchema: z.ZodType<SoundMarks, SoundMarks> = z.object({ marks: z.array(soundMarkShape).max(SOUNDS_LIMITS.marks) });

// ---------------------------------------------------------------- the overlay (O-30, O-31)

/**
 * A sound played on the overlay page (O-30, O-31), in the layout on air. The page plays the file's sound through
 * its audio graph on the Alert sounds volume (silent while alert sounds are muted), shows the small alert in the
 * Alerts element at `alert.place` (when `alert` is given), and a video's picture in the layout's Sounds widget,
 * when it has one. It stops by itself after `durationMs`, or at SOUNDS_FEED_EVENTS.stop.
 */
/** The event a sound's play waits in the alert queue with (never on the bus): the queue's eventType, counted as sounds in "4 held: 1 alert, 3 sounds". */
export const SOUNDS_PLAY_EVENT = "sounds.play";

export const SOUNDS_FEED_EVENTS = {
  play: "overlay.sounds.play",
  /** Stops it now: its sound, small alert and video together. Payload `{ id }`. */
  stop: "overlay.sounds.stop",
} as const;

const soundsPlayShape = z.strictObject({
  id: z.string().min(1).max(64),
  asset: assetIdSchema,
  kind: z.enum(["sound", "video"]),
  /** From this far into the file, ms, for this long. */
  startMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 60 * 1000),
  durationMs: z.number().int().min(SOUNDS_LIMITS.minPartMs).max(SOUNDS_LIMITS.soundMs),
  volume: z.number().min(0).max(1),
  /** The small alert, with its words filled in; null: "Show the small alert" is off. */
  alert: z
    .strictObject({
      /** Who played it, as shown in bold in `text` ("mossy_owl"). */
      user: z.string().max(100),
      /** The whole line, filled in: "mossy_owl played #bonk". The page shows `user` in bold and `name` in the accent colour. */
      text: z.string().max(SOUNDS_LIMITS.alertText + 200),
      place: z.enum(SOUND_ALERT_PLACES),
      /** How long it shows, ms: the sound's length, at least 3 seconds and at most 8. */
      showMs: z.number().int().min(SOUND_ALERT_MS.min).max(SOUND_ALERT_MS.max),
    })
    .nullable(),
  /** The sound's name with its #, for the line under a video ("#bonk"), and who played it. */
  name: z.string().max(SOUNDS_LIMITS.name + 1),
  by: z.string().max(100),
  test: z.boolean().default(false),
  /** Decision 61: carried on from another layout's page when the scene changed, from this far in, ms. */
  startAtMs: z.number().int().min(0).max(SOUNDS_LIMITS.soundMs).optional(),
});
export type SoundsPlayPayload = z.output<typeof soundsPlayShape>;
export const soundsPlayPayloadSchema: z.ZodType<SoundsPlayPayload, z.input<typeof soundsPlayShape>> = soundsPlayShape;

// The list page (SP-01): soundsPageListSchema is in relay.ts, which the relay imports on its own.

/** The list page's address for a channel, as drawn in S-58: "showsteward.com/sounds/comedymonkey" (served by the relay). */
export const soundsPageAddress = (channel: string): string => `showsteward.com/sounds/${channel}`;
