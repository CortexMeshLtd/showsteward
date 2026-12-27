/** Words for viewers (D-09's "With you" part of the card and Activity's line, S-46 Viewers). Pure; dates are the PC's own. */
import { firstSeenWords, ROLE_COLOURS, type OwnRoleShown, type RegularPerson, type RegularsOrder, type RoleColour } from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

const DAY_MS = 24 * 60 * 60_000;

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
/** Whole days from `then` to `now`, by the calendar: yesterday at 23:59 is 1. */
const daysBetween = (then: number, now: number): number => Math.round((startOfDay(now) - startOfDay(then)) / DAY_MS);
const sameYear = (a: number, b: number): boolean => new Date(a).getFullYear() === new Date(b).getFullYear();
const isToday = (ms: number, now: number): boolean => daysBetween(ms, now) <= 0;

/** "3 March 2026". */
export const longDate = (ms: number): string => new Date(ms).toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" });
/** "3 Mar 2026". */
export const shortDate = (ms: number): string => new Date(ms).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" });
/** "Sun 15 Nov", with the year when it isn't this one. */
const dayDate = (ms: number, now: number): string =>
  new Date(ms)
    .toLocaleDateString(dateLocale(), { weekday: "short", day: "numeric", month: "short", ...(sameYear(ms, now) ? {} : { year: "numeric" }) })
    .replace(",", "");

const plural = (n: number, one: string): string => `${n.toLocaleString("en-GB")} ${one}${n === 1 ? "" : "s"}`;

/** "Today", "Yesterday", "4 days ago", "5 weeks ago", "3 months ago", "Over a year ago". */
export function agoWords(ms: number, now: number): string {
  const days = daysBetween(ms, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 63) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return `${Math.floor(days / 30.44)} months ago`;
  return days < 730 ? "Over a year ago" : `${Math.floor(days / 365)} years ago`;
}

/** D-09's watch time: "38 h 20 min", "14 h", "25 min". Hours from 1 hour up, minutes below. */
export function watchShort(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours.toLocaleString("en-GB")} h` : `${hours.toLocaleString("en-GB")} h ${rest} min`;
}

/** S-46's Watch time column: whole hours from 1 hour up ("38 h"), minutes below ("25 min"). */
export function watchCell(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  return m >= 60 ? `${Math.floor(m / 60).toLocaleString("en-GB")} h` : `${m} min`;
}

export interface Tile {
  value: string;
  note: string | null;
}

/** D-09 "First seen"; null for somebody ShowSteward hasn't seen (the card says so instead). */
export function firstSeenTile(p: RegularPerson, now: number): Tile | null {
  if (p.firstSeen === null) return null;
  const since = p.streams === 0 ? null : `${plural(p.streams, "stream")} since`;
  if (p.before) return { value: `Before ${firstSeenWords(p.firstSeen, false)}`, note: since ?? "when ShowSteward started keeping dates" };
  if (isToday(p.firstSeen, now))
    return { value: "Today", note: p.firstChat !== null && isToday(p.firstChat, now) ? `first message ${timeOfDay(p.firstChat)}` : null };
  return { value: firstSeenWords(p.firstSeen, false), note: since };
}

/**
 * D-09 "Last here", with the visit before this one while they are here now ("before that, Sun 15 Nov"). The Core's
 * `lastTime` is that visit while they are here, null when there was none, and `lastHere` again when they are not.
 */
export function lastHereTile(p: RegularPerson, now: number): Tile {
  if (p.lastHere === null) return p.before ? { value: "Not known", note: "before ShowSteward kept dates" } : { value: "Not yet", note: null };
  if (p.lastTime !== null && p.lastTime !== p.lastHere) return { value: agoWords(p.lastHere, now), note: `before that, ${dayDate(p.lastTime, now)}` };
  if (p.lastTime === null && !p.before && p.firstSeen !== null && isToday(p.firstSeen, now)) return { value: "New here", note: null };
  return { value: agoWords(p.lastHere, now), note: isToday(p.lastHere, now) ? null : dayDate(p.lastHere, now) };
}

/** D-09 "Watch time": "38 h 20 min", with "1 h 10 min this stream" or "all this stream". */
export function watchTile(p: RegularPerson): Tile {
  const note = p.streamMinutes <= 0 ? null : p.streamMinutes >= p.watchMinutes ? "all this stream" : `${watchShort(p.streamMinutes)} this stream`;
  return { value: watchShort(p.watchMinutes), note };
}

/** D-09 "Messages": "1,204", with "23 this stream", "all this stream", or "never chatted" for someone who only watches. */
export function messagesTile(p: RegularPerson): Tile {
  const note =
    p.firstChat === null && p.messages === 0
      ? "never chatted"
      : p.streamMessages <= 0
        ? null
        : p.streamMessages >= p.messages
          ? "all this stream"
          : `${p.streamMessages.toLocaleString("en-GB")} this stream`;
  return { value: p.messages.toLocaleString("en-GB"), note };
}

/** S-46's "First seen" column: "Today", "3 Mar 2026", "before 11 Jan 2026", or "Not yet" for somebody with a note who hasn't been here. */
export function firstSeenCell(p: Pick<RegularPerson, "firstSeen" | "before">, now: number): string {
  if (p.firstSeen === null) return "Not yet";
  if (!p.before && isToday(p.firstSeen, now)) return "Today";
  return firstSeenWords(p.firstSeen, p.before);
}

/** S-46's "Last here" column, short enough for one line in portrait (UX-068): "Today", "18 Dec", "15 Nov 2025" in another year, or "Not yet" (with no date known, "Not known"). */
export function lastHereCell(p: Pick<RegularPerson, "lastHere" | "before">, now: number): string {
  const ms = p.lastHere;
  if (ms === null) return p.before ? "Not known" : "Not yet";
  if (isToday(ms, now)) return "Today";
  if (!sameYear(ms, now)) return shortDate(ms);
  return new Date(ms).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });
}

/** S-46's order menu, in its order. */
export const ORDER_LABELS: Readonly<Record<RegularsOrder, string>> = {
  last: "Last here first",
  watch: "Most watch time",
  messages: "Most messages",
  streams: "Most streams",
  first: "First seen first",
  name: "A to Z",
};

/** S-46's choice of time away. */
export const awayLabel = (weeks: number): string => `after ${weeks} weeks away`;

/** "Showing 200 of 4,512. Find someone to see the rest." when the answer was cut short. */
export const moreLine = (shown: number, found: number): string | null =>
  found > shown ? `Showing ${shown.toLocaleString("en-GB")} of ${found.toLocaleString("en-GB")}. Find someone to see the rest.` : null;

/** S-46 "New role": the first colour no role has yet; the first of all when every one is taken. */
export const freeColour = (roles: readonly Pick<OwnRoleShown, "colour">[]): RoleColour =>
  ROLE_COLOURS.find((c) => !roles.some((r) => r.colour === c)) ?? ROLE_COLOURS[0];

/**
 * S-46 "Delete the role Friend?": "It comes off the 8 people who have it, and out of Who can use it in 2 commands
 * (!hug and !songrequest). Those commands keep their other choices."
 */
export function deleteRoleWords(use: { people: number; commands: readonly string[]; rules: readonly string[] }): string {
  const people =
    use.people === 0
      ? "Nobody has it yet"
      : `It comes off the ${use.people === 1 ? "1 person who has" : `${use.people.toLocaleString("en-GB")} people who have`} it`;
  const parts: string[] = [];
  if (use.commands.length > 0) parts.push(`out of Who can use it in ${plural(use.commands.length, "command")} (${listWords(use.commands)})`);
  if (use.rules.length > 0) parts.push(`out of ${plural(use.rules.length, "rule")} (${listWords(use.rules)})`);
  if (parts.length === 0) return `${people}.`;
  const keep = use.commands.length > 0 && use.rules.length > 0 ? "Those commands and rules" : use.commands.length > 0 ? "Those commands" : "Those rules";
  const lead = use.people === 0 ? `${people}. It comes ${parts.join(", and ")}.` : `${people}, and ${parts.join(", and ")}.`;
  return `${lead} ${keep} keep their other choices.`;
}

/** "!hug", "!hug and !songrequest", "!a, !b and !c". */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}
