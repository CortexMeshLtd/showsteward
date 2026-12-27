/**
 * The running order (mock-ups D-41 to D-43, S-37, S-38; decision record 55): shows made of parts, and
 * the one that is running.
 *
 * - The Core keeps the shows (settings area "shows"), runs them, and keeps the one that is running
 *   ("show-now"), so closing ShowSteward leaves it in the same part with nothing done twice.
 * - What a part does is a list of the rule engine's own actions, run from the top; one that fails
 *   never stops the rest. The Studio draws them with the rule editor's fields.
 * - The Core also asks the questions (D-43): a hotkey or a deck can press Start show, and the question
 *   then opens in every open window. `asking` is the one waiting for an answer.
 * - The pre-show check is preshow.ts. The Twitch schedule can pick a show (decision record 56).
 */
import { z } from "zod";
import { actionNodeSchema } from "./rules.js";
import { twitchFeatureSchema } from "./twitch.js";

export const SHOW_LIMITS = {
  shows: 30,
  parts: 40,
  /** What one part does. */
  things: 30,
  name: 60,
  /** A part's planned length, in minutes: up to a day. */
  minutes: 1_440,
} as const;

/** "Stay here" is offered for the last minute of a part that moves on by itself. */
export const SHOW_STAY_MS = 60_000;
/** A stream that has been off this long ends the show. */
export const SHOW_OFF_MS = 10 * 60_000;

const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}-[a-z0-9]{6,20}$`), "not an id");
export const showIdSchema = id("sh");
export const showPartIdSchema = id("pt");
export const showThingIdSchema = id("th");
const name = z.string().trim().min(1, "Give it a name.").max(SHOW_LIMITS.name);

export const showThingSchema = z.strictObject({ id: showThingIdSchema, action: actionNodeSchema });
export type ShowThing = z.output<typeof showThingSchema>;

export const showPartSchema = z
  .strictObject({
    id: showPartIdSchema,
    name,
    things: z.array(showThingSchema).max(SHOW_LIMITS.things),
    /** Null: no clock. */
    minutes: z.number().int().min(1).max(SHOW_LIMITS.minutes).nullable(),
    /** Moves on when `minutes` are up. */
    movesOn: z.boolean(),
  })
  .refine((part) => !part.movesOn || part.minutes !== null, { path: ["minutes"], message: "Give it a length, so it knows when to move on." });
export type ShowPart = z.output<typeof showPartSchema>;

export const showSchema = z
  .strictObject({
    id: showIdSchema,
    name,
    parts: z.array(showPartSchema).max(SHOW_LIMITS.parts),
    /** Start show also starts the stream in OBS, after asking. */
    goLive: z.boolean(),
    /** Ending the show also ends the stream, after asking. */
    endStream: z.boolean(),
  })
  .refine((show) => new Set(show.parts.map((p) => p.id)).size === show.parts.length, "two parts have the same id")
  .refine((show) => {
    const things = show.parts.flatMap((p) => p.things.map((t) => t.id));
    return new Set(things).size === things.length;
  }, "two things have the same id");
export type Show = z.output<typeof showSchema>;

/** Settings area "shows". */
export const showsSettingsSchema = z
  .strictObject({ shows: z.array(showSchema).max(SHOW_LIMITS.shows), picked: showIdSchema.nullable() })
  .refine((s) => new Set(s.shows.map((show) => show.id)).size === s.shows.length, "two shows have the same id");
export type ShowsSettings = z.output<typeof showsSettingsSchema>;

/** S-37 "Make your first running order" and "New show". */
export const SHOW_TEMPLATES = [
  { id: "normal", name: "A normal stream", parts: ["Starting soon", "Chat", "Gameplay", "Ending"] },
  { id: "chatting", name: "Just chatting", parts: ["Starting soon", "Chat", "Ending"] },
  { id: "break", name: "With a break", parts: ["Starting soon", "Gameplay", "Break", "Gameplay", "Ending"] },
  { id: "empty", name: "Empty", parts: [] },
] as const;
export const showTemplateIdSchema = z.enum(["normal", "chatting", "break", "empty"]);
export type ShowTemplateId = z.output<typeof showTemplateIdSchema>;

// ---------------------------------------------------------------- the one that is running (D-42)

export const SHOW_FROM = ["dashboard", "studio", "hotkey", "deck", "rule", "itself"] as const;
export const showFromSchema = z.enum(SHOW_FROM);
export type ShowFrom = z.output<typeof showFromSchema>;

const time = z.number().int().nonnegative();

/** Something in the part that didn't work, in words: "The scene didn't change." and why. */
export const showProblemSchema = z.object({
  thing: showThingIdSchema,
  title: z.string().max(200),
  why: z.string().max(300),
  /** "allow": Twitch's permission is missing (X-03, `feature`). "open-part": put it right on S-38. */
  fix: z.enum(["try-again", "allow", "open-part"]),
  feature: twitchFeatureSchema.nullable(),
});
export type ShowProblem = z.output<typeof showProblemSchema>;

export const runningShowSchema = z.object({
  show: showIdSchema,
  part: showPartIdSchema,
  startedAt: time,
  partStartedAt: time,
  /** Parts already been in, in the order they were first reached, this one left out. */
  been: z.array(showPartIdSchema).max(SHOW_LIMITS.parts),
  /** The part's things are being done now. */
  busy: z.boolean(),
  /** "Stay here": this part no longer moves on by itself. */
  staying: z.boolean(),
  /** When it moves on by itself; null when it doesn't, or must wait for a question or the panic button. */
  movesAt: time.nullable(),
  /** While panic is on, Next waits and nothing moves on by itself. */
  waitsForPanic: z.boolean(),
  problems: z.array(showProblemSchema).max(SHOW_LIMITS.things),
});
export type RunningShow = z.output<typeof runningShowSchema>;

/** The questions of D-43. The check's lines are in `preshow.state`. */
export const showQuestionSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string().max(40), kind: z.literal("not-ready"), show: showIdSchema }),
  z.object({
    id: z.string().max(40),
    kind: z.literal("go-live"),
    show: showIdSchema,
    /** The first part's scene; null when it changes none. */
    scene: z.string().max(256).nullable(),
    title: z.string().max(140).nullable(),
    category: z.string().max(200).nullable(),
    /** The streamer said yes, and it didn't work: why, in words. */
    problem: z.string().max(300).optional(),
  }),
  z.object({
    id: z.string().max(40),
    kind: z.literal("end-stream"),
    show: showIdSchema,
    viewers: z.number().int().nonnegative().nullable(),
    /** As for "go-live". */
    problem: z.string().max(300).optional(),
  }),
  z.object({ id: z.string().max(40), kind: z.literal("end-early"), show: showIdSchema, part: z.string().max(60), partsLeft: z.number().int().nonnegative() }),
]);
export type ShowQuestion = z.output<typeof showQuestionSchema>;

/** A show with its revision: a save that names an older one is refused, so two windows never overwrite each other. */
export const showEntrySchema = z.object({
  show: showSchema,
  rev: z.number().int().nonnegative(),
  /** Scenes its parts switch to that are not in OBS now; empty while OBS is away. */
  missingScenes: z.array(z.object({ part: showPartIdSchema, scene: z.string().max(256) })).max(SHOW_LIMITS.parts * 2),
});
export type ShowEntry = z.output<typeof showEntrySchema>;

export const showsStateSchema = z.object({
  shows: z.array(showEntrySchema).max(SHOW_LIMITS.shows),
  /** The one Start show starts. Null only when there is none. */
  picked: showIdSchema.nullable(),
  /** The check is running because Start show was pressed. */
  starting: z.boolean(),
  /** "Go live" was answered, and OBS is being asked. `starting` is true as well. */
  goingLive: z.boolean(),
  running: runningShowSchema.nullable(),
  asking: showQuestionSchema.nullable(),
});
export type ShowsState = z.output<typeof showsStateSchema>;

// ---------------------------------------------------------------- what is kept of the one that is running (settings area "show-now")

/** An action of a part: "<thing>:<where in it>:<its name>". */
const actionKeys = z.array(z.string().max(300)).max(5_000);

export const keptProblemSchema = showProblemSchema.extend({
  /** The actions "Try again" may do although they are in `sent`: they failed, or were cut short. */
  again: actionKeys,
});
export type KeptProblem = z.output<typeof keptProblemSchema>;

export const keptShowSchema = z.object({
  show: showIdSchema,
  part: showPartIdSchema,
  startedAt: time,
  partStartedAt: time,
  /** When it was last known to be running. */
  seenAt: time,
  /** Every part it has been in, this one too, in the order they were first reached. */
  visited: z.array(showPartIdSchema).max(SHOW_LIMITS.parts),
  staying: z.boolean(),
  problems: z.array(keptProblemSchema).max(60),
  /** What can't be taken back and has been done in this show, written down before it is done. */
  sent: actionKeys,
  /** Things of this part not done yet, from the one under way. */
  todo: z.array(z.string().max(40)).max(100),
  /** The first of `todo` had begun. */
  begun: z.boolean(),
  stream: z.object({
    /** The stream has been on during this show. */
    seen: z.boolean(),
    /** When it was last known to be on. */
    onAt: time.nullable(),
    offSince: time.nullable(),
  }),
  /**
   * Started inside a rehearsal (D-47): the events it sends rules carry the pretend mark, so nothing they set off
   * reaches Twitch. Left out for a real show.
   */
  rehearsal: z.boolean().optional(),
});
export type KeptShow = z.output<typeof keptShowSchema>;

export const showNowSchema = z.object({
  running: keptShowSchema.nullable(),
  /** The OBS scenes the shows use, by the id a rename keeps. */
  scenes: z.array(z.object({ name: z.string().max(256), uuid: z.string().max(64) })).max(3_000),
});
export type ShowNow = z.output<typeof showNowSchema>;

// ---------------------------------------------------------------- what rules hear (decision record 55, S-17)

/** A show or a part as a rule's event names it: the id for the trigger's "Which", the name for {show} and {part}. */
const showRefSchema = z.object({ id: showIdSchema, name: z.string().max(SHOW_LIMITS.name) });
const partRefSchema = z.object({
  id: showPartIdSchema,
  name: z.string().max(SHOW_LIMITS.name),
  /** Its place in the show, from 1. */
  number: z.number().int().min(1).max(SHOW_LIMITS.parts),
});

/** "The show starts". `parts`: how many it has. */
export const showStartedPayloadSchema = z.object({ show: showRefSchema, parts: z.number().int().min(0).max(SHOW_LIMITS.parts) });
/** "A part of the show starts": the first part as well, and a part gone back to. */
export const showPartStartedPayloadSchema = z.object({ show: showRefSchema, part: partRefSchema, parts: z.number().int().min(0).max(SHOW_LIMITS.parts) });
/** "The show ends": the part it was in, when that is still there. */
export const showEndedPayloadSchema = z.object({ show: showRefSchema, part: partRefSchema.nullable(), startedAt: time });

/** What the rule editor's Test and the catalogue show. */
export const SHOW_EVENT_SAMPLES = {
  started: { show: { id: "sh-sample01", name: "Friday stream" }, parts: 4 },
  partStarted: { show: { id: "sh-sample01", name: "Friday stream" }, part: { id: "pt-sample01", name: "Gameplay", number: 3 }, parts: 4 },
  ended: { show: { id: "sh-sample01", name: "Friday stream" }, part: { id: "pt-sample02", name: "Ending", number: 4 }, startedAt: 1_766_000_000_000 },
} as const satisfies Record<"started" | "partStarted" | "ended", unknown>;

// ---------------------------------------------------------------- what windows ask for

const from = showFromSchema;
export const showFromParamsSchema = z.object({ from });
/** Next and Back name the part they were pressed in, so a second press on its way does nothing. */
export const showMoveParamsSchema = z.object({ from, in: showPartIdSchema });
export const showGoToParamsSchema = z.object({ from, in: showPartIdSchema, to: showPartIdSchema });
export const showAnswerParamsSchema = z.object({
  id: z.string().max(40),
  /** "show-only": "Start the show, not the stream", "End the show only". */
  answer: z.enum(["yes", "show-only", "no"]),
});
export const showCreateParamsSchema = z.union([z.object({ template: showTemplateIdSchema }), z.object({ copyOf: showIdSchema })]);
export const showSaveParamsSchema = z.object({ rev: z.number().int().nonnegative(), show: showSchema });
export const showIdParamsSchema = z.object({ id: showIdSchema });
/** Undo for "Delete": the show as it was, back in its place. */
export const showRestoreParamsSchema = z.object({ show: showSchema, at: z.number().int().min(0).max(SHOW_LIMITS.shows) });
export const showTryParamsSchema = z.object({
  show: showIdSchema,
  part: showPartIdSchema,
  /** The streamer has said yes to trying it while live. */
  whileLive: z.boolean(),
});

/** Every change answers with the state, or with why not, in words. */
export const showsResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: showsStateSchema, id: showIdSchema.nullable() }),
  z.object({ ok: z.literal(false), state: showsStateSchema, reason: z.string().max(300), changedElsewhere: z.boolean() }),
]);
export type ShowsResult = z.output<typeof showsResultSchema>;

export const showTryResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    lines: z.array(z.object({ text: z.string().max(300), done: z.enum(["done", "listed", "failed"]) })).max(SHOW_LIMITS.things),
  }),
  z.object({ ok: z.literal(false), reason: z.string().max(300), live: z.boolean() }),
]);
export type ShowTryResult = z.output<typeof showTryResultSchema>;
