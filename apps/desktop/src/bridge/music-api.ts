/**
 * Music folders and playlist files through the bridge (S-M02, S-M05, S-M15): the page's
 * `window.showsteward.music`. The window process shows the system's own dialog and passes what the streamer
 * chose straight to the Core (`musicLibrary.addFolder`, `musicLibrary.findMissing`, `music.playlistImport` and
 * `music.playlistExport`, which pages are not offered). One path does come from a page: the folder typed or chosen in
 * S-M02's "Add a folder" (addFolderAt), which the Core checks exactly as it checks a folder chosen in its window.
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type { AppContract, MethodResult, MusicLabel, MusicOutcome, MusicOutputDevice } from "@showsteward/protocol";

/** The Electron IPC channels for music. Fixed names; the preload repeats them (it cannot import). */
export const MUSIC_CHANNELS = {
  addFolder: "showsteward:music-add-folder",
  chooseFolder: "showsteward:music-choose-folder",
  addFolderAt: "showsteward:music-add-folder-at",
  findFolder: "showsteward:music-find-folder",
  findFile: "showsteward:music-find-file",
  useSuggestion: "showsteward:music-use-suggestion",
  importPlaylist: "showsteward:music-import-playlist",
  exportPlaylist: "showsteward:music-export-playlist",
  openFolder: "showsteward:music-open-folder",
} as const;

export type MusicFound = MethodResult<AppContract, "musicLibrary.findMissing">;
export type MusicPlaylistImported = MethodResult<AppContract, "music.playlistImport">;
export type MusicPlaylistExported = MethodResult<AppContract, "music.playlistExport"> & { /** The file's name. */ name: string };

export interface MusicBridge {
  /** S-M02 "Add a folder", with its label (none given: the one it had, or else "Play on stream"). `ok` false: why it can't be added, in plain words. Null when the streamer closed the dialog. */
  addFolder(options?: { label?: MusicLabel }): Promise<MusicOutcome | null>;
  /** S-M02 "Browse…": the system's own window to choose a folder; the folder chosen, or null when it was closed. Nothing is added. */
  chooseFolder(): Promise<string | null>;
  /** S-M02 "Add folder": the folder typed or chosen in the box, refused by the Core as a chosen one is (`ok` false, in plain words). */
  addFolderAt(folder: string, options?: { label?: MusicLabel }): Promise<MusicOutcome>;
  /** S-M15 "Find the folder": where a group of missing files is now. Null when the streamer closed the dialog. */
  findFolder(group: string): Promise<MusicFound | null>;
  /** S-M15 "Find the file". Null when the streamer closed the dialog. */
  findFile(group: string): Promise<MusicFound | null>;
  /** S-M15 "Use that one": the folder the Core suggested for the group (`suggestion`). No dialog. */
  useSuggestion(group: string): Promise<MusicFound>;
  /** S-M05 "Import": an M3U or M3U8 file. Null when the streamer closed the dialog. */
  importPlaylist(): Promise<MusicPlaylistImported | null>;
  /** S-M05 "Export as M3U". Null when the streamer closed the dialog. */
  exportPlaylist(id: string): Promise<MusicPlaylistExported | null>;
  /** S-M02 "Open in File Explorer": a watched folder, or one inside it (`path` as `musicLibrary.folder` has it; "": the folder itself). */
  openFolder(source: string, path: string): Promise<null>;
  /**
   * S-M13 "Play to": the computer's sound devices, by the names the system gives them. Without the "Default"
   * and "Communications" entries, which repeat one of the others: the default is null in the settings.
   * An id is only good on the page that asked, so the player's own page finds the device by its name.
   */
  outputDevices(): Promise<MusicOutputDevice[]>;
  /** A device was plugged in or taken out: ask again. Returns an unsubscribe function. */
  onOutputDevicesChange(listener: () => void): () => void;
}
