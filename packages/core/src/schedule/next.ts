/** Which stream is next, which was done, and when a holiday is on. Pure: the times are handed in. */
import { addDays, SCHEDULE_DUE_MS, SCHEDULE_NO_END_MS, wallTime, type ScheduleHoliday } from "@showsteward/protocol";
import type { Holiday, Segment } from "./twitch.js";

/** The channel's last stream: the one that runs, or the last that did. */
export interface LastLive {
  readonly startedAt: number;
  readonly liveNow: boolean;
}

export const endOf = (s: Pick<Segment, "startsAt" | "endsAt">): number => s.endsAt ?? s.startsAt + SCHEDULE_NO_END_MS;
const during = (s: Segment, at: number): boolean => s.startsAt <= at && at < endOf(s);

/**
 * When the streams start that the streamer has been live for: the one it was when they went live, else
 * the first one within the 2 hours after, and the one it is now while they still are.
 */
export function doneStarts(segments: readonly Segment[], last: LastLive | null, now: number): ReadonlySet<number> {
  if (!last) return new Set();
  const { startedAt, liveNow } = last;
  const on = segments.filter((s) => !s.cancelled);
  const was = on.find((s) => during(s, startedAt)) ?? on.find((s) => s.startsAt > startedAt && s.startsAt - SCHEDULE_DUE_MS <= startedAt);
  const is = liveNow ? on.find((s) => during(s, now)) : undefined;
  return new Set([was, is].flatMap((s) => (s ? [s.startsAt] : [])));
}

/** The next stream, from `segments` in order: not cancelled, over or done, and not in a holiday. */
export function nextOf(segments: readonly Segment[], holiday: Holiday | null, last: LastLive | null, now: number): Segment | null {
  const done = doneStarts(segments, last, now);
  const away = (s: Segment): boolean => holiday !== null && s.startsAt >= holiday.startsAt && s.startsAt < holiday.endsAt;
  return segments.find((s) => !s.cancelled && endOf(s) > now && !done.has(s.startsAt) && !away(s)) ?? null;
}

/** A holiday in days; null once it is over, when ShowSteward is about to switch it off. */
export function holidayDays(holiday: Holiday | null, zone: string, now: number): ScheduleHoliday | null {
  if (!holiday || now >= holiday.endsAt) return null;
  const end = wallTime(holiday.endsAt, zone);
  return {
    from: wallTime(holiday.startsAt, zone).date,
    // One that ends at midnight ends with the day before.
    until: end.time === "00:00" ? addDays(end.date, -1) : end.date,
    now: holiday.startsAt <= now,
  };
}
