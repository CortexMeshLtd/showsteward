/**
 * The window process's end of the Studio's App pages (app-pages-api.ts). Pages pick from fixed
 * lists; this process shows the dialogs, opens its own folders and links, reads the notices that
 * ship, and sets the login item. Paths go to the Core only from here.
 *
 *   saveBundle      save dialog (Desktop) -> diagnostics.saveBundle (a .zip)
 *   exportProfile   the ticked parts; save dialog (Documents\ShowSteward) -> settings.exportProfile
 *   pickProfile     open dialog -> settings.inspectProfile; the file is kept for this window
 *   importProfile   the kept file -> settings.importProfile
 *   saveNotices     save dialog (Documents) -> every notice in one text file, written here
 *   saveImportList  save dialog (Documents) -> settingsImport.listText, written here (decision record 39)
 *   saveQuotes      save dialog (Downloads, quotes.csv) -> quotes.saveCsv, which the Core writes (S-52)
 *   chooseBackupFolder  folder dialog (Documents\ShowSteward backups, made only if chosen) -> backups.setFolder (S-60, decision 67)
 *   pickBackup      open dialog (.showsteward-backup) -> backups.inspectPath; nothing changes (X-21, W-28, decision 67)
 *   saveGiveaways   save dialog (Downloads, giveaways-<date>.csv) -> giveaways.saveCsv, which the Core writes (S-62, decision 68)
 *   signInHomeAssistant  homeAssistant.signIn -> Home Assistant's own sign-in page, opened in the browser (S-54). The page
 *                   names only the address it checked; the sign-in page's address goes from the Core to the browser only
 *   openSite        a component's website, from this process's own list (never an address from the page)
 *   setStartup      the login item (Windows: ShowSteward --background; Mac: an ordinary login item,
 *                   and main.ts starts in the background when macOS opened it at login)
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { app, BrowserWindow, dialog, shell, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { IpcClient } from "@showsteward/core/ipc-client";
import { BACKUP_EXTENSION, exportChoiceSchema, themeFont, type AppContract } from "@showsteward/protocol";
import type { BridgeResponse } from "./api.js";
import {
  appLinkUrl,
  appPluginUrl,
  APP_PAGE_CHANNELS,
  BACKUP_FOLDER_NAME,
  isAppLink,
  isAppPluginLink,
  isAppOpenable,
  PROFILE_EXTENSION,
  type AboutInfo,
  type BundleSaved,
  type Notice,
  type Notices,
  type ProfilePicked,
  type SavedFile,
  type StartupState,
} from "./app-pages-api.js";
import { folderWords } from "./packages-host.js";
import { handle, refuse, stopHandling } from "./trusted.js";
import { STARTUP_NAME, windowsStartup } from "./startup-entry.js";
import { BUILD_INFO_FILE, COMPONENTS_FILE, type BuildInfo, type ComponentsFile, type ShippedComponent } from "../notices/components.js";

export interface AppPagesHostDeps {
  dataRoot: string;
  /** apps/desktop in development; the app's own folder when installed. */
  appDir: string;
  /** The built-in fonts and sounds (with the fonts' licences). */
  builtInAssetsDir: string;
  /** THIRD-PARTY-NOTICES.md as it ships. */
  noticesFile: string;
  /** ShowSteward's own LICENSE.md as it ships (resources when packaged, the repository root from source). */
  licenceFile: string;
  /** Where the build wrote build-info.json and third-party-components.json (the app's dist folder). */
  buildDir: string;
  /** Where Electron's LICENSE and LICENSES.chromium.html are. */
  electronDir: string;
}

const ok = (result: unknown): BridgeResponse => ({ ok: true, result });

const SYSTEM_NAMES: Readonly<Record<string, string>> = { win32: "Windows", darwin: "macOS", linux: "Linux" };

/** "20261218-1904" for file names. */
const fileStamp = (d: Date): string =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;

/** "2026-12-22", this computer's date, for file names. */
const localDate = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "Baloo 2" from "baloo-2-OFL.txt". */
const fontName = (file: string): string => {
  const id = file.replace(/-OFL\.txt$/i, "");
  return themeFont(id)?.name ?? id;
};

/** Shown first, in this order (X-15's mock-up); the rest follow by name. */
const FIRST = ["electron", "react", "react-dom", "ffmpeg"];
const FFMPEG_SITE = "https://ffmpeg.org/";

interface NoticeList {
  notices: Notices;
  /** Websites by notice id. */
  sites: Map<string, string>;
}

async function readNotices(deps: AppPagesHostDeps): Promise<NoticeList> {
  const items: Notice[] = [];
  const sites = new Map<string, string>();
  const text = async (file: string): Promise<string | null> => readFile(file, "utf8").catch(() => null);
  const listed = await text(path.join(deps.buildDir, COMPONENTS_FILE));
  let components: ShippedComponent[] = [];
  try {
    if (listed !== null) components = (JSON.parse(listed) as ComponentsFile).components ?? [];
  } catch {
    components = [];
  }
  // Electron's licence as it ships beside the program, when it is there; the npm package's otherwise.
  const electronLicence = (await text(path.join(deps.electronDir, "LICENSE.electron.txt"))) ?? (await text(path.join(deps.electronDir, "LICENSE")));
  for (const c of components) {
    items.push({
      id: c.id,
      title: c.name === "electron" ? "Electron" : c.name,
      version: c.version || null,
      what: c.what,
      licence: c.licence,
      text: c.name === "electron" && electronLicence !== null ? electronLicence : c.text,
      site: c.homepage !== null,
    });
    if (c.homepage) sites.set(c.id, c.homepage);
  }
  if (!components.some((c) => c.name === "electron") && electronLicence !== null)
    items.push({
      id: "electron",
      title: "Electron",
      version: process.versions.electron ?? null,
      what: "The window and desktop shell",
      licence: "MIT",
      text: electronLicence,
      site: false,
    });
  const shipped = await text(deps.noticesFile);
  if (shipped !== null) {
    items.push({
      id: "ffmpeg",
      title: "FFmpeg",
      version: null,
      what: "Converting the files you add, and where to get its source",
      licence: "LGPL",
      text: shipped,
      site: true,
    });
    sites.set("ffmpeg", FFMPEG_SITE);
  }
  // The tray helper's Rust libraries, listed when ShowSteward is packaged; a copy run from source has no list.
  const tray = await text(path.join(path.dirname(deps.noticesFile), "TRAY-HELPER-LICENCES.txt"));
  if (tray !== null)
    items.push({
      id: "tray-helper",
      title: "Tray helper's libraries",
      version: null,
      what: "The small Rust program that draws the icon by the clock",
      licence: "MIT, Apache 2.0 and similar",
      text: tray,
      site: false,
    });
  const mixer = await text(path.join(path.dirname(deps.noticesFile), "MIXER-LICENCES.txt"));
  if (mixer !== null)
    items.push({
      id: "mixer-engine",
      title: "Mixer's libraries",
      version: null,
      what: "The small Rust program that mixes your sound, with noise removal from RNNoise",
      licence: "MIT, BSD and similar",
      text: mixer,
      site: false,
    });
  const fonts = (await readdir(deps.builtInAssetsDir).catch(() => [] as string[])).filter((f) => /-OFL\.txt$/i.test(f)).sort();
  for (const file of fonts) {
    const licence = await text(path.join(deps.builtInAssetsDir, file));
    if (licence !== null)
      items.push({
        id: `font-${file}`,
        title: `${fontName(file)} font`,
        version: null,
        what: "Type used by the built-in themes and animations",
        licence: "OFL 1.1",
        text: licence,
        site: false,
      });
  }
  const rank = (n: Notice): number => {
    const at = FIRST.indexOf(n.id);
    return at >= 0 ? at : n.id.startsWith("font-") ? FIRST.length : FIRST.length + 1;
  };
  items.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
  const own = await text(deps.licenceFile);
  return { notices: { items, chromium: existsSync(path.join(deps.electronDir, "LICENSES.chromium.html")), own }, sites };
}

/** "Save all notices as a text file": every notice, one after another, in plain text. */
export function noticesText(notices: Notices, version: string): string {
  const rule = "=".repeat(72);
  const parts = [
    `ShowSteward ${version}: third-party licences and notices`,
    "ShowSteward is built on the work of other people, listed here with thanks. Each component stays under its own licence.",
  ];
  for (const n of notices.items) {
    parts.push(
      [
        rule,
        `${n.title}${n.version ? ` ${n.version}` : ""} (${n.licence})`,
        n.what,
        rule,
        "",
        n.text || `No licence file ships with it. Its stated licence is ${n.licence}.`,
      ].join("\n"),
    );
  }
  if (notices.chromium) parts.push([rule, "Chromium", "Its licences ship beside the app as LICENSES.chromium.html.", rule].join("\n"));
  return `${parts.join("\n\n")}\n`;
}

/** S-24's "built" date, from the build's own file (never the time the app started). */
async function builtAt(buildDir: string): Promise<string | null> {
  try {
    const info = JSON.parse(await readFile(path.join(buildDir, BUILD_INFO_FILE), "utf8")) as BuildInfo;
    return typeof info.builtAt === "string" && !Number.isNaN(Date.parse(info.builtAt)) ? info.builtAt : null;
  } catch {
    return null;
  }
}

/** Where a file is, in words ("your Downloads folder", "the folder Shared"). */
function fromWords(file: string): string {
  const dir = path.resolve(path.dirname(file)).toLowerCase();
  const known: [Parameters<typeof app.getPath>[0], string][] = [
    ["downloads", "your Downloads folder"],
    ["desktop", "your Desktop"],
    ["documents", "your Documents folder"],
  ];
  for (const [name, words] of known) {
    try {
      if (path.resolve(app.getPath(name)).toLowerCase() === dir) return words;
    } catch {
      // That folder does not exist on this system.
    }
  }
  return `the folder ${path.basename(path.dirname(file)) || path.dirname(file)}`;
}

export function startAppPagesHost(client: IpcClient<AppContract>, deps: AppPagesHostDeps): () => void {
  let lastBundle: string | null = null;
  const picked = new WeakMap<WebContents, string>();

  /** The login item: Windows starts ShowSteward in the background (tray only); Electron's own entry otherwise. */
  const loginArgs = (): string[] => (app.isPackaged ? ["--background"] : [deps.appDir, "--background"]);
  const startupState = (): StartupState => {
    const supported = process.platform === "win32" || process.platform === "darwin";
    if (!supported) return { supported, on: false, offInSystem: false, development: !app.isPackaged };
    const settings = app.getLoginItemSettings();
    const found = process.platform === "win32" ? windowsStartup(settings, process.execPath) : { on: settings.openAtLogin, offInSystem: false };
    return { supported, ...found, development: !app.isPackaged };
  };

  const parentOf = (event: IpcMainInvokeEvent): BrowserWindow | null => BrowserWindow.fromWebContents(event.sender);

  handle(APP_PAGE_CHANNELS.about, async () => {
    const about: AboutInfo = {
      version: app.getVersion(),
      system: SYSTEM_NAMES[process.platform] ?? process.platform,
      arch: process.arch,
      electron: process.versions.electron ?? "",
      chrome: process.versions.chrome ?? "",
      node: process.versions.node,
      installed: app.isPackaged,
      builtAt: await builtAt(deps.buildDir),
    };
    return ok(about);
  });

  let sites = new Map<string, string>();
  handle(APP_PAGE_CHANNELS.notices, async () => {
    const list = await readNotices(deps);
    sites = list.sites;
    return ok(list.notices);
  });

  handle(APP_PAGE_CHANNELS.openSite, async (_event, id) => {
    if (typeof id !== "string") return refuse("bad_request", "Say which component.");
    if (!sites.has(id)) sites = (await readNotices(deps)).sites;
    const site = sites.get(id);
    if (!site || !/^https?:\/\//.test(site)) return refuse("not_found", "That component has no website listed.");
    await shell.openExternal(site);
    return ok(null);
  });

  handle(APP_PAGE_CHANNELS.saveNotices, async (event) => {
    const options = {
      title: "Save all notices",
      defaultPath: path.join(app.getPath("documents"), "ShowSteward third-party notices.txt"),
      filters: [{ name: "Text", extensions: ["txt"] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (chosen.canceled || !chosen.filePath) return ok(null);
    const file = /\.txt$/i.test(chosen.filePath) ? chosen.filePath : `${chosen.filePath}.txt`;
    await writeFile(file, noticesText((await readNotices(deps)).notices, app.getVersion()), "utf8");
    const saved: SavedFile = { name: path.basename(file), folder: folderWords(path.dirname(file), app.getPath("home")) };
    return ok(saved);
  });

  handle(APP_PAGE_CHANNELS.saveImportList, async (event, session) => {
    if (session !== undefined && (typeof session !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(session))) return refuse("bad_request", "Say which import.");
    const list = await client.request("settingsImport.listText", session === undefined ? {} : { session });
    const from = list.source === "firebot" ? "Firebot" : "Intermission V1";
    const options = {
      title: "Save the list",
      defaultPath: path.join(app.getPath("documents"), `ShowSteward - brought across from ${from}.txt`),
      filters: [{ name: "Text", extensions: ["txt"] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (chosen.canceled || !chosen.filePath) return ok(null);
    const file = /\.txt$/i.test(chosen.filePath) ? chosen.filePath : `${chosen.filePath}.txt`;
    await writeFile(file, list.text, "utf8");
    const saved: SavedFile = { name: path.basename(file), folder: folderWords(path.dirname(file), app.getPath("home")) };
    return ok(saved);
  });

  handle(APP_PAGE_CHANNELS.signInHomeAssistant, async (_event, address) => {
    if (typeof address !== "string" || address === "" || address.length > 300) return refuse("bad_request", "Say which Home Assistant.");
    const started = await client.request("homeAssistant.signIn", { address }, { timeoutMs: 45_000 });
    if (!started.ok || !started.url) return ok({ ok: false, reason: started.reason ?? "Home Assistant's sign-in page couldn't be opened." });
    // Only Home Assistant's own sign-in page, on the address the Core checked: never anything else from this channel.
    let page: URL;
    try {
      page = new URL(started.url);
    } catch {
      return ok({ ok: false, reason: "Home Assistant's sign-in page couldn't be opened." });
    }
    if ((page.protocol !== "http:" && page.protocol !== "https:") || page.pathname !== "/auth/authorize" || page.username || page.password)
      return ok({ ok: false, reason: "Home Assistant's sign-in page couldn't be opened." });
    await shell.openExternal(page.href);
    return ok({ ok: true, reason: null });
  });

  handle(APP_PAGE_CHANNELS.saveQuotes, async (event) => {
    const options = {
      title: "Save the quotes",
      defaultPath: path.join(app.getPath("downloads"), "quotes.csv"),
      filters: [{ name: "CSV file", extensions: ["csv"] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (chosen.canceled || !chosen.filePath) return ok(null);
    const file = /\.csv$/i.test(chosen.filePath) ? chosen.filePath : `${chosen.filePath}.csv`;
    const { count } = await client.request("quotes.saveCsv", { path: file }, { timeoutMs: 60_000 });
    return ok({ name: path.basename(file), folder: folderWords(path.dirname(file), app.getPath("home")), count });
  });

  // S-60 "Choose a folder…" (decision 67): the folder dialog opens on Documents\ShowSteward backups. The folder is made so
  // the dialog can open in it, and taken away again (only when it is still empty) unless it is the one chosen.
  handle(APP_PAGE_CHANNELS.chooseBackupFolder, async (event) => {
    const current = await client.request("backups.get", {}).catch(() => null);
    const offered = path.join(app.getPath("documents"), BACKUP_FOLDER_NAME);
    const made = current?.schedule.folder
      ? false
      : !existsSync(offered) &&
        (await mkdir(offered, { recursive: true }).then(
          () => true,
          () => false,
        ));
    const options = {
      title: "Choose a folder for your backups",
      defaultPath: current?.schedule.folder ?? offered,
      properties: ["openDirectory" as const, "createDirectory" as const],
    };
    const parent = parentOf(event);
    let folder: string | null = null;
    try {
      const chosen = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
      folder = chosen.canceled ? null : (chosen.filePaths[0] ?? null);
    } finally {
      // An offered folder nobody chose goes again; one with anything in it is somebody's and stays.
      const same = (a: string, b: string): boolean =>
        process.platform === "win32" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);
      if (
        made &&
        (folder === null || !same(folder, offered)) &&
        (await readdir(offered).then(
          (names) => names.length === 0,
          () => false,
        ))
      )
        await rmdir(offered).catch(() => undefined);
    }
    if (folder === null) return ok(null);
    return ok(await client.request("backups.setFolder", { path: folder }, { timeoutMs: 60_000 }));
  });

  // X-21 and W-28 "Choose a file…" (decision 67): the Core checks the file's header; nothing changes until Replace everything.
  handle(APP_PAGE_CHANNELS.pickBackup, async (event, found) => {
    if (found === true) {
      // The path is the one the Core found itself, never one from the page.
      const newest = (await client.request("backups.list", {}, { timeoutMs: 60_000 })).found;
      return ok(newest ? await client.request("backups.inspectPath", { path: newest.path }, { timeoutMs: 10 * 60_000 }) : null);
    }
    const folder = (await client.request("backups.get", {}).catch(() => null))?.schedule.folder ?? null;
    const options = {
      title: "Choose a ShowSteward backup",
      ...(folder && existsSync(folder) ? { defaultPath: folder } : {}),
      properties: ["openFile" as const],
      filters: [{ name: "ShowSteward backup", extensions: [BACKUP_EXTENSION.slice(1)] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const file = chosen.filePaths[0];
    if (chosen.canceled || !file) return ok(null);
    return ok(await client.request("backups.inspectPath", { path: file }, { timeoutMs: 10 * 60_000 }));
  });

  handle(APP_PAGE_CHANNELS.saveGiveaways, async (event) => {
    const options = {
      title: "Export entrants and winners",
      // S-62's toast: "Saved giveaways-2026-12-22.csv in Downloads". The date is this computer's own.
      defaultPath: path.join(app.getPath("downloads"), `giveaways-${localDate(new Date())}.csv`),
      filters: [{ name: "CSV file", extensions: ["csv"] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (chosen.canceled || !chosen.filePath) return ok(null);
    const file = /\.csv$/i.test(chosen.filePath) ? chosen.filePath : `${chosen.filePath}.csv`;
    const saved = await client.request("giveaways.saveCsv", { path: file }, { timeoutMs: 60_000 });
    if (!saved.ok) return ok({ ok: false, reason: saved.reason });
    return ok({ ok: true, name: path.basename(file), folder: folderWords(path.dirname(file), app.getPath("home")), rows: saved.rows, message: saved.message });
  });

  handle(APP_PAGE_CHANNELS.openLink, async (_event, link) => {
    if (!isAppLink(link)) return refuse("bad_request", "That is not a link ShowSteward opens.");
    if (isAppPluginLink(link)) {
      // Plugins are published with a release. Run from source, there is no release to match.
      if (!app.isPackaged)
        return refuse("bad_request", "This copy of ShowSteward was not installed from a release, so there is no plugin made for it to download.");
      await shell.openExternal(appPluginUrl(link, app.getVersion()));
      return ok(null);
    }
    const url = appLinkUrl(link, process.platform);
    if (!url) return refuse("bad_request", "This computer has no such settings page.");
    await shell.openExternal(url);
    return ok(null);
  });

  handle(APP_PAGE_CHANNELS.open, async (_event, what) => {
    if (!isAppOpenable(what)) return refuse("bad_request", "That is not something ShowSteward opens.");
    if (what === "scheduled-backups") {
      // The folder the Core has (S-60), never one named by the page; it is not made here when it is missing.
      const folder = (await client.request("backups.get", {})).schedule.folder;
      if (folder === null) return refuse("not_found", "Choose a folder for your backups first.");
      if (!existsSync(folder)) return refuse("not_found", `${folder} can't be found.`);
      return (await shell.openPath(folder)) ? refuse("internal", "ShowSteward could not open it.") : ok(null);
    }
    const target =
      what === "logs"
        ? path.join(deps.dataRoot, "logs")
        : what === "backups"
          ? path.join(deps.dataRoot, "settings", "backups")
          : what === "settings"
            ? path.join(deps.dataRoot, "settings")
            : path.join(deps.electronDir, "LICENSES.chromium.html");
    if (what !== "chromium-licences") await mkdir(target, { recursive: true }).catch(() => undefined);
    const problem = await shell.openPath(target);
    return problem ? refuse("internal", "ShowSteward could not open it.") : ok(null);
  });

  handle(APP_PAGE_CHANNELS.startup, () => ok(startupState()));

  handle(APP_PAGE_CHANNELS.setStartup, (_event, on) => {
    if (typeof on !== "boolean") return refuse("bad_request", "Say on or off.");
    if (process.platform === "win32") {
      app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: loginArgs(), name: STARTUP_NAME });
    } else if (process.platform === "darwin") {
      app.setLoginItemSettings({ openAtLogin: on });
    } else {
      return refuse("unavailable", "Starting with the computer is not offered on this system.");
    }
    return ok(startupState());
  });

  handle(APP_PAGE_CHANNELS.saveBundle, async (event) => {
    const options = {
      title: "Save a support bundle",
      defaultPath: path.join(lastBundle ? path.dirname(lastBundle) : app.getPath("desktop"), `showsteward-support-${fileStamp(new Date())}.zip`),
      filters: [{ name: "Support bundle", extensions: ["zip"] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (chosen.canceled || !chosen.filePath) return ok(null);
    const file = chosen.filePath.toLowerCase().endsWith(".zip") ? chosen.filePath : `${chosen.filePath}.zip`;
    const result = await client.request("diagnostics.saveBundle", { path: file }, { timeoutMs: 60_000 });
    if (result.saved) lastBundle = file;
    const saved: BundleSaved = { result, name: path.basename(file), folder: folderWords(path.dirname(file), app.getPath("home")) };
    return ok(saved);
  });

  handle(APP_PAGE_CHANNELS.showBundle, () => {
    if (!lastBundle) return refuse("not_found", "No support bundle has been saved yet.");
    shell.showItemInFolder(lastBundle);
    return ok(null);
  });

  handle(APP_PAGE_CHANNELS.exportProfile, async (event, choice) => {
    const parsed = exportChoiceSchema.safeParse(choice);
    if (!parsed.success || parsed.data.parts.length === 0) return refuse("bad_request", "Tick at least one part of your set-up to export.");
    // Documents\ShowSteward when it is there (the Core makes it when a file is saved in it); Documents otherwise.
    const own = path.join(app.getPath("documents"), "ShowSteward");
    const folder = existsSync(own) ? own : app.getPath("documents");
    const day = new Date().toISOString().slice(0, 10);
    // S-25: the file is named after the profile ("Main.showsteward-profile"), the one chosen or the one in use.
    const profiles = await client.request("profiles.get", {}).catch(() => null);
    const wanted = profiles?.profiles.find((p) => (parsed.data.profile === undefined ? p.inUse : p.id === parsed.data.profile));
    // eslint-disable-next-line no-control-regex -- what Windows refuses in a file name goes
    const fileName = wanted?.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim() || `ShowSteward set-up ${day}`;
    const options = {
      title: "Export a profile",
      defaultPath: path.join(folder, `${fileName}${PROFILE_EXTENSION}`),
      filters: [{ name: "ShowSteward set-up", extensions: [PROFILE_EXTENSION.slice(1)] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (chosen.canceled || !chosen.filePath) return ok(null);
    const { parts, files, profile } = parsed.data;
    // Files can take a while to pack.
    const result = await client.request(
      "settings.exportProfile",
      { path: chosen.filePath, parts, files, ...(profile !== undefined ? { profile } : {}) },
      { timeoutMs: files ? 10 * 60_000 : 60_000 },
    );
    const saved: SavedFile = { name: path.basename(result.path), folder: folderWords(path.dirname(result.path), app.getPath("home")) };
    return ok(saved);
  });

  handle(APP_PAGE_CHANNELS.pickProfile, async (event) => {
    const options = {
      title: "Import a profile",
      properties: ["openFile" as const],
      filters: [{ name: "ShowSteward set-up", extensions: [PROFILE_EXTENSION.slice(1)] }],
    };
    const parent = parentOf(event);
    const chosen = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const file = chosen.filePaths[0];
    picked.delete(event.sender);
    if (chosen.canceled || !file) return ok(null);
    const inspection = await client.request("settings.inspectProfile", { path: file }, { timeoutMs: 60_000 });
    picked.set(event.sender, file);
    const result: ProfilePicked = { name: path.basename(file), from: fromWords(file), inspection };
    return ok(result);
  });

  handle(APP_PAGE_CHANNELS.importProfile, async (event, viewers, shared) => {
    const file = picked.get(event.sender);
    if (!file) return refuse("bad_request", "Choose a file to import first.");
    picked.delete(event.sender);
    // Every picture, video and sound in it is opened and saved again, which takes a while for long videos.
    return ok(await client.request("settings.importProfile", { path: file, viewers: viewers === true, shared: shared === true }, { timeoutMs: 60 * 60_000 }));
  });

  return () => stopHandling(Object.values(APP_PAGE_CHANNELS));
}
