/** S-O36 and S-O37: the words and the compared lines of suggested HTML, kept pure so they are tested alone. */
import {
  isLookWidgetType,
  LOOK_TYPES,
  lookPlaceKey,
  WIDGET_TYPES,
  type LookCheck,
  type LookHome,
  type LookProblem,
  type LookSuggestionSummary,
  type LookSummary,
  type LookType,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";
import { LOOK_KIND_SCREENS } from "../overlays/look-kind-screens.js";
import { LOOK_KIND_WORDS } from "../overlays/look-routes.js";
import { placesAbove } from "../overlays/theme-places.js";
import type { LookPreviewProps, LookSample } from "./look-preview.js";

/** "Claude Desktop suggests a change to Goal: Nether fund", and "suggests HTML for" where there is none of its own yet. */
export const suggestionTitle = ({ assistant, look, name }: Pick<LookSuggestionSummary, "assistant" | "look" | "name">): string =>
  `${assistant.name} suggests ${look === null ? "HTML for" : "a change to"} ${name}`;

/** "21:15" today, "3 Dec at 21:15" before that. */
export function sentAt(at: number, now: number): string {
  const when = new Date(at);
  if (new Date(now).toDateString() === when.toDateString()) return timeOfDay(when);
  return `${when.toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })} at ${timeOfDay(when)}`;
}

const list = (words: readonly string[]): string => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)!}` : (words[0] ?? ""));

/** The notice's second line: "In My Marquee · sent at 21:15 · your stream hasn't changed". */
export function noticeText({ themeName, at }: Pick<LookSuggestionSummary, "themeName" | "at">, now: number): string {
  const sent = sentAt(at, now);
  return `In ${themeName} · sent ${sent.includes(" at ") ? "on" : "at"} ${sent} · your stream hasn't changed`;
}

/**
 * Under the title: "21:15 · in My Marquee, for the goal bar in Gameplay and Just Chatting". `inUse`: the theme is on the
 * overlay now. `alerts`: what has this HTML now, "Cheer and 2 of its 3 variations".
 */
export function whereText(
  { type, at, themeName, usedBy }: Pick<LookSuggestionSummary, "type" | "at" | "themeName" | "usedBy">,
  now: number,
  { inUse, alerts = null }: { inUse: boolean; alerts?: string | null | undefined },
): string {
  const start = `${sentAt(at, now)} · in ${themeName}`;
  if (!inUse) return `${start}, which isn't on your overlay now`;
  if (type === "alert") return alerts ? `${start}, used by ${alerts}` : start;
  const layouts = [...new Set(usedBy.map((u) => u.layoutName))];
  const shown = layouts.length > 4 ? [...layouts.slice(0, 3), `${layouts.length - 3} more layouts`] : layouts;
  return shown.length > 0
    ? `${start}, for the ${isLookWidgetType(type) ? WIDGET_TYPES[type].name.toLowerCase() : LOOK_KIND_WORDS[type].each} in ${list(shown)}`
    : `${start}, and no widget uses it now`;
}

/** What the place has now, to draw it: its own HTML, or that of the place it follows. Null: the built-in HTML, also while its own is off. */
export function nowDrawn({ theme, place }: LookHome, looks: readonly LookSummary[]): LookPreviewProps["frame"] {
  for (const at of [place, ...placesAbove(place)]) {
    const look = looks.find((l) => l.named && l.home.theme === theme && lookPlaceKey(l.home.place) === lookPlaceKey(at));
    if (look && !look.held && look.passes) return { look: look.id, hash: look.hash };
  }
  return null;
}

interface Sample {
  readonly sample: LookSample;
  readonly label: string;
  readonly icon: IconName;
}
/** The kinds with buttons of their own in the editor have the same here, but for the one that starts again. */
const screenSamples = Object.fromEntries(
  LOOK_TYPES.map((type) => [
    type,
    (LOOK_KIND_SCREENS[type]?.buttons ?? []).flatMap(({ id, label, icon }): Sample[] => (id === "reset" ? [] : [{ sample: id, label, icon }])),
  ]),
) as unknown as Record<LookType, readonly Sample[]>;
/** "Try on both", for each kind of widget. */
export const SAMPLES_FOR: Readonly<Record<LookType, readonly Sample[]>> = {
  ...screenSamples,
  goal: [
    { sample: "donation", label: "£10 donation", icon: "dollar" },
    { sample: "reached", label: "Goal reached", icon: "flag" },
    { sample: "long", label: "A very long name", icon: "type" },
  ],
  counter: [
    { sample: "count", label: "One more", icon: "plus" },
    { sample: "long", label: "A very long name", icon: "type" },
  ],
  "latest-follower": [
    { sample: "follow", label: "A new follower", icon: "heart" },
    { sample: "long", label: "A very long name", icon: "type" },
  ],
  "latest-donation": [
    { sample: "donation", label: "£10 donation", icon: "dollar" },
    { sample: "long", label: "A very long name", icon: "type" },
  ],
  chat: [
    { sample: "message", label: "Chat message", icon: "chat" },
    { sample: "mod", label: "A mod's message", icon: "shield" },
    { sample: "long", label: "A very long message", icon: "type" },
  ],
  // Tried as any alert, on a time line (../alert-looks/alert-try-out.tsx).
  alert: [],
};

export interface CheckWords {
  readonly chip: { readonly text: string; readonly tone: "good" | "warn" | "bad" };
  readonly banner: { readonly title: string; readonly text: string; readonly tone: "warn" | "bad" } | null;
}
const line = ({ line, where, text }: LookProblem): string => `Line ${line} of its ${where.toUpperCase()}: ${text}`;

/** What the checks say of it, by today's rules. It passed when it came: one that doesn't now has lost a file since, say. */
export function checkWords({ ok, problems }: Pick<LookCheck, "ok" | "problems">): CheckWords {
  const error = problems.find((p) => p.severity === "error");
  if (!ok || error)
    return {
      chip: { text: "Can't be used now", tone: "bad" },
      banner: { title: "This can't be used any more", text: error ? line(error) : "It doesn't pass the checks.", tone: "bad" },
    };
  const slow = problems.find((p) => p.speed);
  if (slow)
    return {
      chip: { text: "Can be used, but slow to draw", tone: "warn" },
      banner: {
        title: "This may slow your stream",
        text: `${line(slow)} If it does, ShowSteward puts the built-in one back by itself.`,
        tone: "warn",
      },
    };
  const first = problems[0];
  if (first)
    return { chip: { text: "Can be used, with a warning", tone: "warn" }, banner: { title: "One thing to know first", text: line(first), tone: "warn" } };
  return { chip: { text: "Passed every check", tone: "good" }, banner: null };
}

// ---------------------------------------------------------------- lines that change

export type DiffLine = { readonly kind: "same" | "add" | "del"; readonly text: string } | { readonly kind: "gap" };

/** Comparing every line with every other is too much past this: they are shown as all taken out and all put in. */
const MOST_CELLS = 4_000_000;
/** Lines either side of a change. */
const NEAR = 2;

/**
 * Hidden characters are written out: some turn the direction of a line round, so what is read would not be what is used.
 * A tab stays one.
 */
export const shownLine = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === "\t" ? c : `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`));

type Code = Readonly<Record<"html" | "css", string>>;
/** The tab the lines that change open on, 0 for HTML and 1 for CSS: the CSS only when nothing else changes. */
export const changedTab = (before: Code | null, after: Code | null): 0 | 1 =>
  before && after && diffLines(before.html, after.html).length === 0 && diffLines(before.css, after.css).length > 0 ? 1 : 0;

export function diffLines(before: string, after: string): DiffLine[] {
  const split = (text: string): string[] => (text === "" ? [] : text.replace(/\r\n?/g, "\n").split("\n"));
  const a = split(before);
  const b = split(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const midA = a.slice(start, a.length - end);
  const midB = b.slice(start, b.length - end);

  type Line = Exclude<DiffLine, { kind: "gap" }>;
  const of = (kind: Line["kind"], lines: readonly string[]): Line[] => lines.map((text) => ({ kind, text: shownLine(text) }));
  const middle: Line[] = [];
  if (midA.length * midB.length > MOST_CELLS) middle.push(...of("del", midA), ...of("add", midB));
  else {
    const width = midB.length + 1;
    const same = new Uint32Array((midA.length + 1) * width);
    for (let i = midA.length - 1; i >= 0; i--)
      for (let j = midB.length - 1; j >= 0; j--)
        same[i * width + j] = midA[i] === midB[j] ? same[(i + 1) * width + j + 1]! + 1 : Math.max(same[(i + 1) * width + j]!, same[i * width + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
        middle.push(...of("same", [midA[i]!]));
        i++;
        j++;
      } else if (j >= midB.length || (i < midA.length && same[(i + 1) * width + j]! >= same[i * width + j + 1]!)) middle.push(...of("del", [midA[i++]!]));
      else middle.push(...of("add", [midB[j++]!]));
    }
  }
  const all: Line[] = [...of("same", a.slice(0, start)), ...middle, ...of("same", a.slice(a.length - end))];
  const near = new Set<number>();
  all.forEach((l, n) => {
    if (l.kind !== "same") for (let k = n - NEAR; k <= n + NEAR; k++) near.add(k);
  });
  const shown: DiffLine[] = [];
  all.forEach((l, n) => {
    if (near.has(n)) shown.push(l);
    else if (shown.at(-1)?.kind !== "gap") shown.push({ kind: "gap" });
  });
  return near.size === 0 ? [] : shown;
}

/** "#assistants/suggestion/<id>": S-O36 over the AI assistants page. */
export const SUGGESTION_ROUTE = "#assistants/suggestion/";
export const suggestionRoute = (id: string): string => `${SUGGESTION_ROUTE}${encodeURIComponent(id)}`;
export const suggestionOf = (hash: string): string | null => /^#assistants\/suggestion\/(sug-[a-f0-9]{12})$/.exec(hash)?.[1] ?? null;
