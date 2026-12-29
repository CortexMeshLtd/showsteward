/**
 * Animation packages through the bridge (S-A13 Export, S-A14 Import): the page's
 * `window.showsteward.packages`. Paths never come from a page: the window process shows its own
 * open or save dialog (or holds the file ShowSteward was opened with), and passes the path straight to the Core (`animationPackages.inspect` and
 * `.export`, which pages are not offered). The page gets back what the Core said, and a few plain
 * words about where the file is.
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type {
  CommandPackExportOptions,
  CommandPackExportResult,
  CommandPackInspection,
  PackageExportOptions,
  PackageExportResult,
  PackageInspection,
} from "@showsteward/protocol";

/** The Electron IPC channels for packages. Fixed names; the preload repeats them (it cannot import). */
export const PACKAGE_CHANNELS = {
  open: "showsteward:packages-open",
  save: "showsteward:packages-save",
  showFolder: "showsteward:packages-show-folder",
  given: "showsteward:packages-given",
  /** Command packs (S-12, S-25, W-10): the open dialog (.showsteward-pack) -> commandPacks.inspect. */
  openPack: "showsteward:packages-open-pack",
  /** S-12 Share as a pack: the save dialog -> commandPacks.export. */
  savePack: "showsteward:packages-save-pack",
} as const;

export interface PackageOpened {
  inspection: PackageInspection;
  /** S-A14 "from your Downloads folder": where the file is, in words ("your Downloads folder", "the folder Shared"). */
  from: string;
}

export interface PackageSaved {
  result: PackageExportResult;
  /** The folder it was saved in, as S-A13's "Saved to Videos\ShowSteward\Exports" says it. */
  folder: string;
}

/** A command pack the streamer chose, as the Core checked it. */
export interface CommandPackOpened {
  inspection: CommandPackInspection;
  /** "from your Downloads folder". */
  from: string;
}

export interface CommandPackSaved {
  result: CommandPackExportResult;
  /** The folder it was saved in ("Videos\ShowSteward\Exports"). */
  folder: string;
}

export interface PackagesBridge {
  /** S-A14: the open dialog, then the Core's check. Null when the streamer closed the dialog. */
  open(): Promise<PackageOpened | null>;
  /** S-A13 "Export file": the save dialog (in the exports folder), then the export. Null when the streamer closed the dialog. */
  save(options: PackageExportOptions, fileName: string): Promise<PackageSaved | null>;
  /** S-A13 "Show the exports folder": the folder last saved to, or the exports folder. */
  showFolder(): Promise<void>;
  /**
   * S-A14 opened by double-clicking a file: the Core's check of the file this window was opened with
   * (window/open-file.ts), handed over once. Null when there is none.
   */
  given(): Promise<PackageOpened | null>;
  /** S-12 and W-10 "Import a pack file", S-25 "Import a command pack": the open dialog, then the Core's check. Null when the dialog was closed. */
  openPack(): Promise<CommandPackOpened | null>;
  /** S-12 "Share as a pack": the save dialog (in the exports folder), then the export. Null when the dialog was closed. */
  savePack(options: CommandPackExportOptions, fileName: string): Promise<CommandPackSaved | null>;
}
