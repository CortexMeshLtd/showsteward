/**
 * A theme shared as a web page (decision 73; S-O42 to S-O50): the lines a theme is written in, and
 * the one strict reader of them. Both ShowSteward's Import and the exported page itself use this
 * file, so a mistake gets the same words in both.
 *
 *   // ==================== CHANGE THESE ====================
 *   name: Midnight Arcade
 *   [alerts]
 *   corners: 8                  // 0 to 80
 *
 * The page's script is made from this file without the rest of the protocol, so it imports types
 * only. What each line may hold comes in as data, `ThemePageRules`, which theme-page-rules.ts reads
 * from the theme settings' own schema.
 *
 * The text may be anybody's: every line is read once, and no pattern here can be made slow.
 */
import type { OverlayThemeId, OwnThemePart, OwnThemePartStyle } from "./overlay-player.js";

export const THEME_PAGE_EXTENSION = ".showsteward.html";
/** The page's own version. A page with a higher one was made by a newer ShowSteward. */
export const THEME_PAGE_VERSION = 1;

const MB = 1024 * 1024;
export const THEME_PAGE_LIMITS = {
  /** The picture and the font in a page, each. Bigger ones make a page slow to open and to send. */
  pictureBytes: 10 * MB,
  fontBytes: 10 * MB,
  /** The whole file: a picture and a font at their largest, written as text, with room for the page itself. */
  fileBytes: 32 * MB,
  /** The theme's lines, in characters. */
  valuesLength: 256 * 1024,
  /** Mistakes told of at once; the rest are only counted. */
  problems: 50,
} as const;

/**
 * The marked blocks of a page. A widget look (decision 72) is a block of its own, LOOK_BLOCK, numbered
 * "showsteward-look-1" and up, straight after the page's Content-Security-Policy line (S-O61):
 *
 *   name: Tape measure
 *   for: goal bar
 *   [html]
 *   <div class="job">…
 *   [css]
 *   .job { … }
 *
 * It is kept as it was written, but for "<script" and "</script", whose "<" is `\u003c`: so nothing in
 * it can end its block or start another. look-text.ts writes and reads it, for a theme file too, which keeps
 * the same text in LOOK_FOLDER. A look's own pictures and fonts are blocks beside the theme's (lookFileBlockId).
 *
 * A file with any other "text/showsteward-…" block is refused as made by a newer ShowSteward.
 */
export const THEME_BLOCK = { type: "text/showsteward-theme", id: "showsteward-theme" } as const;
export const PICTURE_BLOCK = { type: "text/plain", id: "showsteward-picture" } as const;
export const FONT_BLOCK = { type: "text/plain", id: "showsteward-font" } as const;
export const LOOK_BLOCK = { type: "text/showsteward-look", id: "showsteward-look-" } as const;
export const LOOK_FOLDER = "looks/";

// ---------------------------------------------------------------- what each line may hold

export type ThemeLineRule =
  | { readonly kind: "colour" }
  | { readonly kind: "choice"; readonly options: readonly string[] }
  | { readonly kind: "whole"; readonly min: number; readonly max: number }
  | { readonly kind: "words"; readonly min: number; readonly max: number };

export interface ThemeLine<Field extends string = string> {
  /** As it is written in the file: "border colour". */
  readonly line: string;
  /** The setting it is: "borderColour". */
  readonly field: Field;
  readonly rule: ThemeLineRule;
  /** Never missed when it isn't there. */
  readonly optional?: true;
  /** Written only when there is something to say. */
  readonly onlyWhenSet?: true;
}

export type ThemePageField = "version" | "name" | "madeFrom" | "look" | "alertSet" | "picture" | "font" | "fontFamily";

/** A setting only one theme has (theme-knobs.ts). `start`: what it is when its line isn't there. */
export interface ThemeExtraLine extends ThemeLine {
  readonly start: string | number;
  /** What it is, in words: its line has only its short name. */
  readonly note: string;
}
/** The heading over them. A theme that has none has no such part. */
export const EXTRAS_HEADING = "extras";

export interface ThemePageRules {
  readonly top: readonly ThemeLine<ThemePageField>[];
  readonly part: readonly ThemeLine<keyof OwnThemePartStyle>[];
  readonly parts: readonly { readonly heading: string; readonly id: OwnThemePart }[];
  readonly extras: Readonly<Record<OverlayThemeId, readonly ThemeExtraLine[]>>;
  /** What the page draws in place of a value that needs putting right. */
  readonly plain: Readonly<Record<OwnThemePart, OwnThemePartStyle>>;
}

/** A theme as its lines say it. `picture` and `font` are the files' names; "" for none. */
export interface ThemePageValues {
  readonly version: number;
  readonly name: string;
  readonly madeFrom: string;
  readonly look: OverlayThemeId;
  readonly alertSet: OverlayThemeId;
  readonly picture: string;
  readonly font: string;
  /** The font's own name, when it isn't the file's name without its ending; "" otherwise. */
  readonly fontFamily: string;
  readonly parts: Readonly<Record<OwnThemePart, OwnThemePartStyle>>;
  /** The settings only its look has, by their short names; one that isn't here is as the look has it. */
  readonly knobs: Readonly<Record<string, string | number>>;
}

/** "BlockyCraft.ttf" is the font "BlockyCraft". */
export const fontNameOf = (file: string): string => file.replace(/\.[a-z0-9]{1,5}$/i, "").trim() || file;

// ---------------------------------------------------------------- refusals, in S-O46's words

export type ThemePageRefusalKind = "not-theme" | "cut-short" | "two-themes" | "picture" | "font" | "newer" | "too-big";

export const NOTHING_ADDED = "Nothing was added.";

export const THEME_PAGE_REFUSALS: Readonly<Record<ThemePageRefusalKind, { readonly title: string; readonly text: string }>> = {
  "not-theme": {
    title: "There is no ShowSteward theme in this web page",
    text: "If somebody sent it to you as a theme, ask them to export it again.",
  },
  "cut-short": { title: "This file stops partway through", text: "The download probably ended early. Download it again, or ask for it again." },
  "two-themes": { title: "This page holds more than one theme", text: "A theme page holds one. Ask for each theme in a file of its own." },
  picture: { title: "The picture inside can't be used", text: "It is damaged, or it isn't a PNG, JPG or WebP picture. Ask for the theme again." },
  font: { title: "The font inside can't be used", text: "It is damaged, or it isn't a TTF, OTF or WOFF2 font. Ask for the theme again." },
  newer: { title: "This theme was made by a newer ShowSteward", text: "Update ShowSteward first, then import it again." },
  "too-big": {
    title: "This file is too big to be a theme page",
    text: `A theme page is at most ${THEME_PAGE_LIMITS.fileBytes / MB} MB. Ask for the theme file instead, which ends in .showsteward-theme.`,
  },
};

/** "Line 33 needs putting right" (S-O46). */
export const lineTitle = (line: number): string => `Line ${line} needs putting right`;

// ---------------------------------------------------------------- reading

export interface ThemePageProblem {
  /** The line in the file, counted from 1. */
  readonly line: number;
  /** "alerts corners must be a whole number from 0 to 80. It says "460"" */
  readonly words: string;
}

export interface ThemePageReading {
  /** The theme, with a plain value wherever one needs putting right. To be used only when there are no problems. */
  readonly values: ThemePageValues;
  /** In the order of the lines; at most THEME_PAGE_LIMITS.problems of them. */
  readonly problems: readonly ThemePageProblem[];
  readonly problemCount: number;
  /** Its version is higher than this one: nothing else in it is judged. */
  readonly newer: boolean;
}

/** As browsers and text editors count lines. */
export const linesOf = (text: string): string[] => text.split(/\r\n|\r|\n/);

export const quoted = (value: string): string => (value === "" ? "nothing" : `"${value.slice(0, 40)}"`);

/** `\u003c` is how a "<" is written, so a value can never end the block it is in. */
export const unescaped = (words: string): string => words.replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

const listed = (options: readonly string[]): string => `${options.slice(0, -1).join(", ")} or ${options.at(-1)}`;

function mustBe(rule: ThemeLineRule): string {
  switch (rule.kind) {
    case "colour":
      return "must be a colour such as #ff5fa8";
    case "choice":
      return `must be ${listed(rule.options)}`;
    case "whole":
      return rule.min === rule.max ? `must be ${rule.min}` : `must be a whole number from ${rule.min} to ${rule.max}`;
    case "words":
      return rule.min > 0 ? `must be ${rule.min} to ${rule.max} characters` : `must be at most ${rule.max} characters`;
  }
}

/** The value as its rule reads it; undefined when it isn't one. */
function valueOf(rule: ThemeLineRule, text: string): string | number | undefined {
  switch (rule.kind) {
    case "colour":
      return /^#[0-9a-f]{6}$/i.test(text) ? text : undefined;
    case "choice":
      return rule.options.includes(text) ? text : undefined;
    case "whole": {
      const number = /^-?[0-9]{1,4}$/.test(text) ? Number(text) : NaN;
      return number >= rule.min && number <= rule.max ? number : undefined;
    }
    case "words": {
      const words = unescaped(text);
      const length = rule.min > 0 ? words.trim().length : words.length;
      return length >= rule.min && words.length <= rule.max ? words : undefined;
    }
  }
}

/**
 * Reads the theme's lines. `firstLine` is the number, in the file, of the text's first line.
 * `has` says whether the page carries a picture and a font, which the lines must agree with.
 */
export function readThemeLines(text: string, rules: ThemePageRules, firstLine: number, has: { picture: boolean; font: boolean }): ThemePageReading {
  const top = new Map(rules.top.map((l) => [l.line, l]));
  const inPart = new Map(rules.part.map((l) => [l.line, l]));
  const headings = new Map(rules.parts.map((p) => [p.heading, p]));
  const found = new Map<ThemePageField, string | number>();
  const parts = Object.fromEntries(rules.parts.map((p) => [p.id, { ...rules.plain[p.id] }])) as unknown as Record<
    OwnThemePart,
    Record<string, string | number>
  >;
  /** Each line seen, "alerts corners", and where. */
  const seen = new Map<string, number>();
  const problems: ThemePageProblem[] = [];
  let problemCount = 0;
  let newer = false;
  /** The part being read: null above the first, "unknown" under a heading that isn't one. */
  let part: ThemePageRules["parts"][number] | null | "unknown" | "extras" = null;
  const knobs: Record<string, string | number> = {};

  const wrong = (at: number, words: string): void => {
    problemCount++;
    if (problems.length < THEME_PAGE_LIMITS.problems) problems.push({ line: firstLine + at, words });
  };

  const extraOf = (key: string): ThemeExtraLine | "another's" | undefined => {
    const look = found.get("look") as OverlayThemeId | undefined;
    const mine = look && rules.extras[look].find((l) => l.line === key);
    return mine ?? (Object.values(rules.extras).some((lines) => lines.some((l) => l.line === key)) ? "another's" : undefined);
  };

  const lines = linesOf(text);
  lines.forEach((raw, at) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("//")) return;
    if (line.startsWith("[")) {
      const close = line.indexOf("]");
      const after = line.slice(close + 1).trim();
      const heading = close < 0 ? line.slice(1) : line.slice(1, close).trim();
      part = (close > 0 && (after === "" || after.startsWith("//")) ? headings.get(heading) : undefined) ?? "unknown";
      if (part === "unknown" && heading === EXTRAS_HEADING) part = "extras";
      if (part === "extras") {
        if (seen.has("[extras]")) return wrong(at, `${EXTRAS_HEADING} is here twice`);
        seen.set("[extras]", at);
        return;
      }
      if (part === "unknown") return wrong(at, `"${heading.slice(0, 40)}" isn't a part of a theme`);
      if (seen.has(`[${part.id}]`)) return wrong(at, `${part.heading} is here twice`);
      seen.set(`[${part.id}]`, at);
      return;
    }
    if (part === "unknown") return;
    const colon = line.indexOf(":");
    const key = (colon < 0 ? line : line.slice(0, colon)).trim();
    const extra = part === "extras" && colon >= 0 ? extraOf(key) : undefined;
    // Another theme's: "shapes" was changed by hand, and what the old one had is no mistake.
    if (extra === "another's") return;
    const known: ThemeLine | undefined = colon < 0 ? undefined : part === "extras" ? extra : (part ? inPart : top).get(key);
    if (!known) return wrong(at, `"${key.slice(0, 40)}" isn't something a theme has`);
    const where = part === "extras" ? `${EXTRAS_HEADING} ${key}` : part ? `${part.heading} ${key}` : key;
    if (seen.has(where)) return wrong(at, `${where} is here twice`);
    seen.set(where, at);
    let value = line.slice(colon + 1);
    // A name may have "//" in it, so only the other lines take a note.
    const note = known.rule.kind === "words" ? -1 : value.indexOf("//");
    value = (note < 0 ? value : value.slice(0, note)).trim();
    if (value.includes("\ufffd")) return wrong(at, `${where} has a letter that can't be read. Save the file as UTF-8`);
    if (!part && known.field === "version" && /^[0-9]{1,9}$/.test(value) && Number(value) > THEME_PAGE_VERSION) newer = true;
    const good = valueOf(known.rule, value);
    if (good === undefined) return wrong(at, `${where} ${mustBe(known.rule)}. It says ${quoted(value)}`);
    if (part === "extras") knobs[known.field] = good;
    else if (part) parts[part.id][known.field] = good;
    else found.set(known.field as ThemePageField, good);
  });

  const end = Math.max(0, lines.length - 1);
  for (const known of rules.top) if (!known.optional && !seen.has(known.line)) wrong(end, `the ${known.line} line is missing`);
  for (const { heading, id } of rules.parts) {
    const at = seen.get(`[${id}]`);
    if (at === undefined) {
      wrong(end, `the [${heading}] part is missing`);
      continue;
    }
    const missing = rules.part.filter((l) => !seen.has(`${heading} ${l.line}`)).map((l) => l.line);
    if (missing.length > 0) wrong(at, `${heading} is missing: ${missing.join(", ")}`);
  }
  for (const [field, thing] of [
    ["picture", "picture"],
    ["font", "font"],
  ] as const) {
    const line = rules.top.find((l) => l.field === field)!.line;
    const at = seen.get(line);
    const named = found.get(field) ?? "";
    // A line that is already a mistake is told of once.
    if (at !== undefined && !found.has(field)) continue;
    if (named !== "" && !has[thing]) wrong(at!, `${line} says ${quoted(String(named))}, but there is no ${thing} in the file`);
    if (named === "" && has[thing]) wrong(at ?? end, `there is a ${thing} in the file, but the ${line} line is empty`);
  }
  problems.sort((a, b) => a.line - b.line);

  const word = (field: ThemePageField, otherwise: string): string => String(found.get(field) ?? otherwise);
  return {
    values: {
      version: Number(found.get("version") ?? THEME_PAGE_VERSION),
      name: word("name", "Untitled theme"),
      madeFrom: word("madeFrom", ""),
      look: word("look", "marquee") as OverlayThemeId,
      alertSet: word("alertSet", "clean") as OverlayThemeId,
      picture: word("picture", ""),
      font: word("font", ""),
      fontFamily: word("fontFamily", ""),
      parts: parts as unknown as Record<OwnThemePart, OwnThemePartStyle>,
      knobs,
    },
    problems,
    problemCount,
    newer,
  };
}

// ---------------------------------------------------------------- writing

/** The column a note starts in. */
const NOTE_AT = 28;
/** A longer note stands above its line, folded: the fonts are too many for one. */
const NOTE_WIDTH = 100;

function folded(words: string): string[] {
  const lines = [""];
  for (const word of words.split(" ")) {
    const line = lines.at(-1)!;
    if (line !== "" && line.length + word.length >= NOTE_WIDTH) lines.push(word);
    else lines[lines.length - 1] = line === "" ? word : `${line} ${word}`;
  }
  return lines;
}

/**
 * Words as they are written on a line: whatever would end the block, break the line, be trimmed off
 * or be read back as something else is written as `\u003c`.
 */
export function escapedWords(words: string): string {
  const code = (c: string): string => Array.from({ length: c.length }, (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`).join("");
  return words.replace(/[<\\\p{Cc}\p{Cs}\u2028\u2029\ufeff\ufffd]/gu, code).replace(/^\s|\s$/g, code);
}

function noteOf(rule: ThemeLineRule): string {
  if (rule.kind === "choice") return rule.options.join(", ");
  return rule.kind === "whole" ? `${rule.min} to ${rule.max}` : "";
}

/** The theme's lines, as S-O48 shows them: what each may be is noted at the top and in the first part. */
export function writeThemeLines(values: ThemePageValues, rules: ThemePageRules): string {
  const write = (known: ThemeLine, value: string | number, noted: boolean, note = noted ? noteOf(known.rule) : ""): string => {
    const line = `${known.line}: ${typeof value === "number" ? value : known.rule.kind === "words" ? escapedWords(value) : value}`.trimEnd();
    if (note.length > NOTE_WIDTH) return [...folded(`${known.line} can be ${note}`).map((words) => `// ${words}`), line].join("\n");
    return note === "" ? line : `${line.padEnd(NOTE_AT - 1)} // ${note}`;
  };
  const out = ["// ==================== CHANGE THESE ====================", ""];
  for (const known of rules.top) {
    const value = values[known.field];
    if (known.onlyWhenSet && value === "") continue;
    out.push(write(known, value, known.field !== "version"));
  }
  rules.parts.forEach(({ heading, id }, i) => {
    out.push("", `[${heading}]`);
    for (const known of rules.part) out.push(write(known, values.parts[id][known.field], i === 0));
  });
  const extras = rules.extras[values.look];
  if (extras.length > 0) out.push("", `[${EXTRAS_HEADING}]`);
  for (const known of extras) out.push(write(known, values.knobs[known.field] ?? known.start, true, known.note));
  out.push("", "// ==================== STOP CHANGING ===================");
  return out.join("\n");
}

// ---------------------------------------------------------------- file names

/** "Creeper Cosy" is "creeper-cosy"; "theme" when nothing in the name can be in a file's. */
export function themeSlug(name: string): string {
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-|-$/g, "");
  // Windows keeps these names for itself, whatever comes after the dot.
  if (/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(slug)) return `${slug}-theme`;
  return slug || "theme";
}

/** "midnight-arcade.showsteward.html" (S-O44). */
export const themePageFileName = (name: string): string => `${themeSlug(name)}${THEME_PAGE_EXTENSION}`;
