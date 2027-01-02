/**
 * The Studio's App pages through the bridge (S-02 General, S-23 Diagnostics, S-24 About and
 * support, S-25 Backups and moving): the page's `window.showsteward.appPages`. Like animation
 * packages (packages-api.ts), anything with a file or folder is the window process's job: it shows
 * its own save and open dialogs, opens only its own folders, and hands the Core the path. A page
 * never names a path, a folder or a web address; it picks from the fixed lists below.
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type {
  BackupChosen,
  BackupsState,
  ExportChoice,
  LightsResult,
  ProfileImportResult,
  ProfileInspection,
  SupportBundleResult,
} from "@showsteward/protocol";

/** The Electron IPC channels. Fixed names; the preload repeats them (it cannot import). */
export const APP_PAGE_CHANNELS = {
  about: "showsteward:app-about",
  notices: "showsteward:app-notices",
  openLink: "showsteward:app-open-link",
  open: "showsteward:app-open",
  startup: "showsteward:app-startup",
  setStartup: "showsteward:app-set-startup",
  saveBundle: "showsteward:app-save-bundle",
  showBundle: "showsteward:app-show-bundle",
  exportProfile: "showsteward:app-export-profile",
  pickProfile: "showsteward:app-pick-profile",
  importProfile: "showsteward:app-import-profile",
  saveNotices: "showsteward:app-save-notices",
  openSite: "showsteward:app-open-site",
  saveImportList: "showsteward:app-save-import-list",
  saveQuotes: "showsteward:app-save-quotes",
  saveGiveaways: "showsteward:app-save-giveaways",
  signInHomeAssistant: "showsteward:app-ha-sign-in",
  chooseBackupFolder: "showsteward:app-choose-backup-folder",
  pickBackup: "showsteward:app-pick-backup",
} as const;

/** S-60: the folder dialog opens on this folder in Documents, made only if it is chosen (decision 67). */
export const BACKUP_FOLDER_NAME = "ShowSteward backups";

/** A set-up (profile) file, as the Core's settings/profile.ts names it. */
export const PROFILE_EXTENSION = ".showsteward-profile";

/** S-24 "Support ShowSteward": the one donation link (decision 32's page, and nowhere else). */
export const DONATION_URL = "https://ko-fi.com/comedymonkey";

/**
 * The web addresses a page may ask to open in the browser, by name (S-24). "View the source" is
 * the public repository (decision 89).
 */
export const APP_LINKS = {
  donate: DONATION_URL,
  whatsNew: "https://showsteward.com/whats-new",
  guides: "https://showsteward.com/guides",
  youtube: "https://www.youtube.com/@ShowSteward",
  report: "https://showsteward.com/report",
  licence: "https://showsteward.com/licence",
  source: "https://github.com/CortexMeshLtd/showsteward",
  privacy: "https://showsteward.com/privacy",
  /** X-16 "Get the latest OBS". */
  obsDownload: "https://obsproject.com/download",
} as const;
/**
 * The computer's own settings pages a page may ask to open, by name, for each system: S-32's
 * "Open microphone settings" (decision record 40). Not offered on a system without one.
 */
export const APP_SYSTEM_LINKS = {
  microphoneSettings: {
    win32: "ms-settings:privacy-microphone",
    darwin: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  },
  /**
   * S-21's "Open Stream Deck": Elgato's deep link to a plugin (Stream Deck 6.5 and later, and the
   * plugin needs 7.1), which brings the Stream Deck app to the front. Stream Deck runs on these two only.
   */
  streamDeckApp: {
    win32: "streamdeck://plugins/message/com.showsteward.streamdeck",
    darwin: "streamdeck://plugins/message/com.showsteward.streamdeck",
  },
} as const satisfies Record<string, Readonly<Record<string, string>>>;
/**
 * S-21's "Get the plugin": the deck plugins, published beside each release's installers and made for
 * that release (docs/v2/release.md), so the address has this copy's own version in it.
 */
export const APP_PLUGIN_FILES = { streamDeckPlugin: "streamDeckPlugin", loupedeckPlugin: "lplug4" } as const;
export type AppPluginLink = keyof typeof APP_PLUGIN_FILES;
export const isAppPluginLink = (name: unknown): name is AppPluginLink => typeof name === "string" && Object.hasOwn(APP_PLUGIN_FILES, name);
export const appPluginUrl = (link: AppPluginLink, version: string): string =>
  `https://dl.showsteward.com/ShowSteward-${encodeURIComponent(version)}.${APP_PLUGIN_FILES[link]}`;

export type AppSystemLink = keyof typeof APP_SYSTEM_LINKS;
export type AppLink = keyof typeof APP_LINKS | keyof typeof APP_SYSTEM_LINKS | AppPluginLink;

/** Where a link goes on this system, or null when it has none here. */
export function appLinkUrl(link: Exclude<AppLink, AppPluginLink>, platform: string): string | null {
  if (Object.hasOwn(APP_LINKS, link)) return APP_LINKS[link as keyof typeof APP_LINKS];
  const perSystem: Readonly<Record<string, string>> = APP_SYSTEM_LINKS[link as keyof typeof APP_SYSTEM_LINKS];
  return Object.hasOwn(perSystem, platform) ? (perSystem[platform] ?? null) : null;
}

/**
 * What a page may ask to open on this computer: ShowSteward's own folders, the scheduled backups' folder (S-60's Open
 * folder: the one the Core has, never a path from the page), and Chromium's licences.
 */
export const APP_OPENABLE = ["logs", "settings", "backups", "scheduled-backups", "chromium-licences"] as const;
export type AppOpenable = (typeof APP_OPENABLE)[number];

export const isAppLink = (name: unknown): name is AppLink =>
  typeof name === "string" && (Object.hasOwn(APP_LINKS, name) || Object.hasOwn(APP_SYSTEM_LINKS, name) || isAppPluginLink(name));
export const isAppOpenable = (name: unknown): name is AppOpenable => typeof name === "string" && (APP_OPENABLE as readonly string[]).includes(name);

/** S-24's version line and "Copy version details". */
export interface AboutInfo {
  version: string;
  /** "Windows", "macOS" or "Linux". */
  system: string;
  arch: string;
  electron: string;
  chrome: string;
  node: string;
  /** False when run from source (pnpm dev). */
  installed: boolean;
  /** ISO 8601: when this copy was built (written by the build, dist/build-info.json); null when that file is missing. */
  builtAt: string | null;
}

/**
 * One of X-15's components: a package that ships in the app (listed at build time from
 * node_modules, notices/components.ts), FFmpeg, or a built-in font, with its licence text as it ships.
 */
export interface Notice {
  id: string;
  title: string;
  /** "19.3.1"; null when there is no single version (FFmpeg differs by system, fonts). */
  version: string | null;
  /** What it is for, in a few words. */
  what: string;
  /** As stated: "MIT", "OFL 1.1", "(MIT OR Apache-2.0)". */
  licence: string;
  /** The licence and notice files as they ship; "" when the package ships none. */
  text: string;
  /** It has a website the window process can open (openSite). */
  site: boolean;
}

export interface Notices {
  items: Notice[];
  /** Chromium's licences ship beside the app as one large web page; it opens in the browser. */
  chromium: boolean;
  /** ShowSteward's own LICENSE.md, word for word; null when it is not beside this copy. */
  own: string | null;
}

/** S-02 "Start with Windows" (on a Mac, "Open at login"). */
export interface StartupState {
  /** False where the system has no login items (Linux). */
  supported: boolean;
  on: boolean;
  /** Turned off in Task Manager's Startup apps (Windows): ShowSteward's entry is there but will not run. */
  offInSystem: boolean;
  /** Run from source: starting with the computer starts this development copy. */
  development: boolean;
}

/** "Saved to Desktop": where a file went, in words, and its own name. */
export interface SavedFile {
  name: string;
  folder: string;
}

/** S-62 "Export entrants and winners": the file saved and how many rows, or why it wasn't. */
export type GiveawaysSaved = (SavedFile & { ok: true; rows: number; message: string }) | { ok: false; reason: string };

export interface BundleSaved extends SavedFile {
  result: SupportBundleResult;
}

export interface ProfilePicked {
  name: string;
  /** "your Downloads folder". */
  from: string;
  inspection: ProfileInspection;
}

export interface AppPagesBridge {
  about(): Promise<AboutInfo>;
  /** X-15: the notices that ship with ShowSteward, read from its own files. */
  notices(): Promise<Notices>;
  /** Opens one of APP_LINKS in the browser, or one of APP_SYSTEM_LINKS in the computer's settings. */
  openLink(link: AppLink): Promise<void>;
  /** Opens one of ShowSteward's folders in the file manager, or Chromium's licences. */
  open(what: AppOpenable): Promise<void>;
  startup(): Promise<StartupState>;
  setStartup(on: boolean): Promise<StartupState>;
  /** S-23 "Create bundle": the save dialog (on the Desktop), then the Core writes the zip. Null when cancelled. */
  saveBundle(): Promise<BundleSaved | null>;
  /** Shows the last bundle saved in the file manager. */
  showBundle(): Promise<void>;
  /** S-25 "Export": the ticked parts; the save dialog (in Documents\ShowSteward), then the Core writes it. Null when cancelled. */
  exportProfile(choice: ExportChoice): Promise<SavedFile | null>;
  /** S-25 "Choose a file": the open dialog, then the Core checks it. Nothing changes yet. Null when cancelled. */
  pickProfile(): Promise<ProfilePicked | null>;
  /**
   * S-25: imports the file this window last picked as a new profile (S-02), with its quotes and viewer points or
   * without (`viewers`), and with the settings every profile shares, replacing yours, or without (`shared`).
   */
  importProfile(viewers: boolean, shared: boolean): Promise<ProfileImportResult>;
  /** X-15 "Save all notices as a text file": the save dialog (in Documents), then the window process writes it. Null when cancelled. */
  saveNotices(): Promise<SavedFile | null>;
  /** X-15 "Project website": opens the website of one of notices()'s items, by its id; the address comes from the window process's own list. */
  openSite(id: string): Promise<void>;
  /**
   * W-22, W-25, S-30 "Save the list": what came across from another app and what didn't, as a text
   * file. `session`: the import being checked (settingsImport.read's); without it, the last import.
   * The save dialog (in Documents), then the window process writes the Core's text. Null when cancelled.
   */
  saveImportList(session?: string): Promise<SavedFile | null>;
  /** S-52 "Save as CSV": the save dialog (in Downloads, quotes.csv), then the Core writes every quote to it. Null when cancelled. */
  saveQuotes(): Promise<(SavedFile & { count: number }) | null>;
  /**
   * S-62 "Export entrants and winners": the save dialog (in Downloads, giveaways-<date>.csv), then the Core writes
   * every giveaway in History, who entered and who won (decision 68). Null when cancelled.
   */
  saveGiveaways(): Promise<GiveawaysSaved | null>;
  /**
   * S-54 "Sign in with Home Assistant": the window process asks the Core to start signing in at this address
   * (homeAssistant.signIn) and opens Home Assistant's own sign-in page in the browser. The page never sees that
   * page's address. The sign-in finishes in the browser, and arrives on homeAssistant.state.
   */
  signInHomeAssistant(address: string): Promise<LightsResult>;
  /**
   * S-60 "Choose a folder…" (decision 67): the system's folder dialog, opening on Documents\ShowSteward backups (made
   * only if it is chosen), then backups.setFolder with the path. The page never names a path. Null when cancelled;
   * the Core's refusal ("… can't be found") is thrown in its words.
   */
  chooseBackupFolder(): Promise<BackupsState | null>;
  /**
   * X-21 and W-28 "Choose a file…" (decision 67): the system's open dialog, showing .showsteward-backup files, then
   * backups.inspectPath with the path. Nothing changes. The page never names a path. Null when cancelled.
   * `found`: W-28's "We found a backup": no dialog; the newest backup the Core found in the usual places (backups.list), by
   * the path the Core gave this process. Null when it found none.
   */
  pickBackup(found?: boolean): Promise<BackupChosen | null>;
}
