/**
 * The `.showsteward-look` file (decision 72, S-O38): one look in a zip with
 *
 *   look.json        what the file is, and its version
 *   look.txt         the look's lines (look-text.ts in the protocol)
 *   files/lava.png   each of its own pictures and fonts, as the HTML and CSS name them
 *
 * and nothing else. A theme file (../overlay/theme-file.ts) carries each of its looks the same way: "looks/1.txt", with its
 * files in "looks/1/". Nothing about the streamer goes in one: not who made the look, nor what it is used for.
 */
import { stat } from "node:fs/promises";
import path from "node:path";
import {
  GAME_FILE_LIST,
  LOOK_FILE_FORMAT,
  LOOK_FILE_LIMITS,
  LOOK_FILE_NAME,
  LOOK_FILE_VERSION,
  LOOK_FOLDER,
  LOOK_TEXT_LIMITS,
  writeLookText,
} from "@showsteward/protocol";
import { openZipFile, ZipError, zipToBuffer, type ZipInput, type ZipReader } from "../zip/index.js";
import { readLooks, type ArrivedLook, type CarriedLook, type LookBlock } from "./read.js";

const ABOUT = "look.json";
const WORDS = "look.txt";
const FILES = "files/";

const NOTHING = "Nothing was added.";
export const LOOK_FILE_REFUSALS = {
  incomplete: `It is incomplete, probably because the download stopped early. Download it again, or ask for the file again. ${NOTHING}`,
  notLook: `It isn't a widget's HTML. Those files end in .showsteward-look. ${NOTHING}`,
  theme: `This is a theme. Import it from Overlay themes instead. ${NOTHING}`,
  game: `This is a game. Import it from Game layouts instead. ${NOTHING}`,
  unreadable: `ShowSteward couldn't open the file. It may have moved, or another program may have it open. ${NOTHING}`,
  tooLarge: `It is too large to be a widget's HTML. ${NOTHING}`,
  extra: (name: string) => `It holds something these files never have ("${name.slice(0, 60)}"), so nothing was added.`,
  newer: `Update ShowSteward first, then import it again. ${NOTHING}`,
} as const;

export type LookFileRead =
  { readonly ok: true; readonly look: ArrivedLook } | { readonly ok: false; readonly newer: boolean; readonly title: string; readonly reason: string };

const refuse = (reason: string): LookFileRead => {
  const newer = reason === LOOK_FILE_REFUSALS.newer;
  return { ok: false, newer, title: newer ? "This file was made by a newer ShowSteward" : "This file couldn't be read", reason };
};

/** The look's words and files as a zip holds them; `folder` ends in "/". */
export function lookEntries(look: CarriedLook, words: string, folder: string): ZipInput[] {
  return [{ name: words, data: writeLookText(look), deflate: true }, ...look.files.map((f) => ({ name: `${folder}${f.name}`, data: f.data }))];
}

/** Reads one out again. The names must have been checked. */
async function blockIn(zip: ZipReader, words: string, folder: string): Promise<LookBlock> {
  const names = [...zip.entries.keys()].filter((n) => n.startsWith(folder));
  const files: { name: string; data: Buffer }[] = [];
  for (const name of names) files.push({ name: name.slice(folder.length), data: await zip.read(name) });
  return { text: new TextDecoder("utf-8").decode(await zip.read(words)), line: 1, files };
}

/** In a theme file: each look's number, from "looks/1.txt" and "looks/1/lava.png". Null for a name that is neither. */
function lookPlace(name: string): { readonly number: number; readonly file: string | null } | null {
  const [, number, file] = /^([1-9][0-9]?)(?:\.txt|\/(.{1,80}))$/.exec(name.slice(LOOK_FOLDER.length)) ?? [];
  if (number === undefined || !name.startsWith(LOOK_FOLDER) || (file !== undefined && !LOOK_FILE_NAME.test(file))) return null;
  return { number: Number(number), file: file ?? null };
}
/** Where the number of a look in a theme file puts its words and its files. */
export const lookPlaceIn = (number: number): { readonly words: string; readonly folder: string } => ({
  words: `${LOOK_FOLDER}${number}.txt`,
  folder: `${LOOK_FOLDER}${number}/`,
});
export const isLookWords = (name: string): boolean => lookPlace(name)?.file === null;

/**
 * A theme file's looks. "extra" and "tooLarge": the whole file is refused for it. `apart`: each is for one widget (a game's
 * file), so two for the same kind are no mistake.
 */
export async function looksInZip(zip: ZipReader, apart = false): Promise<ArrivedLook[] | { readonly refused: "too-large" | "extra"; readonly name: string }> {
  const places = [...zip.entries.values()].flatMap((e) => (e.name.startsWith(LOOK_FOLDER) ? [{ name: e.name, size: e.size, at: lookPlace(e.name) }] : []));
  const numbers = new Set(places.flatMap((p) => (p.at?.file === null ? [p.at.number] : [])));
  const stray = places.find((p) => p.at === null || !numbers.has(p.at.number));
  if (stray) return { refused: "extra", name: stray.name };
  // Unpacked: a small file may hold a great deal.
  if (numbers.size > LOOK_TEXT_LIMITS.looks || places.reduce((sum, p) => sum + p.size, 0) > LOOK_FILE_LIMITS.lookFilesBytes)
    return { refused: "too-large", name: LOOK_FOLDER };
  const blocks: LookBlock[] = [];
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const { words, folder } = lookPlaceIn(number);
    blocks.push(await blockIn(zip, words, folder));
  }
  if (!apart) return readLooks(blocks);
  const looks: ArrivedLook[] = [];
  for (const block of blocks) looks.push(...(await readLooks([block])));
  return looks;
}

export function lookFileBytes(look: CarriedLook, at: Date): Promise<Buffer> {
  const about = JSON.stringify({ format: LOOK_FILE_FORMAT, version: LOOK_FILE_VERSION }, null, 2);
  return zipToBuffer([{ name: ABOUT, data: about, deflate: true }, ...lookEntries(look, WORDS, FILES)], at);
}

/** Reads and checks a look's file. Never throws for a bad file: the answer says why it was refused. */
export async function readLookFile(file: string): Promise<LookFileRead> {
  const size = await stat(file).then(
    (s) => (s.isFile() ? s.size : null),
    () => null,
  );
  if (size === null) return refuse(LOOK_FILE_REFUSALS.unreadable);
  if (size > LOOK_FILE_LIMITS.fileBytes) return refuse(LOOK_FILE_REFUSALS.tooLarge);
  let zip: ZipReader;
  try {
    zip = await openZipFile(file, {
      maxFileBytes: LOOK_FILE_LIMITS.fileBytes,
      maxEntryBytes: (name) => (name === ABOUT || name === WORDS ? LOOK_FILE_LIMITS.textBytes : LOOK_FILE_LIMITS.fileBytes),
    });
  } catch (err) {
    if (!(err instanceof ZipError)) return refuse(LOOK_FILE_REFUSALS.unreadable);
    return refuse(path.extname(file).toLowerCase() === ".showsteward-look" ? LOOK_FILE_REFUSALS.incomplete : LOOK_FILE_REFUSALS.notLook);
  }
  try {
    const names = [...zip.entries.keys()];
    if (!names.includes(ABOUT)) {
      if (names.includes(GAME_FILE_LIST)) return refuse(LOOK_FILE_REFUSALS.game);
      return refuse(names.includes("theme.json") ? LOOK_FILE_REFUSALS.theme : LOOK_FILE_REFUSALS.notLook);
    }
    let about: unknown;
    try {
      about = JSON.parse((await zip.read(ABOUT)).toString("utf8"));
    } catch (err) {
      if (err instanceof ZipError) throw err;
      return refuse(LOOK_FILE_REFUSALS.notLook);
    }
    const { format, version } = (typeof about === "object" && about !== null ? about : {}) as { format?: unknown; version?: unknown };
    if (format !== LOOK_FILE_FORMAT || typeof version !== "number") return refuse(LOOK_FILE_REFUSALS.notLook);
    if (version > LOOK_FILE_VERSION) return refuse(LOOK_FILE_REFUSALS.newer);
    const extra = names.find((n) => n !== ABOUT && n !== WORDS && !(n.startsWith(FILES) && LOOK_FILE_NAME.test(n.slice(FILES.length))));
    if (extra !== undefined) return refuse(LOOK_FILE_REFUSALS.extra(extra));
    if (!names.includes(WORDS)) return refuse(LOOK_FILE_REFUSALS.incomplete);
    if ([...zip.entries.values()].reduce((sum, e) => sum + e.size, 0) > LOOK_FILE_LIMITS.lookFilesBytes) return refuse(LOOK_FILE_REFUSALS.tooLarge);
    const [look] = await readLooks([await blockIn(zip, WORDS, FILES)]);
    return look ? { ok: true, look } : refuse(LOOK_FILE_REFUSALS.notLook);
  } catch (err) {
    return refuse(err instanceof ZipError ? LOOK_FILE_REFUSALS.incomplete : LOOK_FILE_REFUSALS.unreadable);
  } finally {
    await zip.close().catch(() => undefined);
  }
}
