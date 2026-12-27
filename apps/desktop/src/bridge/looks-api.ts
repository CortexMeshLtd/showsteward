/**
 * Saving a widget's HTML as a file of its own through the bridge (decision 72; S-O38): the page's
 * `window.showsteward.looks`. As for themes (themes-api.ts), a page never names the file to write:
 * the window process picks it in the exports folder, or shows its own save dialog, and passes the
 * path straight to the Core (`widgetLooks.export`, which pages are not offered).
 *
 * Everything else goes to the Core by name:
 *   widgetLooks.exportCheck   what the file would hold, whether it can be saved, and the channel's name if it is typed in it
 *   widgetLooks.inspectFile   S-O38 on importing: what is in a file, or each thing wrong with it by the file's own line
 *   widgetLooks.importFile    "Use it", naming the `hash` that was seen: the draft of one place in a theme; `withProblems` is "Open in the editor"
 * The two that read a file take only a path this window was given: `files.pick("look")`, or one dropped on it.
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type { LookExportResult } from "@showsteward/protocol";

/** The Electron IPC channels for looks. Fixed names; the preload repeats them (it cannot import). */
export const LOOK_CHANNELS = {
  exportFile: "showsteward:looks-export",
  saveCopy: "showsteward:looks-save-copy",
  showFile: "showsteward:looks-show-file",
} as const;

export interface LookExported {
  result: LookExportResult;
  /** The file's name, "creeper-cosy-goal-bar.showsteward-look". */
  fileName: string;
  /** The folder it went to, in words: "Videos\ShowSteward\Exports". */
  folder: string;
  /** Names the file for showFile. Null when nothing was saved. */
  file: string | null;
}

export interface LooksBridge {
  /** S-O38 "Save it as a file": straight into Videos\ShowSteward\Exports, adding a number rather than overwriting. The version last saved, never a draft. */
  exportFile(id: string): Promise<LookExported>;
  /** "Save a copy somewhere else…": the save dialog, then the export. Null when the streamer closed the dialog. */
  saveCopy(id: string): Promise<LookExported | null>;
  /** "Show in folder": a file saved here since ShowSteward started, or the one last saved. */
  showFile(file?: string): Promise<void>;
}
