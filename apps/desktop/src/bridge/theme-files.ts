/** Where an exported theme, widget or game goes (exported-files.ts). Pure (no Electron), so it is tested alone. */
import { access } from "node:fs/promises";
import path from "node:path";
import {
  GAME_FILE_EXTENSION,
  LOOK_FILE_EXTENSION,
  THEME_FILE_EXTENSION,
  THEME_PAGE_EXTENSION,
  themeFileName,
  themePageFileName,
  type ThemeExportKind,
} from "@showsteward/protocol";

/** What a file made here is: one of the two kinds of theme, a widget's HTML in a file of its own (S-O38), or a game (S-O82). */
export type ExportedKind = ThemeExportKind | "look" | "game";
export const EXTENSIONS: Readonly<Record<ExportedKind, string>> = {
  page: THEME_PAGE_EXTENSION,
  file: THEME_FILE_EXTENSION,
  look: LOOK_FILE_EXTENSION,
  game: GAME_FILE_EXTENSION,
};
export const FILTER_NAMES: Readonly<Record<ExportedKind, string>> = {
  page: "ShowSteward theme page",
  file: "ShowSteward theme",
  look: "ShowSteward widget",
  game: "ShowSteward game",
};
export const fileNameOf = (name: string, kind: ThemeExportKind): string => (kind === "page" ? themePageFileName(name) : themeFileName(name));

export const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

/** "creeper-cosy.showsteward.html", or "creeper-cosy-2.showsteward.html" when that one is there. */
export async function freeFileIn(folder: string, fileName: string, taken: (file: string) => Promise<boolean> = exists): Promise<string> {
  const extension = Object.values(EXTENSIONS).find((e) => fileName.toLowerCase().endsWith(e)) ?? path.extname(fileName);
  const stem = fileName.slice(0, fileName.length - extension.length);
  for (let n = 1; n < 1000; n++) {
    const file = path.join(folder, n === 1 ? fileName : `${stem}-${n}${extension}`);
    if (!(await taken(file))) return file;
  }
  return path.join(folder, `${stem}-${Date.now()}${extension}`);
}

/**
 * Where a copy goes. The save dialog asks before replacing the very file it returns, and only that
 * one: with an ending added it is another file, which gets a number if it is there.
 */
export async function copyTarget(chosen: string, kind: ExportedKind, taken?: (file: string) => Promise<boolean>): Promise<{ file: string; replace: boolean }> {
  if (chosen.toLowerCase().endsWith(EXTENSIONS[kind])) return { file: chosen, replace: true };
  return { file: await freeFileIn(path.dirname(chosen), `${path.basename(chosen)}${EXTENSIONS[kind]}`, taken), replace: false };
}
