/**
 * Saving a game's layouts and theme as a file through the bridge (decision 78; S-O82): the page's
 * `window.showsteward.gameFiles`. As for themes (themes-api.ts), a page never names the file to write: the window
 * process picks it in the exports folder, or shows its own save dialog, and passes the path straight to the Core
 * (`gameLayouts.export`, which pages are not offered).
 *
 * Everything else goes to the Core by name: `gameLayouts.exportCheck` (what the file would hold), and for S-O83
 * `gameLayouts.inspect`, `gameLayouts.import` and `gameLayouts.undoImport`. The two that read a file take only a path this
 * window was given: `files.pick("game")`, or one dropped on it.
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type { GameExportResult } from "@showsteward/protocol";

/** The Electron IPC channels for games' files. Fixed names; the preload repeats them (it cannot import). */
export const GAME_FILE_CHANNELS = {
  exportFile: "showsteward:game-files-export",
  saveCopy: "showsteward:game-files-save-copy",
  showFile: "showsteward:game-files-show-file",
} as const;

export interface GameExported {
  result: GameExportResult;
  /** The file's name, "minecraft.showsteward-game". */
  fileName: string;
  /** The folder it went to, in words: "Videos\ShowSteward\Exports". */
  folder: string;
  /** Names the file for showFile. Null when nothing was saved. */
  file: string | null;
}

export interface GameFilesBridge {
  /** S-O82 Export: straight into Videos\ShowSteward\Exports, adding a number rather than overwriting. `theme`: its theme goes too. */
  exportFile(id: string, theme: boolean): Promise<GameExported>;
  /** "Save a copy somewhere else…": the save dialog, then the export. Null when the streamer closed the dialog. */
  saveCopy(id: string, theme: boolean): Promise<GameExported | null>;
  /** "Show in folder": a file saved here since ShowSteward started, or the one last saved. */
  showFile(file?: string): Promise<void>;
}
