/**
 * S-02's Language in the windows: which English dates and times are written in. English (United
 * Kingdom) writes "23 December" and "7:02 pm"; English (United States) writes "December 23" and
 * "7:02 PM". The setting is the Core's (area "app", `language`); each window follows it with
 * useLanguageSetting (language-setting.ts) at its root, which also sets the shared parts' spelling
 * (packages/ui's spelling.ts). Every date in a window is written with dateLocale(), or dayMonthWords
 * where a page builds the words itself. Pure apart from the one setting, so the formatters that use it
 * stay testable (British English unless a test sets otherwise).
 *
 * Only the windows follow it. The overlay keeps the streamer's own words and their dates as they are,
 * and nothing sent to Twitch, OBS or Discord changes.
 */
import type { AppLanguage } from "@showsteward/protocol";

let current: AppLanguage = "en-GB";

/** The language in use in this window. */
export const language = (): AppLanguage => current;

/** The locale every date and time in this window is written in: "en-GB" or "en-US". */
export const dateLocale = (): AppLanguage => current;

/** Changes this window's language for dates and times (the root's hook does it when the setting changes; tests call it directly). */
export function setDateLanguage(next: AppLanguage): void {
  current = next;
}

/**
 * A day and month a page puts together itself, with its own word for the month: "23 December" or
 * "December 23"; with a year, "23 December 2026" or "December 23, 2026".
 */
export function dayMonthWords(day: number, month: string, year?: number): string {
  if (current === "en-US") return year === undefined ? `${month} ${day}` : `${month} ${day}, ${year}`;
  return year === undefined ? `${day} ${month}` : `${day} ${month} ${year}`;
}

/** The same with the day of the week first: "Sunday 20 December 2026" or "Sunday, December 20, 2026". */
export function weekdayDayMonthWords(weekday: string, day: number, month: string, year?: number): string {
  return current === "en-US" ? `${weekday}, ${dayMonthWords(day, month, year)}` : `${weekday} ${dayMonthWords(day, month, year)}`;
}

/**
 * A date with its weekday as one run of words: "Tuesday 15 December 2026" in British English, which
 * Intl may write with a comma after the weekday, and "Tuesday, December 15, 2026" in American English,
 * which keeps its commas.
 */
export function weekdayDate(at: Date | number, options: Intl.DateTimeFormatOptions): string {
  const words = (typeof at === "number" ? new Date(at) : at).toLocaleDateString(current, options);
  return current === "en-GB" ? words.replace(",", "") : words;
}
