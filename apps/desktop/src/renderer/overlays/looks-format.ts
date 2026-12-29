/**
 * Words and small sums for widgets' HTML (S-O75, S-O39, decisions 72 and 76). Pure, so it is tested alone; the checks
 * themselves are the Core's.
 */
import {
  alertNoun,
  isLookType,
  LOOK_CHAT_LINES,
  LOOK_CHAT_MOST,
  LOOK_CHAT_START,
  LOOK_FILE_NAME,
  LOOK_LIMITS,
  LOOK_STEPS_MOST,
  lookDrops,
  lookKindOf,
  type Asset,
  type LookAuthor,
  type LookCause,
  type LookChatLine,
  type LookChatLineId,
  type LookFault,
  type LookFields,
  type LookMoves,
  type LookPreviewState,
  type LookProblem,
  type LookStepId,
  type LookTest,
  type LookTrial,
  type LookVersion,
  type LookType,
} from "@showsteward/protocol";
import { formatGoalAmount, lookNow, parseGoalProps } from "@showsteward/player";
import type { IconName } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";
import { LOOK_KIND_SCREENS } from "./look-kind-screens.js";
import type { UnusedSetting } from "./widget-rows.js";

export { LOOK_KIND_WORDS } from "./look-routes.js";

export type Props = Readonly<Record<string, unknown>>;

// ---------------------------------------------------------------- what the HTML uses

export interface LookSource {
  readonly html: string;
  readonly css: string;
}

const uses = (source: LookSource, name: string): boolean => new RegExp(`${name}(?![\\w-])`).test(source.css + source.html.replace(/<!--[\s\S]*?-->/g, ""));

/** Whether an easy setting's value is in the CSS. "--ss-card" isn't there when only "--ss-card-text" is. */
export const usesStyle = (source: LookSource, name: string): boolean =>
  uses({ html: source.html, css: source.css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "") }, name);

/** Whether a value, a variable, a class or a list is in the look, as the Values tab writes it. */
const usesWritten = (source: LookSource, written: string): boolean =>
  /^(?:--|\.)/.test(written) ? usesStyle(source, written.replace(".", "\\.")) : source.html.replace(/<!--[\s\S]*?-->/g, "").includes(written);

/** The widget's own settings that this look takes no notice of. */
export function unusedSettings(type: LookType, source: LookSource): Readonly<Partial<Record<UnusedSetting, boolean>>> {
  const settings = LOOK_KIND_SCREENS[type]?.settings;
  if (settings) return Object.fromEntries(Object.entries(settings).map(([setting, by]) => [setting, !by.some((written) => usesWritten(source, written))]));
  if (type === "chat") return { label: false, align: false, size: !usesStyle(source, "--ss-size"), colours: !usesStyle(source, "--name-colour") };
  const named = type === "goal" || type === "counter" ? "{name}" : "{label}";
  return { label: !source.html.includes(named), align: !usesStyle(source, "--ss-align") };
}

// ---------------------------------------------------------------- the values, and test data

export interface ValueRow {
  /** As it is written: "{name}", "--percent", ".reached". */
  readonly written: string;
  readonly text: string;
  /** What it is just now. Not for a list, whose items each have their own. */
  readonly now?: string;
  /** What else decides it. */
  readonly note?: string;
}

/** Settings of the widget's own that decide what a value holds. */
const VALUE_NOTES: Readonly<Record<string, string>> = {
  "{name}": 'Badges are part of it while "Show badges" is on',
  "--name-colour": 'The accent colour while "Name colours" is "Theme"',
};
/** Classes that need words of their own; the others say what an item is by their names. */
const EXPLAINED: ReadonlySet<string> = new Set(["new", "empty", "first", "up", "newest", "won", "lost", "code", "reward", "name", "sound"]);
/** A list's own rows (S-O34): what repeats it, then what each item has. */
function listRows(type: LookType, [list, { texts, vars, classes }]: [string, LookFields]): ValueRow[] {
  const notes = type === "chat" ? VALUE_NOTES : (LOOK_KIND_SCREENS[type]?.notes ?? {});
  const row = (written: string, text: string): ValueRow => ({ written, text, ...(notes[written] ? { note: notes[written] } : {}) });
  const [first, ...others] = Object.entries(classes).filter(([name]) => !EXPLAINED.has(name));
  const rest = others.map(([name]) => `.${name}`);
  const also = rest.length > 0 ? `. Also ${[rest.slice(0, -1).join(", "), rest.at(-1)!].filter(Boolean).join(" and ")}` : "";
  return [
    row(`each="${list}"`, `Repeats this piece of HTML for each ${list} on show`),
    ...Object.entries(texts).map(([name, text]) => row(`{${name}}`, text)),
    ...(first ? [row(`.${first[0]}`, `${first[1]}${also}`)] : []),
    ...Object.entries(classes)
      .filter(([name]) => EXPLAINED.has(name))
      .map(([name, text]) => row(`.${name}`, text)),
    ...Object.entries(vars).map(([name, text]) => row(name, text)),
    ...(type === "chat" || type === "event-list" ? [row('data-newest="top"', `On the widget when the newest ${list} is at the top`)] : []),
  ];
}

/** S-O33's Values tab. `props`: what the preview is drawn from; `fresh`: something has just happened in it. */
export function valueRows(type: LookType, props: Props, fresh: boolean): ValueRow[] {
  const kind = lookKindOf(type);
  const now = lookNow(type, props);
  const screen = LOOK_KIND_SCREENS[type];
  const none = screen?.none ?? (type === "goal" || type === "counter" ? "nothing yet" : "nobody yet");
  const text = (name: string): string =>
    now?.texts[name] || (now?.pieces?.[name]?.length ? "a picture" : now && name === "video" ? "a picture in its place" : none);
  const rows: ValueRow[] = [
    ...Object.entries(kind.texts).map(([name, about]) => ({ written: `{${name}}`, text: about, now: text(name) })),
    ...Object.entries(kind.vars).map(([name, text]) => ({
      written: name,
      text,
      now: now?.colours?.[name] ?? (name.endsWith("colour") ? "the theme's" : String(now?.vars[name] ?? 0)),
    })),
    ...Object.entries(kind.classes).map(([name, text]) => ({
      written: `.${name}`,
      text,
      now: (name === "new" ? fresh : now?.classes.includes(name)) ? "yes" : "no",
    })),
  ].map(({ now, ...row }) => {
    const unknown = screen?.unknown?.names.includes(row.written);
    const note = unknown ? screen!.unknown!.why : screen?.notes?.[row.written];
    return { ...row, ...(unknown ? {} : { now }), ...(note ? { note } : {}) };
  });
  return [...rows, ...Object.entries(kind.lists).flatMap((list) => listRows(type, list))];
}

/** The made-up lines a chat box's preview shows, oldest first (`lines` in what the Core says of it). */
const linesOf = (props: Props): readonly LookChatLine[] => (Array.isArray(props.lines) ? (props.lines as LookChatLine[]) : LOOK_CHAT_START);

/** What a preview says, for a screen reader: "Nether fund, £35 of £100". */
export function previewWords(type: string, props: Props): string {
  if (type === "chat") {
    const lines = linesOf(props);
    const newest = lines.at(-1);
    if (!newest) return "no messages";
    const { name, text } = LOOK_CHAT_LINES[newest.line];
    return `${lines.length} made-up ${lines.length === 1 ? "message" : "messages"}, the newest ${name}: ${text}`;
  }
  const screen = isLookType(type) ? LOOK_KIND_SCREENS[type] : undefined;
  if (screen) return screen.words(props);
  const now = lookNow(type, props);
  if (!now) {
    const goal = type === "goal" ? parseGoalProps(props) : null;
    if (goal?.ok && goal.value.noTarget && !goal.value.hidden)
      return `${goal.value.label}, ${formatGoalAmount(goal.value.current, goal.value.currency)}, with no target`;
    return "nothing to show yet";
  }
  const { name = "", amount = "", target = "" } = now.texts;
  return [name, target ? `${amount} of ${target}` : amount].filter(Boolean).join(", ");
}

export interface TestButton {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
}

const goalMoney = (props: Props): string => {
  const goal = parseGoalProps(props);
  return goal.ok ? goal.value.currency : "";
};
/** What one test adds to a goal: £10, or a tenth of a target that isn't money. */
const goalStep = (props: Props): number => {
  const goal = parseGoalProps(props);
  return !goal.ok || goal.value.currency !== "" ? 10 : Math.max(1, Math.round(goal.value.target / 10));
};

const LONG: TestButton = { id: "long", icon: "type", label: "A very long name" };

/** The buttons under the preview, for this kind of widget. */
export function testButtons(type: LookType, props: Props): readonly TestButton[] {
  switch (type) {
    case "goal": {
      const currency = goalMoney(props);
      const step = goalStep(props);
      return [
        currency !== ""
          ? { id: "more", icon: "dollar", label: `${formatGoalAmount(step, currency)} donation` }
          : { id: "more", icon: "plus", label: `${step.toLocaleString(dateLocale())} more` },
        { id: "reached", icon: "flag", label: "Goal reached" },
        LONG,
        { id: "reset", icon: "refresh", label: "Start again" },
      ];
    }
    case "counter":
      return [
        { id: "more", icon: "plus", label: "One more" },
        { id: "big", icon: "hash", label: "A very big number" },
        LONG,
        { id: "reset", icon: "refresh", label: "Start again" },
      ];
    case "latest-follower":
      return [{ id: "more", icon: "heart", label: "A follow" }, LONG, { id: "none", icon: "user", label: "Nobody yet" }];
    case "latest-donation":
      return [{ id: "more", icon: "dollar", label: "A donation" }, LONG, { id: "none", icon: "user", label: "Nobody yet" }];
    case "chat":
      return [
        { id: "more", icon: "chat", label: "Chat message" },
        { id: "mod", icon: "shield", label: "A mod's message" },
        { id: "long", icon: "type", label: "A very long message" },
        { id: "removed", icon: "trash", label: "A message is removed" },
      ];
    case "alert":
      return [];
    default:
      return LOOK_KIND_SCREENS[type]?.buttons ?? [];
  }
}

const FOLLOWS = ["mossy_owl", "new_neighbour", "Rookwood"];
const DONATIONS = [
  { name: "DeeDeeBricks", amount: "£5.00" },
  { name: "mossy_owl", amount: "£20.00" },
  { name: "Rookwood", amount: "£3.50" },
];
/** "Chat message", each in its turn. */
const SAID: readonly LookChatLineId[] = ["cosiest", "found", "gg", "seed"];
const after = <T>(list: readonly T[], is: (one: T) => boolean): T => list[(list.findIndex(is) + 1) % list.length]!;

/** The preview's data after a test, from what it shows now. Null: the widget's own again. */
export function afterTest(type: LookType, test: string, props: Props, now: LookTest | null): LookTest | null {
  if (test === "reset") return null;
  switch (type) {
    case "goal": {
      const goal = parseGoalProps(props);
      const { current, target } = goal.ok ? goal.value : { current: 0, target: 100 };
      if (test === "long") return { ...now, label: "Getting everyone home from the nether" };
      return { ...now, current: test === "reached" ? target : Math.min(target, current + goalStep(props)) };
    }
    case "counter": {
      if (test === "long") return { ...now, label: "Times somebody said they had a plan" };
      const value = typeof props.value === "number" ? props.value : 0;
      return { ...now, value: test === "big" ? 1_234_567 : value + 1 };
    }
    case "latest-follower":
      if (test === "none") return { name: null };
      return { name: test === "long" ? "the_one_who_builds_in_the_rain_99" : after(FOLLOWS, (n) => n === props.name) };
    case "latest-donation":
      if (test === "none") return { name: null, amount: null };
      return test === "long" ? { name: "the_one_who_builds_in_the_rain_99", amount: "£1,234.56" } : after(DONATIONS, (d) => d.name === props.name);
    case "chat": {
      const lines = now?.lines ?? linesOf(props);
      if (test === "removed") return { lines: lines.slice(0, -1) };
      const last = lines.findLast((l) => SAID.includes(l.line))?.line;
      const line = test === "mod" ? "pinned" : test === "long" ? "long" : after(SAID, (l) => l === last);
      return { lines: [...lines, { n: Math.max(0, ...lines.map((l) => l.n)) + 1, line }].slice(-LOOK_CHAT_MOST) };
    }
    case "alert":
      return null;
    default: {
      const steps = now?.steps ?? [];
      const step = { n: (steps.at(-1)?.n ?? 0) + 1, id: test as LookStepId };
      return { steps: steps.length < LOOK_STEPS_MOST ? [...steps, step] : [step] };
    }
  }
}

/** Where a goal hides itself or has no target, its look still shows in the editor and the lists. */
export const alwaysShown = (type: LookType, props: Props): LookTest | undefined => {
  if (type !== "goal") return undefined;
  const goal = parseGoalProps(props);
  return { hidden: false, noTarget: false, ...(goal.ok && goal.value.noTarget ? { target: Math.max(100, goal.value.current * 2) } : {}) };
};

/** A goal bar that has nothing to fill shows the built-in look, whatever is picked. */
export function hasNoTarget(type: string, props: Props): boolean {
  if (type !== "goal") return false;
  const goal = parseGoalProps(props);
  return goal.ok && goal.value.noTarget;
}

/** "£10 donation" fills it up; pressed once more, it starts again. */
export function isFull(type: LookType, props: Props): boolean {
  return type === "goal" && lookNow(type, props)?.classes.includes("reached") === true;
}

// ---------------------------------------------------------------- the checks

export const isError = (p: LookProblem): boolean => p.severity === "error";

export function problemsHead(problems: readonly LookProblem[]): string {
  const bad = problems.filter(isError).length;
  const advice = problems.length - bad;
  if (bad > 0) return `${bad} ${bad === 1 ? "problem" : "problems"} to fix before you can save`;
  if (advice > 0) return `${advice} ${advice === 1 ? "thing" : "things"} to know. You can still use it`;
  return "No problems";
}
export const problemPlace = (p: Pick<LookProblem, "where" | "line">): string => `${p.where.toUpperCase()}, line ${p.line}`;

export interface CheckRow {
  readonly tone: "good" | "warn" | "bad" | "wait";
  readonly title: string;
  readonly text: string;
}

const CAUSES: Readonly<Record<LookCause, (on: string) => string>> = {
  blur: (on) => `the blur on ${on}`,
  filter: (on) => `the filter on ${on}`,
  backdrop: (on) => `the backdrop-filter on ${on}`,
  shadow: (on) => `the shadow on ${on}`,
  moves: (on) => `how ${on} moves, as only transform and opacity are quick`,
};
/** What drops frames while it moves, and what is likely to blame; null when nothing does, or it isn't known. */
export function dropsRow(moves: LookMoves | undefined): CheckRow | null {
  if (!moves || !lookDrops(moves)) return null;
  const rate = `${Math.round(moves.fps)} frames a second on this PC, and ${Math.round(moves.still)} while it stands still`;
  return {
    tone: "warn",
    title: "This drops frames while it moves",
    text: moves.cause
      ? `${rate}. The likely cause is ${CAUSES[moves.cause.what](moves.cause.on)}`
      : `${rate}. A smaller blur, or less that moves at once, would help`,
  };
}

/** `ms`: how long one change takes to draw; undefined while it isn't known. `moves`: how smoothly it moves, once that is known too. */
export function drawRow(ms: number | undefined, failed: string | null = null, moves?: LookMoves): CheckRow {
  const { changes, bestMs, mostMs } = LOOK_LIMITS.draw;
  const text = `Tested with ${changes} changes in a row. Under ${bestMs} ms is best, and over ${mostMs} ms can slow your stream`;
  if (failed) return { tone: "bad", title: "It couldn't be drawn", text: failed };
  if (ms === undefined) return { tone: "wait", title: "Finding out how quickly it draws", text };
  // Never "4.0" beside "Under 4 ms": rounded towards the side it is on.
  const shown = ms >= 10 ? ms.toFixed(1) : String(Math.max(0.1, Math.round(ms * 10) / 10));
  // A few milliseconds more matter less than frames that are dropped.
  const drops = ms > mostMs ? null : dropsRow(moves);
  if (drops) return drops;
  if (ms > bestMs) return { tone: "warn", title: `Slow to draw: ${shown} ms a frame`, text };
  const smooth = moves ? `. It moves smoothly, at ${Math.round(moves.fps)} frames a second here` : "";
  return { tone: "good", title: `Quick to draw: ${shown} ms a frame`, text: text + smooth };
}

/** The Checks tab: what the Core found, in four lines. `moves`: how smoothly it moves is known, so nothing has to be guessed from its CSS. */
export function checkRows(check: { problems: readonly LookProblem[]; bytes: number; parts: number }, draw: CheckRow, moves = false): CheckRow[] {
  const bad = check.problems.filter(isError);
  const runs = bad.some((p) => /script|runs/i.test(p.text));
  const net = bad.some((p) => /internet/i.test(p.text));
  const big = check.bytes > LOOK_LIMITS.bytes || check.parts > LOOK_LIMITS.parts;
  const slow = check.problems.find((p) => p.speed);
  const size = `${(check.bytes / 1024).toFixed(1)} KB of ${LOOK_LIMITS.bytes / 1024} KB`;
  return [
    {
      tone: runs ? "bad" : "good",
      title: runs ? "Something in it would run as a program" : "Nothing in it can run as a program",
      text: "No scripts, and nothing that starts one",
    },
    {
      tone: net ? "bad" : "good",
      title: net ? "It loads from the internet" : "Nothing comes from the internet",
      text: "Pictures and fonts come from ShowSteward",
    },
    {
      tone: big ? "bad" : "good",
      title: `${big ? "Too big" : "Small"}: ${size}`,
      text: `${check.parts} parts of ${LOOK_LIMITS.parts.toLocaleString("en-GB")} at most`,
    },
    slow && draw.tone === "good" && !moves
      ? {
          tone: "warn",
          title: `Slow to draw: ${problemPlace(slow)}`,
          text: `Its layout is quick (${draw.title.replace("Quick to draw: ", "")}), but that leaves out blurs and shadows, which take longer`,
        }
      : draw,
  ];
}

/** On the preview: "Bigger than its box: 12 px cut off". */
export const cutWords = (px: number | undefined): string | null => (px !== undefined && px >= 1 ? `Bigger than its box: ${px} px cut off` : null);

type HowDrawn = NonNullable<LookPreviewState["items"][number]["drawn"]>;
/** All there is to know of how it draws, so it can be put to use: how quickly, and for an alert's HTML, as every kind of alert there is. */
export const drawnAsAll = (type: LookType, drawn: Pick<HowDrawn, "ms" | "alerts"> | null | undefined): boolean =>
  drawn?.ms !== undefined && (type !== "alert" || drawn.alerts?.done === true);

/** Why some HTML can't be drawn, or never finishes as one of the alerts. Null while it can be. */
export function undrawnWords(drawn: Pick<HowDrawn, "state" | "why" | "file" | "alerts"> | null | undefined): string | null {
  const as = drawn?.alerts?.stuck ?? null;
  if (as !== null) return `It never finishes drawing a ${alertNoun(as)}`;
  if (drawn?.state === "stuck") return "It never finishes drawing";
  if (drawn?.state !== "undrawn") return null;
  switch (drawn.why) {
    case "file":
      return `Its file ${drawn.file ?? ""} is missing or can't be read`.replace("  ", " ");
    case "time":
      return "It took too long to draw";
    case "beside":
      return "Something drawn beside it stopped it. It is drawn again in a moment";
    case "gone":
      return "It doesn't pass the checks, or it has gone";
    default:
      return "Something in it went wrong";
  }
}

// ---------------------------------------------------------------- the code

export type CodeKind = "html" | "css";
export interface CodePiece {
  /** "t" a tag, "s" words in quotes, "v" a value or variable, "c" a comment, "p" a property, "n" a number or colour. */
  readonly tone: "t" | "s" | "v" | "c" | "p" | "n" | null;
  readonly text: string;
}

const PIECES: Readonly<Record<CodeKind, RegExp>> = {
  html: /<!--[\s\S]*?(?:-->|$)|<\/?[a-z][\w-]*|"[^"\n]*"|\{[a-z][\w-]*\}/gi,
  css: /\/\*[\s\S]*?(?:\*\/|$)|var\(--[\w-]+|--[\w-]+|[\w-]+(?=\s*:\s)|#[0-9a-f]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|s|ms|deg|%)?/gi,
};
const toneOf = (kind: CodeKind, text: string): CodePiece["tone"] => {
  if (text.startsWith("<!--") || text.startsWith("/*")) return "c";
  if (kind === "html") return text.startsWith("<") ? "t" : text.startsWith('"') ? "s" : "v";
  if (text.startsWith("var(") || text.startsWith("--")) return "v";
  return /^[#\d]/.test(text) ? "n" : "p";
};

/** The code in lines, each in the pieces it is coloured by. Only colours: nothing here says what may be used. */
export function codeLines(kind: CodeKind, source: string): CodePiece[][] {
  const lines: CodePiece[][] = [[]];
  const put = (tone: CodePiece["tone"], text: string): void => {
    text.split("\n").forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part !== "") lines.at(-1)!.push({ tone, text: part });
    });
  };
  let at = 0;
  for (const m of source.matchAll(PIECES[kind])) {
    put(null, source.slice(at, m.index));
    put(toneOf(kind, m[0]), m[0]);
    at = m.index + m[0].length;
  }
  put(null, source.slice(at));
  return lines;
}

/** Where a line starts and ends in the text. Counted from 1. */
export function lineSpan(source: string, line: number): [start: number, end: number] {
  const lines = source.split("\n");
  const n = Math.min(Math.max(1, line), lines.length);
  const start = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
  return [start, start + lines[n - 1]!.length];
}

/** Where a change ended, when it was made by Undo: the cursor goes there. */
export function changeEnd(before: string, after: string): number {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start++;
  let same = 0;
  while (same < most - start && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
  return after.length - same;
}
export const lineAt = (source: string, index: number): number => source.slice(0, index).split("\n").length;

/** F8: the first problem after the cursor, HTML before CSS, and round again. */
export function nextProblem(problems: readonly LookProblem[], from: { where: CodeKind; line: number } | null): LookProblem | null {
  const order = (p: { where: CodeKind; line: number }): number => (p.where === "html" ? 0 : 1_000_000) + p.line;
  const sorted = [...problems].sort((a, b) => order(a) - order(b));
  return (from && sorted.find((p) => order(p) > order(from))) ?? sorted[0] ?? null;
}

/** Tab and Shift+Tab over the lines chosen: what they become, and how much of it stays chosen. */
export function indented(source: string, from: number, to: number, out: boolean): { start: number; end: number; text: string } {
  const start = source.lastIndexOf("\n", from - 1) + 1;
  const stop = to > from && source[to - 1] === "\n" ? to - 1 : to;
  const next = source.indexOf("\n", stop);
  const end = next < 0 ? source.length : next;
  const text = source
    .slice(start, end)
    .split("\n")
    .map((l) => (out ? l.replace(/^(?: {1,2}|\t)/, "") : l === "" ? l : `  ${l}`))
    .join("\n");
  return { start, end, text };
}

/** Where a value pressed in the Values or Easy settings tab goes, and what is written there. */
export function insertion(written: string): { where: CodeKind; text: string } {
  if (written.startsWith("{") || written.startsWith("each=")) return { where: "html", text: written };
  if (written.startsWith("data-")) return { where: "css", text: `[${written}]` };
  return { where: "css", text: written.startsWith("--") ? `var(${written})` : written };
}

/** A file's name for the code: its own, in the letters a look may use, and not one it has already. */
export function fileNameFor(asset: Pick<Asset, "name" | "format">, taken: ReadonlySet<string>): string {
  const ending = asset.format === "jpeg" ? "jpg" : asset.format === "apng" ? "png" : asset.format;
  const base =
    asset.name
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "file";
  for (let n = 1; ; n++) {
    const name = `${base}${n === 1 ? "" : `-${n}`}.${ending}`;
    if (!taken.has(name.toLowerCase()) && LOOK_FILE_NAME.test(name)) return name;
    if (n > 100) return name;
  }
}

// ---------------------------------------------------------------- versions

/** "today 19:42", or "20 Dec 21:15". */
export function whenWords(at: number, now: number): string {
  const day = new Date(at);
  if (day.toDateString() === new Date(now).toDateString()) return `today ${timeOfDay(at)}`;
  const year = day.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" as const };
  return `${day.toLocaleDateString(dateLocale(), { day: "numeric", month: "short", ...year })} ${timeOfDay(at)}`;
}

const byWords = (by: LookAuthor): string =>
  by.who === "you" ? "You" : by.who === "assistant" ? `${by.name ?? "An assistant"}, and you said yes` : by.name ? `From a file by ${by.name}` : "From a file";

/** The line under a version in the list. */
export function versionLine(version: Pick<LookVersion, "number" | "by" | "from" | "at">, current: number, used: boolean, now: number): string {
  const who = version.from ?? byWords(version.by);
  const when = whenWords(version.at, now);
  if (version.number !== current) return `${who} · ${when}`;
  return `${used ? "On stream now" : "The newest"} · ${version.from === null && version.by.who === "you" ? "you, " : `${who} · `}${when}`;
}

// ---------------------------------------------------------------- S-O39

/** The banner over HTML that failed, and what is under it. */
export function faultWords(fault: LookFault, now: number): { title: string; text: string } {
  const since = `Since ${timeOfDay(fault.since)}.`;
  if (fault.kind === "slow")
    return {
      title: "Its HTML was slowing your stream, so the built-in one is showing",
      text: `${since} Your viewers still see the right thing. Its HTML stays off until you change it or try it again.`,
    };
  if (fault.kind === "stuck")
    return {
      title: fault.page ? "Its HTML made your whole overlay stand still, so it is switched off" : "Its HTML stopped answering, so the built-in one is showing",
      text: `${since} It stays off until you change it or try it again.${fault.page ? " If your overlay in OBS still doesn't move, refresh its browser source." : ""}`,
    };
  const why = fault.text.includes("showing. ") ? fault.text.slice(fault.text.indexOf("showing. ") + 9) : "";
  const next = fault.nextAt === null ? "It comes back when you change it." : `ShowSteward tries again by itself: next in ${inWords(fault.nextAt - now)}.`;
  return { title: "Its HTML couldn't be drawn, so the built-in one is showing", text: [since, why, next].filter(Boolean).join(" ") };
}
const inWords = (ms: number): string => {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  const minutes = Math.round(seconds / 60);
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
};

/** S-O39's bars: each count beside the best of them, and the slow ones marked. */
export function frameBars(fault: Pick<Extract<LookFault, { kind: "slow" }>, "counts" | "fps" | "smooth">): { percent: number; slow: boolean }[] {
  const most = Math.max(1, fault.smooth, ...fault.counts);
  const between = (fault.fps + fault.smooth) / 2;
  return fault.counts.map((c) => ({ percent: Math.round((c / most) * 100), slow: c < between }));
}

// ---------------------------------------------------------------- trying the theme's style

/** Two colours to try beside the theme's own. */
export const tryColours = (theme: string): string[] => ["#6fd8ee", "#ffd23f", "#ff5fa8"].filter((c) => c !== theme.toLowerCase()).slice(0, 2);
export const trialOrNone = (trial: LookTrial): LookTrial | undefined => (Object.values(trial).some((v) => v !== undefined) ? trial : undefined);
