/**
 * The window process's end of music folders and playlist files (S-M02, S-M05, S-M15). The page asks;
 * this process shows the system's own dialog and hands the path the streamer chose to the Core, so a
 * page can never make the Core read a file of its choosing. A folder for the library is the one exception
 * (S-M02 has a box to type it in), and the Core gives a typed folder every check it gives a chosen one.
 *
 *   addFolder       folder dialog -> musicLibrary.addFolder
 *   chooseFolder    folder dialog -> the folder chosen, back to the page (S-M02's Browse…); nothing is added
 *   addFolderAt     the folder typed or chosen in S-M02's box -> musicLibrary.addFolder, which refuses what it
 *                   refuses for a folder chosen in the dialog: the check is the Core's alone (lesson 24)
 *   findFolder      folder dialog -> musicLibrary.findMissing
 *   findFile        file dialog   -> musicLibrary.findMissing
 *   useSuggestion   no dialog: the folder the Core itself suggests for the group -> musicLibrary.findMissing
 *   importPlaylist  file dialog (.m3u, .m3u8) -> music.playlistImport
 *   exportPlaylist  save dialog (.m3u) -> music.playlistExport
 *   openFolder      no dialog: a watched folder, or one inside it, in File Explorer or Finder
 */
import { access, stat } from "node:fs/promises";
import path from "node:path";
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions, type SaveDialogOptions, type WebContents } from "electron";
import type { IpcClient } from "@showsteward/core/ipc-client";
import { musicFolderAddParamsSchema, musicLabelSchema, type AppContract, type MusicLabel } from "@showsteward/protocol";
import { MUSIC_CHANNELS } from "./music-api.js";
import { handle, refuse, stopHandling } from "./trusted.js";

/** A sleeping network drive takes its time, and a big folder is searched through for the missing files. */
const ADD_MS = 60_000;
const FIND_MS = 5 * 60_000;

/** The files music can be in, as the Core reads them (music-folders). */
const MUSIC_FILES = [{ name: "Music", extensions: ["mp3", "flac", "wav", "ogg", "oga", "opus", "m4a", "aac"] }];
const PLAYLIST_FILES = [{ name: "Playlist", extensions: ["m3u", "m3u8"] }];

/** A playlist's name as a file name every system takes. */
const fileNameFor = (name: string): string =>
  name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/[. ]+$/, "") || "Playlist";

export function startMusicHost(client: IpcClient<AppContract>): () => void {
  const asking = new WeakSet<WebContents>();

  /** A dialog over the page's window. Null when it was closed, or one is open already. */
  async function ask(sender: WebContents, show: (parent: BrowserWindow | null) => Promise<string | null>): Promise<string | null> {
    if (asking.has(sender)) return null;
    asking.add(sender);
    try {
      return await show(BrowserWindow.fromWebContents(sender));
    } finally {
      asking.delete(sender);
    }
  }
  const choose = (sender: WebContents, options: OpenDialogOptions): Promise<string | null> =>
    ask(sender, async (parent) => {
      const chosen = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
      return chosen.canceled ? null : (chosen.filePaths[0] ?? null);
    });
  const saveAs = (sender: WebContents, options: SaveDialogOptions): Promise<string | null> =>
    ask(sender, async (parent) => {
      const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
      return chosen.canceled || !chosen.filePath ? null : chosen.filePath;
    });

  const groupOf = async (id: string) => (await client.request("musicLibrary.missing", {})).groups.find((group) => group.id === id);
  /** Where the missing files were, or the folder above it: a start for the dialog. Not waited for when the disk doesn't answer. */
  async function startFor(group: string): Promise<{ defaultPath?: string }> {
    const was = (await groupOf(group).catch(() => undefined))?.folder;
    if (!was || was.startsWith("\\\\")) return {};
    for (const folder of [was, path.dirname(was)]) {
      const there = await access(folder).then(
        () => true,
        () => false,
      );
      if (there) return { defaultPath: folder };
    }
    return {};
  }

  const bad = (message: string): Error => Object.assign(new Error(message), { code: "bad_request" });
  const labelIn = (raw: unknown): MusicLabel | undefined => {
    const label = musicLabelSchema.optional().safeParse(raw);
    if (!label.success) throw bad("Choose a label for the folder.");
    return label.data;
  };
  /** S-M02's box: a folder and its label, in the shape the Core takes. Whether the folder may be added is the Core's to say. */
  const typedIn = (raw: unknown): { path: string; label?: MusicLabel } => {
    const said = musicFolderAddParamsSchema.safeParse(raw);
    if (!said.success) throw bad("Type the folder's whole path, such as D:\\Music, or choose it with Browse.");
    return said.data;
  };
  const groupIn = (raw: unknown): string => {
    if (typeof raw !== "string" || raw === "" || raw.length > 64) throw bad("Those files are no longer missing.");
    return raw;
  };
  /** `read`: what the page sent with it, or a refusal. */
  const answer = <T>(channel: string, read: (raw: unknown) => T, run: (sender: WebContents, said: T) => Promise<unknown>): void =>
    handle(channel, async (event, raw) => ({ ok: true, result: await run(event.sender, read(raw)) }));
  const find = (group: string, where: string) => client.request("musicLibrary.findMissing", { group, path: where }, { timeoutMs: FIND_MS });

  answer(MUSIC_CHANNELS.addFolder, labelIn, async (sender, label) => {
    const folder = await choose(sender, { title: "Add a music folder", defaultPath: app.getPath("music"), properties: ["openDirectory"] });
    return folder === null ? null : client.request("musicLibrary.addFolder", { path: folder, label }, { timeoutMs: ADD_MS });
  });
  answer(
    MUSIC_CHANNELS.chooseFolder,
    () => null,
    (sender) => choose(sender, { title: "Add a music folder", defaultPath: app.getPath("music"), properties: ["openDirectory"] }),
  );
  answer(MUSIC_CHANNELS.addFolderAt, typedIn, (_, said) => client.request("musicLibrary.addFolder", said, { timeoutMs: ADD_MS }));
  answer(MUSIC_CHANNELS.findFolder, groupIn, async (sender, group) => {
    const folder = await choose(sender, { title: "Find the folder", ...(await startFor(group)), properties: ["openDirectory"] });
    return folder === null ? null : find(group, folder);
  });
  answer(MUSIC_CHANNELS.findFile, groupIn, async (sender, group) => {
    const file = await choose(sender, { title: "Find the file", ...(await startFor(group)), properties: ["openFile"], filters: MUSIC_FILES });
    return file === null ? null : find(group, file);
  });
  answer(MUSIC_CHANNELS.useSuggestion, groupIn, async (_, group) => {
    const suggestion = (await groupOf(group))?.suggestion;
    if (!suggestion) throw bad("That folder is no longer there. Use Find the folder instead.");
    return find(group, suggestion);
  });
  answer(
    MUSIC_CHANNELS.importPlaylist,
    () => null,
    async (sender) => {
      const file = await choose(sender, { title: "Import a playlist", defaultPath: app.getPath("music"), properties: ["openFile"], filters: PLAYLIST_FILES });
      return file === null ? null : client.request("music.playlistImport", { path: file }, { timeoutMs: ADD_MS });
    },
  );

  handle(MUSIC_CHANNELS.exportPlaylist, async (event, id) => {
    if (typeof id !== "string") return refuse("bad_request", "Say which playlist.");
    const { playlist } = await client.request("music.getPlaylist", { id, limit: 1 });
    const chosen = await saveAs(event.sender, {
      title: "Export as M3U",
      defaultPath: path.join(app.getPath("music"), `${fileNameFor(playlist.name)}.m3u`),
      filters: PLAYLIST_FILES,
    });
    if (chosen === null) return { ok: true, result: null };
    const file = /\.m3u8?$/i.test(chosen) ? chosen : `${chosen}.m3u`;
    const done = await client.request("music.playlistExport", { id, path: file }, { timeoutMs: ADD_MS });
    return { ok: true, result: { ...done, name: path.basename(file) } };
  });

  // The folder is the Core's own, and only a folder is opened: a page can't have a file run. On a Mac a
  // program is a folder too, and opening it starts it, so there the folder is shown where it is.
  handle(MUSIC_CHANNELS.openFolder, async (event, id, inside) => {
    const { sources } = await client.request("musicLibrary.sources", {});
    const of = sources.find((source) => source.id === id && source.provider === "local");
    // It came with a backup and is on another computer: nothing opens it before "Use this folder" is pressed.
    if (of?.held) return refuse("bad_request", "ShowSteward hasn't opened that folder yet. Press Use this folder first.");
    const top = of?.name;
    const folder = top && typeof inside === "string" ? path.resolve(top, inside) : null;
    const away = top && folder ? path.relative(top, folder) : "..";
    if (!folder || away.split(path.sep)[0] === ".." || path.isAbsolute(away)) return refuse("bad_request", "That folder is no longer in your library.");
    const there = await stat(folder).catch(() => null);
    if (!there?.isDirectory()) return refuse("bad_request", "That folder isn't there now. It may have been moved, or its drive isn't connected.");
    if (process.platform === "darwin") {
      shell.showItemInFolder(folder);
      return { ok: true, result: null };
    }
    return (await shell.openPath(folder)) ? refuse("internal", "ShowSteward could not open the folder.") : { ok: true, result: null };
  });

  return () => stopHandling(Object.values(MUSIC_CHANNELS));
}
