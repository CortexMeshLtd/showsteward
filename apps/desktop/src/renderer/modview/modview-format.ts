/**
 * Words for S-55 Mod view (decision record 64). Pure, so they are tested alone; dates are the PC's own.
 * The table of levels comes from MOD_TICKS and MOD_TICK_INFO in the protocol, so it can't drift from what the
 * Core checks.
 */
import {
  MOD_AREA_LABELS,
  MOD_AREAS,
  MOD_TICK_INFO,
  MOD_TICKS,
  ticksOf,
  ticksOfLevel,
  type ModArea,
  type ModEntry,
  type ModHere,
  type ModTick,
  type ModViewDevice,
  type ModViewRelayState,
  type ModViewState,
} from "@showsteward/protocol";
import { dateLocale } from "../language.js";

/** The chip's colour, as the ui package's Chip takes it. */
export type ChipTone = "good" | "warn" | "bad" | "neutral";

const DAY_MS = 24 * 60 * 60_000;
const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const daysBetween = (then: number, now: number): number => Math.round((startOfDay(now) - startOfDay(then)) / DAY_MS);

/** S-55's ready-made levels table: each area with its ticks, in MOD_TICKS' order. */
export function levelTable(): { area: ModArea; label: string; rows: { tick: ModTick; label: string; helper: boolean; trusted: boolean }[] }[] {
  return MOD_AREAS.map((area) => ({
    area,
    label: MOD_AREA_LABELS[area],
    rows: MOD_TICKS.filter((tick) => MOD_TICK_INFO[tick].area === area).map((tick) => ({
      tick,
      label: MOD_TICK_INFO[tick].label,
      helper: MOD_TICK_INFO[tick].helper,
      trusted: MOD_TICK_INFO[tick].trusted,
    })),
  })).filter((group) => group.rows.length > 0);
}

/** How a mod's own ticks differ from a level, in a few words: "changing wheels" (S-55 "Helper, plus changing wheels"). */
export const TICK_PHRASES: Readonly<Record<ModTick, string>> = {
  "chat.watch": "watching chat",
  "chat.moderate": "moderating",
  "chat.shoutouts": "shout-outs",
  "chat.shield": "shield mode",
  "chat.filters": "permitting links",
  "chat.blockedWords": "changing blocked words",
  "viewers.look": "looking viewers up",
  "viewers.roles": "giving roles",
  "viewers.yourNotes": "seeing your notes",
  "viewers.ownNotes": "notes of their own",
  "quotes.add": "adding quotes",
  "quotes.change": "changing quotes",
  "wheels.spin": "spinning wheels",
  "wheels.change": "changing wheels",
  "games.change": "changing games",
  "points.change": "changing points",
  "giveaways.see": "seeing giveaways",
  "giveaways.run": "running giveaways",
  "giveaways.change": "changing saved giveaways",
  "rewards.redemptions": "redemptions",
  "rewards.change": "changing rewards",
  "stream.info": "the title and category",
  "stream.polls": "polls and predictions",
  "stream.clips": "clips and markers",
  "stream.raids": "suggesting raids",
  "live.alerts": "the alert queue",
  "live.activity": "Activity",
  "live.counters": "counters",
  "live.readAloud": "read aloud",
  "live.music": "music",
  "live.mixer": "the mixer",
  "live.runningOrder": "the running order",
  "live.deck": "deck buttons",
  "live.panic": "the panic button",
};

/** "a, b and c". */
export const andList = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]!}`;

/** Up to three named, then "and N more". */
const someOf = (items: readonly string[]): string => (items.length <= 3 ? andList(items) : `${items.slice(0, 2).join(", ")} and ${items.length - 2} more`);

/** A Custom mod's ticks against the nearer ready-made level: "Helper, plus changing wheels". */
export function customLine(ticks: readonly ModTick[]): string {
  const own = new Set(ticks.filter((t) => MOD_TICKS.includes(t)));
  if (own.size === 0) return "Nothing ticked";
  let best: { name: string; added: ModTick[]; removed: ModTick[] } | null = null;
  for (const level of ["helper", "trusted"] as const) {
    const base = new Set(ticksOfLevel(level));
    const added = MOD_TICKS.filter((t) => own.has(t) && !base.has(t));
    const removed = MOD_TICKS.filter((t) => base.has(t) && !own.has(t));
    const name = level === "helper" ? "Helper" : "Trusted";
    if (!best || added.length + removed.length < best.added.length + best.removed.length) best = { name, added, removed };
  }
  const { name, added, removed } = best!;
  if (added.length === 0 && removed.length === 0) return `The same as ${name}`;
  const parts = [name];
  if (added.length > 0) parts.push(`plus ${someOf(added.map((t) => TICK_PHRASES[t]))}`);
  if (removed.length > 0) parts.push(`without ${someOf(removed.map((t) => TICK_PHRASES[t]))}`);
  return parts.join(", ");
}

const DEVICE_WORDS: Readonly<Record<ModHere["device"], string>> = { phone: "on a phone", computer: "on a computer", showsteward: "in ShowSteward" };

/** "Here now, on a phone", "Here now, on a phone and on a computer"; null when they aren't. */
export function hereLine(here: readonly ModHere[]): string | null {
  if (here.length === 0) return null;
  const kinds = (["phone", "computer", "showsteward"] as const).filter((kind) => here.some((h) => h.device === kind));
  return `Here now, ${andList(kinds.map((kind) => DEVICE_WORDS[kind]))}`;
}

/** The line under a mod's name in "Your mods". */
export function modLine(mod: ModEntry, here: readonly ModHere[]): { text: string; here: boolean } | null {
  if (mod.notAModSince !== null) return { text: "Not a mod on Twitch any more", here: false };
  const now = mod.on ? hereLine(here) : null;
  if (now) return { text: now, here: true };
  if (!mod.on) return { text: "Not chosen", here: false };
  if (mod.level === "custom") return { text: customLine(mod.ticks), here: false };
  return null;
}

/** "Last used": Now, Today, Yesterday, 3 days ago, 19 Dec, Never. */
export function lastUsedWords(lastUsedAt: number | null, hereNow: boolean, now: number): string {
  if (hereNow) return "Now";
  if (lastUsedAt === null) return "Never";
  const days = daysBetween(lastUsedAt, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  const sameYear = new Date(lastUsedAt).getFullYear() === new Date(now).getFullYear();
  return new Date(lastUsedAt).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

const DEVICE_KIND_WORDS: Readonly<Record<ModViewDevice["kind"], string>> = { phone: "phone", computer: "computer", showsteward: "ShowSteward" };

/**
 * "Devices: K7QM-2XRA-9F3T (phone), 2B8C-HM4Q-T0VW (computer)": each device ShowSteward was given for this mod, newest
 * first, by the short id their page shows for itself (15-mod-view-security.md). Null with none yet.
 */
export function devicesLine(devices: readonly ModViewDevice[] | undefined, userId: string): string | null {
  const theirs = (devices ?? []).filter((d) => d.userId === userId).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  if (theirs.length === 0) return null;
  return `${theirs.length === 1 ? "Device" : "Devices"}: ${theirs.map((d) => `${d.check} (${DEVICE_KIND_WORDS[d.kind]})`).join(", ")}`;
}

/** The relay's state beside the page's address. Null while the mod view is off. */
export const RELAY_CHIP: Readonly<Record<ModViewRelayState, { tone: ChipTone; label: string } | null>> = {
  off: null,
  waiting: { tone: "neutral", label: "Waiting for the relay" },
  connecting: { tone: "neutral", label: "Connecting to the relay" },
  connected: { tone: "good", label: "Relay connected" },
  unreachable: { tone: "warn", label: "Relay not reachable" },
  refused: { tone: "warn", label: "Relay said no" },
};

/** S-55 "The relay can't be reached": the Core's own words when it sent some (lesson 51). */
export const RELAY_DOWN_TITLE = "Your mods can't reach ShowSteward";
export const RELAY_DOWN_WORDS =
  "The relay at showsteward.com isn't answering. ShowSteward keeps trying; mods see \"can't be reached\" until it's back. Everything on this PC works as usual.";
export const relayDown = (state: Pick<ModViewState, "on" | "relay" | "relayWords">): { title: string; text: string } | null =>
  state.on && (state.relay === "unreachable" || state.relay === "refused") ? { title: RELAY_DOWN_TITLE, text: state.relayWords ?? RELAY_DOWN_WORDS } : null;

/** The address as S-55 shows it: "showsteward.com/mods/comedymonkey", without "https://". */
export const shownLink = (link: string): string => link.replace(/^https?:\/\//, "");

/** What the Twitch part of the page says when Twitch can't give the list; null when it can. */
export function twitchProblem(twitch: ModViewState["twitch"]): string | null {
  switch (twitch) {
    case "ok":
      return null;
    case "signed-out":
      return "Sign in to Twitch on the Twitch page first: Twitch says who your mods are, and your page's address is your channel's name.";
    case "missing-scope":
      return "Twitch hasn't let ShowSteward read your list of mods. Sign in again on the Twitch page and allow it.";
    case "unreachable":
      return "Twitch can't be reached just now, so this list may be out of date. ShowSteward reads it again by itself.";
  }
}

/** "Read again from Twitch: 5 mods". Those Twitch no longer lists are not counted. */
export function readAgainWords(mods: readonly ModEntry[]): string {
  const n = mods.filter((m) => m.notAModSince === null).length;
  return `Read again from Twitch: ${n} mod${n === 1 ? "" : "s"}`;
}

/** The mods in S-55's order: Twitch's mods first as Twitch lists them, those no longer mods last. */
export const modsInOrder = (mods: readonly ModEntry[]): ModEntry[] => [
  ...mods.filter((m) => m.notAModSince === null),
  ...mods.filter((m) => m.notAModSince !== null),
];

/** A change would let this mod press the panic button for the first time: S-55 asks first. */
export function givesPanic(mod: ModEntry, next: { level: ModEntry["level"]; ticks: readonly ModTick[] }): boolean {
  if (mod.panicAllowed) return false;
  const had = ticksOf(mod).has("live.panic");
  const will = ticksOf({ level: next.level, ticks: [...next.ticks] }).has("live.panic");
  return will && !had;
}

export const PANIC_QUESTION_BODY =
  "It runs your panic steps (Panic button, under Your show) at once, from their phone or computer. Your dashboard says who pressed it, and Undo puts things back.";

export const TAKEN_AWAY_TEXT = "Their page closed at once, and anything they send now is refused. Switch them back on to give it back.";
export const NOT_A_MOD_TEXT = "Their mod view ended at once. If they're made a mod again, they appear here switched off.";
