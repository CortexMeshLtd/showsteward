/**
 * Counters (decision records 31 and 36; mock-ups S-27 Counters, S-28 counter editor, D-27 Counters
 * panel, O-08 counter on stream): numbers kept during a stream, such as deaths, wins or boss
 * attempts. The Core keeps them in its `counters` settings area; these schemas are how windows see
 * them, and the `counters.*` methods change them.
 *
 * A counter's own chat command has four forms (decision 36): `!deaths` replies with the count,
 * `!deaths +` and `!deaths -` add and take away one step (`+3`, `-3` a given amount), `!deaths 20`
 * sets it. Who can change it and who can ask are set apart. A change from chat waits a few seconds
 * after the last change of any kind, so two mods do not count the same death twice; the window,
 * hotkeys and deck buttons never wait.
 *
 * "Show on stream" is the counter's widget in the overlay layout: on adds it, off removes it.
 * Where it sits, how its card lines up and its number's size are that widget's.
 */
import { z } from "zod";
import type { CommandPermissionLevel } from "./commands.js";

export const COUNTERS_LIMITS = {
  /** ShowSteward keeps up to this many counters (S-27 "3 of 50"). */
  max: 50,
  name: 40,
  label: 40,
  maxValue: 999_999_999,
  minValue: -999_999_999,
  /** S-28 "Changes by": 1 to 1,000. */
  maxStep: 1000,
  /** The most one command, rule or press can add or take away. */
  maxAmount: 1_000_000,
  /** A chat command without the "!", as a command's name. */
  command: 50,
  reply: 300,
  /** S-28 "Wait between changes", in seconds. */
  maxWaitSeconds: 600,
  /** The number's size on stream, in canvas pixels (the counter widget's fontSize). */
  minFontSize: 24,
  maxFontSize: 300,
} as const;

const L = COUNTERS_LIMITS;
const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const value = whole(L.minValue, L.maxValue);
const epochMs = z.number().int().nonnegative();

/** A counter's id: a lower-case letter, then up to 23 lower-case letters, digits or _ ("deaths", "boss_attempts"). */
export const counterIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/, "not a counter id");

/**
 * S-28 "Who can change it" and "Who can ask for the count": Everyone, Followers, Subs, VIPs, Mods.
 * Each choice includes the ones to its right; the streamer always can. The command's own levels,
 * without "only you".
 */
export const COUNTER_ROLES = ["everyone", "followers", "subscribers", "vips", "moderators"] as const satisfies readonly CommandPermissionLevel[];
export const counterRoleSchema = z.enum(COUNTER_ROLES);
export type CounterRole = z.output<typeof counterRoleSchema>;

/** S-28 "Change it from chat". */
export const counterChatSchema = z.object({
  enabled: z.boolean(),
  /** Lower case, without the "!": "deaths". */
  command: z.string().regex(/^[a-z0-9_]{1,50}$/, "1 to 50 letters, digits or _ with no spaces, such as deaths"),
  /** Who can add, take away and set it. */
  changeBy: counterRoleSchema,
  /** Who gets a reply to the plain command. */
  askBy: counterRoleSchema,
  /** What ShowSteward says after a change or when asked: {count}, {user}, {label}. Empty for no reply. */
  reply: z.string().max(L.reply),
  /** Seconds a change from chat waits after the last change. 0 never waits. */
  waitSeconds: whole(0, L.maxWaitSeconds),
});
export type CounterChat = z.output<typeof counterChatSchema>;

/** Where a change came from, for D-27's "Last:" line. */
export const COUNTER_CHANGE_SOURCES = ["chat", "window", "rule", "deck", "hotkey", "assistant", "stream"] as const;
export const counterChangeSourceSchema = z.enum(COUNTER_CHANGE_SOURCES);
export type CounterChangeSource = z.output<typeof counterChangeSourceSchema>;

/** The last change: "Last: +1 by PixelWarden in chat, 21:04". */
export const counterLastChangeSchema = z.object({
  kind: z.enum(["add", "subtract", "set", "reset"]),
  /** How much it moved: +1, -3; for set and reset, the new value minus the old. */
  delta: z.number().int(),
  /** The value after the change. */
  to: value,
  /** Who: a viewer's display name for a change from chat; null for the streamer, a rule, a button. */
  by: z.string().max(64).nullable(),
  via: counterChangeSourceSchema,
  at: epochMs,
});
export type CounterLastChange = z.output<typeof counterLastChangeSchema>;

/** S-28 "Where": nine places on the canvas, or "custom" for one set in the overlay editor. */
export const COUNTER_POSITIONS = ["top-left", "top", "top-right", "left", "middle", "right", "bottom-left", "bottom", "bottom-right"] as const;
export const counterPositionSchema = z.enum(COUNTER_POSITIONS);
export type CounterPosition = z.output<typeof counterPositionSchema>;

export const COUNTER_ALIGNS = ["left", "center", "right"] as const;
export const counterAlignSchema = z.enum(COUNTER_ALIGNS);
export type CounterAlign = z.output<typeof counterAlignSchema>;

/** How a counter shows on stream: its widget in the overlay layout. */
export const counterPlacementSchema = z.object({
  position: z.union([counterPositionSchema, z.literal("custom")]),
  align: counterAlignSchema,
  fontSize: whole(L.minFontSize, L.maxFontSize),
});
export type CounterPlacement = z.output<typeof counterPlacementSchema>;

/** A counter as the windows show it. */
export const counterSchema = z.object({
  id: counterIdSchema,
  /** What the streamer calls it: "Deaths". */
  name: z.string().min(1).max(L.name),
  /** The text shown above the number on stream; "" shows only the number. */
  label: z.string().max(L.label),
  value,
  /** S-28 "Changes by". */
  step: whole(1, L.maxStep),
  /** S-28 "Lowest it can go": taking away stops here, and Reset goes here. */
  min: value,
  /** S-28 "Start each stream at": the count becomes this when the stream starts; null keeps it. */
  startAt: value.nullable(),
  chat: counterChatSchema,
  last: counterLastChangeSchema.nullable(),
  /** Null when it is not on stream. */
  onStream: counterPlacementSchema.nullable(),
  /** D-27 "Show in compact mode": a row in the dashboard's compact strip (D-03). */
  inCompact: z.boolean(),
});
export type CounterView = z.output<typeof counterSchema>;

export const countersListSchema = z.object({
  counters: z.array(counterSchema).max(L.max),
  /** How many counters ShowSteward keeps. */
  max: z.number().int().positive(),
  /** What viewers type before a command ("!"). */
  prefix: z.string().max(3),
});
export type CountersList = z.output<typeof countersListSchema>;

const chatChanges = counterChatSchema.partial();

/** New counter: a name, and anything else to start with. Without `onStream` it shows on stream in the first free place. */
export const counterCreateSchema = z.object({
  name: z.string().min(1).max(L.name),
  label: z.string().max(L.label).optional(),
  value: value.optional(),
  step: whole(1, L.maxStep).optional(),
  min: value.optional(),
  startAt: value.nullable().optional(),
  chat: chatChanges.optional(),
  /** false: not on stream. */
  onStream: z.boolean().optional(),
  /** D-27 "Show in compact mode"; on when left out. */
  inCompact: z.boolean().optional(),
});
export type CounterCreate = z.output<typeof counterCreateSchema>;

/** Changes to a counter's settings. Fields left out stay as they are. The count changes with counters.change. */
export const counterUpdateSchema = z.object({
  id: counterIdSchema,
  changes: z.object({
    name: z.string().min(1).max(L.name).optional(),
    label: z.string().max(L.label).optional(),
    step: whole(1, L.maxStep).optional(),
    min: value.optional(),
    startAt: value.nullable().optional(),
    chat: chatChanges.optional(),
    /** D-27 "Show in compact mode". */
    inCompact: z.boolean().optional(),
  }),
});

export type CounterUpdate = z.output<typeof counterUpdateSchema>;

export const counterTargetSchema = z.object({ id: counterIdSchema });

/** Where a change through `counters.change` came from, for "Last:". Left out: a ShowSteward window. */
const counterChangeVia = counterChangeSourceSchema.extract(["window", "deck", "hotkey", "assistant"]).optional();

/** S-27, S-28 and D-27's − and +, the typed number, and Reset (to the lowest value). */
export const counterChangeSchema = z.discriminatedUnion("op", [
  /** One step, or `amount`. */
  z.object({ id: counterIdSchema, op: z.literal("add"), amount: whole(1, L.maxAmount).optional(), via: counterChangeVia }),
  z.object({ id: counterIdSchema, op: z.literal("subtract"), amount: whole(1, L.maxAmount).optional(), via: counterChangeVia }),
  z.object({ id: counterIdSchema, op: z.literal("set"), value, via: counterChangeVia }),
  z.object({ id: counterIdSchema, op: z.literal("reset"), via: counterChangeVia }),
]);
export type CounterChange = z.output<typeof counterChangeSchema>;

/** S-28 "Show on stream", "Where", "Line up" and "Number size"; D-27's "Show on stream". */
export const counterPlaceSchema = z.object({
  id: counterIdSchema,
  show: z.boolean(),
  /** Moves it to one of the nine places. Left out: where it is (or the first free place). */
  position: counterPositionSchema.optional(),
  align: counterAlignSchema.optional(),
  fontSize: whole(L.minFontSize, L.maxFontSize).optional(),
});
export type CounterPlace = z.output<typeof counterPlaceSchema>;
