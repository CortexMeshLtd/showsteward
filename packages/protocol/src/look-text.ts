/**
 * A widget's own look (decision 72) as the words of a file (decision 73; S-O61): the one writer and the one strict reader,
 * used by a theme page, a theme file and a look's own file, and by the exported page itself.
 *
 *   // ============ A WIDGET LOOK. YOU CAN CHANGE THIS TOO ============
 *   name: Tape measure
 *   for: goal bar               // goal bar, counter, latest follower… (LOOK_KIND_WORDS)
 *   own way: 1.2 0.9            // only for alerts: it comes in and goes out by its own CSS, in and out in seconds
 *
 *   [html]
 *   <div class="job">…
 *
 *   [css]
 *   .job { … }
 *
 * The HTML and CSS are kept as they were written but for `LOOK_ESCAPES`: "<" before "script" or "/script" is `\u003c`, so
 * nothing in a look can end the block it is in or start another. What is read back is the very same look, letter for letter.
 *
 * The text may be anybody's. It is only read here, never run: every line is read once, no pattern can be made slow, and
 * the HTML and CSS go to the one checker (look-check), whose answers come back with the file's own line numbers.
 *
 * The page's script is made from this file without the rest of the protocol, so nothing here may need zod.
 */
import { checkLookSource } from "./look-check/check.js";
export { LOOK_LOADING, lookAttributeFault } from "./look-check/attributes.js";
export { readCss } from "./look-check/css-tokens.js";
export { addDrawn, drawingTrouble, newDrawing, type DrawnElement } from "./look-check/repeats.js";
import { LOOK_OWN_WAY, type LookOwnWay } from "./alert-look-rules.js";
import { escapedWords, linesOf, LOOK_BLOCK, quoted, unescaped } from "./theme-page.js";
import { LOOK_FILE_NAME, LOOK_LIMITS, LOOK_TYPES, type LookType } from "./widget-look-rules.js";

/** What a look is for, as the file and the screens say it. `one`: "goal bar". `many`: "a look for goal bars". */
export const LOOK_KIND_WORDS: Readonly<Record<LookType, { readonly one: string; readonly many: string }>> = {
  goal: { one: "goal bar", many: "goal bars" },
  counter: { one: "counter", many: "counters" },
  "latest-follower": { one: "latest follower", many: "the latest follower" },
  "latest-donation": { one: "latest donation", many: "the latest donation" },
  chat: { one: "chat", many: "chat" },
  poll: { one: "poll", many: "polls" },
  prediction: { one: "prediction", many: "predictions" },
  "hype-train": { one: "hype train bar", many: "the hype train bar" },
  "chat-highlight": { one: "chat highlight", many: "the chat highlight" },
  "giveaway-card": { one: "giveaway card", many: "the giveaway card" },
  "heist-card": { one: "heist card", many: "the heist card" },
  "event-list": { one: "event list", many: "event lists" },
  leaderboard: { one: "leaderboard", many: "leaderboards" },
  "stream-tops": { one: "top of the stream", many: "the top of the stream" },
  "now-playing": { one: "now playing", many: "now playing" },
  "next-stream": { one: "next stream", many: "the next stream" },
  countdown: { one: "countdown", many: "countdowns" },
  "text-label": { one: "text", many: "text" },
  "end-credits": { one: "end credits", many: "end credits" },
  alert: { one: "alert", many: "alerts" },
  image: { one: "image", many: "images" },
  wheel: { one: "wheel", many: "the wheel" },
  "emote-wall": { one: "emote wall", many: "the emote wall" },
  sounds: { one: "sound video", many: "the videos of sounds" },
  "sound-alert": { one: "sound alert", many: "the sound alert" },
  "name-tag": { one: "name tag", many: "name tags" },
  replay: { one: "instant replay", many: "instant replays" },
};
const KIND_LIST = LOOK_TYPES.map((type) => LOOK_KIND_WORDS[type].one);

export const LOOK_TEXT_LIMITS = {
  /** One look's words, in characters: the checker's limit on the HTML and CSS, with every one of them escaped. */
  length: 512 * 1024,
  /** Looks in one file. A theme has at most one for each kind of widget; more are only there by hand. */
  looks: 40,
  /** Mistakes after which one look is read no further. */
  mistakes: 200,
  /** Mistakes told of at once, for each look. */
  problems: 30,
} as const;

/** What can't be in the file as it is: see `written`. Read back from `\u003c`; any other `\u…` is the author's own. */
const LOOK_ESCAPES = "<\\[\r\ufffd";
const FIRST_LINE = "// ============ A WIDGET LOOK. YOU CAN CHANGE THIS TOO ============";
/** The column the note on the "for" line starts in, as S-O61 has it. */
const NOTE_AT = 30;

const code = (letter: string): string => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`;
const isEscape = (hex: string): boolean => LOOK_ESCAPES.includes(String.fromCharCode(Number.parseInt(hex, 16)));

const sourceOut = (text: string): string =>
  text
    // First, so what is written below isn't written again: a backslash that would be read as an escape.
    .replace(/\\(?=u([0-9a-f]{4}))/gi, (slash, hex: string) => (isEscape(hex) ? code(slash) : slash))
    .replace(/<(?=\/?script)/gi, code)
    .replace(/[\r\ufffd]/g, code)
    // A line that would be read as one of the two headings.
    .replace(/^([ \t]*)\[(?=(?:html|css)\][ \t]*$)/gm, (_, space: string) => `${space}${code("[")}`);

const sourceIn = (text: string): string =>
  text.replace(/\\u([0-9a-f]{4})/gi, (whole, hex: string) => (isEscape(hex) ? String.fromCharCode(Number.parseInt(hex, 16)) : whole));

/** Words typed into a look's block by hand, so that nothing in them can end it or start another. */
export const keptInBlock = (text: string): string => text.replace(/<(?=\/?script)/gi, code);

export interface LookText {
  readonly name: string;
  readonly type: LookType;
  readonly html: string;
  readonly css: string;
  readonly ownWay?: LookOwnWay | undefined;
}

/** The look as its lines, ending with a line break. */
export function writeLookText({ name, type, html, css, ownWay }: LookText): string {
  const kind = `for: ${LOOK_KIND_WORDS[type].one}`.padEnd(NOTE_AT);
  const way =
    ownWay && type === "alert" ? [`own way: ${ownWay.inMs / 1000} ${ownWay.outMs / 1000}`.padEnd(NOTE_AT) + "// seconds in and out, by its own CSS"] : [];
  const top = [FIRST_LINE, `name: ${escapedWords(name)}`, `${kind}// ${KIND_LIST.join(", ")}`, ...way];
  return [...top, "", "[html]", sourceOut(html), "", "[css]", sourceOut(css), ""].join("\n");
}

export interface LookLineProblem {
  /** The line in the file, counted from 1. */
  readonly line: number;
  /** Where in the look, counted as the editor's two tabs do: S-O38's "HTML, line 12". Null above them. */
  readonly within: { readonly part: "html" | "css"; readonly line: number } | null;
  /** An error keeps the look out; a warning is advice. */
  readonly severity: "error" | "warning";
  /** "Scripts can't be used" */
  readonly short: string;
  /** Whole sentences. */
  readonly text: string;
  /** The line itself, as it is in the file. */
  readonly source: string;
}

/** One look as it was read and checked. */
export interface LookReading {
  readonly name: string;
  /** Its "for" line as it says it: "goal bar". */
  readonly widget: string;
  /** Null when that isn't a kind of widget that can have a look here. */
  readonly type: LookType | null;
  readonly html: string;
  readonly css: string;
  readonly ownWay?: LookOwnWay;
  /** The numbers, in the file, of the first line of each. */
  readonly htmlLine: number;
  readonly cssLine: number;
  /** Nothing in it is an error. */
  readonly ok: boolean;
  /** In the order of the lines, errors first when there are too many; at most LOOK_TEXT_LIMITS.problems of them. */
  readonly problems: readonly LookLineProblem[];
  /** Every error, those not in `problems` too. */
  readonly errors: number;
}

/** A look's words in a file, the number of their first line there, and the names of the files that came with it. */
export interface LookWords {
  readonly text: string;
  readonly line: number;
  readonly files: readonly string[];
}

const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}${/[.?!]$/.test(words) ? "" : "."}`;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** "1.2 0.9", in seconds; null for anything else. */
function readWay(words: string): LookOwnWay | null {
  const parts = words.split(/[ \t]+/);
  const [inMs, outMs] = parts.map((t) => (/^[0-9](?:\.[0-9]{1,3})?$/.test(t) ? Math.round(Number(t) * 1000) : 0));
  const fits = (ms: number | undefined): ms is number => ms !== undefined && ms >= LOOK_OWN_WAY.minMs && ms <= LOOK_OWN_WAY.maxMs;
  return parts.length === 2 && fits(inMs) && fits(outMs) ? { inMs, outMs } : null;
}

/** Reads and checks one look. `taken`: the kinds this file already has a look for. */
function readLook({ text, line: firstLine, files }: LookWords, taken: ReadonlySet<LookType>): LookReading {
  const lines = text.length > LOOK_TEXT_LIMITS.length ? [] : linesOf(text);
  const problems: LookLineProblem[] = [];
  let section: "top" | "html" | "css" = "top";
  const source = { html: [] as string[], css: [] as string[] };
  const starts = { html: 0, css: 0 };
  const add = (line: number, part: "html" | "css" | null, { severity, short, text: words }: Pick<LookLineProblem, "severity" | "short" | "text">): void =>
    void problems.push({
      line,
      within: part && { part, line: line - starts[part] + 1 },
      severity,
      short,
      text: words,
      source: (lines[line - firstLine] ?? "").trim().slice(0, 200),
    });
  /** There are more mistakes than anyone needs to be told of, and the text may be half a million lines of them. */
  const enough = (): boolean => problems.length >= LOOK_TEXT_LIMITS.mistakes;
  const wrong = (at: number, words: string): void =>
    add(firstLine + at, section === "top" ? null : section, { severity: "error", short: "Needs putting right", text: sentence(words) });

  const said = new Map<"name" | "for" | "own way", string>();
  let type: LookType | null = null;
  let ownWay: LookOwnWay | null = null;
  let wayLine = 0;
  let forLine = 0;
  if (lines.length === 0) wrong(0, "this is longer than it can be");
  const readLine = (raw: string, at: number): void => {
    const line = raw.trim();
    const heading = line === "[html]" ? "html" : line === "[css]" ? "css" : null;
    if (heading) {
      if (section === heading || (heading === "html" && section === "css")) {
        // The line still counts, so the ones after it keep their numbers.
        source[section].push("");
        const early = starts[heading] === 0;
        if (early) starts.html = firstLine + at + 1;
        return wrong(at, early ? "the [html] line goes before [css]" : `${line} is here twice`);
      }
      section = heading;
      starts[heading] = firstLine + at + 1;
      return;
    }
    if (raw.includes("\ufffd")) wrong(at, "this line has a letter that can't be read. Save the file as UTF-8");
    else if (/[^\P{Cc}\t]/u.test(raw)) wrong(at, "this line has a hidden character in it. Type the line again");
    if (section !== "top") return void source[section].push(raw);
    if (line === "" || line.startsWith("//")) return;
    const colon = line.indexOf(":");
    const key = (colon < 0 ? line : line.slice(0, colon)).trim();
    if (colon < 0 || (key !== "name" && key !== "for" && key !== "own way")) return wrong(at, `"${key.slice(0, 40)}" isn't something these lines can say`);
    if (said.has(key)) return wrong(at, `${key} is here twice`);
    const value = line.slice(colon + 1);
    if (key === "name") {
      // A name may have "//" in it, so it takes no note.
      const name = unescaped(value.trim()).trim();
      said.set(key, name);
      if (name === "" || name.length > LOOK_LIMITS.name) wrong(at, `name must be 1 to ${LOOK_LIMITS.name} characters. It says ${quoted(name)}`);
      else if (HIDDEN.test(name)) wrong(at, "the name has a hidden character in it. Type it again");
      return;
    }
    const note = value.indexOf("//");
    const widget = (note < 0 ? value : value.slice(0, note)).trim();
    said.set(key, widget);
    if (key === "own way") {
      wayLine = at;
      ownWay = readWay(widget);
      if (!ownWay)
        wrong(
          at,
          `own way must be two times in seconds, from ${LOOK_OWN_WAY.minMs / 1000} to ${LOOK_OWN_WAY.maxMs / 1000}, such as 1.2 0.9. It says ${quoted(widget)}`,
        );
      return;
    }
    forLine = at;
    type = LOOK_TYPES.find((t) => LOOK_KIND_WORDS[t].one === widget) ?? null;
    if (type === null) wrong(at, `for must be ${KIND_LIST.slice(0, -1).join(", ")} or ${KIND_LIST.at(-1)}. It says ${quoted(widget)}`);
    else if (taken.has(type)) wrong(at, `this theme already has HTML for ${LOOK_KIND_WORDS[type].many}`);
  };
  for (let at = 0; at < lines.length && !enough(); at++) readLine(lines[at]!, at);
  const whole = !enough();
  section = "top";
  const end = Math.max(0, lines.length - 1);
  if (lines.length > 0 && whole) {
    for (const key of ["name", "for"] as const) if (!said.has(key)) wrong(end, `the ${key} line is missing`);
    for (const key of ["html", "css"] as const) if (starts[key] === 0) wrong(end, `the [${key}] line is missing`);
  }
  // The one empty line there is between the HTML and "[css]", and before the end.
  for (const part of [source.html, source.css]) if (part.at(-1) === "") part.pop();
  const html = sourceIn(source.html.join("\n"));
  const css = sourceIn(source.css.join("\n"));

  const kind = type ?? null;
  const way = (ownWay as LookOwnWay | null) ?? undefined;
  if (said.has("own way") && kind !== null && kind !== "alert") wrong(wayLine, "only HTML for an alert has an own way line");
  if (kind !== null && starts.html > 0 && starts.css > 0 && whole) {
    const inFile = checkLookSource(kind, { html, css, files, ownWay: way, arriving: true });
    for (const p of inFile.problems) add(starts[p.where] + p.line - 1, p.where, p);
    if (files.length > LOOK_LIMITS.files) wrong(forLine, `it can use up to ${LOOK_LIMITS.files} pictures and fonts, and this has ${files.length}`);
  }
  const errors = problems.filter((p) => p.severity === "error").length;
  return {
    name: said.get("name") ?? "",
    widget: said.get("for") ?? "",
    type: kind,
    html,
    css,
    ...(way ? { ownWay: way } : {}),
    htmlLine: starts.html || firstLine,
    cssLine: starts.css || firstLine,
    ok: errors === 0,
    problems: problems
      .sort((a, b) => Number(a.severity === "warning") - Number(b.severity === "warning") || a.line - b.line)
      .slice(0, LOOK_TEXT_LIMITS.problems)
      .sort((a, b) => a.line - b.line),
    errors,
  };
}

/** Reads and checks the looks of one file, one at a time and each by itself. A second for the same kind of widget is a mistake in that one. */
export function lookTextReader(): (words: LookWords) => LookReading {
  const taken = new Set<LookType>();
  return (words) => {
    const read = readLook(words, taken);
    if (read.type !== null) taken.add(read.type);
    return read;
  };
}
/** All of them at once, where nothing else is waiting. */
export const readLookTexts = (looks: readonly LookWords[]): LookReading[] => looks.map(lookTextReader());

/** `Line 129 (Tape measure): there is no value called {lfet}. Did you mean {left}?` (S-O61). */
export function lookProblemWords(name: string, { line, text }: Pick<LookLineProblem, "line" | "text">): string {
  const words = /^[A-Z][a-z]* /.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
  return `Line ${line} (${name || "HTML with no name"}): ${words}`;
}

/** A short name is only one when it stands by itself: "sam" isn't in "same". */
function saysWord(line: string, word: string): boolean {
  if (word.length > 4) return line.includes(word);
  for (let at = line.indexOf(word); at >= 0; at = line.indexOf(word, at + 1))
    if (!/[\p{L}\p{N}_]/u.test(line[at - 1] ?? " ") && !/[\p{L}\p{N}_]/u.test(line[at + word.length] ?? " ")) return true;
  return false;
}

/** Lines with somebody's words in them, whatever the case: for "Your channel name is in Tape measure" (S-O51). */
export function linesNaming(text: string, words: readonly string[]): { readonly line: number; readonly word: string }[] {
  const wanted = [...new Set(words.map((w) => w.trim()).filter((w) => w.length > 1))].map((word) => ({ word, low: word.toLowerCase() }));
  if (wanted.length === 0) return [];
  return linesOf(text).flatMap((line, i) => {
    const low = line.toLowerCase();
    const found = wanted.find((w) => saysWord(low, w.low));
    return found ? [{ line: i + 1, word: found.word }] : [];
  });
}

/** The look names this file somewhere, so it goes with it. */
export const lookNames = ({ html, css }: Pick<LookText, "html" | "css">, file: string): boolean => html.includes(file) || css.includes(file);

/** A mistake that is about one of the look's files, on the first line that names it. */
export function lookFileProblem({ html, css, htmlLine, cssLine }: LookReading, name: string, short: string, words: string): LookLineProblem {
  const problem = { severity: "error", short, text: words.slice(0, 400) } as const;
  for (const [part, text, first] of [
    ["html", html, htmlLine],
    ["css", css, cssLine],
  ] as const) {
    const lines = text.split("\n");
    const at = lines.findIndex((l) => l.includes(name));
    if (at >= 0) return { ...problem, line: first + at, within: { part, line: at + 1 }, source: lines[at]!.trim().slice(0, 200) };
  }
  return { ...problem, line: htmlLine, within: null, source: "" };
}

// ---------------------------------------------------------------- in a theme page

/**
 * A look's own pictures and fonts in a theme page: a block each, as base64, beside the theme's own at the end of the file:
 * `<script type="text/plain" id="showsteward-look-1-lava.png">`. The number is the look's block's, the rest the file's name
 * as the look's HTML and CSS have it.
 */
export const lookBlockId = (number: number): string => `${LOOK_BLOCK.id}${number}`;
export const lookFileBlockId = (number: number, file: string): string => `${lookBlockId(number)}-${file}`;

/** The look's number and the file's name from a block's id; null for any other block. `file` null: the look itself. */
export function lookBlockOf(id: string): { readonly number: number; readonly file: string | null } | null {
  const [, number, file] = /^showsteward-look-([0-9]{1,3})(?:-(.{1,80}))?$/.exec(id) ?? [];
  if (number === undefined || (file !== undefined && !LOOK_FILE_NAME.test(file))) return null;
  return { number: Number(number), file: file ?? null };
}
