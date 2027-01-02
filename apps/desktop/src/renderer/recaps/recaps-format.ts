/** The words of the Recaps page (S-45) and its "Your recap is ready", with no DOM. */
import {
  pastStreamGoneAt,
  recapClock,
  recapLength,
  type Recap,
  type RecapEntry,
  type RecapMoment,
  type RecapPart,
  type RecapThank,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { moneyWords } from "../donations/donations-format.js";
import { dateLocale, weekdayDate } from "../language.js";

export const RECAPS_ROUTE = "#recaps";
export const recapRoute = (id: string): string => `${RECAPS_ROUTE}/${id}`;
/** The recap asked for in the address, or null for the newest. */
export function readRecapsRoute(hash: string): string | null {
  const match = /^#recaps\/(rc-[a-z0-9]{6,20})$/.exec(hash);
  return match?.[1] ?? null;
}

/** How many of To thank show before "and N more". */
export const THANK_SHOWN = 5;

const count = (n: number): string => n.toLocaleString("en-GB");
const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;

function dateOf(ms: number, weekday: "long" | "short", now: number): string {
  const day = new Date(ms);
  const sameYear = day.getFullYear() === new Date(now).getFullYear();
  return weekdayDate(day, { weekday, day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

/** "Friday 18 December"; with the year when it isn't this year's. */
export const recapDay = (ms: number, now: number): string => dateOf(ms, "long", now);
/** "Fri 18 December", for the list. */
export const recapShortDay = (ms: number, now: number): string => dateOf(ms, "short", now);

const clockTime = (ms: number): string => new Date(ms).toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "19:02 to 22:14 · Building the nether hub · Minecraft" */
export function recapSubtitle(recap: Pick<Recap, "startedAt" | "endedAt" | "title" | "category">): string {
  return [`${clockTime(recap.startedAt)} to ${clockTime(recap.endedAt)}`, recap.title.trim(), recap.category.trim()].filter(Boolean).join(" · ");
}

/** "3 h 12 min · 14 followers" */
export const entryLine = (entry: Pick<RecapEntry, "minutes" | "followers">): string => `${recapLength(entry.minutes)} · ${plural(entry.followers, "follower")}`;

export interface Tile {
  label: string;
  value: string;
  small: string | null;
}

/** The four tiles at the top. */
export function recapTiles(recap: Recap): Tile[] {
  const money = recap.money.map(moneyWords).join(" and ");
  const bits = recap.bits > 0 ? plural(recap.bits, "bit") : null;
  return [
    {
      label: "Viewers, most at once",
      value: recap.viewers.most === null ? "Not counted" : count(recap.viewers.most),
      small: recap.viewers.average === null ? null : `${count(recap.viewers.average)} on average`,
    },
    { label: "New followers", value: count(recap.followers), small: null },
    { label: "Subs", value: count(recap.subs), small: recap.gifted === 0 ? null : recap.gifted === 1 ? "1 was a gift" : `${count(recap.gifted)} were gifts` },
    {
      label: "Donations",
      value: money || bits || "None",
      small: money && bits ? `and ${bits}` : null,
    },
  ];
}

export interface MomentWords {
  clock: string;
  title: string;
  text: string;
}

const quoted = (text: string): string => `"${text}"`;

/** One moment: its place in the stream, what it was, and the line under. */
export function momentWords(moment: RecapMoment, startedAt: number): MomentWords {
  const clock = recapClock(moment.at - startedAt);
  switch (moment.kind) {
    case "wild":
      return { clock, title: "Chat went wild", text: [...moment.quotes.map(quoted), `${count(moment.times)} times busier than usual`].join(" · ") };
    case "raid":
      return { clock, title: `${moment.name} raided with ${plural(moment.viewers, "viewer")}`, text: moment.welcomed ? "You welcomed them" : "" };
    case "marker":
      // A marker can come from a rule or a deck as well as the button, so it doesn't say who.
      return { clock, title: "Marker added", text: moment.note ? quoted(moment.note) : "" };
  }
}

/** Whether a moment has "Watch on Twitch". After a drop there is more than one past stream, and Twitch can have deleted one of them. */
export const canWatch = (recap: Pick<Recap, "noPastStreams" | "pastStreamGone" | "segments">, moment: Pick<RecapMoment, "at">): boolean =>
  !recap.noPastStreams && !pastStreamGoneAt(recap, moment.at);

/** The line under Moments. */
export function momentsNote(recap: Pick<Recap, "noPastStreams" | "pastStreamGone" | "segments" | "moments">): string {
  if (recap.noPastStreams)
    return "Twitch has no past stream for this, so there is nothing to watch: past streams may be switched off. Here are the times alone.";
  const left = recap.moments.filter((moment) => canWatch(recap, moment)).length;
  if (left === 0) return "Twitch has deleted this past stream, so here are the times alone.";
  if (left < recap.moments.length) return "Twitch has deleted part of this past stream, so the moments from that part have their times alone.";
  return "Each is a place in your past stream on Twitch, so you can cut a clip there.";
}

export const THANK_ICONS: Readonly<Record<RecapThank["kind"], IconName>> = { gift: "gift", donation: "dollar", wishlist: "gift", raid: "users", bits: "bolt" };
export const thankWords = (thank: RecapThank): string => `${thank.name} · ${thank.words}`;

/** "10 min planned, 12 min done"; a part with no planned length says what it took. */
export const partWords = (part: RecapPart): string =>
  part.plannedMinutes === null ? `${recapLength(part.doneMinutes)} done` : `${recapLength(part.plannedMinutes)} planned, ${recapLength(part.doneMinutes)} done`;

/** Each end of a stream is said once: a stream back on air that ends again has a new end. */
export const readyKey = (entry: Pick<RecapEntry, "id" | "endedAt">): string => `${entry.id}@${entry.endedAt}`;

/** Where its post to Discord is, for the line under the heading: "Posted to Discord at 22:41"; null when it hasn't gone. */
export function discordLine(recap: Pick<Recap, "postedAt">, sending: boolean, now: number): string | null {
  if (sending) return "On its way to Discord";
  if (recap.postedAt === null) return null;
  const sameDay = new Date(recap.postedAt).toDateString() === new Date(now).toDateString();
  return `Posted to Discord ${sameDay ? "" : `on ${recapShortDay(recap.postedAt, now)} `}at ${clockTime(recap.postedAt)}`;
}

/** "Your recap is ready"'s line: "3 h 12 min, 14 new followers". */
export const readyLine = (entry: Pick<RecapEntry, "minutes" | "followers">): string =>
  `${recapLength(entry.minutes)}, ${plural(entry.followers, "new follower")}`;

/** Copy as text: the whole recap as plain lines, to paste anywhere. */
export function recapText(recap: Recap, now: number): string {
  const lines: string[] = [`${recapDay(recap.startedAt, now)}, ${recapSubtitle(recap)}`, `On air for ${recapLength(recap.minutes)}`, ""];
  for (const tile of recapTiles(recap)) lines.push(`${tile.label}: ${tile.value}${tile.small ? ` (${tile.small})` : ""}`);
  if (recap.moments.length > 0) {
    lines.push("", "Moments");
    for (const moment of recap.moments) {
      const words = momentWords(moment, recap.startedAt);
      lines.push(`${words.clock} ${words.title}${words.text ? `: ${words.text}` : ""}`);
    }
  }
  if (recap.thank.length > 0) {
    lines.push("", "To thank");
    for (const thank of recap.thank) lines.push(thankWords(thank));
    if (recap.thankMore > 0) lines.push(`and ${count(recap.thankMore)} more`);
  }
  if (recap.parts.length > 0) {
    lines.push("", "Your show");
    for (const part of recap.parts) lines.push(`${part.name}: ${partWords(part)}`);
  }
  return lines.join("\n");
}
