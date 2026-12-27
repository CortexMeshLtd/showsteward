/**
 * What the window process does for everything saved as a file to share: a theme (themes-host.ts), a widget's HTML
 * (looks-host.ts) and a game (game-files-host.ts). It picks the file and the Core writes it. A page has only a handle for
 * each file made since ShowSteward started, never a path to give.
 */
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { app, BrowserWindow, dialog, shell, type IpcMainInvokeEvent } from "electron";
import type { BridgeResponse } from "./api.js";
import { folderWords } from "./packages-host.js";
import { copyTarget, EXTENSIONS, exists, FILTER_NAMES, freeFileIn, type ExportedKind } from "./theme-files.js";
import { refuse } from "./trusted.js";

export interface ExportsOptions {
  /** Where Export saves; Videos\ShowSteward\Exports unless a test gives its own. */
  exportsFolder?: string | undefined;
}

export interface Exported<T> {
  result: T;
  fileName: string;
  /** The folder it went to, in words. */
  folder: string;
  /** Names the file for showFile. Null when nothing was saved. */
  file: string | null;
}

export interface ExportedFiles {
  /** A file of this name in the exports folder, with a number when there is one. */
  free: (fileName: string) => Promise<string>;
  /** "Save a copy somewhere else…": the save dialog, over the page's window. Null when it was closed. */
  chooseCopy: (event: IpcMainInvokeEvent, ask: { title: string; fileName: string; kind: ExportedKind }) => Promise<{ file: string; replace: boolean } | null>;
  /** Has the Core write `file`, and remembers it when it did. */
  write: <T extends { saved: boolean }>(file: string, run: () => Promise<T>) => Promise<Exported<T>>;
  /** The file a page's handle names; null for any other value. */
  fileOf: (handle: unknown) => string | null;
  /** "Show in folder": that file, or the one last saved; the exports folder when it has gone. */
  show: (handle: unknown) => Promise<BridgeResponse>;
}

export function exportedFiles(options: ExportsOptions): ExportedFiles {
  const made = new Map<string, string>();
  let lastFile: string | null = null;
  const exportsFolder = async (): Promise<string> => {
    const folder = options.exportsFolder ?? path.join(app.getPath("videos"), "ShowSteward", "Exports");
    await mkdir(folder, { recursive: true }).catch(() => undefined);
    return folder;
  };
  const fileOf = (handle: unknown): string | null => (typeof handle === "string" ? (made.get(handle) ?? null) : null);

  return {
    fileOf,
    free: async (fileName) => freeFileIn(await exportsFolder(), fileName),
    async chooseCopy(event, { title, fileName, kind }) {
      const parent = BrowserWindow.fromWebContents(event.sender);
      const dialogOptions = {
        title,
        defaultPath: path.join(lastFile ? path.dirname(lastFile) : app.getPath("documents"), fileName),
        filters: [{ name: FILTER_NAMES[kind], extensions: [EXTENSIONS[kind].slice(1)] }],
      };
      const chosen = parent ? await dialog.showSaveDialog(parent, dialogOptions) : await dialog.showSaveDialog(dialogOptions);
      return chosen.canceled || !chosen.filePath ? null : copyTarget(chosen.filePath, kind);
    },
    async write(file, run) {
      const result = await run();
      let handle: string | null = null;
      if (result.saved) {
        lastFile = file;
        handle = randomUUID();
        made.set(handle, file);
      }
      return { result, fileName: path.basename(file), folder: folderWords(path.dirname(file), app.getPath("home")), file: handle };
    },
    async show(handle) {
      const file = typeof handle === "string" ? fileOf(handle) : lastFile;
      if (file && (await exists(file))) {
        shell.showItemInFolder(file);
        return { ok: true, result: null };
      }
      const problem = await shell.openPath(await exportsFolder());
      return problem ? refuse("internal", "ShowSteward could not open the folder.") : { ok: true, result: null };
    },
  };
}
