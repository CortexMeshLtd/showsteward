/**
 * The theme page, `.showsteward.html` (decision 73; S-O42 to S-O50): a web page anyone can open, with
 * one theme in it. What the page shows and does is packages/player/src/theme-page; this file puts a theme
 * into it and takes one out.
 *
 *   <script type="text/showsteward-theme" id="showsteward-theme">   the theme's lines, to change by hand
 *   <script type="text/showsteward-look" id="showsteward-look-1">    a widget look each, to change by hand too
 *   <script type="text/plain" id="showsteward-picture">             its own picture, as base64
 *   <script type="text/plain" id="showsteward-font">                its own font, as base64
 *   <script type="text/plain" id="showsteward-look-1-lava.png">     a look's own picture or font, as base64
 *   <script type="text/plain" id="showsteward-picks">               what the streamer picked for its alerts (decision 92)
 *   <script type="text/plain" id="showsteward-animations-1">        animations of their own that go with it, as base64
 *
 * Taking one out treats the file as text and nothing else: it is searched for those openings,
 * the lines go through the one strict reader the page itself uses (theme-page.ts in the protocol), and
 * the picture and font through the media library's own checks, and each look by itself through the one
 * checker (../look-files/read.ts). The rest is left behind unread. A file
 * is refused for its size before it is read, and every search here passes over the text once.
 */
import { open } from "node:fs/promises";
import path from "node:path";
import { setImmediate as breath } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  FONT_BLOCK,
  fontNameOf,
  lineTitle,
  linesOf,
  LOOK_BLOCK,
  LOOK_FILE_NAME,
  LOOK_LIMITS,
  LOOK_TEXT_LIMITS,
  lookBlockId,
  lookBlockOf,
  lookFileBlockId,
  NOTHING_ADDED,
  OWN_THEME_FONT_FORMATS,
  OWN_THEME_PICTURE_FORMATS,
  PICTURE_BLOCK,
  readThemeLines,
  THEME_BLOCK,
  THEME_FILE_ANIMATIONS,
  THEME_FILE_FORMAT,
  THEME_FILE_VERSION,
  THEME_PAGE_LIMITS,
  THEME_PAGE_REFUSALS,
  THEME_PAGE_VERSION,
  themeFileSettingsSchema,
  themePageRules,
  writeLookText,
  writeThemeLines,
  type ThemePageLine,
  type ThemePageReading,
  type ThemePageRefusalKind,
  type ThemeRefusal,
} from "@showsteward/protocol";
import { bufferSource, limitProblem, sniffMedia, type MediaFacts } from "../assets/index.js";
import { readLooks, type CarriedLook, type LookBlock } from "../look-files/index.js";
import { refuseFile, THEME_FILE_REFUSALS, type ThemeFileContent, type ThemeFileRead, type ThemeToWrite } from "./theme-file.js";

const opening = (block: { readonly type: string; readonly id: string }): string => `<script type="${block.type}" id="${block.id}">`;

// ---------------------------------------------------------------- finding the blocks

/** One block of the page: what is in it, and the number of the line it opens on. */
export interface PageBlock {
  readonly text: string;
  readonly line: number;
}

/** A widget look's block, with its own pictures and fonts, which are blocks beside the theme's. */
export interface LookPageBlock extends PageBlock {
  readonly files: readonly { readonly name: string; readonly text: string }[];
}

export interface PageBlocks {
  readonly theme: PageBlock;
  /** Widget looks (LOOK_BLOCK), in the order of the file. */
  readonly looks: readonly LookPageBlock[];
  readonly picture: PageBlock | null;
  readonly font: PageBlock | null;
  readonly picks: PageBlock | null;
  readonly animations: readonly PageBlock[];
}

/** Not shown by the page and not for changing by hand, so an older ShowSteward passes over them. */
const PICKS_BLOCK = { type: "text/plain", id: "showsteward-picks" } as const;
const animationsBlock = (n: number) => ({ type: "text/plain", id: `showsteward-animations-${n}` }) as const;

/** The start of a script's tag, as far as a mark of ShowSteward's own may be in it. */
const SCRIPTS = /<script([^<>]{0,440})/gi;
/** Any block of ShowSteward's own, whatever is written round it. `<` is never written inside one, so a theme's words can't look like one. */
const OWN = /text\/showsteward-([a-z0-9-]{1,40})/i;
const CLOSING = /<\/script/gi;
/** A look, or one of a look's files, whole: where each ends decides what is inside it. */
const LOOK = /text\/showsteward-look|id="showsteward-look-/i;
/** The mark is this near the start, and the tag is over this soon after it. */
const NEAR = 200;
/** Looks and their files at their most. More were not written by ShowSteward. */
const MOST_LOOK_BLOCKS = LOOK_TEXT_LIMITS.looks * (1 + LOOK_LIMITS.files);
/** Script tags at their most, far more than a page with every look and file has: 32 MB of nothing else held the Core up for a third of a second. */
const MOST_SCRIPTS = 10_000;

/** The number of the line at `end`; `from` is a place whose line is known. */
function lineAt(text: string, end: number, from = { at: 0, line: 1 }): number {
  let { line } = from;
  for (let i = from.at; i < end; i++) {
    const c = text.charCodeAt(i);
    if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) line++;
  }
  return line;
}

/** Finds the page's blocks in its text, or says which of S-O46's reasons it is refused for. */
export function findPageBlocks(text: string): PageBlocks | Exclude<ThemePageRefusalKind, "too-big"> {
  const kinds = new Map<string, number>();
  const lookAt: number[] = [];
  const lookTags: { readonly index: number; readonly tag: string }[] = [];
  let scripts = 0;
  // Once over the text: a tag is taken as far as it may go, and looked into by itself.
  for (const { index, 0: start, 1: inside = "" } of text.matchAll(SCRIPTS)) {
    if (++scripts > MOST_SCRIPTS) return "not-theme";
    const own = OWN.exec(inside);
    if (own && own.index <= NEAR) {
      const kind = own[1]!.toLowerCase();
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      if (kind === "look") lookAt.push(index);
    }
    const look = LOOK.exec(inside);
    if (look && look.index <= NEAR && text[index + start.length] === ">" && lookTags.length <= MOST_LOOK_BLOCKS) lookTags.push({ index, tag: `${start}>` });
  }
  const themes = kinds.get("theme") ?? 0;
  // A block this version doesn't know: whatever a later one adds.
  if ([...kinds.keys()].some((kind) => kind !== "theme" && kind !== "look")) return "newer";
  if (themes > 1) return "two-themes";
  const from = themes === 1 ? text.indexOf(opening(THEME_BLOCK)) : -1;
  if (from < 0) {
    // Cut off above the theme: the note at the top of the page says what the file was.
    const wasTheme = text.trim() === "" || text.slice(0, 2000).includes("THIS FILE IS A SHOWSTEWARD THEME");
    return wasTheme && !/<\/html>/i.test(text) ? "cut-short" : "not-theme";
  }

  const take = (at: number, tag: string): (PageBlock & { end: number }) | null => {
    CLOSING.lastIndex = at + tag.length;
    const close = CLOSING.exec(text);
    return close ? { text: text.slice(at + tag.length, close.index), line: lineAt(text, at), end: close.index } : null;
  };
  const theme = take(from, opening(THEME_BLOCK));
  if (!theme || !/<\/html>/i.test(text.slice(theme.end))) return "cut-short";
  const looks: (PageBlock & { number: number | null; files: { name: string; text: string }[] })[] = [];
  const lookFiles: { number: number; name: string; text: string }[] = [];
  /** From each block's opening to its end, in order. */
  const found: { at: number; end: number }[] = [];
  let past = { at: 0, line: 1 };
  for (const { index, tag } of lookTags) {
    // One inside the last block isn't a block of its own.
    if (index < past.at) continue;
    if (found.length >= MOST_LOOK_BLOCKS) return "newer";
    CLOSING.lastIndex = index + tag.length;
    const close = CLOSING.exec(text)?.index;
    if (close === undefined) return "cut-short";
    found.push({ at: index, end: close });
    const line = lineAt(text, index, past);
    past = { at: close, line: lineAt(text, close, { at: index, line }) };
    const inside = text.slice(index + tag.length, close);
    const place = lookBlockOf(/id="([^"]{1,120})"/.exec(tag)?.[1] ?? "");
    if (/text\/showsteward-look/i.test(tag)) looks.push({ text: inside, line, number: place?.file === null ? place.number : null, files: [] });
    else if (place?.file) lookFiles.push({ number: place.number, name: place.file, text: inside });
  }
  // More than any theme has, or one whose opening isn't whole: not in a block, though it says it is one.
  let whole = 0;
  const loose = lookAt.some((at) => {
    while (whole < found.length && found[whole]!.end < at) whole++;
    return !(whole < found.length && found[whole]!.at <= at);
  });
  if (loose || looks.length > LOOK_TEXT_LIMITS.looks) return "newer";
  for (const { number, ...file } of lookFiles) looks.find((l) => l.number === number)?.files.push(file);
  const files: { picture: PageBlock | null; font: PageBlock | null } = { picture: null, font: null };
  for (const [name, block] of [
    ["picture", PICTURE_BLOCK],
    ["font", FONT_BLOCK],
  ] as const) {
    const tag = opening(block);
    const at = text.indexOf(tag, theme.end);
    if (at < 0) continue;
    // Two of them: which one the page shows can't be told.
    if (text.includes(tag, at + tag.length)) return name;
    files[name] = take(at, tag);
    if (!files[name]) return "cut-short";
  }
  /** One block after the theme's; undefined: it has no end. */
  const plain = (block: { readonly type: string; readonly id: string }): PageBlock | null | undefined => {
    const at = text.indexOf(opening(block), theme.end);
    return at < 0 ? null : (take(at, opening(block)) ?? undefined);
  };
  const picks = plain(PICKS_BLOCK);
  if (picks === undefined) return "cut-short";
  const animations: PageBlock[] = [];
  for (let n = 1; n <= THEME_FILE_ANIMATIONS; n++) {
    const part = plain(animationsBlock(n));
    if (part === undefined) return "cut-short";
    if (part === null) break;
    animations.push(part);
  }
  return { theme, looks, ...files, picks, animations };
}

// ---------------------------------------------------------------- refusing

const refuse = (kind: ThemePageRefusalKind): ThemeFileRead => {
  const { title, text } = THEME_PAGE_REFUSALS[kind];
  const refusal: ThemeRefusal = { kind, title, text: `${text} ${NOTHING_ADDED}`, line: null, around: [], others: [], mistakes: 0 };
  return { ok: false, reason: `${title}. ${refusal.text}`, refusal };
};

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** S-O46's look at the mistake: the part's heading, two lines before it, the line itself and the one after. */
function around(block: PageBlock, line: number): ThemePageLine[] {
  const lines = linesOf(block.text);
  const at = line - block.line;
  const heading = lines.findLastIndex((l, i) => i <= at && l.trimStart().startsWith("["));
  return lines
    .map((text, i) => ({ line: block.line + i, text: text.trim().slice(0, 200) }))
    .filter((l, i) => i === heading || (i >= at - 2 && i <= at + 1 && l.text !== ""));
}

function refuseLines(block: PageBlock, read: ThemePageReading): ThemeFileRead {
  const [first, ...rest] = read.problems;
  const text = `${capital(first!.words)}. ${NOTHING_ADDED}`;
  const refusal: ThemeRefusal = {
    kind: "line",
    title: lineTitle(first!.line),
    text,
    line: first!.line,
    around: around(block, first!.line),
    others: rest.map((p) => ({ line: p.line, text: `${capital(p.words)}.`.slice(0, 200) })),
    mistakes: read.problemCount,
  };
  return { ok: false, reason: `${refusal.title}. ${text}`, refusal };
}

// ---------------------------------------------------------------- reading

/** Base64 as a block holds it, with its line breaks. Null when it is anything else. */
function bytesOf(block: Pick<PageBlock, "text"> | null): Buffer | null {
  const text = block?.text ?? "";
  let letters = 0;
  let ends = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 32 || (c >= 9 && c <= 13 && c !== 11)) continue;
    letters++;
    if (c === 61) ends++;
    else if (ends > 0 || !((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 43 || c === 47)) return null;
  }
  // It passes over white space by itself.
  return letters % 4 === 0 ? Buffer.from(text, "base64") : null;
}

/** What a block's JSON says; undefined when it is none. */
function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function checkedFile(bytes: Buffer, kind: MediaFacts["kind"], formats: readonly string[]): Promise<(MediaFacts & { readonly format: string }) | null> {
  const sniffed = await sniffMedia(bufferSource(bytes));
  if (!sniffed.ok || sniffed.facts.kind !== kind || !formats.includes(sniffed.facts.format)) return null;
  return limitProblem(sniffed.facts, bytes.length) ? null : sniffed.facts;
}

/** The file's text as a browser would read it: UTF-8, unless it opens with the mark of UTF-16 (an old Notepad's "Unicode"). */
function textOf(bytes: Buffer): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}

/** Reads and checks a theme page's text. */
export async function readThemePageText(text: string): Promise<ThemeFileRead> {
  const blocks = findPageBlocks(text);
  if (typeof blocks === "string") return refuse(blocks);
  if (blocks.theme.text.length > THEME_PAGE_LIMITS.valuesLength) return refuse("not-theme");
  const has = { picture: (blocks.picture?.text.trim() ?? "") !== "", font: (blocks.font?.text.trim() ?? "") !== "" };
  const read = readThemeLines(blocks.theme.text, themePageRules(), blocks.theme.line, has);
  if (read.newer) return refuse("newer");
  if (read.problems.length > 0) return refuseLines(blocks.theme, read);

  const picture = has.picture ? bytesOf(blocks.picture) : null;
  const pictureFacts = picture && (await checkedFile(picture, "image", OWN_THEME_PICTURE_FORMATS));
  if (has.picture && !pictureFacts) return refuse("picture");
  const font = has.font ? bytesOf(blocks.font) : null;
  const fontFacts = font && (await checkedFile(font, "font", OWN_THEME_FONT_FORMATS));
  if (has.font && !fontFacts) return refuse("font");

  const { values } = read;
  const animations = blocks.animations.map(bytesOf);
  const picks = blocks.picks && jsonOf(blocks.picks.text);
  if (picks === undefined || animations.includes(null)) return refuseFile(THEME_FILE_REFUSALS.settings);
  // The settings' own schema has the last word, as it has for a theme file.
  const settings = themeFileSettingsSchema.safeParse({
    format: THEME_FILE_FORMAT,
    version: THEME_FILE_VERSION,
    name: values.name,
    madeFrom: values.madeFrom || null,
    look: values.look,
    alertSet: values.alertSet,
    parts: values.parts,
    ...(Object.keys(values.knobs).length > 0 ? { knobs: values.knobs } : {}),
    picture: pictureFacts ? { name: values.picture, format: pictureFacts.format } : null,
    font: fontFacts ? { name: values.font, family: values.fontFamily || fontNameOf(values.font), format: fontFacts.format } : null,
    ...(picks === null ? {} : { picks }),
  });
  if (!settings.success) return refuse("not-theme");
  const size = pictureFacts?.width && pictureFacts.height ? { width: pictureFacts.width, height: pictureFacts.height } : null;
  const files: LookBlock[] = [];
  for (const look of blocks.looks) {
    await breath();
    files.push({ ...look, files: look.files.map((f) => ({ name: f.name, data: bytesOf(f) })) });
  }
  const looks = await readLooks(files);
  return { ok: true, content: { settings: settings.data, picture, font, pictureSize: size, animations: animations as Buffer[] }, looks };
}

/** Reads and checks a theme page. Never throws for a bad file: the result says why it was refused. */
export async function readThemePage(file: string): Promise<ThemeFileRead> {
  let bytes: Buffer;
  try {
    const handle = await open(file, "r");
    try {
      const about = await handle.stat();
      const { size } = about;
      if (!about.isFile()) return refuseFile(THEME_FILE_REFUSALS.unreadable);
      if (size > THEME_PAGE_LIMITS.fileBytes) return refuse("too-big");
      // No more than was measured, should the file grow meanwhile.
      bytes = Buffer.alloc(size);
      let got = 0;
      while (got < size) {
        const { bytesRead } = await handle.read(bytes, got, size - got, got);
        if (bytesRead === 0) break;
        got += bytesRead;
      }
      bytes = bytes.subarray(0, got);
    } finally {
      await handle.close();
    }
  } catch {
    return refuseFile(THEME_FILE_REFUSALS.unreadable);
  }
  const read = await readThemePageText(textOf(bytes));
  // Neither a web page nor a theme: "in this web page" would be wrong of it.
  if (!read.ok && read.refusal.kind === "not-theme" && !/\.html?$/i.test(path.basename(file))) return refuseFile(THEME_FILE_REFUSALS.notTheme);
  return read;
}

// ---------------------------------------------------------------- writing

/** The page as packages/player/scripts/theme-page.mjs builds it, beside the player's compiled code; so in an installed copy too. */
export const defaultThemePageFile = (): string => fileURLToPath(new URL("theme-page-file/theme-page.html", import.meta.resolve("@showsteward/player")));

/** Where the built page has a theme's own blocks (packages/player/scripts/theme-page.mjs). */
const SLOTS = ["%%SHOWSTEWARD-THEME%%", "%%SHOWSTEWARD-LOOKS%%", "%%SHOWSTEWARD-PICTURE%%", "%%SHOWSTEWARD-FONT%%", "%%SHOWSTEWARD-LOOK-FILES%%"] as const;

/** Base64 in lines of a length any text editor opens easily. */
const wrapped = (bytes: Buffer): string => bytes.toString("base64").replace(/.{160}/g, "$&\n");

/** The theme's lines, for the page and for S-O48's look at them. */
export function themePageLines(content: Pick<ThemeFileContent, "settings">): string {
  const { settings: s } = content;
  return writeThemeLines(
    {
      version: THEME_PAGE_VERSION,
      name: s.name,
      madeFrom: s.madeFrom ?? "",
      look: s.look,
      alertSet: s.alertSet,
      picture: s.picture?.name ?? "",
      font: s.font?.name ?? "",
      fontFamily: s.font && s.font.family !== fontNameOf(s.font.name) ? s.font.family : "",
      parts: s.parts,
      knobs: s.knobs ?? {},
    },
    themePageRules(),
  );
}

/** Each look in a block of its own, on lines of its own (S-O61); nothing at all for a theme without any. */
const lookBlocks = (looks: readonly CarriedLook[]): string =>
  looks.map((look, i) => `\n<script type="${LOOK_BLOCK.type}" id="${lookBlockId(i + 1)}">\n${writeLookText(look)}</script>`).join("");
const lookFileBlocks = (looks: readonly CarriedLook[]): string =>
  looks
    .flatMap((look, i) => look.files.map((f) => `\n${opening({ type: "text/plain", id: lookFileBlockId(i + 1, f.name) })}${wrapped(f.data)}</script>`))
    .join("");

/** Its picks and animations, after everything the page shows; nothing at all for a theme with neither. */
const animationBlocks = ({ settings, animations = [] }: Pick<ThemeFileContent, "settings" | "animations">): string =>
  (settings.picks ? `\n${opening(PICKS_BLOCK)}${JSON.stringify(settings.picks)}</script>` : "") +
  animations.map((data, i) => `\n${opening(animationsBlock(i + 1))}${wrapped(data)}</script>`).join("");

/** The room looks take in a page. */
export const lookPageBytes = (look: CarriedLook): number => Buffer.byteLength(lookBlocks([look])) + Buffer.byteLength(lookFileBlocks([look]));

/** The whole page: the built one, with this theme's lines, looks, picture and font in their places. */
export function themePageHtml(template: string, content: ThemeToWrite): string {
  const { looks = [], picture, font } = content;
  if (looks.some((l) => l.files.some((f) => !LOOK_FILE_NAME.test(f.name)))) throw new Error("a look's file has a name that can't be in a page");
  const fill = [
    themePageLines(content),
    lookBlocks(looks),
    picture ? wrapped(picture) : "",
    font ? wrapped(font) : "",
    lookFileBlocks(looks) + animationBlocks(content),
  ];
  // The places are found before anything is put in, so nothing in a theme can be taken for one.
  const at = SLOTS.map((slot) => template.indexOf(slot));
  if (at.some((i, n) => i < 0 || (n > 0 && i < at[n - 1]!))) throw new Error("the built theme page has no place for a theme");
  let out = "";
  let from = 0;
  SLOTS.forEach((slot, n) => {
    out += template.slice(from, at[n]) + fill[n];
    from = at[n]! + slot.length;
  });
  return out + template.slice(from);
}

/** S-O48: the line that says where to start, then the first part's heading and its first six lines. */
export function linesToChange(html: string): ThemePageLine[] {
  const blocks = findPageBlocks(html);
  if (typeof blocks === "string") return [];
  const lines = linesOf(blocks.theme.text);
  const start = lines.findIndex((l) => l.startsWith("//"));
  const part = lines.findIndex((l) => l.startsWith("["));
  return [start, ...Array.from({ length: 7 }, (_, i) => part + i)].map((i) => ({ line: i + blocks.theme.line, text: (lines[i] ?? "").slice(0, 200) }));
}
