/** The words of the Twitch schedule in the windows (D-44, S-40, S-41; decision record 56). Pure, so they are tested alone. */
import {
  addDays,
  briefDate,
  daysBetween,
  lengthWords,
  longDate,
  nextStreamText,
  SCHEDULE_LIMITS,
  SCHEDULE_NO_END_MS,
  SCHEDULE_SOON_MS,
  scheduleReply,
  shortDate,
  shortLength,
  wallTime,
  weekdayName,
  weekdayOf,
  type ScheduleForm,
  type ScheduleHoliday,
  type ScheduleState,
  type ScheduleStream,
} from "@showsteward/protocol";
import { spelt, type ConfirmOptions } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";
import { sampleReply } from "../commands/builtin-format.js";

const MINUTE = 60_000;

/** "19:00" or "7:00 pm", as S-02's Clock says; a time in the schedule's zone, whatever this computer's is. */
export const clockWords = (time: string): string => timeOfDay(new Date(2000, 0, 1, Number(time.slice(0, 2)), Number(time.slice(3))));
export const startWords = (startsAt: number, zone: string): string => clockWords(wallTime(startsAt, zone).time);

export const minutesOf = (s: Pick<ScheduleStream, "startsAt" | "endsAt">): number =>
  Math.max(1, Math.round(((s.endsAt ?? s.startsAt + SCHEDULE_NO_END_MS) - s.startsAt) / MINUTE));
export const isOver = (s: Pick<ScheduleStream, "startsAt" | "endsAt">, now: number): boolean => s.startsAt + minutesOf(s) * MINUTE <= now;

/** "4 to 10 January", "28 December to 3 January". */
export function weekWords(monday: string): string {
  const sunday = addDays(monday, 6);
  return monday.slice(0, 7) === sunday.slice(0, 7) ? `${Number(monday.slice(8))} to ${shortDate(sunday)}` : `${shortDate(monday)} to ${shortDate(sunday)}`;
}

/** "Wednesday 6 January, 19:00". */
export function whenWords(startsAt: number, zone: string): string {
  const at = wallTime(startsAt, zone);
  return `${longDate(at.date)}, ${clockWords(at.time)}`;
}

/** "Building the nether hub · Minecraft · 3 hours". */
export const detailWords = (s: ScheduleStream): string =>
  [s.title, s.category?.name, s.endsAt === null ? null : lengthWords(minutesOf(s))].filter(Boolean).join(" · ");
/** "Minecraft · 3 h". */
export const blockWords = (s: ScheduleStream): string =>
  [s.category?.name, s.endsAt === null ? null : shortLength(minutesOf(s)).replaceAll(" ", "\u00a0")].filter(Boolean).join(" · ");

/** "in 2 days", "tomorrow", "in 3 hours", "10 minutes ago". */
export function untilWords(startsAt: number, now: number, zone: string): string {
  const days = daysBetween(wallTime(now, zone).date, wallTime(startsAt, zone).date);
  if (days > 1) return `in ${days} days`;
  if (days === 1) return "tomorrow";
  const minutes = Math.round((startsAt - now) / MINUTE);
  if (minutes === 0) return "now";
  const words = lengthWords(Math.abs(minutes) < 60 ? Math.abs(minutes) : Math.round(Math.abs(minutes) / 60) * 60);
  return minutes > 0 ? `in ${words}` : `${words} ago`;
}

/** D-44's chip: "Wed 19:00", or "today 19:00". Null when there is nothing to show: no stream in the next 7 days. */
export function chipWords(state: ScheduleState, now: number): { holiday: boolean; words: string; bold: string } | null {
  if (state.holiday?.now) return { holiday: true, words: "On holiday until", bold: briefDate(state.holiday.until) };
  const next = state.next;
  if (!next || next.startsAt - now > SCHEDULE_SOON_MS) return null;
  const at = wallTime(next.startsAt, state.zone);
  const today = wallTime(now, state.zone).date === at.date;
  return { holiday: false, words: "Next stream", bold: `${today ? "today" : weekdayName(at.weekday).slice(0, 3)} ${clockWords(at.time)}` };
}

/** "You are on holiday until Sunday 24 January", and when it ends by itself. */
export function holidayWords(holiday: ScheduleHoliday): { title: string; text: string } {
  const back = weekdayName(weekdayOf(addDays(holiday.until, 1)));
  return holiday.now
    ? { title: `You are on holiday until ${longDate(holiday.until)}`, text: `It switches itself off on ${back}, while ShowSteward is open.` }
    : {
        title: `Your holiday is from ${longDate(holiday.from)} to ${longDate(holiday.until)}`,
        text: `It is on Twitch now, and switches itself off on the ${back} after, while ShowSteward is open.`,
      };
}

/** The days the holiday card begins with: next week, Monday to Sunday. */
export function holidayDays(today: string): { from: string; until: string } {
  const from = addDays(today, 7 - weekdayOf(today));
  return { from, until: addDays(from, 6) };
}

// ---------------------------------------------------------------- the form (S-41)

/** "3 h", "2h30", "2 h 30 min", "90 min", "1:30" or "3" in minutes; null when it is no length. A bare number up to 23 is hours. */
export function readLength(typed: string): number | null {
  const text = typed.trim().toLowerCase().replace(/\s+/g, "");
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const bare = /^(\d+(?:[.,]\d+)?)$/.exec(text);
  const number = (n: string | undefined): number => Number((n ?? "0").replace(",", "."));
  if (bare) return Math.round(number(bare[1]) <= SCHEDULE_LIMITS.maxMinutes / 60 ? number(bare[1]) * 60 : number(bare[1]));
  const words = /^(?:(\d+(?:[.,]\d+)?)h(?:ours?|rs?)?)?(?:(\d+)(?:m(?:in(?:ute)?s?)?)?)?$/.exec(text);
  if (!words || (words[1] === undefined && words[2] === undefined)) return null;
  return Math.round(number(words[1]) * 60) + Number(words[2] ?? 0);
}

/** What the form opens with: a stream as it is, or a new one on a day. */
export function formOf(stream: ScheduleStream | null, day: string, zone: string): ScheduleForm {
  if (!stream) return { title: "", category: null, weekly: true, weekday: weekdayOf(day), date: day, time: "19:00", minutes: 180, show: null };
  const at = wallTime(stream.startsAt, zone);
  const { title, category, weekly, show } = stream;
  return { title, category, weekly, weekday: at.weekday, date: at.date, time: at.time, minutes: minutesOf(stream), show };
}

const same = (a: ScheduleForm, b: ScheduleForm, but: "show" | null): boolean =>
  a.title.trim() === b.title.trim() &&
  a.category?.id === b.category?.id &&
  a.weekly === b.weekly &&
  (a.weekly ? a.weekday === b.weekday : a.date === b.date) &&
  a.time === b.time &&
  a.minutes === b.minutes &&
  (but === "show" || a.show === b.show);
/** What pressing Save does: "nothing" closes the form, and "here" is only the running order, which Twitch knows nothing of. */
export const whatChanged = (was: ScheduleForm, now: ScheduleForm): "nothing" | "here" | "twitch" =>
  same(was, now, null) ? "nothing" : same(was, now, "show") ? "here" : "twitch";

/** Why an open form can't be saved while the schedule isn't there. */
export function blockedWords(state: Pick<ScheduleState, "status" | "problem"> | null): string {
  if (state?.status === "signed-out") return "No Twitch channel is signed in. Connect Twitch again to save this: what you typed stays here.";
  if (state?.status === "failed" && state.problem) return state.problem;
  return "ShowSteward is reading your schedule from Twitch. What you typed stays here.";
}

/** The line under How often. */
export function oftenNote(form: Pick<ScheduleForm, "weekly" | "weekday">, change: boolean, canOneOff: boolean | null): string | null {
  if (change && form.weekly) return `Changes count for every ${weekdayName(form.weekday)}. Twitch can't change one week only.`;
  if (change) return "Twitch can't turn a one-off stream into a weekly one.";
  return canOneOff === false ? "Twitch lets only Affiliates and Partners add a one-off stream." : null;
}

// ---------------------------------------------------------------- questions

/** "Wednesday's stream", or "the stream on Wednesday 27 January" when its day alone could mean another week. */
export function streamName(startsAt: number, now: number, zone: string): string {
  const at = wallTime(startsAt, zone);
  const days = daysBetween(wallTime(now, zone).date, at.date);
  return days >= 0 && days < 7 ? `${weekdayName(at.weekday)}'s stream` : `the stream on ${longDate(at.date)}`;
}
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

export function cancelQuestion(s: ScheduleStream, now: number, zone: string): ConfirmOptions & { done: string } {
  const name = streamName(s.startsAt, now, zone);
  return {
    title: `Cancel ${name}?`,
    body: spelt`Viewers see it as cancelled on Twitch.${s.weekly ? " The weeks after stay as they are." : ""} ShowSteward can't bring it back afterwards.`,
    cancelLabel: "Keep it",
    confirmLabel: "Cancel the stream",
    done: spelt`${sentence(name)} is cancelled on Twitch`,
  };
}

export function moveQuestion(was: ScheduleForm, to: ScheduleForm): ConfirmOptions {
  const day = weekdayName(was.weekday);
  const otherDay = was.weekday !== to.weekday;
  const otherTime = was.time !== to.time;
  const place = otherDay ? `${weekdayName(to.weekday)}${otherTime ? ` at ${clockWords(to.time)}` : ""}` : clockWords(to.time);
  const asBefore = was.title.trim() === to.title.trim() && was.category?.id === to.category?.id;
  return {
    title: `Move every ${day}'s stream to ${place}?`,
    body: `Twitch can't move a weekly stream, so ShowSteward takes it off your schedule and adds it again ${otherDay ? "on" : "at"} ${place}, with ${
      asBefore ? "the same title and category" : "the title and category you chose"
    }. If that can't be added, the old one is put back.`,
    cancelLabel: `Keep ${otherDay ? day : clockWords(was.time)}`,
    confirmLabel: "Move it",
    tone: "primary",
  };
}

export interface DeleteWords {
  title: string;
  body: string;
  keep: string;
  /** Null when it can't be cancelled: Twitch cancels only the next one. */
  cancel: string | null;
  remove: string;
  done: string;
}
export function deleteWords(s: ScheduleStream, now: number, zone: string): DeleteWords {
  if (!s.weekly) {
    const name = streamName(s.startsAt, now, zone);
    return {
      title: `Delete ${name}?`,
      body: `It goes from your schedule on Twitch.${s.canCancel ? " To show viewers that it is off, cancel it instead." : ""}`,
      keep: "Keep it",
      cancel: s.canCancel ? "Cancel it" : null,
      remove: "Delete it",
      done: `${sentence(name)} is off your schedule`,
    };
  }
  const day = weekdayName(wallTime(s.startsAt, zone).weekday);
  return {
    title: `Delete every ${day}'s stream?`,
    body: `All the ${day}s go from your schedule on Twitch.${s.canCancel ? " To miss only the next one, cancel it instead." : ""}`,
    keep: "Keep them",
    cancel: s.canCancel ? "Cancel the next one" : null,
    remove: "Delete them all",
    done: `${day}s are off your schedule`,
  };
}

// ---------------------------------------------------------------- in the running order panel (D-44)

const EVENING = "18:00";
/** The line about the stream that is due. `picked`: its running order is the one picked. Null when there is nothing to say. */
export function dueWords(
  due: NonNullable<ScheduleState["due"]>,
  picked: boolean,
  now: number,
  zone: string,
): { words: string; still: string; end: string; use: string | null } | null {
  const { stream, offer } = due;
  if (!picked && !offer) return null;
  const at = wallTime(stream.startsAt, zone);
  const days = daysBetween(wallTime(now, zone).date, at.date);
  const day = days > 0 ? "tomorrow" : days < 0 ? "last night" : at.time >= EVENING ? "tonight" : "today";
  const lead = `${picked ? `Picked for ${day}` : sentence(day)}, ${clockWords(at.time)}.`;
  if (!offer) return { words: lead, still: "", end: "", use: null };
  const { title, category } = offer;
  const use = `Use ${day === "last night" ? "its title" : `${day}'s`}`;
  if (title) return { words: `${lead} Title on Twitch is still`, still: `"${title}"`, end: category ? `, in ${category}.` : ".", use };
  if (title === "") return { words: `${lead} Twitch shows no title yet.`, still: "", end: "", use };
  return category
    ? { words: `${lead} Category on Twitch is still`, still: category, end: ".", use }
    : { words: `${lead} Twitch shows no category yet.`, still: "", end: "", use };
}

// ---------------------------------------------------------------- !schedule (S-40 "Tell your viewers")

/** What !schedule answers now, as the Core does it. */
export function replyNow(reply: string, state: Pick<ScheduleState, "next" | "zone" | "holiday">): string {
  const away = state.holiday?.now ? `On holiday until ${longDate(state.holiday.until)}.` : "";
  if (!state.next) return away || "No stream is on the schedule right now.";
  const values = {
    next_stream: nextStreamText(state.next.startsAt, state.zone),
    title: state.next.title,
    game: state.next.category?.name ?? "",
    user: "mossy_owl",
  };
  return `${away} ${sampleReply(scheduleReply(reply, values), values)}`.trim();
}
