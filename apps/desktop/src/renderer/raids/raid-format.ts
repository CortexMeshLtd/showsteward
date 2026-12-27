/**
 * The raid drawer's words (D-11 to D-13 and "Raids you sent" in dashboard.html), kept apart from the drawer so
 * they can be tested: the head, each card's line, filtering as you type, the countdown, and when a raid was sent.
 */
import { spell } from "@showsteward/ui";
import { STREAM_LANGUAGES, type RaidChannel, type RaidMe, type RaidSent } from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

const n = (value: number): string => value.toLocaleString("en-GB");
const plural = (count: number, one: string, many: string): string => `${n(count)} ${count === 1 ? one : many}`;

/** "English" for "en"; the code itself for one ShowSteward doesn't name; "" for none or "other". */
export function languageName(code: string): string {
  if (!code || code === "other") return "";
  return STREAM_LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

/** D-11's head: "You have 128 viewers · Minecraft", or "You are not live · Minecraft". */
export function meLine(me: RaidMe | null): string {
  if (!me) return "";
  const first = me.live && me.viewers !== null ? `You have ${plural(me.viewers, "viewer", "viewers")}` : "You are not live";
  return me.game ? `${first} · ${me.game}` : first;
}

/** "Similar streams · Minecraft, English". */
export function similarHeading(me: RaidMe | null): string {
  const about = [me?.game ?? "", languageName(me?.language ?? "")].filter(Boolean).join(", ");
  return about ? `Similar streams · ${about}` : "Similar streams";
}

/** "2h 10m", "48m", "under a minute". */
export function liveFor(startedAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60_000));
  if (minutes < 1) return "under a minute";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** A card's small line: "Minecraft · 84 viewers · live 2h 10m · tags: Cozy, Building". Tags only where drawn. */
export function cardLine(c: RaidChannel, now: number, withTags: boolean): string {
  return [
    c.game,
    plural(c.viewers, "viewer", "viewers"),
    c.startedAt !== null ? `live ${liveFor(c.startedAt, now)}` : "",
    withTags && c.tags.length > 0 ? `tags: ${c.tags.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** D-11's chips, in the drawing's order and colours. */
export function cardChips(c: RaidChannel): { label: string; tone: "good" | "warn" | "info" | null; title?: string }[] {
  return [
    ...(c.exact ? [{ label: "Exact match", tone: "info" as const }] : []),
    ...(c.sameGame ? [{ label: "Same game", tone: "good" as const }] : []),
    ...(c.sharedTags.length > 0
      ? [{ label: c.sharedTags.length === 1 ? "1 shared tag" : `${c.sharedTags.length} shared tags`, tone: null, title: c.sharedTags.join(", ") }]
      : []),
    ...(c.labels.length > 0 ? [{ label: "Mature", tone: "warn" as const, title: `Twitch's content labels: ${c.labels.join(", ")}` }] : []),
  ];
}

/** Filter as you type (V1): every word typed is found in the name, the title, the category or a tag. */
export function matchesFilter(c: { login: string; name: string; title?: string; game?: string; tags?: readonly string[] }, typed: string): boolean {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [c.login, c.name, c.title ?? "", c.game ?? "", ...(c.tags ?? [])].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** D-13's countdown, "1:12"; "0:00" once it has passed. */
export function countdown(endsAt: number, now: number): string {
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/** D-13's banner, in one line (UX-045): "Raiding BlockByBlockBea in" before the time left; "... now" once it has run out. */
export function raidBannerTitle(name: string, left: string): string {
  return left === "0:00" ? `Raiding ${name} now` : `Raiding ${name} in`;
}

/** The short note under it, on Raid now on Twitch. */
export const RAID_NOW_NOTE = "Raid now opens your Twitch chat, where Twitch's own button skips the wait.";

const DAY_MS = 24 * 60 * 60_000;
const midnight = (at: number): number => {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** When a raid was sent: "Today, 21:05", "Last night, 22:41", "Yesterday, 15:10", "Saturday, 23:05", "14 December, 22:58". */
export function sentWhen(at: number, now: number): string {
  const time = timeOfDay(at);
  const days = Math.round((midnight(now) - midnight(at)) / DAY_MS);
  if (days <= 0) return `Today, ${time}`;
  if (days === 1) return `${new Date(at).getHours() >= 18 ? "Last night" : "Yesterday"}, ${time}`;
  if (days < 7) return `${new Date(at).toLocaleDateString(dateLocale(), { weekday: "long" })}, ${time}`;
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return `${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) })}, ${time}`;
}

/** One row of "Raids you sent" per channel: its newest raid, and how many raids went to it. */
export interface SentRow {
  last: RaidSent;
  /** Raids that went (cancelled ones don't count). */
  times: number;
}

export function sentRows(history: readonly RaidSent[]): SentRow[] {
  const rows = new Map<string, SentRow>();
  for (const raid of [...history].sort((a, b) => b.at - a.at)) {
    const row = rows.get(raid.to.id) ?? { last: raid, times: 0 };
    if (raid.outcome !== "cancelled") row.times++;
    rows.set(raid.to.id, row);
  }
  return [...rows.values()];
}

/** A row's small line: "Last night, 22:41 · Minecraft · 128 viewers sent", or why none were. */
export function sentLine(raid: RaidSent, now: number): string {
  const what =
    raid.outcome === "cancelled"
      ? spell("Cancelled before Twitch sent anyone")
      : raid.outcome === "unknown"
        ? "Twitch didn't say whether it went"
        : raid.viewers !== null
          ? `${plural(raid.viewers, "viewer", "viewers")} sent`
          : "Sent";
  return [sentWhen(raid.at, now), raid.outcome === "cancelled" ? "" : raid.game, what].filter(Boolean).join(" · ");
}
