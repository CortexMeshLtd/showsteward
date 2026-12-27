/**
 * The `.showsteward-game` file (decision 78, S-O82 and S-O83; game-file.ts in the protocol says what is in one): writing it, and
 * reading it strictly. It comes from a stranger, so it is refused rather than put right:
 *
 * - The zip reader (../zip) takes no folders of the sender's and no hidden bytes, and caps every size before reading. Only
 *   the files game.json names are let in, and each has to be there.
 * - game.json has to be exactly what its schema says, and each widget's settings what its type has. A picture is recognised by
 *   its content with the media library's checks, and has the hash the list gives it.
 * - The theme is read by the theme file's own reader, and each piece of HTML by the one every other comes in through.
 *
 * Reading adds nothing. What it is made of here is game-files.ts.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import {
  ASSET_EXTENSIONS,
  ASSET_LIMITS,
  COMMAND_PACK_EXTENSION,
  GAME_FILE_EXTENSION,
  GAME_FILE_FORMAT,
  GAME_FILE_LIMITS,
  GAME_FILE_LIST,
  GAME_FILE_THEME,
  GAME_FILE_VERSION,
  gameFileListSchema,
  gameFileSettingsProblem,
  isBuiltInOverlayTheme,
  isWidgetType,
  LOOK_FILE_EXTENSION,
  LOOK_FILE_LIMITS,
  LOOK_FOLDER,
  oneLine,
  OWN_THEME_LIMITS,
  PACKAGE_EXTENSION,
  THEME_FILE_EXTENSION,
  type GameFileList,
  type GameFileRefusal,
} from "@showsteward/protocol";
import { bufferSource, limitProblem, sniffMedia } from "../assets/index.js";
import { isLookWords, lookEntries, lookPlaceIn, looksInZip, type ArrivedLook, type CarriedLook } from "../look-files/index.js";
import { PROFILE_EXTENSION } from "../settings/index.js";
import { openZipFile, ZipError, zipToBuffer, type ZipInput, type ZipReader } from "../zip/index.js";
import { readThemeFile, type ThemeFileContent } from "./theme-file.js";
import { sizeWords } from "./theme-save.js";

export interface GameFileContent {
  readonly list: GameFileList;
  /** The layouts' pictures, in the list's order. */
  readonly media: readonly Buffer[];
  /** `file`: where the theme was put, for whoever adds it. */
  readonly theme: { readonly file: string; readonly content: ThemeFileContent; readonly looks: readonly ArrivedLook[] } | null;
  /** In the order of the list's `widgetHtml`. */
  readonly widgetLooks: readonly ArrivedLook[];
}
export type GameFileRead = { readonly ok: true; readonly content: GameFileContent } | { readonly ok: false; readonly refusal: GameFileRefusal };

const NOTHING = "Nothing was added.";
const TEXT = {
  missing: "Part of it is missing, so nothing was added. Ask for the file again: chat apps sometimes cut big files short.",
  wrong: "Something in it isn't what ShowSteward puts in a game file, so nothing was added. Ask for the file again.",
  newer: `Update ShowSteward, then import it again. ${NOTHING}`,
  unreadable: `It may have moved, or another program may have it open. ${NOTHING}`,
  size: `A game's file can be up to ${sizeWords(GAME_FILE_LIMITS.fileBytes)}. ${NOTHING}`,
} as const;

const ending = (...extensions: readonly string[]): RegExp => new RegExp(`(?:${extensions.map((e) => e.replaceAll(".", "\\.")).join("|")})$`, "i");
/** ShowSteward's other files: what is only in that one, and where it goes in. */
const OTHERS: readonly { readonly entry: string; readonly ends: RegExp; readonly text: string }[] = [
  { entry: "theme.json", ends: ending(THEME_FILE_EXTENSION, ".html", ".htm"), text: "It is a theme. Import it from Overlay themes instead." },
  { entry: "manifest.json", ends: ending(PACKAGE_EXTENSION), text: "It is an animation. Import it from Animations instead." },
  { entry: "pack.json", ends: ending(COMMAND_PACK_EXTENSION), text: "It is a command pack. Import it from Commands instead." },
  { entry: "look.json", ends: ending(LOOK_FILE_EXTENSION), text: "It is a widget's HTML. Import it from the widget's HTML editor instead." },
  { entry: "profile.json", ends: ending(PROFILE_EXTENSION), text: "It is a settings file. Import it from Import and export instead." },
];
/** The words for a file called `name`. */
export const refusals = (name: string) => {
  const shown = name.slice(0, 260);
  const damaged = (text: string): GameFileRefusal => ({ kind: "damaged", title: `${shown} is damaged`, text: text.slice(0, 600) });
  return {
    missing: damaged(TEXT.missing),
    wrong: damaged(TEXT.wrong),
    /** Its theme can't be used: the reason is the theme reader's own. */
    theme: (reason: string) => damaged(`Its theme can't be used. ${reason}`),
    newer: { kind: "newer", title: `${shown} was made by a newer ShowSteward`, text: TEXT.newer },
    tooBig: { kind: "too-big", title: `${shown} is too big`, text: TEXT.size },
    unreadable: { kind: "unreadable", title: `${shown} couldn't be opened`, text: TEXT.unreadable },
    other: (text = `Games end in ${GAME_FILE_EXTENSION}.`) => ({ kind: "other-file", title: `${shown} isn't a game`, text: `${text} ${NOTHING}` }),
  } satisfies Record<string, GameFileRefusal | ((text: string) => GameFileRefusal)>;
};
type Refusals = ReturnType<typeof refusals>;

/** The names in a zip of any size, or null for one that can't be read and for anything else. Throws when the file can't be opened. */
async function namesIn(file: string): Promise<readonly string[] | null> {
  try {
    const zip = await openZipFile(file, { maxFileBytes: Infinity, maxEntryBytes: () => Infinity });
    await zip.close();
    return [...zip.entries.keys()];
  } catch (err) {
    if (err instanceof ZipError) return null;
    throw err;
  }
}

/** Before any of it is read: why this can't be a game's file at all. Null when it may be one. `name` is what it is called. */
export async function notAGame(file: string, name: string): Promise<GameFileRefusal | null> {
  const say = refusals(name);
  try {
    const facts = await stat(file);
    if (!facts.isFile()) return say.unreadable;
    const names = await namesIn(file);
    if (names?.includes(GAME_FILE_LIST)) return facts.size > GAME_FILE_LIMITS.fileBytes ? say.tooBig : null;
    const other = OTHERS.find((o) => (names ? names.includes(o.entry) : o.ends.test(name)));
    if (other) return say.other(other.text);
    if (!ending(GAME_FILE_EXTENSION).test(name)) return say.other();
    return names ? say.wrong : say.missing;
  } catch {
    return say.unreadable;
  }
}

export const sha256Of = (data: Buffer): string => createHash("sha256").update(data).digest("hex");
const mediaEntry = (list: GameFileList, index: number): string => `media/${index + 1}.${ASSET_EXTENSIONS[list.media[index]!.format]}`;

/** What is wrong with a list that has the right shape: what it points at isn't there, or something it has is pointed at by nothing. */
function listProblem(list: GameFileList): "newer" | "wrong" | null {
  const { layouts, media, counters, theme, widgetHtml } = list;
  if (theme?.kind === "built-in" && !isBuiltInOverlayTheme(theme.id)) return "newer";
  const once = (all: readonly (string | number)[]): boolean => new Set(all).size === all.length;
  const low = (text: string): string => text.toLowerCase();
  if (list.defaultLayout > layouts.length || !once(layouts.map((l) => low(l.name)))) return "wrong";
  if (!once(counters.map((c) => low(c.name))) || counters.some((c) => oneLine(c.name).trim() !== c.name)) return "wrong";
  const types = new Map<number, string>();
  const used = { media: new Set<number>(), counters: new Set<number>() };
  for (const { widgets } of layouts) {
    if (!once(widgets.map((w) => w.number))) return "wrong";
    for (const w of widgets) {
      if (!isWidgetType(w.type)) return "newer";
      if ((types.get(w.number) ?? w.type) !== w.type) return "wrong";
      types.set(w.number, w.type);
      const problem = gameFileSettingsProblem(w.type, w.settings);
      if (problem) return problem;
      if (w.media !== undefined && (w.type !== "image" || w.media > media.length)) return "wrong";
      if (w.counter !== undefined && ((w.type !== "counter" && w.type !== "goal") || w.counter > counters.length)) return "wrong";
      if (w.media !== undefined) used.media.add(w.media);
      if (w.counter !== undefined) used.counters.add(w.counter);
    }
  }
  if (used.media.size !== media.length || used.counters.size !== counters.length) return "wrong";
  if (widgetHtml.length > 0 && theme?.kind !== "own") return "wrong";
  return once(widgetHtml.map((h) => h.widget)) && widgetHtml.every((h) => types.has(h.widget)) ? null : "wrong";
}

/** game.json, checked and never put right: a name the schema would trim isn't one ShowSteward writes. */
export function checkGameList(raw: unknown): GameFileList | "newer" | "wrong" {
  const parsed = gameFileListSchema.safeParse(raw);
  if (!parsed.success || !isDeepStrictEqual(parsed.data, raw)) return "wrong";
  return listProblem(parsed.data) ?? parsed.data;
}

/** The kind of widget a number in the list is. */
const typeOf = (list: GameFileList, number: number): string | undefined => list.layouts.flatMap((l) => l.widgets).find((w) => w.number === number)?.type;

/**
 * Reads and checks a whole game file, already in a place of its own so that nobody else can change it. `name` is what it was
 * called, and `themeAt` where its theme is put. Never throws for a bad file: the answer says why it was refused.
 */
export async function readGameFile(file: string, name: string, themeAt: string): Promise<GameFileRead> {
  const say = refusals(name);
  const refuse = (refusal: GameFileRefusal): GameFileRead => ({ ok: false, refusal });
  let zip: ZipReader;
  try {
    zip = await openZipFile(file, {
      maxFileBytes: GAME_FILE_LIMITS.fileBytes,
      maxEntryBytes(entry) {
        if (entry === GAME_FILE_LIST) return GAME_FILE_LIMITS.listBytes;
        if (entry === GAME_FILE_THEME) return OWN_THEME_LIMITS.themeFileBytes;
        if (entry.startsWith(LOOK_FOLDER)) return isLookWords(entry) ? LOOK_FILE_LIMITS.textBytes : ASSET_LIMITS.maxBytes.image;
        return ASSET_LIMITS.maxBytes.image;
      },
    });
  } catch (err) {
    return refuse(err instanceof ZipError ? say.missing : say.unreadable);
  }
  try {
    const read = await contentOf(zip, say, themeAt);
    return "kind" in read ? refuse(read) : { ok: true, content: read };
  } catch (err) {
    return refuse(err instanceof ZipError ? say.missing : say.unreadable);
  } finally {
    await zip.close().catch(() => undefined);
  }
}

async function listIn(zip: ZipReader, say: Refusals): Promise<GameFileList | GameFileRefusal> {
  if (!zip.entries.has(GAME_FILE_LIST)) return say.wrong;
  const text = (await zip.read(GAME_FILE_LIST)).toString("utf8");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return say.wrong;
  }
  const { format, version } = (typeof raw === "object" && raw !== null ? raw : {}) as { format?: unknown; version?: unknown };
  if (format !== GAME_FILE_FORMAT) return say.wrong;
  if (typeof version === "number" && version > GAME_FILE_VERSION) return say.newer;
  const checked = checkGameList(raw);
  return typeof checked === "string" ? say[checked] : checked;
}

async function contentOf(zip: ZipReader, say: Refusals, themeAt: string): Promise<GameFileContent | GameFileRefusal> {
  const list = await listIn(zip, say);
  if ("kind" in list) return list;

  // Exactly the files the list names.
  const own = list.theme?.kind === "own";
  const named = new Set([GAME_FILE_LIST, ...(own ? [GAME_FILE_THEME] : []), ...list.media.map((_m, i) => mediaEntry(list, i))]);
  for (const entry of zip.entries.keys()) if (!named.has(entry) && !entry.startsWith(LOOK_FOLDER)) return say.wrong;
  const words = list.widgetHtml.map((_h, i) => lookPlaceIn(i + 1).words);
  if ([...named, ...words].some((entry) => !zip.entries.has(entry))) return say.missing;
  if ([...zip.entries.keys()].filter(isLookWords).length !== words.length) return say.wrong;

  if (list.media.reduce((sum, _m, i) => sum + zip.entries.get(mediaEntry(list, i))!.size, 0) > GAME_FILE_LIMITS.mediaBytes) return say.tooBig;
  const media: Buffer[] = [];
  for (const [i, { format, sha256 }] of list.media.entries()) {
    const data = await zip.read(mediaEntry(list, i));
    if (sha256Of(data) !== sha256) return say.wrong;
    const sniffed = await sniffMedia(bufferSource(data));
    if (!sniffed.ok || sniffed.facts.kind !== "image" || sniffed.facts.format !== format || limitProblem(sniffed.facts, data.length)) return say.wrong;
    media.push(data);
  }

  let theme: GameFileContent["theme"] = null;
  if (own) {
    await writeFile(themeAt, await zip.read(GAME_FILE_THEME));
    const read = await readThemeFile(themeAt);
    if (!read.ok) return read.refusal.kind === "newer" ? say.newer : say.theme(read.reason);
    theme = { file: themeAt, content: read.content, looks: read.looks };
  }
  const widgetLooks = await looksInZip(zip, true);
  if ("refused" in widgetLooks) return widgetLooks.refused === "extra" ? say.wrong : say.tooBig;
  if (widgetLooks.length + (theme?.looks.length ?? 0) > GAME_FILE_LIMITS.looks) return say.wrong;
  // One for another kind of widget than the one it is given to. One for a kind only a newer ShowSteward knows is said with the rest.
  if (widgetLooks.some((look, i) => look.type !== null && look.type !== typeOf(list, list.widgetHtml[i]!.widget))) return say.wrong;
  return { list, media, theme, widgetLooks };
}

/** The file's bytes. The list goes first, which is where every other reader finds that it is a game. */
export function gameFileBytes(
  { list, media, theme, widgetLooks }: { list: GameFileList; media: readonly Buffer[]; theme: Buffer | null; widgetLooks: readonly CarriedLook[] },
  at: Date,
): Promise<Buffer> {
  const entries: ZipInput[] = [{ name: GAME_FILE_LIST, data: JSON.stringify(list, null, 2), deflate: true }];
  media.forEach((data, i) => entries.push({ name: mediaEntry(list, i), data }));
  if (theme) entries.push({ name: GAME_FILE_THEME, data: theme });
  widgetLooks.forEach((look, i) => {
    const { words, folder } = lookPlaceIn(i + 1);
    entries.push(...lookEntries(look, words, folder));
  });
  return zipToBuffer(entries, at);
}

/** The hash of a file on disk, read a piece at a time. */
export async function hashOfFile(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}
