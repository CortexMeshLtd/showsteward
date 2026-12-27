/**
 * Wheels (mock-ups S-44 and O-25; decision records 31 and 58): a wheel of the streamer's own choices,
 * spun on stream by the streamer, a chat command, a channel point reward or a rule.
 *
 * - The Core keeps the wheels (settings area "wheels"), picks the result before the wheel spins, and
 *   spins one at a time in the Alerts lane, so a spin waits for an alert that is playing.
 * - What spins is put in the Wheel widget's `spin` prop (state, not an event), so every copy of the
 *   overlay, and a page loaded again halfway, lands on the same choice at the same moment.
 * - "The wheel lands" (`wheel.landed`) is an event: rules start on it with the result, and Activity lists it.
 * - The slices' places and the turn are worked out here, for the overlay page and the Studio alike.
 */
import { z } from "zod";
import { counterRoleSchema } from "./counters.js";
import type { viewerRefSchema } from "./event-catalogue.js";
import { oneLine } from "./one-line.js";

export const WHEEL_LIMITS = {
  wheels: 30,
  minChoices: 2,
  maxChoices: 50,
  name: 40,
  /** A choice's words. The result shows all of them; the wheel takes two lines, then "…". */
  choice: 80,
  maxShares: 10,
  /** A chat command, without the "!". */
  command: 50,
  /** "Say it in chat". */
  say: 300,
  /** The command's wait between spins: up to an hour. */
  maxWaitSeconds: 3_600,
  /** O-25: up to this many choices have words on the wheel; with more the slices are plain and the result tells. */
  labelled: 16,
  /** Spins waiting their turn, for each wheel. A command can't fill the queue for the evening. Paid spins are not counted in it. */
  waiting: 5,
  /** Spins viewers paid for with channel points waiting their turn, for each wheel. One past it is refunded where it can be. */
  rewardsWaiting: 50,
} as const;

/** O-25: it comes in, spins for about 5 seconds, lands, shows what it landed on, and goes. */
export const WHEEL_TIMES = { inMs: 400, spinMs: 5_000, landedMs: 4_000, outMs: 400 } as const;
/** From coming in to the result going: what the Core holds the wheel on the overlay for. */
export const WHEEL_SHOWN_MS = WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs + WHEEL_TIMES.landedMs;

/** The widget's type in a layout. */
export const WHEEL_WIDGET = "wheel";
/** The event rules start on: "The wheel lands". */
export const WHEEL_LANDED_EVENT = "wheel.landed";

const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}-[a-z0-9]{6,20}$`), "not an id");
export const wheelIdSchema = id("wh");
export const wheelChoiceIdSchema = id("wc");

/** Text on one line, trimmed, at most `max` characters. */
const words = (max: number, empty: string) =>
  z
    .string()
    .transform((s) => oneLine(s).trim())
    .pipe(z.string().min(1, empty).max(max, `At most ${max} characters.`));

export const wheelChoiceSchema = z.strictObject({
  id: wheelChoiceIdSchema,
  label: words(WHEEL_LIMITS.choice, "A choice needs words."),
  /** A choice with two shares has a slice twice as wide. */
  shares: z.number().int().min(1).max(WHEEL_LIMITS.maxShares),
  /** "Take that choice off until you reset it": it has come up, and is off the wheel until Reset. */
  off: z.boolean(),
});
export type WheelChoice = z.output<typeof wheelChoiceSchema>;

/** S-44 "A command": `!spin`, who may use it, and how long the wheel waits between spins from chat. */
export const wheelCommandSchema = z.strictObject({
  on: z.boolean(),
  /** Lower case, without the "!". */
  word: z.string().regex(/^[a-z0-9_]{1,50}$/, "A command is 1 to 50 letters, digits or _ with no spaces, such as spin."),
  /** Each level includes the ones after it; the streamer always may. */
  who: counterRoleSchema,
  /** The streamer never waits. 0: no wait. */
  waitSeconds: z.number().int().min(0).max(WHEEL_LIMITS.maxWaitSeconds),
});
export type WheelCommand = z.output<typeof wheelCommandSchema>;

/** S-44 "A channel point reward": which of the channel's rewards spins it, with its title and cost as they were when it was chosen. */
export const wheelRewardSchema = z.strictObject({
  on: z.boolean(),
  id: z.string().min(1).max(64).nullable(),
  title: z.string().max(45),
  cost: z.number().int().min(0).max(1_000_000_000),
});
export type WheelReward = z.output<typeof wheelRewardSchema>;

/** S-44 "Say it in chat", with {user}, {result} and {wheel}. */
export const wheelSaySchema = z.strictObject({
  on: z.boolean(),
  text: words(WHEEL_LIMITS.say, "Write what it says, or switch it off.").refine(
    (t) => !/^[/.]/.test(t),
    "It can't start with / or . because Twitch would take it as a chat command.",
  ),
});
export type WheelSay = z.output<typeof wheelSaySchema>;

export const wheelSchema = z
  .strictObject({
    id: wheelIdSchema,
    name: words(WHEEL_LIMITS.name, "Give it a name."),
    /** "All your wheels": switched off, nothing spins it, and it is not in the Run menu. */
    on: z.boolean(),
    choices: z
      .array(wheelChoiceSchema)
      .min(WHEEL_LIMITS.minChoices, `A wheel needs at least ${WHEEL_LIMITS.minChoices} choices.`)
      .max(WHEEL_LIMITS.maxChoices, `A wheel can have ${WHEEL_LIMITS.maxChoices} choices.`),
    command: wheelCommandSchema,
    reward: wheelRewardSchema,
    say: wheelSaySchema,
    /** "Take that choice off until you reset it". */
    takeOff: z.boolean(),
  })
  .refine((w) => new Set(w.choices.map((c) => c.id)).size === w.choices.length, "two choices have the same id");
export type Wheel = z.output<typeof wheelSchema>;
export type WheelInput = z.input<typeof wheelSchema>;

/** Settings area "wheels". */
export const wheelsSettingsSchema = z
  .strictObject({ wheels: z.array(wheelSchema).max(WHEEL_LIMITS.wheels) })
  .refine((s) => new Set(s.wheels.map((w) => w.id)).size === s.wheels.length, "two wheels have the same id");
export type WheelsSettings = z.output<typeof wheelsSettingsSchema>;

/**
 * Settings area "wheel-paid": spins viewers paid for with channel points that haven't landed or been given back.
 * One found at start-up was waiting when ShowSteward stopped, and its points go back. Nobody's name is kept.
 */
export const wheelPaidSchema = z.object({
  waiting: z
    .array(
      z.object({
        /** The Twitch id of the channel it was redeemed on. */
        channel: z.string().max(40).nullable(),
        /** The wheel's name. */
        wheel: z.string().max(200),
        rewardId: z.string().max(100),
        redemptionId: z.string().max(100),
        title: z.string().max(200),
        cost: z.number().int().nonnegative(),
      }),
    )
    .max(500),
});
export type WheelPaid = z.output<typeof wheelPaidSchema>;

/** What a new wheel starts with (S-44): two choices, the command off, chat on. */
export const NEW_WHEEL = {
  choices: ["Yes", "No"],
  command: { on: false, word: "spin", who: "everyone", waitSeconds: 300 },
  reward: { on: false, id: null, title: "", cost: 0 },
  say: { on: true, text: "{user} spun the wheel: {result}!" },
  takeOff: false,
} as const satisfies Omit<WheelInput, "id" | "name" | "on" | "choices"> & { choices: readonly string[] };

// ---------------------------------------------------------------- who spun it

export const WHEEL_VIA = ["you", "command", "reward", "rule"] as const;
export const wheelViaSchema = z.enum(WHEEL_VIA);
export type WheelVia = z.output<typeof wheelViaSchema>;

/** Where the streamer pressed Spin. */
export const WHEEL_FROM = ["dashboard", "studio", "hotkey", "deck", "assistant"] as const;
export const wheelFromSchema = z.enum(WHEEL_FROM);
export type WheelFrom = z.output<typeof wheelFromSchema>;

// ---------------------------------------------------------------- the state windows get

/** A wheel with its revision: a save that names an older one is refused, so two windows never overwrite each other. */
export const wheelEntrySchema = z.object({ wheel: wheelSchema, rev: z.number().int().nonnegative() });
export type WheelEntry = z.output<typeof wheelEntrySchema>;

/** A spin in the queue, as the windows show it. */
export const wheelTurnSchema = z.object({
  wheel: wheelIdSchema,
  /** A viewer's name; null for the streamer or a rule. */
  by: z.string().max(64).nullable(),
});

export const wheelsStateSchema = z.object({
  wheels: z.array(wheelEntrySchema).max(WHEEL_LIMITS.wheels),
  /** The one on the overlay now, then those waiting, in order. */
  spinning: wheelTurnSchema.nullable(),
  waiting: z.array(wheelTurnSchema).max(WHEEL_LIMITS.wheels * (WHEEL_LIMITS.waiting + WHEEL_LIMITS.rewardsWaiting)),
});
export type WheelsState = z.output<typeof wheelsStateSchema>;

// ---------------------------------------------------------------- what windows ask for

export const wheelCreateParamsSchema = z.object({ name: z.string().max(200).optional() });
export const wheelSaveParamsSchema = z.object({ rev: z.number().int().nonnegative(), wheel: wheelSchema });
export const wheelIdParamsSchema = z.object({ id: wheelIdSchema });
/** Undo for Delete: the wheel as it was, back in its place. */
export const wheelRestoreParamsSchema = z.object({ wheel: wheelSchema, at: z.number().int().min(0).max(WHEEL_LIMITS.wheels) });
export const wheelSpinParamsSchema = z.object({ id: wheelIdSchema, from: wheelFromSchema });

/** Every change answers with the state, or with why not, in words. */
export const wheelsResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: wheelsStateSchema, id: wheelIdSchema.nullable() }),
  z.object({ ok: z.literal(false), state: wheelsStateSchema, reason: z.string().max(300), changedElsewhere: z.boolean() }),
]);
export type WheelsResult = z.output<typeof wheelsResultSchema>;

/** Spin: what happens now ("Forfeits is spinning", "Forfeits spins after the alert that is playing"), or why not. */
export const wheelSpinResultSchema = z.object({ ok: z.boolean(), message: z.string().max(300) });
export type WheelSpinResult = z.output<typeof wheelSpinResultSchema>;

export const wheelSetOnParamsSchema = z.object({ id: wheelIdSchema, on: z.boolean() });
/** S-44 "Try a spin": the shares of the choices on the wheel as it is drawn, saved or not. */
export const wheelTryParamsSchema = z.object({
  shares: z.array(z.number().int().min(1).max(WHEEL_LIMITS.maxShares)).min(1).max(WHEEL_LIMITS.maxChoices),
});
/** The Core picks, as it does on stream, and nothing else happens: which of those it lands on, and where in it. */
export const wheelTryResultSchema = z.object({ landed: z.number().int().min(0), spot: z.number().min(0).max(1), turns: z.number().int().min(1).max(12) });
export type WheelTryResult = z.output<typeof wheelTryResultSchema>;

// ---------------------------------------------------------------- on stream (O-25)

/** What the Core puts in the Wheel widget's `spin` prop while a wheel is on the overlay. */
export const wheelOnStreamSchema = z.strictObject({
  /** This spin. */
  id: z.string().min(1).max(64),
  wheel: z.string().max(WHEEL_LIMITS.name),
  /** The choices on the wheel, in order: those taken off are not. */
  choices: z
    .array(z.strictObject({ label: z.string().max(WHEEL_LIMITS.choice), shares: z.number().int().min(1).max(WHEEL_LIMITS.maxShares) }))
    .min(1)
    .max(WHEEL_LIMITS.maxChoices),
  /** The choice it lands on. */
  landed: z
    .number()
    .int()
    .min(0)
    .max(WHEEL_LIMITS.maxChoices - 1),
  /** Where in that slice the pointer stops, from 0 (its start) to 1. */
  spot: z.number().min(0).max(1),
  /** Whole turns before it slows to the result. */
  turns: z.number().int().min(1).max(12),
  /** "tin_can_tom spun"; null when the streamer or a rule spun it. */
  by: z.string().max(64).nullable(),
  /** When it starts to come in, milliseconds since the Unix epoch. */
  startedAt: z.number().int().nonnegative(),
  /** A test: marked as one on stream. */
  test: z.boolean(),
  /** A giveaway's names (O-33): the choices are viewers' names, covered by family friendly, and the result reads "Giveaway winner". */
  names: z.boolean().optional(),
});
export type WheelOnStream = z.output<typeof wheelOnStreamSchema>;

/** One slice, in degrees clockwise from the top, where the pointer is. */
export interface WheelSlice {
  readonly start: number;
  readonly end: number;
}

/** Each choice's slice: a choice with two shares has a slice twice as wide. */
export function wheelSlices(shares: readonly number[]): WheelSlice[] {
  const total = shares.reduce((a, b) => a + b, 0);
  let at = 0;
  return shares.map((n) => {
    const start = at;
    at += total > 0 ? (n / total) * 360 : 0;
    return { start, end: at };
  });
}

/** How far the wheel turns, clockwise, in degrees, so that the pointer stops at `spot` in the landed slice. */
export function wheelTurn(spin: Pick<WheelOnStream, "choices" | "landed" | "spot" | "turns">): number {
  const slice = wheelSlices(spin.choices.map((c) => c.shares))[spin.landed];
  if (!slice) return spin.turns * 360;
  const under = slice.start + (slice.end - slice.start) * spin.spot;
  return spin.turns * 360 + ((360 - under) % 360);
}

/** Fast at first, then slowing to a stop: 0 to 1 over the spin. */
export const wheelEase = (t: number): number => 1 - (1 - Math.min(1, Math.max(0, t))) ** 4;

export type WheelPhase = "coming" | "spinning" | "landed" | "gone";

/** Where a spin is at `now`, and how far it has turned. */
export function wheelAt(spin: Pick<WheelOnStream, "choices" | "landed" | "spot" | "turns" | "startedAt">, now: number): { phase: WheelPhase; turn: number } {
  const t = now - spin.startedAt;
  const total = wheelTurn(spin);
  if (t < WHEEL_TIMES.inMs) return { phase: "coming", turn: 0 };
  if (t < WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs) return { phase: "spinning", turn: total * wheelEase((t - WHEEL_TIMES.inMs) / WHEEL_TIMES.spinMs) };
  if (t < WHEEL_SHOWN_MS) return { phase: "landed", turn: total };
  return { phase: "gone", turn: total };
}

/** A choice's chance in whole percent, as S-44 shows it ("17%"). */
export function wheelChance(shares: readonly number[], index: number): number {
  const total = shares.reduce((a, b) => a + b, 0);
  return total > 0 ? Math.round(((shares[index] ?? 0) / total) * 100) : 0;
}

/**
 * Picks a choice by its shares. `random` gives a number from 0 up to 1. Choices that are off are not
 * on the wheel. Null when none is left.
 */
export function pickWheelChoice(choices: readonly Pick<WheelChoice, "shares" | "off">[], random: () => number): number | null {
  const on = choices.map((c, i) => ({ c, i })).filter(({ c }) => !c.off);
  const total = on.reduce((a, { c }) => a + c.shares, 0);
  if (total === 0) return null;
  let left = Math.min(Math.max(random(), 0), 0.999_999_999) * total;
  for (const { c, i } of on) {
    if (left < c.shares) return i;
    left -= c.shares;
  }
  return on.at(-1)?.i ?? null;
}

/** "{user} spun the wheel: {result}!" filled in. Unknown names stay as written; {{ and }} are braces. */
export function wheelWords(template: string, values: { user: string; result: string; wheel: string }): string {
  return template.replace(/\{\{|\}\}|\{(user|result|wheel)\}/g, (match, name: string | undefined) =>
    name === undefined ? match[0]! : values[name as keyof typeof values],
  );
}

// ---------------------------------------------------------------- "The wheel lands"

/**
 * The event's payload. Made with the viewer schema passed in, so event-catalogue.ts can spread it in
 * without a cycle (as twitch-more-events.ts is).
 */
export function wheelLandedPayloadSchema(viewer: typeof viewerRefSchema) {
  return z.object({
    wheel: z.object({ id: wheelIdSchema, name: z.string().max(WHEEL_LIMITS.name) }),
    /** The choice's words, all of them. */
    result: z.string().max(WHEEL_LIMITS.choice),
    /** Who spun it: the viewer, or the streamer when they pressed Spin; null for a rule, or the streamer signed out. */
    user: viewer.nullable(),
    via: wheelViaSchema,
    /** Viewers saw it land. False: the layout on stream has no wheel, the overlay was hidden, or OBS wasn't showing it. */
    shown: z.boolean(),
    /** Why viewers didn't see it, in words ("the Just chatting layout doesn't have the wheel"); empty when they did. */
    why: z.string().max(200),
    /** Decision record 64: a mod spun it from the mod view (D-50 "Rookwood spun Punishments"). Left out otherwise. */
    mod: z.object({ login: z.string().max(25), name: z.string().max(64) }).optional(),
  });
}
export type WheelLandedPayload = z.output<ReturnType<typeof wheelLandedPayloadSchema>>;

export const WHEEL_LANDED_SAMPLE: WheelLandedPayload = {
  wheel: { id: "wh-sample1", name: "Forfeits" },
  result: "No armour",
  user: { id: "1234", login: "sampleviewer", displayName: "SampleViewer" },
  via: "command",
  shown: true,
  why: "",
};
