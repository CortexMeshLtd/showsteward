/**
 * End credits (O-26, S-O24; decision record 58): everybody who was part of the stream, by name, rolling
 * like a film's credits.
 *
 * - The Core keeps who was there this stream (the recap's record, packages/core/src/recaps) and puts
 *   the groups into the widget's `credits` prop when it publishes the overlay state, so a page that
 *   loads or reconnects shows them at once. The list starts empty with each stream and is kept through
 *   a drop of up to 10 minutes.
 * - Each person is named once in each group. A group with nobody in it is left out. Amounts of money
 *   are never in it, and people who gave privately are not named. Nobody banned is in it.
 * - Names go through family friendly on their way to the page, as every other widget's do.
 */
import { z } from "zod";
import { dayWords, longDate, wallTime, zoneWords, type NextStreamOnStream } from "./schedule.js";

export const END_CREDITS_WIDGET = "end-credits";

/** S-O24's groups, in its order. */
export const END_CREDITS_GROUPS = ["followers", "subscribers", "gifted", "supporters", "raids", "mods", "music", "chatters"] as const;
export const endCreditsGroupSchema = z.enum(END_CREDITS_GROUPS);
export type EndCreditsGroup = z.output<typeof endCreditsGroupSchema>;

/** Each group's heading on stream, and its line on S-O24. */
export const END_CREDITS_GROUP_WORDS: Readonly<Record<EndCreditsGroup, { title: string; detail: string }>> = {
  followers: { title: "New followers", detail: "" },
  subscribers: { title: "Subscribers", detail: "New and returning, with their months" },
  gifted: { title: "Gifted subs", detail: "With how many" },
  supporters: { title: "Donations and bits", detail: "Names only, never amounts" },
  raids: { title: "Raids", detail: "With how many viewers they brought" },
  mods: { title: "Looking after chat", detail: "Your mods who were here" },
  music: { title: "Music tonight", detail: "What played on stream" },
  chatters: { title: "Everybody who chatted", detail: "Can be long" },
};

/** S-O24 as drawn: the last two start switched off. */
export const END_CREDITS_ON_AT_FIRST: readonly EndCreditsGroup[] = ["followers", "subscribers", "gifted", "supporters", "raids", "mods"];

export const END_CREDITS_LIMITS = {
  /** A Twitch name is at most 25 characters; a donor's can be 100, and is cut here. */
  name: 64,
  /** "14 months", "5", "with 42 viewers", or a track's artist. */
  detail: 100,
  /** People (or tracks) in one group. */
  perGroup: 500,
  /** Everybody who chatted can be long. */
  chatters: 2_000,
} as const;

/** One line of a group: a name, and the small words after it ("" for none). Never an amount of money. */
export const endCreditsEntrySchema = z.strictObject({
  name: z.string().min(1).max(END_CREDITS_LIMITS.name),
  detail: z.string().max(END_CREDITS_LIMITS.detail),
});
export type EndCreditsEntry = z.output<typeof endCreditsEntrySchema>;

const group = (max: number) => z.array(endCreditsEntrySchema).max(max);

/** What the Core puts in the widget's `credits` prop: this stream's people, each group in the order they came. */
export const endCreditsOnStreamSchema = z.strictObject({
  followers: group(END_CREDITS_LIMITS.perGroup),
  subscribers: group(END_CREDITS_LIMITS.perGroup),
  gifted: group(END_CREDITS_LIMITS.perGroup),
  supporters: group(END_CREDITS_LIMITS.perGroup),
  raids: group(END_CREDITS_LIMITS.perGroup),
  mods: group(END_CREDITS_LIMITS.perGroup),
  music: group(END_CREDITS_LIMITS.perGroup),
  chatters: group(END_CREDITS_LIMITS.chatters),
});
export type EndCreditsOnStream = z.output<typeof endCreditsOnStreamSchema>;

export const NO_CREDITS: EndCreditsOnStream = {
  followers: [],
  subscribers: [],
  gifted: [],
  supporters: [],
  raids: [],
  mods: [],
  music: [],
  chatters: [],
};

// ---------------------------------------------------------------- the widget's own settings (S-O24)

/** S-O24 "How fast": by itself, or the whole roll in this many seconds. */
export const END_CREDITS_SPEEDS = ["auto", 30, 60, 120] as const;
export type EndCreditsSpeed = (typeof END_CREDITS_SPEEDS)[number];

/** Where {next_stream} goes in the last card. */
export const END_CREDITS_HOLE = "{next_stream}";

export const END_CREDITS_TEXT_LIMITS = { firstLine: 80, lastCard: 120 } as const;

export const END_CREDITS_DEFAULTS = {
  order: END_CREDITS_GROUPS as readonly EndCreditsGroup[],
  groups: END_CREDITS_ON_AT_FIRST,
  firstLine: "Thank you for watching",
  lastCard: `See you on ${END_CREDITS_HOLE}`,
  speed: "auto" as EndCreditsSpeed,
  loop: false,
} as const;

/** "Go round again": how long the last card stays before it rolls again. */
export const END_CREDITS_LOOP_PAUSE_MS = 10_000;

/** The widget's settings as saved in the layout, each one checked, with S-O24's defaults for what is missing or wrong. */
export interface EndCreditsSettings {
  /** All eight groups, in the order they roll. */
  readonly order: readonly EndCreditsGroup[];
  /** The groups switched on. */
  readonly groups: readonly EndCreditsGroup[];
  readonly firstLine: string;
  readonly lastCard: string;
  readonly speed: EndCreditsSpeed;
  readonly loop: boolean;
}

const isGroup = (v: unknown): v is EndCreditsGroup => typeof v === "string" && (END_CREDITS_GROUPS as readonly string[]).includes(v);

/** The order with every group once: the ones it names first, in that order, then any it left out, in S-O24's. */
export function endCreditsOrder(raw: unknown): EndCreditsGroup[] {
  const named = Array.isArray(raw) ? raw.filter(isGroup) : [];
  return [...new Set([...named, ...END_CREDITS_GROUPS])];
}

/** Reads the widget's saved settings. Anything it can't use takes the default, so the widget always shows. */
export function endCreditsSettings(props: Readonly<Record<string, unknown>>): EndCreditsSettings {
  const text = (v: unknown, max: number, fallback: string): string => (typeof v === "string" && v.length <= max ? v : fallback);
  const groups = Array.isArray(props.groups) ? [...new Set(props.groups.filter(isGroup))] : [...END_CREDITS_DEFAULTS.groups];
  const speed = (END_CREDITS_SPEEDS as readonly unknown[]).includes(props.speed) ? (props.speed as EndCreditsSpeed) : END_CREDITS_DEFAULTS.speed;
  return {
    order: endCreditsOrder(props.order),
    groups,
    firstLine: text(props.firstLine, END_CREDITS_TEXT_LIMITS.firstLine, END_CREDITS_DEFAULTS.firstLine),
    lastCard: text(props.lastCard, END_CREDITS_TEXT_LIMITS.lastCard, END_CREDITS_DEFAULTS.lastCard),
    speed,
    loop: props.loop === true,
  };
}

/** What rolls: the groups switched on, in their order, without those with nobody in them. */
export function endCreditsShown(
  credits: EndCreditsOnStream,
  settings: Pick<EndCreditsSettings, "order" | "groups">,
): { group: EndCreditsGroup; entries: readonly EndCreditsEntry[] }[] {
  return settings.order.filter((g) => settings.groups.includes(g) && credits[g].length > 0).map((group) => ({ group, entries: credits[group] }));
}

/** "By itself": 12 seconds and 3 for each name, in fives, from 20 seconds to 10 minutes. 11 names roll in 45 seconds. */
export function endCreditsAutoSeconds(names: number): number {
  const seconds = Math.round((12 + 3 * Math.max(0, names)) / 5) * 5;
  return Math.min(600, Math.max(20, seconds));
}

/** How long the whole roll takes, in seconds, for these settings and people. */
export function endCreditsSeconds(credits: EndCreditsOnStream, settings: EndCreditsSettings): number {
  if (settings.speed !== "auto") return settings.speed;
  return endCreditsAutoSeconds(endCreditsShown(credits, settings).reduce((n, g) => n + g.entries.length, 0));
}

/**
 * The last card's two lines: "See you on Wednesday" and "19:00 UK time". {next_stream} becomes the day
 * ("today" and "tomorrow" without their "on"; a date when it is a week or more away, or after a holiday).
 * With nothing on the schedule it becomes "next time", and there is no second line.
 */
export function endCreditsLastCard(template: string, next: NextStreamOnStream | null, now: number): { big: string; small: string } {
  const tidy = (s: string): string => s.replace(/\s+/g, " ").trim();
  if (!template.includes(END_CREDITS_HOLE)) return { big: tidy(template), small: "" };
  const before = /(?:\b(?:on|at)\s+)?\{next_stream\}/gi;
  if (next === null) return { big: tidy(template.replace(before, "next time")), small: "" };
  const at = wallTime(next.startsAt, next.zone);
  const words = next.holidayUntil !== null ? longDate(at.date) : dayWords(at.date, wallTime(now, next.zone).date);
  const big = words === "Today" || words === "Tomorrow" ? template.replace(before, words.toLowerCase()) : template.replaceAll(END_CREDITS_HOLE, words);
  return { big: tidy(big), small: `${at.time} ${zoneWords(next.zone)}` };
}

/** O-26's made-up people, for previews before the first stream. */
export const END_CREDITS_SAMPLE: EndCreditsOnStream = {
  followers: ["mossy_owl", "new_neighbour", "Peat_and_Moss", "brick_by_brick"].map((name) => ({ name, detail: "" })),
  subscribers: [
    { name: "alexplays", detail: "14 months" },
    { name: "Rookwood", detail: "7 months" },
  ],
  gifted: [{ name: "alexplays", detail: "5" }],
  supporters: [
    { name: "DeeDeeBricks", detail: "" },
    { name: "tin_can_tom", detail: "" },
  ],
  raids: [{ name: "Kettle_Kat", detail: "with 42 viewers" }],
  mods: [{ name: "PixelWarden", detail: "" }],
  music: [
    { name: "Paperweight Waltz", detail: "Hold Music Heroes" },
    { name: "Tidewater", detail: "Northern Arcade" },
  ],
  chatters: ["mossy_owl", "alexplays", "PixelWarden", "Rookwood", "tin_can_tom", "Kettle_Kat"].map((name) => ({ name, detail: "" })),
};
