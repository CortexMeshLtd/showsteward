/**
 * What the animation library (mock-up S-A01) shows, worked out from `animations.list`: which
 * animations each tab and filter shows, the "Used by" lines, lengths, the themed sets' rows and the
 * preview's "Try it with" choices. Pure, so it is tested alone.
 */
import type { AlertTypeKey, AnimationEntry, AnimationGroup, AnimationLibraryUse } from "@showsteward/protocol";
import { dateLocale } from "../language.js";

/** S-A01's tabs, in its order. */
export const LIBRARY_TABS: readonly { group: AnimationGroup; label: string }[] = [
  { group: "celebrations", label: "Celebrations" },
  { group: "alert-sets", label: "Themed alert sets" },
  { group: "command-reactions", label: "Command reactions" },
  { group: "text-and-transitions", label: "Text and transitions" },
  { group: "mine", label: "Mine" },
];

/** "4.0 s". */
export function seconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)} s`;
}

/** The progress line under the preview: "1.8 / 4.0 s". */
export function progressText(timeMs: number, durationMs: number): string {
  return `${(Math.max(0, Math.min(timeMs, durationMs)) / 1000).toFixed(1)} / ${seconds(durationMs)}`;
}

export type SoundFilter = "all" | "sound" | "silent";

export interface LibraryFilter {
  search: string;
  sound: SoundFilter;
  fullScreen: boolean;
  corner: boolean;
  under5: boolean;
  hasName: boolean;
  inUse: boolean;
}

export const NO_FILTER: LibraryFilter = { search: "", sound: "all", fullScreen: false, corner: false, under5: false, hasName: false, inUse: false };

export function matches(entry: AnimationEntry, filter: LibraryFilter): boolean {
  const words = filter.search.trim().toLowerCase();
  if (words && !entry.name.toLowerCase().includes(words)) return false;
  if (filter.sound === "sound" && entry.sound === null) return false;
  if (filter.sound === "silent" && entry.sound !== null) return false;
  if (filter.fullScreen && (entry.footprint ?? "part") !== "full-screen") return false;
  if (filter.corner && (entry.footprint ?? "part") !== "corner") return false;
  if (filter.under5 && entry.durationMs >= 5000) return false;
  if (filter.hasName && !entry.variables.includes("user")) return false;
  if (filter.inUse && entry.usedBy.length === 0) return false;
  return true;
}

export function isFiltered(filter: LibraryFilter): boolean {
  return filter.search.trim() !== "" || filter.sound !== "all" || filter.fullScreen || filter.corner || filter.under5 || filter.hasName || filter.inUse;
}

/** The tab to open on: the first that has something in it (S-A01's first tab is empty until its animations come). */
export function firstTab(entries: readonly AnimationEntry[]): AnimationGroup {
  return LIBRARY_TABS.find((tab) => entries.some((e) => e.group === tab.group))?.group ?? "celebrations";
}

const DAY = 24 * 60 * 60 * 1000;

/** "today", "yesterday", "3 days ago", "on 4 March 2026". */
export function changedWhen(at: number, now: number): string {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const days = Math.ceil((startOfToday.getTime() - at) / DAY);
  if (at >= startOfToday.getTime()) return "today";
  if (days <= 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return `on ${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" })}`;
}

/**
 * One thing that plays an animation, as "Used by" names it: a command with its "!", a profile not in use in the media
 * library's words ("Friday night (profile not in use)").
 */
export function useName(use: AnimationLibraryUse): string {
  if (use.kind === "profile") return `${use.name} (profile not in use)`;
  return use.kind === "command" && !use.name.startsWith("!") ? `!${use.name}` : use.name;
}

/**
 * The line under a card's name: "Used by: Follow alert" or "Not used yet"; for the streamer's own,
 * also "changed yesterday" or "shared by Rookwood". `muted` is S-A01's brighter line for one in use.
 */
export function usedByLine(entry: AnimationEntry, now: number): { text: string; inUse: boolean } {
  const inUse = entry.usedBy.length > 0;
  const parts = [inUse ? `Used by: ${entry.usedBy.map(useName).join(", ")}` : "Not used yet"];
  if (!entry.builtIn) {
    if (entry.madeBy) parts.push(`shared by ${entry.madeBy}`);
    else if (entry.updatedAt !== null) parts.push(`changed ${changedWhen(entry.updatedAt, now)}`);
  }
  return { text: parts.join(" · "), inUse };
}

/** S-A01's themed set rows: each set's name and line, which match an overlay theme (O-01). */
export const SET_LOOK: Readonly<Record<string, { name: string; text: string }>> = {
  marquee: { name: "Marquee Lights", text: "Matches the Marquee theme. Cinema sign, pink and cyan lights." },
  clean: { name: "Soft Pop", text: "Matches the Clean theme. White text, soft shadow, works over any game." },
  neon: { name: "Arcade", text: "Matches the Neon theme. Glowing outlines, bold italics, high energy." },
  cosy: { name: "Fireside", text: "Matches the Cosy theme. Soft pastel cards and gentle movement." },
};

/** The six alerts a set row shows (S-A01: "covers follow, subscription, gifted subs, cheer, raid and donation"). */
export const SET_ALERTS: readonly { alert: AlertTypeKey; label: string }[] = [
  { alert: "follow", label: "Follow" },
  { alert: "subscription", label: "Sub" },
  { alert: "gift", label: "Gift" },
  { alert: "cheer", label: "Cheer" },
  { alert: "raid", label: "Raid" },
  { alert: "donation", label: "Donation" },
];

/** How many alerts play an animation of this set: S-A01's "In use for 6 alerts". */
export function setUse(entries: readonly AnimationEntry[], set: string): number {
  return entries.filter((e) => e.set === set).reduce((n, e) => n + e.usedBy.filter((u) => u.kind === "alert").length, 0);
}

const ALERT_WORDS: Readonly<Record<AlertTypeKey, string>> = {
  follow: "A follow",
  subscription: "A subscription",
  resub: "A resub",
  gift: "Gifted subs",
  cheer: "A cheer",
  raid: "A raid",
  donation: "A donation",
  reward: "A reward",
  "hype-train": "A hype train",
  "catch-up": "A catch-up",
};

export interface TryOption {
  label: string;
  /** Values for the animation's {name} words, over its own samples. */
  variables: Readonly<Record<string, string>>;
}

/** The very long name S-A01's "Try it with" offers, so the streamer can see how a long one fits. */
export const LONG_NAME = "xX_TheLegendaryDiamondMiner_2009_Xx";

/**
 * S-A01's "Try it with": the animation's own sample ("A follow from mossy_owl"), a very long name,
 * and "A £50.00 donation with a message".
 */
export function tryOptions(forAlert: AlertTypeKey | null, samples: Readonly<Record<string, string>>): TryOption[] {
  const user = samples.user;
  const own = forAlert ? `${ALERT_WORDS[forAlert]}${user ? ` from ${user}` : ""}` : user ? `One from ${user}` : "Its own sample";
  return [
    { label: own, variables: samples },
    { label: "A very long name", variables: { ...samples, user: LONG_NAME } },
    {
      label: "A £50.00 donation with a message",
      variables: { ...samples, amount: "£50.00", message: "Thanks for the stream, this one is for the snacks fund!" },
    },
  ];
}

/** A set's "Try it with": one choice per alert of the set it has an animation for. */
export function setTryOptions(members: readonly { entry: AnimationEntry; samples: Readonly<Record<string, string>> }[]): (TryOption & { id: string })[] {
  return members.map(({ entry, samples }) => ({
    id: entry.id,
    label: entry.forAlert ? `${ALERT_WORDS[entry.forAlert]}${samples.user ? ` from ${samples.user}` : ""}` : entry.name,
    variables: samples,
  }));
}
