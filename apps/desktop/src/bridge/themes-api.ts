/**
 * Sharing a theme of the streamer's own through the bridge (S-O10; decision 73, S-O43 to S-O48): the
 * page's `window.showsteward.themes`. Paths of files to write never come from a page: the window
 * process picks the file in the exports folder (or shows its own save dialog) and passes the path
 * straight to the Core (`overlayThemes.export` and `overlayThemes.makePage`, which pages are not
 * offered). A page gets a handle for each file it had made, and names the file by that.
 *
 * What an export would be is asked of the Core (`overlayThemes.exportCheck`). Importing needs no
 * channel of its own either: the page picks the file with `files.pick("theme")`, or is given a
 * dropped one, and the Core reads only files granted to that window (file-grants.ts).
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type { OwnThemeExportResult, OwnThemeStart, ThemeExportKind } from "@showsteward/protocol";

/** The Electron IPC channels for themes. Fixed names; the preload repeats them (it cannot import). */
export const THEME_CHANNELS = {
  exportFile: "showsteward:themes-export",
  saveCopy: "showsteward:themes-save-copy",
  makePage: "showsteward:themes-make-page",
  openPage: "showsteward:themes-open-page",
  showFile: "showsteward:themes-show-file",
  pagePicture: "showsteward:themes-page-picture",
} as const;

export interface ThemeExported {
  result: OwnThemeExportResult;
  /** The file's name, "creeper-cosy.showsteward.html". */
  fileName: string;
  /** S-O10 "Videos\ShowSteward\Exports": the folder it went to, in words. */
  folder: string;
  kind: ThemeExportKind;
  /** Names the file for showFile and, when it is a page, openPage. Null when nothing was saved. */
  file: string | null;
}

export interface ThemeExportOptions {
  /** A web page or a theme file. */
  kind: ThemeExportKind;
  /** The streamer picked this kind in S-O43, so it is picked first next time. */
  remember?: boolean;
  /** S-O51: the ids of the looks that are ticked (from `overlayThemes.exportCheck`'s `looks`). None when left out. */
  looks?: readonly string[];
}

/** S-O47. */
export interface ThemePageToMake {
  name: string;
  from: Exclude<OwnThemeStart, { kind: "own" }>;
  /** Paths this window was given (`files.pick("image")`, `files.pick("font")`, or dropped on it); any other is refused. */
  picture?: string | null;
  font?: string | null;
}

export interface ThemesBridge {
  /** S-O10, S-O43 Export: saves the theme straight into Videos\ShowSteward\Exports, adding a number rather than overwriting. */
  exportFile(id: string, options: ThemeExportOptions): Promise<ThemeExported>;
  /**
   * "Save a copy somewhere else…": the save dialog, then the export. Null when the streamer closed the
   * dialog. Only a file they agreed to replace there is written over. `looks` as for exportFile.
   */
  saveCopy(id: string, kind: ThemeExportKind, looks?: readonly string[]): Promise<ThemeExported | null>;
  /** S-O47 "Make the page", into the exports folder. `result.lines` is S-O48's look at the part to change. */
  makePage(page: ThemePageToMake): Promise<ThemeExported>;
  /** S-O44 "Open it to look", S-O48 "Open it in my browser": only for a page this ShowSteward made since it started. */
  openPage(file: string): Promise<void>;
  /** "Show in folder": that file, or the one last exported, selected in the file manager (the exports folder when it has gone). */
  showFile(file?: string): Promise<void>;
  /**
   * S-O43's picture of the page: the real one, as last saved, drawn small and still. A picture's data
   * address, or null when the theme is too big for a page or it couldn't be drawn. `looks`: those ticked, drawn on it.
   */
  pagePicture(id: string, looks?: readonly string[]): Promise<string | null>;
}
