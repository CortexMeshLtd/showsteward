/**
 * The Twitch schedule (mock-ups D-44, S-40, S-41, O-24 and S-O23; decision record 56).
 *
 * - Twitch holds the schedule. The Core reads it, changes it, and keeps only which running order goes
 *   with which stream (settings area "schedule").
 * - Twitch gives every time in UTC and no time zone, so days and times are worked out in the computer's
 *   zone, here, for the Core, the windows and the overlay page alike. A weekly 19:00 stays 19:00 when
 *   the clocks change. Weeks begin on Monday.
 */
import { z } from "zod";
import { showIdSchema } from "./shows.js";
import { streamCategorySchema } from "./stream-info.js";
import { twitchFeatureSchema } from "./twitch.js";

export const SCHEDULE_LIMITS = {
  title: 140,
  minMinutes: 30,
  maxMinutes: 1_380,
  /** Twitch's own: past this it refuses another. */
  streams: 365,
  /** What one week's answer holds at most. */
  inOneWeek: 200,
} as const;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A stream is due from this long before it starts until the streamer has been live for it. */
export const SCHEDULE_DUE_MS = 2 * HOUR;
/** D-44: the top bar shows a stream this long before. */
export const SCHEDULE_SOON_MS = 7 * DAY;
/** How long a stream with no end is taken to last. */
export const SCHEDULE_NO_END_MS = 4 * HOUR;

// ---------------------------------------------------------------- days and times in a time zone

const DATE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
/** A day in the computer's time zone: "2027-01-06". */
export const localDateSchema = z
  .string()
  .regex(DATE, "not a day")
  .refine((d) => addDays(d, 0) === d, "not a day");
/** "19:00". */
export const localTimeSchema = z.string().regex(TIME, "not a time");

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** A moment as a clock on the wall shows it. */
export interface WallTime {
  /** "2027-01-06" */
  readonly date: string;
  /** "19:00" */
  readonly time: string;
  /** Monday is 0. */
  readonly weekday: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, zone: string): { date: string; time: string; second: number } {
  let format = formats.get(zone);
  if (!format) {
    const two = "2-digit" as const;
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: two,
      day: two,
      hour: two,
      minute: two,
      second: two,
    });
    formats.set(zone, format);
  }
  const of = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]));
  return { date: `${of.year}-${of.month}-${of.day}`, time: `${of.hour}:${of.minute}`, second: Number(of.second) };
}

/** A browser knows this zone: one in OBS can be older than the app's. */
function isZone(zone: string): boolean {
  try {
    parts(0, zone);
    return true;
  } catch {
    return false;
  }
}

const utc = (date: string, time = "00:00"): number => Date.parse(`${date}T${time}:00Z`);
/** How far the zone's clocks are ahead of UTC at a moment. */
function ahead(ms: number, zone: string): number {
  const at = parts(ms, zone);
  return utc(at.date, at.time) + at.second * 1000 - Math.floor(ms / 1000) * 1000;
}

export const weekdayOf = (date: string): number => (new Date(utc(date)).getUTCDay() + 6) % 7;
export const addDays = (date: string, days: number): string => {
  const at = utc(date);
  return Number.isFinite(at) ? new Date(at + days * DAY).toISOString().slice(0, 10) : "";
};
export const daysBetween = (from: string, to: string): number => Math.round((utc(to) - utc(from)) / DAY);
/** The Monday of a day's week. */
export const mondayOf = (date: string): string => addDays(date, -weekdayOf(date));

export function wallTime(ms: number, zone: string): WallTime {
  const { date, time } = parts(ms, zone);
  return { date, time, weekday: weekdayOf(date) };
}

/**
 * When a clock in the zone shows this day and time. A time the clocks skip in spring is the one an hour
 * later, and of one that comes twice in autumn the first is meant.
 */
export function instantOf(date: string, time: string, zone: string): number {
  const wall = utc(date, time);
  const before = wall - ahead(wall - DAY, zone);
  const after = wall - ahead(wall + DAY, zone);
  const shows = (ms: number): boolean => {
    const at = parts(ms, zone);
    return at.date === date && at.time === time;
  };
  const found = [before, after].filter(shows);
  return found.length > 0 ? Math.min(...found) : before;
}

/** The next time the zone's clocks show this weekday and time: today when it is still to come. */
export function nextWeekly(weekday: number, time: string, zone: string, now: number): number {
  const today = parts(now, zone).date;
  const day = addDays(today, (weekday - weekdayOf(today) + 7) % 7);
  const at = instantOf(day, time, zone);
  return at > now ? at : instantOf(addDays(day, 7), time, zone);
}

// ---------------------------------------------------------------- words

export const weekdayName = (weekday: number): string => WEEKDAYS[weekday] ?? "";
/** "Wednesday 6 January". */
export const longDate = (date: string): string => `${weekdayName(weekdayOf(date))} ${shortDate(date)}`;
/** "6 January". */
export const shortDate = (date: string): string => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""}`;
/** "Sun 24 Jan". */
export const briefDate = (date: string): string =>
  `${weekdayName(weekdayOf(date)).slice(0, 3)} ${Number(date.slice(8))} ${(MONTHS[Number(date.slice(5, 7)) - 1] ?? "").slice(0, 3)}`;

/** O-24: "Today", "Tomorrow", a day's name for the rest of the next week, then the date. */
export function dayWords(date: string, today: string): string {
  const days = daysBetween(today, date);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days > 1 && days < 7 ? weekdayName(weekdayOf(date)) : longDate(date);
}

const hoursAnd = (minutes: number, hour: (n: number) => string, minute: (n: number) => string): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 ? hour(h) : "", m > 0 || h === 0 ? minute(m) : ""].filter(Boolean).join(" ");
};
/** "3 hours", "2 hours 30 minutes". */
export const lengthWords = (minutes: number): string =>
  hoursAnd(
    minutes,
    (h) => `${h} ${h === 1 ? "hour" : "hours"}`,
    (m) => `${m} ${m === 1 ? "minute" : "minutes"}`,
  );
/** "3 h", "2 h 30 min". */
export const shortLength = (minutes: number): string =>
  hoursAnd(
    minutes,
    (h) => `${h} h`,
    (m) => `${m} min`,
  );

/** Names browsers still use for a zone whose city is written differently today. */
const CITY_NOW: Readonly<Record<string, string>> = {
  Calcutta: "Kolkata",
  Katmandu: "Kathmandu",
  Rangoon: "Yangon",
  Saigon: "Ho Chi Minh City",
  Kiev: "Kyiv",
  Godthab: "Nuuk",
  Faeroe: "Faroe",
  Dacca: "Dhaka",
  Ulan_Bator: "Ulaanbaatar",
};
const UTC_ZONES = new Set(["UTC", "Etc/UTC", "Etc/GMT", "GMT", "Etc/UCT", "Etc/Zulu", "Etc/Universal", "Etc/Greenwich"]);
/** "London", "New York", "UTC": what a zone is called on the schedule's page. */
export function zoneCity(zone: string): string {
  if (UTC_ZONES.has(zone)) return "UTC";
  // The database writes these the wrong way round: Etc/GMT+5 is five hours behind.
  const fixed = /^Etc\/GMT([+-])(\d{1,2})$/.exec(zone);
  if (fixed) return `UTC${fixed[1] === "+" ? "-" : "+"}${fixed[2]}`;
  const city = zone.split("/").at(-1) ?? zone;
  return CITY_NOW[city] ?? city.replaceAll("_", " ");
}
/** "UK time", "New York time", "UTC": true in summer and winter, and short enough for a card. */
export function zoneWords(zone: string): string {
  if (["Europe/London", "Europe/Belfast", "GB"].includes(zone)) return "UK time";
  const city = zoneCity(zone);
  return city.startsWith("UTC") ? city : `${city} time`;
}

// ---------------------------------------------------------------- the schedule

const time = z.number().int().nonnegative();

/** One stream on the schedule. A weekly one is on it once for each week, each with an id of its own. */
export const scheduleStreamSchema = z.object({
  id: z.string().min(1).max(300),
  startsAt: time,
  /** Null when Twitch gives no end. */
  endsAt: time.nullable(),
  title: z.string().max(SCHEDULE_LIMITS.title * 2),
  category: streamCategorySchema.nullable(),
  weekly: z.boolean(),
  cancelled: z.boolean(),
  /** It can be cancelled: a one-off before it starts, and of a weekly one only the next, as Twitch cancels no other. */
  canCancel: z.boolean(),
  /** The running order that goes with it; null for none, and for one that has been deleted. */
  show: showIdSchema.nullable(),
});
export type ScheduleStream = z.output<typeof scheduleStreamSchema>;

export const scheduleHolidaySchema = z.object({ from: localDateSchema, until: localDateSchema, now: z.boolean() });
export type ScheduleHoliday = z.output<typeof scheduleHolidaySchema>;

/** What S-41's form holds. `date` is read for a one-off and `weekday` for a weekly one. */
export const scheduleFormSchema = z.strictObject({
  title: z.string().max(SCHEDULE_LIMITS.title * 4),
  category: streamCategorySchema.nullable(),
  weekly: z.boolean(),
  weekday: z.number().int().min(0).max(6),
  date: localDateSchema,
  time: localTimeSchema,
  minutes: z
    .number()
    .int()
    .min(1)
    .max(7 * 24 * 60),
  show: showIdSchema.nullable(),
});
export type ScheduleForm = z.output<typeof scheduleFormSchema>;

export const scheduleStateSchema = z.object({
  /** "failed": never read; `problem` says why. A read that fails later leaves what was read, with `problem`. */
  status: z.enum(["signed-out", "reading", "ready", "failed"]),
  problem: z.string().max(300).nullable(),
  /** Goes up whenever the schedule was read or changed, so a page knows to ask for its week again. */
  revision: z.number().int().nonnegative(),
  readAt: time.nullable(),
  /** The computer's time zone, as "Europe/London". */
  zone: z.string().max(100),
  /** Twitch lets ShowSteward change it. */
  canChange: z.boolean(),
  /** Affiliates and Partners, who alone may add a one-off stream or move one. Null while that isn't known. */
  canOneOff: z.boolean().nullable(),
  /** There are streams on it, however far away. */
  any: z.boolean(),
  /** The next stream: not a cancelled one, the one being done now, or one in a holiday. */
  next: scheduleStreamSchema.nullable(),
  /** The stream the streamer is about to do, from 2 hours before until they have been live for it. Only while offline. */
  due: z
    .object({
      stream: scheduleStreamSchema,
      /** What Twitch shows now where the schedule says something else; null when there is nothing to offer. */
      offer: z.object({ title: z.string().max(300).nullable(), category: z.string().max(200).nullable() }).nullable(),
    })
    .nullable(),
  holiday: scheduleHolidaySchema.nullable(),
  /** A weekly stream that was taken off to be moved, and is on the schedule neither way. */
  lost: z.object({ title: z.string().max(SCHEDULE_LIMITS.title * 2), weekday: z.number().int().min(0).max(6), time: localTimeSchema }).nullable(),
});
export type ScheduleState = z.output<typeof scheduleStateSchema>;

/** `schedule.week`: one week of it, read from Twitch unless it was just read. */
export const scheduleWeekParamsSchema = z.object({ monday: localDateSchema });
export const scheduleWeekSchema = z.object({
  monday: localDateSchema,
  revision: z.number().int().nonnegative(),
  /** In order of their start, the ones that begin in this week. */
  streams: z.array(scheduleStreamSchema).max(SCHEDULE_LIMITS.inOneWeek),
});
export type ScheduleWeek = z.output<typeof scheduleWeekSchema>;

export const scheduleAddParamsSchema = z.object({ form: scheduleFormSchema });
/** `was`: the stream as the form opened, so what Twitch has by now is compared with what was seen. */
export const scheduleChangeParamsSchema = z.object({
  was: scheduleStreamSchema,
  form: scheduleFormSchema,
  /** The streamer has said yes to a weekly stream being taken off and added again. */
  move: z.boolean(),
});
/** `startsAt` goes with the id: a press on a card that has been open a while never cancels another week. */
export const scheduleCancelParamsSchema = z.object({ id: z.string().max(300), startsAt: time });
/** `was`: the stream as it was opened, so it is looked for where it should be before it is said to be gone. */
export const scheduleRemoveParamsSchema = z.object({ was: scheduleStreamSchema });
export const scheduleHolidayParamsSchema = z.union([
  z.object({ on: z.literal(false) }),
  z.object({ on: z.literal(true), from: localDateSchema, until: localDateSchema }),
]);
/** "Use tonight's": the title and category of the stream that is due. */
export const scheduleUseDueParamsSchema = z.object({ startsAt: time });
/** After a stream was taken off and could not be added: put it back, or leave it off. */
export const schedulePutBackParamsSchema = z.object({ back: z.boolean() });

export const SCHEDULE_FIELDS = ["title", "category", "day", "start", "length", "holiday"] as const;
export const scheduleResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    state: scheduleStateSchema,
    /** Anything else to say: Twitch took it but doesn't show it yet. */
    note: z.string().max(600).nullable(),
  }),
  z.object({
    ok: z.literal(false),
    state: scheduleStateSchema,
    reason: z.string().max(800),
    /** The box of the form it is about. */
    field: z.enum(SCHEDULE_FIELDS).nullable(),
    /** Twitch has to allow this first. */
    feature: twitchFeatureSchema.nullable(),
    /** A weekly stream can't be moved without asking: send it again with `move`. */
    asksToMove: z.boolean(),
  }),
]);
export type ScheduleResult = z.output<typeof scheduleResultSchema>;

const WEEK_MINUTES = 7 * 24 * 60;
interface InTheWeek {
  readonly weekday: number;
  readonly time: string;
  readonly minutes: number;
}
/** Whether two weekly streams are ever on at once. By the clock on the wall, which is the same in summer and winter. */
export function weeklyOverlap(a: InTheWeek, b: InTheWeek): boolean {
  const start = (s: InTheWeek): number => s.weekday * 1_440 + Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3));
  const gap = (start(b) - start(a) + WEEK_MINUTES) % WEEK_MINUTES;
  return gap < a.minutes || WEEK_MINUTES - gap < b.minutes;
}

// ---------------------------------------------------------------- on the overlay, and in chat

export const NEXT_STREAM_WIDGET = "next-stream";
/** The size of its day and time as O-24 draws it, in canvas pixels. */
export const NEXT_STREAM_SIZE = 88;
/** The same words wherever text can have them: replies, timed messages, rules, text widgets, animations. */
export const NEXT_STREAM_VARIABLE = "next_stream";

/** What the Core puts in the widget's `next` prop. The page works the words out itself, so they turn over at midnight. */
export const nextStreamOnStreamSchema = z.strictObject({
  startsAt: time,
  title: z.string().max(SCHEDULE_LIMITS.title * 2),
  category: z.string().max(200),
  zone: z.string().min(1).max(100).refine(isZone, "not a time zone"),
  /** The last day of the holiday it comes after, while that is on. */
  holidayUntil: localDateSchema.nullable(),
});
export type NextStreamOnStream = z.output<typeof nextStreamOnStreamSchema>;

/** O-24's two lines: "Friday 19:00" and "Charity build night · Minecraft", or the day back from a holiday. */
export function nextStreamLines(
  next: NextStreamOnStream,
  show: { streamTitle: boolean; category: boolean; timeZone: boolean },
  now: number,
): { when: string; what: string } {
  const at = wallTime(next.startsAt, next.zone);
  if (next.holidayUntil !== null) {
    const straightAfter = daysBetween(next.holidayUntil, at.date) === 1;
    return { when: longDate(at.date), what: straightAfter ? "On holiday until then" : `On holiday until ${longDate(next.holidayUntil)}` };
  }
  return {
    when: `${dayWords(at.date, wallTime(now, next.zone).date)} ${at.time}${show.timeZone ? ` ${zoneWords(next.zone)}` : ""}`,
    what: [show.streamTitle ? next.title : "", show.category ? next.category : ""].filter(Boolean).join(" · "),
  };
}

/** {next_stream}: "Wednesday 6 January at 19:00 UK time". The whole date, as it may be read later or elsewhere. */
export function nextStreamText(startsAt: number, zone: string): string {
  const at = wallTime(startsAt, zone);
  return `${longDate(at.date)} at ${at.time} ${zoneWords(zone)}`;
}

/** !schedule's reply until the streamer writes another. */
export const SCHEDULE_REPLY = "Next stream: {next_stream}. {title}, in {game}.";
/** The reply to fill in: the one above says only what the stream has, so it never ends in "in .". */
export function scheduleReply(reply: string, stream: { title: string; game: string }): string {
  if (reply !== SCHEDULE_REPLY || (stream.title && stream.game)) return reply;
  return stream.title ? "Next stream: {next_stream}. {title}." : stream.game ? "Next stream: {next_stream}, in {game}." : "Next stream: {next_stream}.";
}

// ---------------------------------------------------------------- what the Core keeps (settings area "schedule")

const slot = { weekly: z.boolean(), weekday: z.number().int().min(0).max(6), date: localDateSchema, time: localTimeSchema } as const;
const keptTitle = z.string().max(SCHEDULE_LIMITS.title * 2);
/** As many as one read holds. */
export const SCHEDULE_MAX_IDS = 200;

/**
 * Which running order goes with a stream. Twitch gives each week of a weekly stream an id of its own and
 * doesn't say what they share, so a stream is known by the ids it had when it was last read, else by its
 * day, time and title. A weekly one given another title or time on Twitch's site is still found by its
 * ids; one changed there so long ago that none of those weeks is left loses its running order.
 */
export const scheduleLinkSchema = z.strictObject({
  channel: z.string().min(1).max(64),
  show: showIdSchema,
  ...slot,
  title: keptTitle,
  /** Those of every week that was read. */
  ids: z.array(z.string().max(300)).max(SCHEDULE_MAX_IDS),
  /** When it was last on the schedule. */
  seenAt: time,
});
export type ScheduleLink = z.output<typeof scheduleLinkSchema>;

/** A weekly stream being moved: written down before it is taken off, so it can be put back whatever happens. */
export const scheduleMovingSchema = z.strictObject({
  channel: z.string().min(1).max(64),
  weekday: slot.weekday,
  time: slot.time,
  title: keptTitle,
  category: streamCategorySchema.nullable(),
  minutes: z.number().int().min(1).max(SCHEDULE_LIMITS.maxMinutes),
  show: showIdSchema.nullable(),
  /** Where it goes, and what it is called there. */
  to: z.strictObject({ weekday: slot.weekday, time: slot.time, title: keptTitle, show: showIdSchema.nullable() }),
  /** When the next one was to start, if that one was cancelled: the move must not bring it back. */
  cancelled: time.nullable(),
  /** When Twitch was asked to take it off. */
  offAt: time,
});
export type ScheduleMoving = z.output<typeof scheduleMovingSchema>;

const scheduleOwnHolidaySchema = z.strictObject({ channel: z.string().min(1).max(64), startsAt: time, endsAt: time, setAt: time });
export type ScheduleOwnHoliday = z.output<typeof scheduleOwnHolidaySchema>;

export const SCHEDULE_MAX_LINKS = 200;
export const SCHEDULE_MAX_CHANNELS = 20;
export const scheduleSettingsSchema = z.strictObject({
  links: z.array(scheduleLinkSchema).max(SCHEDULE_MAX_LINKS),
  /** The stream a show was last picked for, so it is picked once and a later choice of the streamer's stays. */
  picked: z.strictObject({ channel: z.string().max(64), startsAt: time, show: showIdSchema }).nullable(),
  /** At most one for each channel. */
  moving: z.array(scheduleMovingSchema).max(SCHEDULE_MAX_CHANNELS),
  /** The holiday ShowSteward set on each channel: with nothing on the schedule Twitch doesn't say whether one is on. */
  holidays: z.array(scheduleOwnHolidaySchema).max(SCHEDULE_MAX_CHANNELS),
});
export type ScheduleSettings = z.output<typeof scheduleSettingsSchema>;

/** Version 1 kept one move for whichever channel, without the new title and running order, and no holiday. */
export function migrateScheduleV1(data: unknown): unknown {
  const { moving, ...rest } = data as { moving: { title: string; show: string | null; to: object } | null };
  return {
    ...rest,
    moving: moving ? [{ ...moving, to: { ...moving.to, title: moving.title, show: moving.show }, cancelled: null, offAt: 0 }] : [],
    holidays: [],
  };
}
