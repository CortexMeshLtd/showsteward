/**
 * What the animation folders show (S-O85, S-O86, S-O89), worked out from `animations.list` and the themes: which folders there
 * are and in what order, what is in each, the filters, and the words on a tile, in its details and in the Delete question. Pure,
 * so it is tested alone.
 */
import {
  animationKeptForProfiles,
  BASE_FOLDER,
  OVERLAY_THEMES,
  type AnimationEntry,
  type AnimationKind,
  type AnimationLibraryUse,
  type AnimationRemoveResult,
  type OwnTheme,
  type RuleKind,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { newestFirst } from "../overlays/own-themes-format.js";

/** "4.0 s". */
export const seconds = (ms: number): string => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

// ---------------------------------------------------------------- folders

type OwnFolder = Pick<OwnTheme, "id" | "alertSet">;

export interface Folder {
  /** "base", or a theme's id. */
  readonly id: string;
  readonly name: string;
  /** The theme on stream's. */
  readonly live: boolean;
  /** A theme of the streamer's own. Everything in Base is anybody's. */
  readonly own: boolean;
  readonly animations: readonly AnimationEntry[];
}

/** A folder's animations. One of the streamer's own themes has ShowSteward's that its alerts play (its `alertSet`), beside what is kept with it. */
export function inFolder(folder: string, entries: readonly AnimationEntry[], own: readonly OwnFolder[]): AnimationEntry[] {
  const set = own.find((t) => t.id === folder)?.alertSet;
  const mine = entries.filter((e) => e.folder === folder && !e.builtIn);
  return [...entries.filter((e) => e.builtIn && e.folder === (set ?? folder)), ...mine];
}

/** S-O85: Base first, then the theme on stream's, the streamer's own themes and the rest. */
export function foldersOf(entries: readonly AnimationEntry[], own: readonly OwnTheme[], onStream: string): Folder[] {
  const themes = [
    ...newestFirst(own).map((t) => ({ id: t.id, name: t.name, own: true })),
    ...OVERLAY_THEMES.map((t) => ({ id: t.id, name: t.name, own: false })),
  ];
  const first = themes.filter((t) => t.id === onStream);
  return [
    { id: BASE_FOLDER, name: "Base animations", live: false, own: false, animations: inFolder(BASE_FOLDER, entries, own) },
    ...[...first, ...themes.filter((t) => t.id !== onStream)].map((t) => ({ ...t, live: t.id === onStream, animations: inFolder(t.id, entries, own) })),
  ];
}

export const countWords = (n: number): string => `${n} ${n === 1 ? "animation" : "animations"}`;

/** The six on the big Base folder, as the drawing has them; others stand in for one that isn't there. */
const BASE_SHOWS = ["hype-burst", "balloon-rise", "gold-rain", "gg-stamp", "clap", "streamer-cannons"];
export function folderPictures({ id, animations }: Pick<Folder, "id" | "animations">): AnimationEntry[] {
  if (id !== BASE_FOLDER)
    return animations
      .filter((a) => a.forAlert === "follow")
      .concat(animations)
      .slice(0, 1);
  const known = BASE_SHOWS.flatMap((name) => animations.filter((a) => a.id === name));
  return [...known, ...animations.filter((a) => !known.includes(a))].slice(0, BASE_SHOWS.length);
}

// ---------------------------------------------------------------- filters

export const GROUPS = [
  { id: "all", label: "All" },
  { id: "celebrations", label: "Celebrations" },
  { id: "command-reactions", label: "Reactions" },
  { id: "text-and-transitions", label: "Text and transitions" },
  { id: "mine", label: "Added by you" },
] as const;
export type GroupFilter = (typeof GROUPS)[number]["id"];

export interface FolderFilter {
  readonly search: string;
  /** Only in Base: a theme's are all alerts. */
  readonly group: GroupFilter;
  /** Only the videos: the rest are HTML, which is what an animation usually is, so nothing marks it (decision 99). */
  readonly videos: boolean;
}
export const NO_FILTER: FolderFilter = { search: "", group: "all", videos: false };

export function filtered<T extends Pick<AnimationEntry, "name" | "group" | "kind">>(entries: readonly T[], { search, group, videos }: FolderFilter): T[] {
  const words = search.trim().toLowerCase();
  return entries.filter((e) => (group === "all" || e.group === group) && (!videos || e.kind === "video") && (!words || e.name.toLowerCase().includes(words)));
}

// ---------------------------------------------------------------- one animation

export const KIND_WORDS: Readonly<Record<AnimationKind, string>> = { html: "HTML", video: "Video" };

/** One thing that plays an animation: a command with its "!", an alert as an alert, a profile that isn't in use as that. */
export function nameOfUse({ kind, name }: AnimationLibraryUse): string {
  if (kind === "profile") return `${name} (profile not in use)`;
  if (kind === "alert") return /alert$/i.test(name) ? name : `${name} alert`;
  return kind === "command" && !name.startsWith("!") ? `!${name}` : name;
}
export const usedByWords = (entry: Pick<AnimationEntry, "usedBy">): string => entry.usedBy.map(nameOfUse).join(", ");

export const soundWords = ({ sound }: Pick<AnimationEntry, "sound">): string => sound ?? "None";

/** A tile, for a screen reader: "Hype burst, 4.0 s, with sound. Used by !hype", "Dance, video, 6.0 s". */
export const tileWords = (e: Pick<AnimationEntry, "name" | "kind" | "durationMs" | "sound" | "usedBy">): string =>
  `${e.name}, ${e.kind === "video" ? "video, " : ""}${seconds(e.durationMs)}${e.sound === null ? "" : ", with sound"}${e.usedBy.length > 0 ? `. Used by ${usedByWords(e)}` : ""}`;

// ---------------------------------------------------------------- Delete

export interface DeleteLine {
  readonly icon: IconName;
  readonly title: string;
  readonly text: string;
}
const RULE_ICONS: Readonly<Record<RuleKind, IconName>> = { alert: "bell", command: "chat", reward: "gift", timer: "clock", custom: "zap" };
/** What happens to each when the animation goes (the Core does exactly this: animations.remove). */
const AFTER: Readonly<Record<RuleKind, string>> = {
  alert: "Plays its theme's own animation again",
  command: "Stops playing an animation. Its chat reply still works",
  reward: "Stops playing an animation. Everything else it does stays",
  timer: "Stops playing an animation. Its messages still post",
  custom: "Stops playing an animation. Its other steps stay",
};

/** Why it can't be deleted while a profile that isn't in use plays it (the Core refuses in the same words), or null. */
export function keptForProfiles(entry: Pick<AnimationEntry, "usedBy">): string | null {
  const names = [...new Set(entry.usedBy.filter((u) => u.kind === "profile").map((u) => u.name))];
  return names.length > 0 ? animationKeptForProfiles(names) : null;
}
export const deleteLines = (entry: Pick<AnimationEntry, "usedBy">): DeleteLine[] =>
  entry.usedBy.flatMap((use) => (use.kind === "profile" ? [] : [{ icon: RULE_ICONS[use.kind], title: nameOfUse(use), text: AFTER[use.kind] }]));

export function deleteLead(entry: Pick<AnimationEntry, "usedBy">): string {
  const uses = deleteLines(entry).length;
  return uses === 0 ? "Nothing uses it." : `It is used in ${uses === 1 ? "one place" : `${uses} places`}. When it goes:`;
}
/** "Raid now plays Marquee · Raid in Sunday quilt". */
export function deletedText({ changed }: Pick<AnimationRemoveResult, "changed">): string | undefined {
  const [first] = changed;
  if (!first) return undefined;
  if (changed.length > 1) return `${changed.length} places that played it have changed.`;
  return first.now === null
    ? `${nameOfUse(first)} plays no animation now.`
    : `${nameOfUse(first)} now plays ${first.now}${first.theme ? ` in ${first.theme}` : ""}.`;
}
