/**
 * The window process's end of animation packages (S-A13 Export, S-A14 Import). The page asks; this
 * process shows the system's own open or save dialog, and hands the path the streamer chose to the
 * Core. A page never sends a path, so it cannot make the Core read or write a file of its choosing.
 *
 *   open        open dialog (.showsteward-anim) -> animationPackages.inspect
 *   save        save dialog, in Videos\ShowSteward\Exports -> animationPackages.export
 *   showFolder  opens the folder last saved to (or the exports folder) in the file manager
 *   given       the file ShowSteward was opened with, granted to this window (window/open-file.ts) -> animationPackages.inspect
 *   openPack    open dialog (.showsteward-pack) -> commandPacks.inspect (S-12, S-25, W-10)
 *   savePack    save dialog, in Videos\ShowSteward\Exports -> commandPacks.export (S-12 Share as a pack)
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { app, BrowserWindow, dialog, shell } from "electron";
import type { IpcClient } from "@showsteward/core/ipc-client";
import { COMMAND_PACK_EXTENSION, commandPackExportOptionsSchema, PACKAGE_EXTENSION, packageExportOptionsSchema, type AppContract } from "@showsteward/protocol";
import type { GivenPackages } from "../window/open-file.js";
import type { BridgeResponse } from "./api.js";
import { PACKAGE_CHANNELS, type CommandPackOpened, type CommandPackSaved, type PackageOpened, type PackageSaved } from "./packages-api.js";
import { failed, handle, refuse, stopHandling } from "./trusted.js";

const FILTERS = [{ name: "ShowSteward animation", extensions: [PACKAGE_EXTENSION.slice(1)] }];
const PACK_FILTERS = [{ name: "ShowSteward command pack", extensions: [COMMAND_PACK_EXTENSION.slice(1)] }];

/** S-A13's "Videos\ShowSteward\Exports". */
const exportsFolder = (): string => path.join(app.getPath("videos"), "ShowSteward", "Exports");

/** "Videos\ShowSteward\Exports" for a folder in the home folder; the whole path otherwise. */
export function folderWords(folder: string, home: string): string {
  const relative = path.relative(home, folder);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : folder;
}

/** S-A14 "from your Downloads folder". */
function fromWords(file: string): string {
  const dir = path.dirname(file);
  const known: [Parameters<typeof app.getPath>[0], string][] = [
    ["downloads", "your Downloads folder"],
    ["desktop", "your Desktop"],
    ["documents", "your Documents folder"],
    ["videos", "your Videos folder"],
  ];
  for (const [name, words] of known) {
    try {
      if (path.resolve(app.getPath(name)).toLowerCase() === path.resolve(dir).toLowerCase()) return words;
    } catch {
      // That folder does not exist on this system.
    }
  }
  if (path.resolve(dir).toLowerCase() === path.resolve(exportsFolder()).toLowerCase()) return "your exports folder";
  return `the folder ${path.basename(dir) || dir}`;
}

/** The suggested name, if it is a plain file name of ours; otherwise a safe one. */
export function suggestedName(name: unknown): string {
  return typeof name === "string" && /^[a-z0-9][a-z0-9-]{0,63}\.showsteward-anim$/.test(name) ? name : `animation${PACKAGE_EXTENSION}`;
}

/** The suggested name of a command pack, if it is a plain file name of ours; otherwise a safe one. */
export function suggestedPackName(name: unknown): string {
  return typeof name === "string" && /^[a-z0-9][a-z0-9-]{0,63}\.showsteward-pack$/.test(name) ? name : `commands${COMMAND_PACK_EXTENSION}`;
}

export function startPackagesHost(client: IpcClient<AppContract>, given: GivenPackages): () => void {
  let lastFolder: string | null = null;

  const inspect = async (file: string): Promise<BridgeResponse> => {
    try {
      const inspection = await client.request("animationPackages.inspect", { path: file }, { timeoutMs: 120_000 });
      const opened: PackageOpened = { inspection, from: fromWords(file) };
      return { ok: true, result: opened };
    } catch (err) {
      return failed(err);
    }
  };

  handle(PACKAGE_CHANNELS.open, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = { title: "Import an animation", properties: ["openFile" as const], filters: FILTERS };
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return { ok: true, result: null };
    return inspect(file);
  });

  // Only the file this window was given, once; the page never names one.
  handle(PACKAGE_CHANNELS.given, async (event) => {
    const file = given.take(event.sender);
    return file ? inspect(file) : { ok: true, result: null };
  });

  handle(PACKAGE_CHANNELS.save, async (event, raw, fileName) => {
    const options = packageExportOptionsSchema.safeParse(raw);
    if (!options.success) return refuse("bad_request", "That is not something ShowSteward can export.");
    const folder = exportsFolder();
    await mkdir(folder, { recursive: true }).catch(() => undefined);
    const parent = BrowserWindow.fromWebContents(event.sender);
    const dialogOptions = { title: "Export to share", defaultPath: path.join(lastFolder ?? folder, suggestedName(fileName)), filters: FILTERS };
    const chosen = parent ? await dialog.showSaveDialog(parent, dialogOptions) : await dialog.showSaveDialog(dialogOptions);
    if (chosen.canceled || !chosen.filePath) return { ok: true, result: null };
    const target = chosen.filePath.toLowerCase().endsWith(PACKAGE_EXTENSION) ? chosen.filePath : `${chosen.filePath}${PACKAGE_EXTENSION}`;
    try {
      const result = await client.request("animationPackages.export", { ...options.data, path: target }, { timeoutMs: 120_000 });
      if (result.saved) lastFolder = path.dirname(target);
      const saved: PackageSaved = { result, folder: folderWords(path.dirname(target), app.getPath("home")) };
      return { ok: true, result: saved };
    } catch (err) {
      return failed(err);
    }
  });

  // Command packs: the same, with their own dialogs and methods.
  handle(PACKAGE_CHANNELS.openPack, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = { title: "Import a command pack", properties: ["openFile" as const], filters: PACK_FILTERS };
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return { ok: true, result: null };
    try {
      const inspection = await client.request("commandPacks.inspect", { path: file }, { timeoutMs: 120_000 });
      const opened: CommandPackOpened = { inspection, from: fromWords(file) };
      return { ok: true, result: opened };
    } catch (err) {
      return failed(err);
    }
  });

  handle(PACKAGE_CHANNELS.savePack, async (event, raw, fileName) => {
    const options = commandPackExportOptionsSchema.safeParse(raw);
    if (!options.success) return refuse("bad_request", "That is not something ShowSteward can put in a pack.");
    const folder = exportsFolder();
    await mkdir(folder, { recursive: true }).catch(() => undefined);
    const parent = BrowserWindow.fromWebContents(event.sender);
    const dialogOptions = { title: "Share as a pack", defaultPath: path.join(lastFolder ?? folder, suggestedPackName(fileName)), filters: PACK_FILTERS };
    const chosen = parent ? await dialog.showSaveDialog(parent, dialogOptions) : await dialog.showSaveDialog(dialogOptions);
    if (chosen.canceled || !chosen.filePath) return { ok: true, result: null };
    const target = chosen.filePath.toLowerCase().endsWith(COMMAND_PACK_EXTENSION) ? chosen.filePath : `${chosen.filePath}${COMMAND_PACK_EXTENSION}`;
    try {
      const result = await client.request("commandPacks.export", { ...options.data, path: target }, { timeoutMs: 120_000 });
      if (result.saved) lastFolder = path.dirname(target);
      const saved: CommandPackSaved = { result, folder: folderWords(path.dirname(target), app.getPath("home")) };
      return { ok: true, result: saved };
    } catch (err) {
      return failed(err);
    }
  });

  handle(PACKAGE_CHANNELS.showFolder, async () => {
    const folder = lastFolder ?? exportsFolder();
    await mkdir(folder, { recursive: true }).catch(() => undefined);
    const problem = await shell.openPath(folder);
    return problem ? refuse("internal", "ShowSteward could not open the folder.") : { ok: true, result: null };
  });

  return () => stopHandling(Object.values(PACKAGE_CHANNELS));
}
