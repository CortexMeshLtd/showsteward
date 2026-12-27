/**
 * The page's words that are worked out from values: levels, times, counts, refusals (MV-02), problems (MV-10).
 * Everything else is written where it is drawn, as the mock-ups say it. No DOM here, so it is tested under Node.
 */
import { MODVIEW_CLOSE, type ModLevel, type MvChannel } from "@showsteward/protocol/modview";

export const num = (value: number): string => value.toLocaleString("en-GB");
export const plural = (count: number, one: string, many: string): string => `${num(count)} ${count === 1 ? one : many}`;

export const LEVEL_WORDS: Readonly<Record<ModLevel, string>> = { helper: "Helper", trusted: "Trusted", custom: "Custom" };

/** "you're Trusted", "you're a Helper" (MV-03). */
export const youAre = (level: ModLevel): string => (level === "helper" ? "you're a Helper" : `you're ${LEVEL_WORDS[level]}`);

export const DEVICE_WORDS = { phone: "on a phone", computer: "on a computer", showsteward: "in ShowSteward" } as const;

const pad = (value: number): string => String(value).padStart(2, "0");

/** "20:41", by this device's clock. */
export function clock(at: number): string {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** How long a stream has been live: "1:42" (MV-03's phone) or "1:42:07" (the computer's list). */
export function liveFor(since: number, now: number, seconds: boolean): string {
  const total = Math.max(0, Math.floor((now - since) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return seconds ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${hours}:${pad(minutes)}`;
}

/** "18:40" or "1:02:05": a running order's time left, and a song's place. */
export function minutesSeconds(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const startOfDay = (at: number): number => {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/** "21 December, 23:14" (MV-09's copy). */
export const longWhen = (at: number): string => {
  const date = new Date(at);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${clock(at)}`;
};
/** "21 Dec, 23:14". */
export const shortWhen = (at: number): string => {
  const date = new Date(at);
  return `${date.getDate()} ${MONTHS[date.getMonth()]!.slice(0, 3)}, ${clock(at)}`;
};

/** "Today, 10:12", "Yesterday, 18:02", "20 Dec, 10:12" (MV-09's waiting list). */
export function dayAndTime(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days === 0) return `Today, ${clock(at)}`;
  if (days === 1) return `Yesterday, ${clock(at)}`;
  return shortWhen(at);
}

/** "Today", "3 Mar 2026" (a viewer's card). */
export function dayWords(at: number | null, now: number): string {
  if (at === null) return "Not yet";
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const date = new Date(at);
  return `${date.getDate()} ${MONTHS[date.getMonth()]!.slice(0, 3)} ${date.getFullYear()}`;
}

/** "today", "yesterday", "20 Dec" this year, "3 Apr 2025" before (MV-12's quotes). */
export function quoteDay(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  const date = new Date(at);
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]!.slice(0, 3)}`;
  return date.getFullYear() === new Date(now).getFullYear() ? day : `${day} ${date.getFullYear()}`;
}

/** "20:40" today, "Fri" this week, "12 Dec" before (lists of what happened). */
export function shortTime(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days === 0) return clock(at);
  if (days < 7) return new Date(at).toLocaleDateString("en-GB", { weekday: "short" });
  const date = new Date(at);
  return `${date.getDate()} ${MONTHS[date.getMonth()]!.slice(0, 3)}`;
}

/** "3 min ago" (a redemption's wait). */
export function ago(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour", "hours")} ago`;
  return `${plural(Math.floor(hours / 24), "day", "days")} ago`;
}

/** "9 months", "2 years" (following since; an account's age). */
export function howLong(since: number, now: number): string {
  const days = Math.floor(Math.max(0, now - since) / 86_400_000);
  if (days < 1) return "today";
  if (days < 31) return plural(days, "day", "days");
  const months = Math.floor(days / 30.44);
  if (months < 12) return plural(months, "month", "months");
  return plural(Math.floor(months / 12), "year", "years");
}

/** "61 h" of watching; minutes under an hour. */
export const watchWords = (minutes: number): string => (minutes >= 60 ? `${num(Math.floor(minutes / 60))} h` : `${num(minutes)} min`);

/** The time-out lengths (MV-04) and their words. */
export const TIMEOUTS = [
  { seconds: 60, label: "1 min", words: "1 minute" },
  { seconds: 600, label: "10 min", words: "10 minutes" },
  { seconds: 3600, label: "1 hour", words: "1 hour" },
  { seconds: 86_400, label: "1 day", words: "1 day" },
] as const;
export const timeoutWords = (seconds: number): string =>
  TIMEOUTS.find((option) => option.seconds === seconds)?.words ?? plural(Math.round(seconds / 60), "minute", "minutes");

/** MV-17's line under a channel: "Live · ShowSteward on · Trusted". */
export const channelLine = (channel: Pick<MvChannel, "live" | "appOn" | "level">): string =>
  `${channel.live ? "Live" : "Offline"} · ${channel.appOn ? "ShowSteward on" : "ShowSteward closed"} · ${LEVEL_WORDS[channel.level]}`;

/** A letter for an avatar, and a colour from the name (the mock-ups' avatars are coloured circles with a letter). */
export const initial = (name: string): string => (Array.from(name.trim())[0] ?? "?").toUpperCase();
const AVATAR_COLOURS = ["#7a4bd0", "#2c8a9c", "#3c8f6a", "#a36b2c", "#b0603a", "#5a4b9c", "#8a7a2a", "#2e6b4a", "#9c3c6b", "#4b6bb0"];
export function avatarColour(login: string): string {
  let hash = 0;
  for (const char of login) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLOURS[hash % AVATAR_COLOURS.length]!;
}

// ---------------------------------------------------------------- MV-02: turned away

export type Refused = "not-a-mod" | "not-given" | "taken-away" | "no-longer";

export interface RefusedWords {
  icon: "shield" | "lock" | "x";
  tone: "dim" | "bad" | "warn";
  title: string;
  body: string;
  /** "Try again" first (primary for not a mod, plain for not given); none when it can't help. */
  tryAgain: "primary" | "plain" | null;
}

/** MV-02's four screens and MV-10's "taken away while open". `at` is when access was taken away, when known. */
export function refusedWords(kind: Refused, channel: string, at: number | null, whileOpen: boolean): RefusedWords {
  switch (kind) {
    case "not-a-mod":
      return {
        icon: "shield",
        tone: "dim",
        title: `You're not a mod in ${channel}'s chat`,
        body: `The mod view is for ${channel}'s Twitch mods. If you have just been made one, try again in a minute.`,
        tryAgain: "primary",
      };
    case "not-given":
      return {
        icon: "lock",
        tone: "dim",
        title: `${channel} hasn't given you the mod view`,
        body: "You're a mod there, but the mod view is something they switch on for each mod in ShowSteward. Ask them if you'd like it.",
        tryAgain: "plain",
      };
    case "taken-away":
      return {
        icon: "x",
        tone: "bad",
        title: "Your access has been taken away",
        body: whileOpen
          ? `${channel} took away your mod view just now. Anything you sent before then was kept; anything after wasn't.`
          : at === null
            ? `${channel} took away your mod view. Anything you sent before then was kept.`
            : `${channel} took away your mod view at ${clock(at)}. Anything you sent before then was kept.`,
        tryAgain: null,
      };
    case "no-longer":
      return {
        icon: "shield",
        tone: "warn",
        title: "You're no longer a mod there",
        body: `Twitch says you aren't one of ${channel}'s mods any more, so the mod view has closed. If you're made a mod again, ${channel} can switch it back on for you.`,
        tryAgain: null,
      };
  }
}

/** What a close of the live link means for the page. */
export type CloseMeaning = { kind: "refused"; refused: Refused } | { kind: "sign-in" } | { kind: "replaced" } | { kind: "again" };

export function closeMeaning(code: number): CloseMeaning {
  switch (code) {
    case MODVIEW_CLOSE.notGiven:
      return { kind: "refused", refused: "not-given" };
    case MODVIEW_CLOSE.takenAway:
      return { kind: "refused", refused: "taken-away" };
    case MODVIEW_CLOSE.notAMod:
      return { kind: "refused", refused: "no-longer" };
    case MODVIEW_CLOSE.signedOut:
    case MODVIEW_CLOSE.wrongKey:
      return { kind: "sign-in" };
    case MODVIEW_CLOSE.replaced:
      return { kind: "replaced" };
    default:
      return { kind: "again" };
  }
}

/** The time in a close's reason, when the relay gave one (MV-02's "taken away at 20:51"): digits only, ms since 1970. */
export function closeTime(reason: string): number | null {
  if (!/^[0-9]{10,15}$/.test(reason)) return null;
  const at = Number(reason);
  return Number.isSafeInteger(at) ? at : null;
}
