/**
 * Words for the settings importer's screens (decision record 39: W-19 to W-25, S-25, S-30, X-17).
 * Pure, so it is tested alone.
 */
import {
  ALERT_SETS,
  alertType,
  BUILT_IN_SOUNDS,
  IMPORT_SOURCE_NAMES,
  layoutSourceName,
  setAnimationFor,
  type AnyAlertKey,
  type GameLayoutsState,
  type ImportClash,
  type ImportEarlier,
  type ImportKind,
  type ImportProblem,
  type ImportRecordView,
  type ImportRow,
  type ImportSource,
  type ImportStatus,
  type SettingsImportPlaces,
  type SettingsImportPreview,
  type V1Page,
  type V1PlaceBox,
  type V1PlaceGroup,
  type V1Program,
} from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";
import { possessive } from "../overlays/layouts-format.js";

/** Where the importer is shown: the setup wizard (W-19 to W-25) or the Studio (S-30). */
export type ImportHost = "wizard" | "studio";

export type ImportStep = "read" | "check" | "names" | "alerts" | "places" | "done";

/** The step row: six steps from Firebot, seven from V1 (decision record 59 adds Places, W-27); "App" (W-19 or S-25) is always done. */
export function stepLabels(source: ImportSource): readonly string[] {
  return source === "v1" ? ["App", "What to read", "Check", "Names", "Alerts", "Places", "Done"] : ["App", "What to read", "Check", "Names", "Alerts", "Done"];
}
const STEP_ORDER: readonly ImportStep[] = ["read", "check", "names", "alerts", "places", "done"];
/** Where a step is in the step row ("places" is V1's only). */
export function stepIndex(source: ImportSource, step: ImportStep): number {
  const at = STEP_ORDER.indexOf(step) + 1;
  return source === "v1" || step !== "done" ? at : at - 1;
}

export const sourceName = (source: ImportSource): string => IMPORT_SOURCE_NAMES[source];
/** "Firebot's", "V1's". */
export const sourceOwn = (source: ImportSource): string => (source === "v1" ? "V1's" : "Firebot's");

const KIND_TAB: Readonly<Record<ImportKind, string>> = {
  command: "Commands",
  timed: "Timed messages",
  counter: "Counters",
  quotes: "Quotes",
  points: "Viewer points",
  roles: "Roles",
};
const KIND_HEAD: Readonly<Record<ImportKind, string>> = {
  command: "Command",
  timed: "Timed message",
  counter: "Counter",
  quotes: "Quotes",
  points: "Viewer points",
  roles: "Role",
};
export const KIND_WORD: Readonly<Record<ImportKind, string>> = {
  command: "command",
  timed: "timed message",
  counter: "counter",
  quotes: "quotes",
  points: "viewer points",
  roles: "role",
};
export const IMPORT_KIND_ORDER: readonly ImportKind[] = ["command", "timed", "counter", "quotes", "points", "roles"];

export const kindHead = (kind: ImportKind): string => KIND_HEAD[kind];

/** W-22's tabs: one per kind with anything in it. "Commands 37", "Quotes 212", "Viewer points", "Roles 2". */
export function checkTabs(rows: readonly ImportRow[]): { kind: ImportKind; label: string }[] {
  const tabs: { kind: ImportKind; label: string }[] = [];
  for (const kind of IMPORT_KIND_ORDER) {
    const of = rows.filter((r) => r.kind === kind);
    if (of.length === 0) continue;
    let n: number | null = of.length;
    if (kind === "quotes") n = of.reduce((sum, r) => sum + (Number.parseInt(r.name.replace(/,/g, ""), 10) || 0), 0);
    if (kind === "points") n = null;
    tabs.push({ kind, label: n === null ? KIND_TAB[kind] : `${KIND_TAB[kind]} ${n.toLocaleString("en-GB")}` });
  }
  return tabs;
}

/** W-22's four outcomes, in the list's order. */
export const STATUS_LOOK: Readonly<Record<ImportStatus, { cls: string; icon: "check" | "edit" | "min" | "help"; count: (n: number) => string }>> = {
  same: { cls: "ok", icon: "check", count: (n) => `${n} as they are` },
  changed: { cls: "chg", icon: "edit", count: (n) => `${n} with a change` },
  cant: { cls: "no", icon: "min", count: (n) => `${n} can't` },
  clash: { cls: "ask", icon: "help", count: (n) => `${n} ${n === 1 ? "name" : "names"} to choose` },
};

/** The check's groups, in the order of what needs the streamer (UX-014): can't, with a change, names to choose, as they are. */
export const CHECK_ORDER: readonly ImportStatus[] = ["cant", "changed", "clash", "same"];

/** One group of the check: its rows shown, and the rest folded into "and N more". */
export interface CheckGroup {
  status: ImportStatus;
  rows: ImportRow[];
  shown: ImportRow[];
  folded: ImportRow[];
}

/**
 * The check's list (W-22, S-30; UX-014). Can't and with a change show their first rows and fold the rest;
 * names to choose (chosen on the next page) and as they are show as one line each, until opened. A
 * filter shows every row it matches. Fewer than 2 rows are never folded: "and 1 more" says less than the row.
 */
export function checkGroups(
  rows: readonly ImportRow[],
  opts: { filter: ImportStatus | null; opened: ReadonlySet<ImportStatus>; first: { cant: number; changed: number } },
): CheckGroup[] {
  return CHECK_ORDER.filter((status) => opts.filter === null || opts.filter === status).flatMap((status): CheckGroup[] => {
    const of = rows.filter((r) => r.status === status);
    if (of.length === 0) return [];
    const all: CheckGroup[] = [{ status, rows: of, shown: of, folded: [] }];
    if (opts.filter !== null || opts.opened.has(status)) return all;
    // Names to choose are always one line: they are chosen on the next page.
    if (status === "clash") return [{ status, rows: of, shown: [], folded: of }];
    // As they are: one line, unless there are only one or two.
    if (status === "same") return of.length < 3 ? all : [{ status, rows: of, shown: [], folded: of }];
    const first = status === "cant" ? opts.first.cant : opts.first.changed;
    return of.length - first < 2 ? all : [{ status, rows: of, shown: of.slice(0, first), folded: of.slice(first) }];
  });
}

/** A group's heading in the check. */
export const CHECK_HEAD: Readonly<Record<ImportStatus, string>> = {
  cant: "Can't come across",
  changed: "With a change",
  clash: "Names to choose",
  same: "As they are",
};

/** The names on a folded line, cut after a few: "!hug, !tts, !vip…". */
export function foldNames(rows: readonly Pick<ImportRow, "name">[], max = 7): string {
  const names = rows.slice(0, max).map((r) => r.name);
  return rows.length > max ? `${names.join(", ")}…` : names.join(", ");
}

/** How many rows of can't and with a change show before they fold: more on a tall window. */
export const checkFirst = (height: number): { cant: number; changed: number } => (height >= 1400 ? { cant: 8, changed: 6 } : { cant: 5, changed: 3 });

/** "As it is" in a row; quotes and viewer points are plural ("As they are"). */
export function statusText(status: ImportStatus, kind: ImportKind): string {
  const plural = kind === "quotes" || kind === "points";
  switch (status) {
    case "same":
      return plural ? "As they are" : "As it is";
    case "changed":
      return "With a change";
    case "cant":
      return "Can't come across";
    case "clash":
      return "Name to choose";
  }
}

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const numberWord = (n: number): string => NUMBER_WORDS[n] ?? n.toLocaleString("en-GB");

/** W-23's and S-30's heading: "Two names are already taken". */
export function namesHeading(clashes: number): string {
  // The same words in the wizard and the Studio (UX-051).
  return clashes === 1 ? "One name is already taken" : `${numberWord(clashes)} names are already taken`;
}

/** W-23's and S-30's lead. */
export function namesLead(clashes: readonly ImportClash[], source: ImportSource): string {
  const all = clashes.length > 0 && clashes.every((c) => c.builtIn);
  if (all) {
    const names = andList(clashes.map((c) => c.name));
    return `ShowSteward has its own ${names}. Choose which to keep for ${clashes.length === 1 ? "it" : "each"}.`;
  }
  const these = clashes.length === 1 ? `This one from ${sourceName(source)} has` : `These ${clashes.length} from ${sourceName(source)} have`;
  return `${these} the same name as something you already have. Choose for ${clashes.length === 1 ? "it" : "each one"}. Everything else comes across as listed.`;
}

/** The middle choice: "Use Firebot's" for a built-in command, "Replace mine" for anything of the streamer's own. */
export const theirsLabel = (clash: ImportClash, source: ImportSource): string => (clash.builtIn ? `Use ${sourceOwn(source)}` : "Replace mine");

/** Whether anything on the Names or Alerts step was chosen by hand (decision 46: those are asked about before they are left). */
export function choicesMade(
  preview: Pick<SettingsImportPreview, "clashes" | "alerts">,
  choices: ReadonlyMap<string, { choice: string; newName: string }>,
  alertsOn: ReadonlyMap<string, boolean>,
): boolean {
  return (
    preview.clashes.some((c) => {
      const chosen = choices.get(c.key);
      return chosen !== undefined && (chosen.choice !== c.start || chosen.newName !== c.newName);
    }) || preview.alerts.some((a) => (alertsOn.get(a.key) ?? a.enabled) !== a.enabled)
  );
}

/** "!title2" or "Coins (Firebot)" is free; otherwise why not, in words. */
export function newNameProblem(clash: ImportClash, name: string, taken: ReadonlySet<string>, others: readonly string[]): string | null {
  const trimmed = name.trim();
  if (clash.kind === "command") {
    const word = trimmed.replace(/^!/, "").toLowerCase();
    if (!word) return "Give it a name.";
    if (!/^[a-z0-9_]{1,50}$/.test(word)) return "Use one word of letters, numbers or _.";
    if ((`!${word}` !== clash.newName.toLowerCase() && taken.has(word)) || others.includes(word)) return `That name is used by !${word}.`;
    return null;
  }
  if (!trimmed) return "Give it a name.";
  const lower = trimmed.toLowerCase();
  if ((trimmed !== clash.newName && taken.has(lower)) || others.includes(lower)) return `That name is used by ${trimmed}.`;
  return null;
}

/** X-17's card for a problem: its heading, what to say, and the main button. */
export interface ProblemLook {
  title: string;
  lines: string[];
  /** "Choose another file", "Choose the file"; null when the card has its own buttons (Firebot closed). */
  primary: string | null;
}

const MAKE_SETUP = "Make a Setup file instead: in Firebot, File › Firebot Setups › Create Firebot Setup, tick everything you want, and save it.";

export function problemLook(problem: ImportProblem): ProblemLook {
  const file = problem.fileName ?? "This file";
  switch (problem.code) {
    case "firebot-closed":
      return {
        title: "Open Firebot to bring quotes and viewer points",
        lines: ["Quotes and viewer points are read from Firebot while it is open. Open it and this carries on by itself."],
        primary: null,
      };
    case "not-setup":
      if (problem.part === "quotes")
        return {
          title: "This isn't Firebot's quotes file",
          lines: [`${file} isn't the CSV file Firebot saves from its Quotes page.`, "Save it again from Firebot's Quotes page, then choose it here."],
          primary: "Choose another file",
        };
      if (problem.part === "v1")
        return { title: "This isn't V1's settings file", lines: [`${file} isn't Intermission's config.json.`], primary: "Choose another file" };
      return {
        title: "This isn't a Firebot Setup file",
        lines: [
          /\.zip$/i.test(file)
            ? `${file} is a Firebot backup. Backups hold Firebot's own files, which ShowSteward doesn't read.`
            : `${file} isn't a Firebot Setup file.`,
          MAKE_SETUP,
        ],
        primary: "Choose another file",
      };
    case "damaged":
      return {
        title: "This file couldn't be opened",
        lines: [
          problem.part === "v1"
            ? "This file couldn't be opened. It may not have saved fully."
            : "This file couldn't be opened. It may not have saved fully. Make it again in Firebot.",
        ],
        primary: "Choose another file",
      };
    case "newer":
      return {
        title: "This Setup file is from a newer Firebot",
        lines: ["This Setup file is from a newer Firebot than ShowSteward knows. Check for a ShowSteward update, then try again."],
        primary: "Choose another file",
      };
    case "v1-missing":
      return {
        title: "V1's settings weren't found",
        lines: ["V1's settings weren't found on this PC. Choose the file if you moved it."],
        primary: "Choose the file",
      };
    case "unreadable":
      return {
        title: "This file couldn't be opened",
        lines: [`ShowSteward couldn't open ${file}. Check it is still there, then choose it again.`],
        primary: "Choose another file",
      };
    case "nothing":
      return problem.part === "v1"
        ? {
            title: "There is nothing to bring across",
            lines: ["V1's settings file was read, but the parts you ticked have nothing in them.", "Tick other parts, or carry on without it."],
            primary: "Choose another file",
          }
        : {
            title: "There is nothing to bring across",
            lines: [
              "The Setup file was read, but it has no commands, timed messages, counters, viewer point settings or alerts in it. Firebot may have saved it with nothing ticked.",
              "Make it again with everything ticked, or carry on without it.",
            ],
            primary: "Choose another file",
          };
  }
}

/** W-24's "In ShowSteward": "Subscription and Resub". */
export const alertLabels = (targets: readonly string[]): string[] => targets.map((t) => alertType(t)?.label ?? t);

/** "12 December 2026". */
export const dayText = (ms: number): string => new Date(ms).toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" });
/** "18 December". */
export const shortDayText = (ms: number): string => new Date(ms).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" });

/** W-20's line under a chosen file: "Made today at 19:02 · 41 kB". */
export function madeText(file: { bytes?: number | null; modifiedAt?: number | null }, now = Date.now()): string | null {
  const size = fileSize(file.bytes);
  let made: string | null = null;
  if (typeof file.modifiedAt === "number" && Number.isFinite(file.modifiedAt)) {
    const at = new Date(file.modifiedAt);
    const time = timeOfDay(at);
    const today = new Date(now);
    const yesterday = new Date(now - 24 * 60 * 60_000);
    const same = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString();
    made = same(at, today)
      ? `Made today at ${time}`
      : same(at, yesterday)
        ? `Made yesterday at ${time}`
        : `Made ${at.toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" })}`;
  }
  return [made, size].filter(Boolean).join(" · ") || null;
}

/** "41 kB". */
export function fileSize(bytes: number | null | undefined): string | null {
  if (bytes === null || bytes === undefined) return null;
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function andList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "!party, !rip, !cry, !hi and 16 more". */
function someNames(names: readonly string[]): string {
  return names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : andList(names);
}

export interface V1PartWords {
  commands: { title: string; text: string; warn: string | null; after: string | null };
  alerts: string;
  messages: string;
  places: string;
}

/**
 * W-21's descriptions of V1's four parts (decision record 59), from what V1's file holds (read
 * before "Read them"), whether its videos were found, and whether OBS is connected.
 */
export function v1PartWords(preview: Pick<SettingsImportPreview, "rows"> | null, videos: boolean, obsConnected: boolean): V1PartWords {
  const names = preview?.rows.filter((r) => r.kind === "command").map((r) => r.name) ?? [];
  const all = names.length > 0 ? `All ${names.length.toLocaleString("en-GB")}` : "All of them";
  if (!videos)
    return {
      commands: {
        title: "Commands",
        text: `${all}, with who could use them and V1's waits.`,
        warn: "Without V1's videos they come across switched off, with no animation.",
        after: "Choose V1's folder, or give each one an animation later in Studio › Commands.",
      },
      alerts: "The alerts you had on, with ShowSteward's own animations and sounds. These don't need V1's files.",
      messages: "Become timed messages.",
      places: "Read through OBS at the Places step.",
    };
  return {
    commands: {
      title: "Commands, with their videos",
      text: `${all}${names.length > 0 ? ` (${someNames(names)})` : ""}. Each plays its V1 video along the bottom of the screen. On or off as they were, with who could use them and V1's waits.`,
      warn: null,
      after: null,
    },
    alerts: "The alerts you had on, with ShowSteward's own animations and sounds. Switch to the theme and they come with it.",
    messages: "Become timed messages, posted as often as V1 posted them.",
    places: `Which scenes showed V1's events, commands, chat and music, and where. ShowSteward's widgets go in the same places.${
      obsConnected ? "" : " OBS isn't connected yet: you can connect it at the Places step."
    }`,
  };
}

/** W-21's line under the paths: "Settings last changed 12 December 2026. The program holds your 20 command videos (21.6 MB). V1 is not changed or removed." */
export function v1FoundText(changedAt: number | null, program: Pick<V1Program, "found" | "videos" | "bytes">): string {
  const parts: string[] = [];
  if (changedAt !== null) parts.push(`Settings last changed ${dayText(changedAt)}.`);
  if (program.found)
    parts.push(
      `The program holds your ${program.videos} command ${program.videos === 1 ? "video" : "videos"}${program.bytes > 0 ? ` (${fileSize(program.bytes)})` : ""}.`,
    );
  parts.push("V1 is not changed or removed.");
  return parts.join(" ");
}

/**
 * W-22's command rows from V1: the first four, and any with something to say, are shown; the rest,
 * all as they are and all on, are named on one line ("and 14 more, all as they are, all on: !lag,
 * ..."). A filter shows every row it matches.
 */
export function v1CommandRows(rows: readonly ImportRow[], filtered: boolean): { shown: ImportRow[]; folded: ImportRow[] } {
  if (filtered) return { shown: [...rows], folded: [] };
  const plain = (r: ImportRow, i: number): boolean => i >= 4 && r.status === "same" && (!r.detail || r.detail === "On, with its video") && !r.why;
  const folded = rows.filter(plain);
  if (folded.length < 3) return { shown: [...rows], folded: [] };
  return { shown: rows.filter((r, i) => !plain(r, i)), folded };
}

/** W-22's folded line, naming every command in it. */
export const foldedText = (folded: readonly Pick<ImportRow, "name">[]): string =>
  `and ${folded.length} more, all as they are, all on: ${folded.map((r) => r.name).join(", ")}`;

const V1_ALERT_WORDS: Readonly<Record<string, string>> = {
  Followed: "follows",
  Subscribed: "subs",
  Resubscribed: "resubs",
  "Gifted subs": "gifts",
  Cheered: "cheers",
  Raided: "raids",
};

/** W-22's Alerts tab from V1: one row for them all ("10 alerts", "Follows, subs, resubs, gifts, cheers, raids and Ko-fi"). */
export function v1AlertsRow(alerts: readonly Pick<SettingsImportPreview["alerts"][number], "theirs" | "targets">[]): {
  count: number;
  name: string;
  theirs: string;
} {
  const count = alerts.reduce((n, a) => n + Math.max(1, a.targets.length), 0);
  const words = alerts.map((a) => V1_ALERT_WORDS[a.theirs] ?? (a.theirs.startsWith("Ko-fi") ? "Ko-fi" : a.theirs.toLowerCase()));
  const said = andList(words);
  return { count, name: `${count} ${count === 1 ? "alert" : "alerts"}`, theirs: said.charAt(0).toUpperCase() + said.slice(1) };
}

/** W-24 from V1: the animation and sound an alert gets in the theme made from `from`, named as the copy names them ("Intermission · Follow"). */
export function v1ThemeRow(themeName: string, from: string, target: AnyAlertKey | undefined): { animation: string | null; sound: string | null } {
  const built = target ? setAnimationFor(from, target) : undefined;
  if (!built) return { animation: null, sound: null };
  const label = built.name.includes("·") ? built.name.slice(built.name.indexOf("·") + 1).trim() : built.name;
  const sound = built.sound ? (BUILT_IN_SOUNDS.find((s) => s.id === built.sound)?.name ?? null) : null;
  return { animation: `${themeName.trim() || "Intermission"} · ${label}`, sound };
}

/** W-24's "Copied from": the built-in themes, Marquee first with why. */
export const V1_THEME_CHOICES: readonly { id: string; label: string }[] = ALERT_SETS.map((s) => ({
  id: s.id,
  label: s.id === "marquee" ? `${s.name}: pink and blue, like V1` : s.name,
}));

/** Why W-24's theme name can't be used ("You have a theme called Party already."); null when it can. */
export function themeNameProblem(name: string, taken: readonly string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Give the theme a name.";
  if (taken.some((t) => t.trim().toLowerCase() === trimmed.toLowerCase())) return `You have a theme called ${trimmed} already. Choose another name.`;
  return null;
}

const PAGE_NAMES: Readonly<Record<V1Page, string>> = { events: "Events", commands: "Commands", chat: "Chat", music: "Music" };
export const v1PageName = (page: V1Page): string => PAGE_NAMES[page];

/** W-27's key: what each of V1's pages becomes, and its size on the canvas ("Chat, 391 × 655"). */
export function v1BoxWords(box: Pick<V1PlaceBox, "page" | "width" | "height" | "whole">): string {
  const size = `${Math.round(box.width)} × ${Math.round(box.height)}`;
  switch (box.page) {
    case "events":
      return box.whole ? "Alerts, whole screen" : `Alerts, ${size}`;
    case "commands":
      return box.whole ? "Command videos, along the bottom" : `Command videos, ${size}`;
    case "chat":
      return `Chat, ${size}`;
    case "music":
      return `Now playing, ${size}`;
  }
}

/** W-27's line under a set of scenes: "Same places, so one layout: Gameplay"; S-49's "New layout: Gameplay (V1)". */
export function v1GroupLine(host: ImportHost, group: Pick<V1PlaceGroup, "name" | "scenes">): string {
  if (host === "studio") return `New layout: ${group.name}`;
  return group.scenes.length > 1 ? `Same places, so one layout: ${group.name}` : `Layout: ${group.name}`;
}

/**
 * S-49: where a set of scenes moves from, or that the overlay is added to it; null when there is nothing to say.
 * `perLayout` (decision 61): each layout has its own source, so it also says what happens to the sources in OBS:
 * a layout's source in the scene is swapped for the new layout's, in the same place, and a scene with no
 * overlay gets the new layout's source on top. `others`: there are other groups of layouts (decision 77), which may have
 * the source that was there too, and then it stays for them.
 */
export function v1MovesLine(group: Pick<V1PlaceGroup, "moves" | "scenes">, perLayout = false, others = false): string | null {
  const without = group.scenes.filter((s) => !s.overlay);
  if (!perLayout) {
    if (group.moves) return group.moves;
    if (without.length === 0) return null;
    if (group.scenes.length === 1) return "The overlay isn't in this scene yet. ShowSteward adds it on top.";
    return without.length === group.scenes.length
      ? "The overlay isn't in these scenes yet. ShowSteward adds it on top."
      : `The overlay isn't in ${andList(without.map((s) => s.name))} yet. ShowSteward adds it on top.`;
  }
  const parts: string[] = [];
  if (group.moves) {
    const moving = group.scenes.filter((s) => s.overlay && s.layout !== null);
    const from = [...new Set(moving.map((s) => s.layout!))];
    parts.push(group.moves);
    if (others && moving.length > 0)
      parts.push(
        from.length === 1
          ? `In OBS, this layout's source goes in, and ${possessive(from[0]!)} comes out unless other layouts of yours use it there.`
          : "In OBS, this layout's source goes in, and theirs come out unless other layouts of yours use them there.",
      );
    else if (moving.length === 1)
      parts.push(
        group.scenes.length > 1
          ? `In OBS, ${possessive(from[0]!)} source in ${moving[0]!.name} is swapped for this layout's.`
          : "Its source is swapped for this layout's.",
      );
    else if (from.length === 1) parts.push(`In OBS, ${possessive(from[0]!)} source comes out of them and this layout's goes in its place.`);
    else if (from.length > 1) parts.push("In OBS, their sources come out and this layout's goes in their place.");
  }
  if (without.length > 0) {
    if (group.scenes.length === 1) parts.push("No overlay in this scene yet. This layout's source goes in on top.");
    else if (without.length === group.scenes.length) parts.push("No overlay in these scenes yet. This layout's source goes in on top.");
    else parts.push(`No overlay in ${andList(without.map((s) => s.name))} yet. This layout's source goes in on top there.`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

/**
 * V1's layouts always go in Default (decision 77): "in Default, which isn't on stream now: Minecraft is". Null while
 * Default is the one on stream, when there is nothing to say.
 */
export function v1InDefault(all: Pick<GameLayoutsState, "group" | "groups"> | null): string | null {
  const other = all && all.group !== null ? all.groups.find((g) => g.id === all.group) : undefined;
  return other ? `in Default, which isn't on stream now: ${other.name} is` : null;
}

/** W-27's lead: "V1's pages were in 4 of your scenes. ..." `inDefault`: v1InDefault's words. */
export function v1PlacesLead(places: Pick<SettingsImportPlaces, "groups">, inDefault: string | null = null): string {
  const scenes = places.groups.reduce((n, g) => n + g.scenes.length, 0);
  if (scenes === 0) return "None of your scenes in OBS show V1's pages, so there is nothing to place. Everything else comes across.";
  const where = inDefault === null ? "" : ` The layouts go ${inDefault}.`;
  return `V1's pages were in ${scenes} of your scenes. Each set of scenes gets a layout, with ShowSteward's widgets at the same places and sizes.${where}`;
}

/**
 * W-27's note at the foot (decision record 61): each layout's own source goes into its scenes, one source shared by
 * a set of scenes; and the scenes with none of V1's pages are named. `groups`: the sets of scenes ticked.
 */
export function v1OverlayNote(groups: readonly Pick<V1PlaceGroup, "name" | "scenes">[], without: readonly string[]): { title: string; text: string } {
  const none = without.length > 0 ? ` ${andList(without)} had none of V1's pages, so nothing is added there.` : "";
  const sets = groups.filter((g) => g.scenes.length > 1);
  const alone = groups.filter((g) => g.scenes.length === 1);
  const parts = sets.map((g) => `"${layoutSourceName(g.name)}" into ${andList(g.scenes.map((s) => s.name))}`);
  if (alone.length === 1 && parts.length === 0) parts.push(`"${layoutSourceName(alone[0]!.name)}" into ${alone[0]!.scenes[0]!.name}`);
  else if (alone.length > 0) parts.push(`one each for ${andList(alone.map((g) => g.scenes[0]!.name))}`);
  // The parts have "and" in them already, so the last is set apart with a comma.
  const where = parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
  const scenes = groups.reduce((n, g) => n + g.scenes.length, 0);
  return {
    title:
      groups.length === 1 ? `The layout's own source goes into ${scenes === 1 ? "its scene" : "its scenes"}` : "Each layout's own source goes into its scenes",
    text: `${where.charAt(0).toUpperCase()}${where.slice(1)}. On top of each scene, the size of your canvas. V1's own sources stay as they are for now: at the end you can hide them.${none}`,
  };
}

/** W-22's note under the list: commands limited to a custom role that went to Mods. */
export function widenedText(widened: readonly string[], source: ImportSource): string | null {
  if (widened.length === 0) return null;
  const shown = widened.length > 6 ? [...widened.slice(0, 5), `${widened.length - 5} more`] : widened;
  const one = widened.length === 1;
  return `${andList(shown)} ${one ? "was" : "were"} for a custom role in ${sourceName(source)}, so only mods can use ${one ? "it" : "them"} for now. Widen ${
    one ? "it" : "them"
  } in Studio › Commands once ${one ? "it is" : "they are"} in.`;
}

/** The route of each importer screen in the Studio (S-30): #import-export/firebot, /v1, /last, and /place (S-25 "Place them": S-49 on its own). */
export type StudioImportPage = "firebot" | "v1" | "last" | "place" | null;
export function studioImportPage(hash: string): StudioImportPage {
  const page = hash.split("/")[1];
  return page === "firebot" || page === "v1" || page === "last" || page === "place" ? page : null;
}

/** #import-export/firebot/quotes, from S-52's "Bring them from Firebot": the importer starts with only Quotes ticked. */
export function studioImportOnlyQuotes(hash: string): boolean {
  const [, page, part] = hash.split("/");
  return page === "firebot" && part === "quotes";
}

/** The setup wizard's import routes in the main window; #setup/from (W-19) before them is ../setup's. */
export type WizardImportPage = ImportSource;
export function wizardImportPage(hash: string): WizardImportPage | null {
  if (hash === "#setup/firebot") return "firebot";
  if (hash === "#setup/v1") return "v1";
  return null;
}

/**
 * W-16's and W-18's one "Brought across" row (UX-116): every app brought across that is still in, in the
 * order they came, each with what came. Null when nothing brought across is still in.
 */
export function broughtAcross(
  last: Pick<ImportRecordView, "source" | "summary" | "canUndo"> | null,
  earlier: readonly Pick<ImportEarlier, "source" | "summary">[],
): string | null {
  const items = [...(last?.canUndo ? [last] : []), ...earlier].reverse();
  if (items.length === 0) return null;
  return items.map((i) => (i.summary ? `${sourceName(i.source)}: ${i.summary}` : sourceName(i.source))).join(" · ");
}
