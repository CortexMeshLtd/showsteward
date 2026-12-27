/**
 * The pre-show check (mock-ups D-41, D-43 and S-39; decision record 55): one press says ready, or what isn't.
 *
 * - The Core looks and words every line. It changes nothing until the streamer presses a line's button
 *   (`preshow.fix`), and it never keeps what a microphone hears: OBS says only how loud it is.
 * - It runs from its button and when a show is started (shows.ts). Reminders never count against ready.
 */
import { z } from "zod";
import { showIdSchema } from "./shows.js";
import { twitchFeatureSchema } from "./twitch.js";

export const PRESHOW_LIMITS = { reminders: 20, reminder: 60, lines: 40 } as const;
/** How long the check listens to the microphone. */
export const PRESHOW_LISTEN_MS = 5_000;
/** A check older than this says when it was made, and no longer that all is ready. */
export const PRESHOW_STALE_MS = 30 * 60_000;
/** A window that listens asks again at least this often (`preshow.listen`), or it counts as gone. */
export const PRESHOW_LISTEN_AGAIN_MS = 4_000;

/** What it looks at, in S-39's order. Each can be switched off; one the streamer doesn't use is left out by itself. */
export const PRESHOW_KINDS = ["obs", "microphone", "stream-info", "alerts", "music", "donations"] as const;
export const preshowKindSchema = z.enum(PRESHOW_KINDS);
export type PreshowKind = z.output<typeof preshowKindSchema>;

export const reminderIdSchema = z.string().regex(/^rm-[a-z0-9]{6,20}$/, "not an id");
export const preshowReminderSchema = z.strictObject({
  id: reminderIdSchema,
  text: z.string().trim().min(1, "Write the reminder.").max(PRESHOW_LIMITS.reminder),
});
export type PreshowReminder = z.output<typeof preshowReminderSchema>;

/** Settings area "preshow". */
export const preshowSettingsSchema = z
  .strictObject({
    looksAt: z.strictObject({
      obs: z.boolean(),
      microphone: z.boolean(),
      "stream-info": z.boolean(),
      alerts: z.boolean(),
      music: z.boolean(),
      donations: z.boolean(),
    }),
    /** The OBS input's name; null: the one OBS's audio settings name first. */
    microphone: z.string().min(1).max(256).nullable(),
    reminders: z.array(preshowReminderSchema).max(PRESHOW_LIMITS.reminders),
  })
  .refine((s) => new Set(s.reminders.map((r) => r.id)).size === s.reminders.length, "two reminders have the same id");
export type PreshowSettings = z.output<typeof preshowSettingsSchema>;

export const PRESHOW_STARTING_SETTINGS: PreshowSettings = {
  looksAt: { obs: true, microphone: true, "stream-info": true, alerts: true, music: true, donations: true },
  microphone: null,
  reminders: [],
};

/** Settings area "preshow-ticked". */
export const preshowTickedSchema = z.object({
  ticked: z.array(reminderIdSchema).max(PRESHOW_LIMITS.reminders),
  /** The stream they are ticked for; null until it starts. */
  stream: z.string().max(100).nullable(),
  /** Scenes of a show without the overlay or the music, which the streamer started with all the same: not asked about again. */
  leftOut: z
    .array(z.object({ what: z.enum(["overlay", "music"]), scene: z.string().max(256) }))
    .max(200)
    .default([]),
});
export type PreshowTicked = z.output<typeof preshowTickedSchema>;

/** "bad" (red): viewers would notice. "look" (amber): worth a look. */
export const preshowLineSchema = z.object({
  id: z.string().max(40),
  kind: preshowKindSchema,
  level: z.enum(["ok", "look", "bad", "waiting", "listening"]),
  title: z.string().max(200),
  detail: z.string().max(300).nullable(),
  /**
   * The one button beside it. "core": `preshow.fix` does it. The rest are the window's: "stream-info"
   * opens D-23, "allow" asks Twitch (`feature`), "studio" opens a Studio page (`route`), "open-obs" opens OBS.
   */
  fix: z
    .object({
      label: z.string().max(40),
      do: z.enum(["core", "stream-info", "allow", "studio", "open-obs"]),
      feature: twitchFeatureSchema.nullable(),
      route: z.string().max(80).nullable(),
    })
    .nullable(),
});
export type PreshowLine = z.output<typeof preshowLineSchema>;

export const preshowCheckSchema = z.object({
  phase: z.enum(["running", "done"]),
  at: z.number().int().nonnegative(),
  /** The show it was made for; null: no show picked, so no scenes looked for. */
  show: showIdSchema.nullable(),
  lines: z.array(preshowLineSchema).max(PRESHOW_LIMITS.lines),
  /** Made so long ago (PRESHOW_STALE_MS) that its "ready" no longer counts. Its lines are still kept true. */
  stale: z.boolean().optional(),
});
export type PreshowCheck = z.output<typeof preshowCheckSchema>;

export const preshowStateSchema = z.object({
  settings: preshowSettingsSchema,
  /** Reminders ticked for this stream. They clear after it. */
  ticked: z.array(reminderIdSchema).max(PRESHOW_LIMITS.reminders),
  /** The last check, until the stream ends or ShowSteward closes; null: none yet. */
  check: preshowCheckSchema.nullable(),
  /** The inputs of OBS that could be the microphone, for S-39's list. `found`: the one used while none is chosen. */
  microphones: z.array(z.string().max(256)).max(100),
  found: z.string().max(256).nullable(),
  /** The microphone the mixer has, by name, while it has the streamer's sound (decision 81): the one that is listened to. Null: OBS's is. */
  mixed: z.string().max(256).nullable(),
});
export type PreshowState = z.output<typeof preshowStateSchema>;

/** How loud the microphone is now, 0 to 1 on a scale that reads well as a bar. Sent only while something listens. */
export const preshowLevelSchema = z.object({ level: z.number().min(0).max(1), muted: z.boolean(), heard: z.boolean() });
export type PreshowLevel = z.output<typeof preshowLevelSchema>;

export const preshowFixParamsSchema = z.object({ line: z.string().max(40) });
export const preshowTickParamsSchema = z.object({ id: reminderIdSchema, on: z.boolean() });
export const preshowSaveParamsSchema = z.object({ settings: preshowSettingsSchema });
/**
 * S-39's meter. A window asks every PRESHOW_LISTEN_AGAIN_MS while it listens: the Core stops by itself once none
 * does. `listener` is the window's own name for itself, so one that stops never stops another.
 */
export const preshowListenParamsSchema = z.object({ on: z.boolean(), listener: z.string().min(1).max(40).optional() });
export const preshowResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: preshowStateSchema }),
  z.object({ ok: z.literal(false), state: preshowStateSchema, reason: z.string().max(300) }),
]);
export type PreshowResult = z.output<typeof preshowResultSchema>;

const has = (check: PreshowCheck, ...levels: PreshowLine["level"][]): boolean => check.lines.some((line) => levels.includes(line.level));
/** "You are ready", "Have a look" or "Not ready yet". A line still being looked at is not ready. */
export const preshowVerdict = (check: PreshowCheck): "ready" | "look" | "not-ready" =>
  has(check, "bad") ? "not-ready" : has(check, "look", "waiting", "listening") ? "look" : "ready";
