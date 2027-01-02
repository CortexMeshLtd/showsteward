/**
 * Wording for scheduled backups (decision 67): S-25's scheduled backups (drawn in full in S-60), S-61's
 * password dialogs, and Home's Needs attention. Pure, so it is tested alone. Every sentence comes from the Core's
 * `backups.state`; nothing here is worked out afresh except words and sums.
 */
import { BACKUP_KEEP, BACKUP_PASSWORD, type BackupDay, type BackupFolderNote, type BackupsState, type BackupWhen } from "@showsteward/protocol";
import { bytesWords } from "../assets/assets-format.js";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

/** Backups and moving, at its scheduled backups (Home's Needs attention opens it). */
export const SCHEDULED_BACKUPS_HASH = "#import-export/scheduled-backups";

export const WHEN_CHOICES: readonly { key: BackupWhen; label: string }[] = [
  { key: "after-stream", label: "After each stream" },
  { key: "daily", label: "Every day" },
  { key: "weekly", label: "Every week" },
];

export const DAY_WORDS: Readonly<Record<BackupDay, string>> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

/** The row that switches them on: "A whole copy to a folder, every week"; without the when until there is a folder. */
export function wholeCopyTitle(s: Pick<Schedule, "when" | "folder">): string {
  const when = WHEN_CHOICES.find((c) => c.key === s.when);
  return s.folder !== null && when ? `A whole copy to a folder, ${when.label.toLowerCase()}` : "A whole copy to a folder";
}

/** "04:00" in the clock chosen in Language and region. */
export function clockWords(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return timeOfDay(new Date(2000, 0, 1, h ?? 0, m ?? 0));
}

/** A time the streamer typed, as the schedule keeps it ("4:5" is not one; "4:05" and "04:05" are). Null when it isn't a time. */
export function parseTime(typed: string): string | null {
  const match = /^\s*([01]?\d|2[0-3])[:.]([0-5]\d)\s*$/.exec(typed);
  return match ? `${match[1]!.padStart(2, "0")}:${match[2]}` : null;
}

/** How many to keep, as typed: a whole number from 1 to 100, or null. */
export function parseKeep(typed: string): number | null {
  if (!/^\s*\d{1,3}\s*$/.test(typed)) return null;
  const n = Number(typed);
  return n >= BACKUP_KEEP.min && n <= BACKUP_KEEP.max ? n : null;
}

type Schedule = BackupsState["schedule"];

/** The When row's line (S-60). */
export function whenLine(s: Pick<Schedule, "when" | "time" | "day">): string {
  const closed = "If ShowSteward is closed, the backup is made when it next starts.";
  const live = "If you're live then, it waits until your stream ends.";
  switch (s.when) {
    case "after-stream":
      return "2 minutes after each stream ends. If ShowSteward is closed then, the backup is made when it next starts.";
    case "daily":
      return `Every day at ${clockWords(s.time)}. ${live} ${closed}`;
    case "weekly":
      return `Every ${DAY_WORDS[s.day]} at ${clockWords(s.time)}. ${live} ${closed}`;
  }
}

/** How many to keep, with the room they take worked out (S-60). */
export function keepLine(keep: number, estimateBytes: number | null): string {
  const newest = keep === 1 ? "The newest one" : `The newest ${keep}`;
  const room =
    estimateBytes === null || estimateBytes <= 0
      ? ""
      : keep === 1
        ? ` About ${bytesWords(estimateBytes)}.`
        : ` About ${bytesWords(estimateBytes)} each, so about ${bytesWords(estimateBytes * keep)} in all.`;
  return `${newest} that ShowSteward made in this folder.${room} Files it didn't make are never removed.`;
}

/** "E:" from "E:\ShowSteward backups"; the folder itself when it has no drive letter. */
const driveOf = (folder: string): string => /^[a-z]:/i.exec(folder)?.[0].toUpperCase() ?? folder;

/**
 * The one line under the folder, from where it is (S-60, "A folder just chosen"). A cloud service's own terms are
 * named here and nowhere else. Null when there is nothing to say (an ordinary folder on another disk).
 */
export function folderNoteLine(folder: string, note: BackupFolderNote | null): string | null {
  if (!note) return null;
  switch (note.kind) {
    case "cloud": {
      const service = note.service ?? "your cloud service";
      return `This folder is in ${service}. ${service}'s own app copies it to the cloud, and ${service}'s own terms cover it there.`;
    }
    case "removable":
      return `${driveOf(folder)} is a removable drive. Backups are made only while it is plugged in; one that is missed is made the next time it is.`;
    case "network":
      return "This folder is on another computer on your network. Backups are made only while this computer can reach it.";
    case "same-disk":
      return "This folder is on the same disk as ShowSteward. It helps if your settings go wrong, not if the disk fails. Another drive or a cloud folder is safer.";
    case "missing":
      return "This folder can't be found at the moment.";
    case "unknown":
      return `ShowSteward couldn't tell what kind of drive ${driveOf(folder)} is. If it's a removable or network drive, backups are made only while this computer can reach it.`;
    case "local":
      return null;
  }
}

const DAY_MS = 24 * 60 * 60_000;
const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const longDate = (d: Date, now: Date): string =>
  d.toLocaleDateString(dateLocale(), { day: "numeric", month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });

/**
 * "Today at 23:14", "Yesterday at 23:40", "Saturday at 23:40", "12 December at 04:00"; and ahead, for the next
 * backup, "Tomorrow at 04:00" and "Thursday at 21:30" within the week.
 */
export function atWords(iso: string, now: number): string {
  const d = new Date(iso);
  const today = new Date(now);
  const days = Math.round((startOfDay(today) - startOfDay(d)) / DAY_MS);
  const time = timeOfDay(d);
  if (days === 0) return `Today at ${time}`;
  if (days === 1) return `Yesterday at ${time}`;
  if (days === -1) return `Tomorrow at ${time}`;
  if (Math.abs(days) > 1 && Math.abs(days) < 7) return `${d.toLocaleDateString(dateLocale(), { weekday: "long" })} at ${time}`;
  return `${longDate(d, today)} at ${time}`;
}

/** "today", "yesterday", "Saturday", "12 December": for "none made since …". */
export function dayWords(iso: string, now: number): string {
  const d = new Date(iso);
  const today = new Date(now);
  const days = Math.round((startOfDay(today) - startOfDay(d)) / DAY_MS);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days > 1 && days < 7) return d.toLocaleDateString(dateLocale(), { weekday: "long" });
  return longDate(d, today);
}

/** The Last backup row (S-60): "Today at 23:14 · 640 MB · locked with the password set on 22 December · read back and checked · saved to the folder". */
export function lastLine(state: Pick<BackupsState, "last" | "lastGoodAt" | "schedule">, now: number): string {
  const last = state.last;
  if (last?.ok) {
    const parts = [atWords(last.at, now)];
    if (last.bytes !== null) parts.push(bytesWords(last.bytes));
    if (last.locked) {
      const set = state.schedule.passwordSetAt;
      parts.push(
        set && Date.parse(set) <= Date.parse(last.at)
          ? `locked with the password set on ${longDate(new Date(set), new Date(now))}`
          : "locked with an earlier password",
      );
    } else parts.push("not locked");
    parts.push("read back and checked", "saved to the folder");
    return parts.join(" · ");
  }
  if (state.lastGoodAt) return `${atWords(state.lastGoodAt, now)} · saved to the folder`;
  return "None yet.";
}

/** The Next backup row (S-60), and its chip. */
export function nextLine(state: Pick<BackupsState, "schedule" | "nextAt" | "waiting">, now: number): { text: string; waiting: boolean } {
  const s = state.schedule;
  if (!s.on) return { text: "Off. Switch it on above to make backups on this schedule; Back up now works at any time.", waiting: false };
  if (state.waiting) {
    const due = state.nextAt && s.when !== "after-stream" ? `Due at ${clockWords(s.time)}` : "Due now";
    return { text: `${due} · waits until your ${state.waiting === "live" ? "stream" : "rehearsal"} ends`, waiting: true };
  }
  if (s.when === "after-stream") return { text: "After your next stream", waiting: false };
  return { text: state.nextAt ? atWords(state.nextAt, now) : "Not known yet", waiting: false };
}

export interface RunLook {
  title: string;
  /** 0 to 1, or null while the size isn't known. */
  value: number | null;
  line: string;
}

/** A backup being made (S-60). */
export function runLook(running: NonNullable<BackupsState["running"]>): RunLook {
  const title =
    running.phase === "preparing"
      ? "Getting a backup ready…"
      : running.phase === "checking"
        ? "Reading the backup back to check it…"
        : running.phase === "finishing"
          ? "Finishing the backup…"
          : "Saving a backup…";
  const known = running.totalBytes > 0;
  const size = known ? `${bytesWords(running.doneBytes)} of ${bytesWords(running.totalBytes)}` : "Working out what goes in";
  const slow = running.paused
    ? " · Paused while OBS is dropping frames. It goes on by itself."
    : running.slow
      ? " · It runs slowly while you're live, so your stream isn't touched."
      : "";
  return { title, value: known ? Math.min(1, running.doneBytes / running.totalBytes) : null, line: `${size}${slow}` };
}

export interface ProblemLook {
  tone: "warn" | "bad";
  title: string;
  text: string;
  /** What else the banner offers beside Try again. */
  other: "choose-folder" | "keep-fewer" | "set-password" | null;
}

/**
 * S-60's banner. Amber when the streamer needs to do something (a folder away, no room, no password); red when it
 * is ShowSteward's own fault (a file that didn't read back), lesson 74.
 */
export function problemLook(state: Pick<BackupsState, "problem" | "lastGoodAt">, now: number): ProblemLook | null {
  const p = state.problem;
  if (!p) return null;
  const since = state.lastGoodAt ? ` Your last backup is from ${atWords(state.lastGoodAt, now).replace(/^[TY]/, (c) => c.toLowerCase())}.` : "";
  const reason = p.reason.trim();
  const title = p.code === "overdue" ? "No backup for a while" : p.missed >= 2 ? `The last ${p.missed} backups weren't made` : "This backup wasn't made";
  const other = p.code === "folder-missing" ? "choose-folder" : p.code === "no-room" ? "keep-fewer" : p.code === "no-password" ? "set-password" : null;
  return { tone: p.code === "check-failed" || p.code === "write-failed" ? "bad" : "warn", title, text: `${reason}${since}`, other };
}

/** Home's Needs attention line (S-60, "What Activity, Diagnostics and Home say"): only once the Core says it needs attention. */
export function homeLine(state: Pick<BackupsState, "problem" | "lastGoodAt">, now: number): string | null {
  const p = state.problem;
  if (!p?.attention) return null;
  if (p.code === "overdue") return p.reason;
  const since = state.lastGoodAt ? `None made since ${dayWords(state.lastGoodAt, now)}.` : "None made yet.";
  return `${since} ${p.reason}`;
}

/** S-61: what stops Lock backups being pressed, or null when it can be. */
export function passwordProblem(password: string, again: string): { first: string | null; second: string | null } {
  const first = password.length > 0 && password.length < BACKUP_PASSWORD.min ? `At least ${BACKUP_PASSWORD.min} characters, please.` : null;
  const second = again.length > 0 && again !== password ? "The two aren't the same." : null;
  return { first, second };
}

export const passwordReady = (password: string, again: string): boolean =>
  password.length >= BACKUP_PASSWORD.min && password.length <= BACKUP_PASSWORD.max && password === again;

/** S-61's one plain warning, said once when the lock is switched on. */
export const FORGET_WARNING = {
  bold: "If you forget this password, nobody can open these backups, us included.",
  rest: "Write it down somewhere safe.",
} as const;
