/**
 * The `.showsteward-theme` file (decision 37, S-O09 import and S-O10 export): one zip with
 *
 *   theme.json            the settings (overlay-own-themes.ts `themeFileSettingsSchema`)
 *   picture.png|jpg|webp  the theme's own picture, when it has one
 *   font.ttf|otf|woff2    the theme's own font, when it has one
 *   looks/1.txt           each widget look (decision 73), with its own pictures and fonts in looks/1/
 *   animations-1.showsteward-anim   the streamer's own animations that go with it (decision 92), as an animation file holds
 *                         them, up to 20 in each. What is in one is checked as an animation file is (../theme-alerts)
 *
 * and nothing else. Never code: the reader takes only those names, checks the settings with their
 * schema, and recognises the picture and font by their content with the media library's own checks
 * (sniffMedia, limitProblem), so a file that is not what it says is refused. The zip reader itself
 * is the strict one in ../zip (no folders, no paths that climb out, sizes capped before reading,
 * every CRC checked). Each refusal is one plain reason the streamer can act on (S-O09).
 */
import { open, stat } from "node:fs/promises";
import path from "node:path";
import {
  OWN_THEME_LIMITS,
  type OWN_THEME_FONT_FORMATS,
  type OWN_THEME_PICTURE_FORMATS,
  GAME_FILE_LIST,
  GAME_FILE_THEME,
  THEME_FILE_ANIMATIONS,
  THEME_FILE_FORMAT,
  THEME_FILE_VERSION,
  LOOK_FILE_LIMITS,
  LOOK_FOLDER,
  THEME_PAGE_REFUSALS,
  themeFileSettingsSchema,
  type ThemeFileSettings,
  type ThemeRefusal,
} from "@showsteward/protocol";
import { bufferSource, limitProblem, sniffMedia } from "../assets/index.js";
import { isLookWords, lookEntries, lookPlaceIn, looksInZip, type ArrivedLook, type CarriedLook } from "../look-files/index.js";
import { looksLikeZip, openZipFile, ZipError, zipToBuffer, type ZipInput, type ZipReader } from "../zip/index.js";

export const SETTINGS_ENTRY = "theme.json";
const PICTURE_EXT: Readonly<Record<(typeof OWN_THEME_PICTURE_FORMATS)[number], string>> = { png: "png", jpeg: "jpg", webp: "webp" };
export const pictureEntry = (format: (typeof OWN_THEME_PICTURE_FORMATS)[number]): string => `picture.${PICTURE_EXT[format]}`;
export const fontEntry = (format: (typeof OWN_THEME_FONT_FORMATS)[number]): string => `font.${format}`;
const ALLOWED = /^(?:theme\.json|picture\.(?:png|jpg|webp)|font\.(?:ttf|otf|woff2)|animations-[1-9][0-9]?\.showsteward-anim)$/;
const animationsEntry = (n: number): string => `animations-${n}.showsteward-anim`;
const ANIMATIONS_ENTRY = /^animations-/;

/** S-O09's reasons, each ending with what to do. */
export const THEME_FILE_REFUSALS = {
  incomplete: "It is incomplete, probably because the download stopped early. Ask for the file again, or download it again. Nothing was added.",
  notTheme: "It isn't a ShowSteward theme. Themes end in .showsteward.html or .showsteward-theme. Nothing was added.",
  animation: "This is an animation. Import it from Animations, in Themes, instead. Nothing was added.",
  game: "This is a game. Import it from Game layouts instead. Nothing was added.",
  newer: "It was made by a newer ShowSteward. Update ShowSteward first, then import it again. Nothing was added.",
  settings: "Its settings couldn't be read, so it may be damaged. Ask for the file again. Nothing was added.",
  tooLarge: "It is too large to be a theme file. Nothing was added.",
  unreadable: "ShowSteward couldn't open the file. It may have moved, or another program may have it open. Nothing was added.",
  extra: (name: string) =>
    `It holds something a theme file never has ("${name.slice(0, 60)}"). A theme is settings, a picture, a font, HTML for widgets and animations only, so nothing was added.`,
  picture: (reason: string) => `The picture inside is damaged or isn't a PNG, JPG or WebP picture (${reason.replace(/\.$/, "")}). Nothing was added.`,
  font: (reason: string) => `The font inside is damaged or isn't a TTF, OTF or WOFF2 font (${reason.replace(/\.$/, "")}). Nothing was added.`,
} as const;

export interface ThemeFileContent {
  readonly settings: ThemeFileSettings;
  readonly picture: Buffer | null;
  readonly font: Buffer | null;
  /** The picture's size as read (S-O09 says it, and S-O07's scaling); absent when not read. */
  readonly pictureSize?: { readonly width: number; readonly height: number } | null;
  /** The animations that go with it, each part an animation file; not looked into yet. The settings' picks count through them all. */
  readonly animations?: readonly Buffer[];
}

/** A theme as it goes into a file: with the widget looks that go with it. */
export interface ThemeToWrite extends ThemeFileContent {
  readonly looks?: readonly CarriedLook[];
}

/** The theme, with each widget look it carries read by itself: one that can't be used never stops the rest (S-O54). */
export type ThemeFileRead =
  | { readonly ok: true; readonly content: ThemeFileContent; readonly looks: readonly ArrivedLook[] }
  | { readonly ok: false; readonly reason: string; readonly refusal: ThemeRefusal };

/** A refusal in S-O09's words: "This file couldn't be read", then the reason. */
export function refuseFile(reason: string): ThemeFileRead {
  const newer = reason === THEME_FILE_REFUSALS.newer;
  const title = newer ? THEME_PAGE_REFUSALS.newer.title : "This file couldn't be read";
  const text = newer ? reason.replace("It was made by a newer ShowSteward. ", "") : reason;
  return { ok: false, reason, refusal: { kind: newer ? "newer" : "file", title, text, line: null, around: [], others: [], mistakes: 0 } };
}
const refuse = refuseFile;

/** Reads and checks a theme file. Never throws for a bad file: the result says why it was refused. */
export async function readThemeFile(file: string): Promise<ThemeFileRead> {
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    return refuse(THEME_FILE_REFUSALS.unreadable);
  }
  if (size > OWN_THEME_LIMITS.themeFileBytes) return refuse(THEME_FILE_REFUSALS.tooLarge);
  if (size === 0) return refuse(THEME_FILE_REFUSALS.incomplete);
  let zip: ZipReader;
  try {
    zip = await openZipFile(file, {
      maxFileBytes: OWN_THEME_LIMITS.themeFileBytes,
      maxEntryBytes: (name) =>
        name === SETTINGS_ENTRY || name === "manifest.json"
          ? OWN_THEME_LIMITS.settingsBytes
          : isLookWords(name)
            ? LOOK_FILE_LIMITS.textBytes
            : name === GAME_FILE_THEME || ANIMATIONS_ENTRY.test(name)
              ? OWN_THEME_LIMITS.themeFileBytes // the first: a game's file, to be told from a broken theme
              : OWN_THEME_LIMITS.fileBytes,
    });
  } catch (err) {
    if (!(err instanceof ZipError)) return refuse(THEME_FILE_REFUSALS.unreadable);
    return refuse((await looksLikeThemeFile(file)) ? THEME_FILE_REFUSALS.incomplete : THEME_FILE_REFUSALS.notTheme);
  }
  try {
    return await checkEntries(zip);
  } catch (err) {
    return refuse(err instanceof ZipError ? THEME_FILE_REFUSALS.incomplete : THEME_FILE_REFUSALS.settings);
  } finally {
    await zip.close().catch(() => undefined);
  }
}

/** Whether a file is a theme file by its first bytes, whatever its name says. */
export async function looksLikeThemeFile(file: string): Promise<boolean> {
  const handle = await open(file, "r").catch(() => null);
  if (!handle) return false;
  try {
    const head = Buffer.alloc(4);
    await handle.read(head, 0, 4, 0);
    return looksLikeZip(head);
  } finally {
    await handle.close();
  }
}

async function checkEntries(zip: ZipReader): Promise<ThemeFileRead> {
  const names = [...zip.entries.keys()];
  if (!names.includes(SETTINGS_ENTRY)) {
    if (names.includes(GAME_FILE_LIST)) return refuse(THEME_FILE_REFUSALS.game);
    return refuse(
      names.includes("manifest.json") || names.some((n) => n.startsWith("animations/")) ? THEME_FILE_REFUSALS.animation : THEME_FILE_REFUSALS.notTheme,
    );
  }
  const extra = names.find((n) => !ALLOWED.test(n) && !n.startsWith(LOOK_FOLDER));
  if (extra !== undefined) return refuse(THEME_FILE_REFUSALS.extra(extra));
  let raw: unknown;
  try {
    raw = JSON.parse((await zip.read(SETTINGS_ENTRY)).toString("utf8"));
  } catch (err) {
    if (err instanceof ZipError) throw err;
    return refuse(THEME_FILE_REFUSALS.settings);
  }
  if (typeof raw !== "object" || raw === null || (raw as { format?: unknown }).format !== THEME_FILE_FORMAT) return refuse(THEME_FILE_REFUSALS.notTheme);
  const version = (raw as { version?: unknown }).version;
  if (typeof version === "number" && version > THEME_FILE_VERSION) return refuse(THEME_FILE_REFUSALS.newer);
  const parsed = themeFileSettingsSchema.safeParse(raw);
  if (!parsed.success) return refuse(THEME_FILE_REFUSALS.settings);
  const settings = parsed.data;

  // The files must be exactly the ones the settings name.
  const wantPicture = settings.picture ? pictureEntry(settings.picture.format) : null;
  const wantFont = settings.font ? fontEntry(settings.font.format) : null;
  const parts = names.filter((n) => ANIMATIONS_ENTRY.test(n)).length;
  const animationNames = Array.from({ length: parts }, (_, i) => animationsEntry(i + 1));
  if (parts > THEME_FILE_ANIMATIONS || animationNames.some((n) => !names.includes(n))) return refuse(THEME_FILE_REFUSALS.incomplete);
  for (const name of names) {
    if (ANIMATIONS_ENTRY.test(name)) continue;
    if (name !== SETTINGS_ENTRY && name !== wantPicture && name !== wantFont && !name.startsWith(LOOK_FOLDER)) return refuse(THEME_FILE_REFUSALS.extra(name));
  }
  if ((wantPicture && !zip.entries.has(wantPicture)) || (wantFont && !zip.entries.has(wantFont))) return refuse(THEME_FILE_REFUSALS.incomplete);

  let picture: Buffer | null = null;
  let pictureSize: ThemeFileContent["pictureSize"] = null;
  if (settings.picture && wantPicture) {
    picture = await zip.read(wantPicture);
    const sniffed = await sniffMedia(bufferSource(picture));
    if (!sniffed.ok) return refuse(THEME_FILE_REFUSALS.picture(sniffed.reason));
    if (sniffed.facts.kind !== "image" || sniffed.facts.format !== settings.picture.format)
      return refuse(THEME_FILE_REFUSALS.picture("it is another kind of file"));
    const limit = limitProblem(sniffed.facts, picture.length);
    if (limit) return refuse(THEME_FILE_REFUSALS.picture(limit));
    const { width, height } = sniffed.facts;
    pictureSize = width && height ? { width, height } : null;
  }
  let font: Buffer | null = null;
  if (settings.font && wantFont) {
    font = await zip.read(wantFont);
    const sniffed = await sniffMedia(bufferSource(font));
    if (!sniffed.ok) return refuse(THEME_FILE_REFUSALS.font(sniffed.reason));
    if (sniffed.facts.kind !== "font" || sniffed.facts.format !== settings.font.format) return refuse(THEME_FILE_REFUSALS.font("it is another kind of file"));
    const limit = limitProblem(sniffed.facts, font.length);
    if (limit) return refuse(THEME_FILE_REFUSALS.font(limit));
  }
  const looks = await looksInZip(zip);
  if ("refused" in looks) return refuse(looks.refused === "extra" ? THEME_FILE_REFUSALS.extra(looks.name) : THEME_FILE_REFUSALS.tooLarge);
  const animations: Buffer[] = [];
  for (const name of animationNames) animations.push(await zip.read(name));
  return { ok: true, content: { settings, picture, font, pictureSize, animations }, looks };
}

/** The theme file's bytes: its settings, and the picture, font and looks as they are kept. */
export async function themeFileBytes(content: ThemeToWrite, at: Date): Promise<Buffer> {
  const entries: ZipInput[] = [{ name: SETTINGS_ENTRY, data: JSON.stringify(content.settings, null, 2), deflate: true }];
  if (content.settings.picture && content.picture) entries.push({ name: pictureEntry(content.settings.picture.format), data: content.picture });
  if (content.settings.font && content.font) entries.push({ name: fontEntry(content.settings.font.format), data: content.font });
  (content.looks ?? []).forEach((look, i) => {
    const { words, folder } = lookPlaceIn(i + 1);
    entries.push(...lookEntries(look, words, folder));
  });
  (content.animations ?? []).forEach((data, i) => entries.push({ name: animationsEntry(i + 1), data }));
  return zipToBuffer(entries, at);
}

/** "C" for a Windows path on drive C:, for S-O10's "There isn't enough space on drive C". */
export function driveOf(file: string): string | null {
  const root = path.parse(file).root;
  const match = /^([A-Za-z]):/.exec(root);
  return match ? match[1]!.toUpperCase() : null;
}
