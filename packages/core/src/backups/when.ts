/**
 * When a scheduled backup is due (decision 67), in local time: after each stream, every day at a
 * time, or every week on a day at a time. Days are stepped as calendar days, never as 24 hours, so a
 * clock change (the UK's last Sundays of March and October) keeps 04:00 at 04:00. A time that does
 * not exist on the day the clocks go forward (01:30 in the UK) runs an hour on that day (02:30), and
 * a time that happens twice when they go back runs at the first.
 */
import { BACKUP_DAYS, type BackupSchedule } from "@showsteward/protocol";

const DAY_MS = 24 * 60 * 60 * 1000;

type Plan = Pick<BackupSchedule, "on" | "when" | "time" | "day">;

/** JavaScript's day number (Sunday 0) for a BACKUP_DAYS name (Monday first). */
const jsDay = (day: BackupSchedule["day"]): number => (BACKUP_DAYS.indexOf(day) + 1) % 7;

function atTime(y: number, m: number, d: number, time: string): Date {
  const [h, mi] = time.split(":").map(Number) as [number, number];
  return new Date(y, m, d, h, mi, 0, 0);
}

/** The due time on the calendar day `offset` days from `now`'s, or null when that day isn't a due day. */
function dueOn(s: Plan, now: Date, offset: number): Date | null {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  if (s.when === "weekly" && day.getDay() !== jsDay(s.day)) return null;
  return atTime(day.getFullYear(), day.getMonth(), day.getDate(), s.time);
}

/** The next due time at or after `now`; null for "after each stream" and when switched off. */
export function nextDueAt(s: Plan, now: Date): Date | null {
  if (!s.on || s.when === "after-stream") return null;
  for (let offset = 0; offset <= 8; offset++) {
    const due = dueOn(s, now, offset);
    if (due && due.getTime() >= now.getTime()) return due;
  }
  return null;
}

/** The last due time at or before `now`; null for "after each stream" and when switched off. */
export function lastDueAt(s: Plan, now: Date): Date | null {
  if (!s.on || s.when === "after-stream") return null;
  for (let offset = 0; offset >= -8; offset--) {
    const due = dueOn(s, now, offset);
    if (due && due.getTime() <= now.getTime()) return due;
  }
  return null;
}

/** How far apart backups are meant to be: a day for daily, a week otherwise ("after each stream" counts as weekly). */
export function gapMs(s: Pick<BackupSchedule, "when">): number {
  return s.when === "daily" ? DAY_MS : 7 * DAY_MS;
}

const time = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/**
 * A run is owed when ShowSteward starts: one was noted as owed (a stream ended without a run, a time
 * passed while live), or a daily or weekly time passed since the last run, or since `since` (when it
 * was switched on) when it has never run.
 */
export function owedAtStart(s: BackupSchedule, now: Date, since?: Date | string | null): boolean {
  if (!s.on) return false;
  if (s.owedSince) return true;
  const due = lastDueAt(s, now);
  if (!due) return false;
  const marks = [time(s.last?.at), time(s.lastGoodAt), since instanceof Date ? since.getTime() : time(since)].filter((t): t is number => t !== null);
  if (marks.length === 0) return false;
  return due.getTime() > Math.max(...marks);
}

/**
 * Home's Needs attention: two runs in a row not made, or no good backup for twice the gap (14 days
 * after each stream) since the last good one, or since `since` (when it was switched on).
 */
export function needsAttention(s: BackupSchedule, now: Date, since?: Date | string | null): boolean {
  if (!s.on) return false;
  if (s.failuresInRow >= 2) return true;
  const from = time(s.lastGoodAt) ?? (since instanceof Date ? since.getTime() : time(since));
  if (from === null) return false;
  return now.getTime() - from > 2 * gapMs(s);
}
