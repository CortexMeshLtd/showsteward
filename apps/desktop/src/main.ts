/**
 * The window process (Electron main). Thin: it finds or starts the Core, shows the window, and
 * forwards the page's bridge calls to the Core. It runs only while a window is open; closing the
 * last window ends this process, and the Core and its tray icon keep running.
 *
 *   ShowSteward.exe                 find or start the Core, then open the window (or focus the open one)
 *   ShowSteward.exe --background    find or start the Core, open nothing, exit (start with the computer)
 *   ShowSteward.exe --quit-backup   open nothing; ask "A backup is being made", then quit ShowSteward (the Core starts it so,
 *                                   for the tray's Quit with no window open while a backup is being made; decision 67)
 *   ShowSteward.exe --studio        as the first, but the Studio opens instead (the tray's "Open Studio")
 *   ShowSteward.exe --compact       as the first, but the dashboard opens as the compact strip, or the
 *                                   open one becomes it (the tray's "Compact mode", D-03)
 *   ShowSteward.exe <file>.showsteward-anim   as the first, but the Studio opens on Import with that file
 *                                   (a double-clicked shared animation; on a Mac the file comes as the
 *                                   'open-file' event; see window/open-file.ts)
 *
 * Development: `electron apps/desktop` (see scripts/dev.mjs). Environment:
 *   (a packaged copy ignores all but SHOWSTEWARD_DATA_DIR and SHOWSTEWARD_COUNTRY here: window/installed-environment.ts)
 *   SHOWSTEWARD_DATA_DIR      data root, for this process and the Core it starts (default: Electron's userData)
 *   SHOWSTEWARD_TRAY_HELPER   the tray helper program (default: beside the app, or the cargo build in development)
 *   SHOWSTEWARD_CORE_ENTRY    the Core's entry script (default: @showsteward/core's dist/app/main.js)
 *   SHOWSTEWARD_COUNTRY       the country donations start in the currency of, two letters (default: the computer's region settings)
 *   SHOWSTEWARD_UPDATE_URL    an update feed to use (development and tests; see updates/policy.ts)
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, globalShortcut, Menu, nativeTheme, Notification, screen, session, shell } from "electron";
import type { UpdatesSettings, WindowsSettings } from "@showsteward/core";
import { ipcEndpoint, ipcKeyFile } from "@showsteward/core/ipc-client";
import { createFileLogStorage, createRedactor, WINDOW_LOG_FILES } from "@showsteward/core/log-files";
import {
  firstUpdateChannel,
  parseNotificationPrefs,
  readAppearance,
  routeNotice,
  warningKey,
  webPlayerInTests,
  webPlayerTestOrigin,
} from "@showsteward/protocol";
import { isWindowRoute } from "./bridge/allow-list.js";
import { BRIDGE_CHANNELS } from "./bridge/api.js";
import { createFileGrants } from "./bridge/file-grants.js";
import {
  onNewPage,
  startBridgeHost,
  startCompactHost,
  startExtraWindowsHost,
  startFilesHost,
  startSettleHost,
  startTextSizeHost,
  startUpdatesHost,
  startWindowsHost,
} from "./bridge/host.js";
import { startAppPagesHost } from "./bridge/app-pages-host.js";
import { startMusicHost } from "./bridge/music-host.js";
import { startLookPreviewHost } from "./look-preview/host.js";
import { startPackagesHost } from "./bridge/packages-host.js";
import { startGameFilesHost } from "./bridge/game-files-host.js";
import { startLooksHost } from "./bridge/looks-host.js";
import { startThemesHost } from "./bridge/themes-host.js";
import { type CoreClient } from "./core-launch/connect.js";
import { endCore, openOrEndCore, pidIn, type SlowStart } from "./core-launch/frozen-core.js";
import { ensureCore, readCoreHint, type EnsureCoreResult } from "./core-launch/ensure-core.js";
import { keepCore, MAX_RESTARTS, RESTART_WINDOW_MS } from "./core-launch/keep-core.js";
import { coreEnvironment, launchCore } from "./core-launch/launch-core.js";
import { coreCodeDirs, fingerprintCode, staleCoreSteps, stopRunningCore } from "./core-launch/stale-core.js";
import { watchCore } from "./core-launch/watch-core.js";
import { electronRegistrar, recordingRegistrar, startHotkeyHost, type HotkeyHost, type Registrar } from "./hotkeys/host.js";
import { startListenHost, type ListenHost } from "./listen/host.js";
import { startModViewWindows, type ModViewWindows } from "./modview-window/host.js";
import { openListenWindow } from "./listen/listen-window.js";
import { createUpdateController, type UpdateController } from "./updates/controller.js";
import { createElectronUpdater } from "./updates/electron-updater.js";
import { decideFeed, isDeveloperIdSigned, namesPublisher } from "./updates/policy.js";
import { sized } from "./window/bounds.js";
import { COMPACT_ID, stripPlace } from "./window/compact.js";
import { applyCompactLook, applyWindowTheme } from "./window/compact-window.js";
import { createExtraWindows, extraWindowKey, extraWindowOf, extraWindowRoute } from "./window/extra-windows.js";
import { windowTheme, type WindowTheme } from "./window/frame.js";
import { createAppWindow, DEFAULT_SIZES, windowKind, type AppWindowId } from "./window/main-window.js";
import { createWindowMemory, followScreens, monitorsOf, type KeptWindow } from "./window/memory.js";
import { createGivenPackages, IMPORT_OPENED_ROUTE, openablePackage, packageArg } from "./window/open-file.js";
import { openedFromOf, wholeArgs, wholeVariables } from "./window/opened-from.js";
import { createWindowPlaces } from "./window/places.js";
import { createRestartCore, pageAfterRestart, type Ending } from "./window/restart-core.js";
import { restartArgs, windowEndpoint } from "./window/second-copy.js";
import { startWindowAnswer, type WindowAnswerHost } from "./window/second-copy-link.js";
import { runSecondCopy } from "./window/second-copy-window.js";
import { denyPermissions, hardenAllContents, registerAppScheme, serveAppFiles } from "./window/security.js";
import { createSettler } from "./window/settle.js";
import { setTextSize } from "./window/text-size.js";
import { startFaultHandler } from "./window/faults.js";
import { dropDevelopmentVariables } from "./window/installed-environment.js";
import { pageOf } from "./window/page-of.js";
import { createPageRescue } from "./window/page-rescue.js";
import { askAboutPage } from "./window/page-question.js";
import { backupQuitWords, createBackupQuitGate } from "./window/backup-quit.js";
import { startWebPlayerHost, type WebPlayerHost } from "./web-player/host.js";
import { fetchWithdrawn, withdrawnListUrl } from "./web-player/withdrawn.js";

// First of all: what a packaged copy ignores is gone before anything below, or the Core, could read it.
dropDevelopmentVariables(process.env, app.isPackaged);

const here = path.dirname(fileURLToPath(import.meta.url));
/** The tray's "Open Studio" starts the window program with this (the Core's shell.ts STUDIO_ARG). */
const STUDIO_ARG = "--studio";
/** "Open Studio" names no page, as the rail's settings button: an open Studio stays where it is, a new one opens on its first page. */
const STUDIO_ROUTE = "#studio";
/** The tray's "Compact mode" starts the window program with this (the Core's shell.ts COMPACT_ARG). */
const COMPACT_ARG = "--compact";
const appDir = app.getAppPath();
/** The Core's shell.ts QUIT_BACKUP_ARG. */
const QUIT_BACKUP_ARG = "--quit-backup";
const quitBackup = process.argv.includes(QUIT_BACKUP_ARG);
// Windows starts it at login with --background (S-02 "Start with Windows"); macOS can't pass
// arguments to a login item, so there it says the app was opened at login.
const background =
  quitBackup ||
  process.argv.includes("--background") ||
  (process.platform === "darwin" && app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin === true);

/**
 * Development and tests only, never honoured in a packaged build:
 *   SHOWSTEWARD_TEST_CLOSE_AFTER_MS=<n>   close the windows n ms after the dashboard is ready (as the X button does)
 *   SHOWSTEWARD_TEST_OPEN=<route>         also open the Studio at this route (#overlay-themes), as the dashboard does
 *   SHOWSTEWARD_DEBUG_EXIT=1              log what keeps the event loop busy at will-quit and quit
 *   SHOWSTEWARD_TEST_LAUNCHER=<file>      start the Core through this tray helper, as an installed copy does, also when
 *                                         SHOWSTEWARD_TRAY_HELPER leaves the tray icon out
 *   SHOWSTEWARD_TEST_CONTROL=<socket>     let a test drive the windows over the local socket it listens on (test-control.ts)
 *   SHOWSTEWARD_TEST_FAULTS=<file>        also append each error nobody caught here, for the test to fail on (window/faults.ts)
 *   globalThis.__showstewardSecondCopy = { silent: true }   (set by a test in this process) leave a second
 *                                         copy's asks unanswered, as a stuck copy would (X-13)
 *   --showsteward-test-run=<id>           (an argument) the test run that started this program: passed on to the Core
 *                                         and to windows the Core opens, so the run's clean-up finds them all
 *                                         (tests/plan/support/processes.ts)
 * Also honoured in a packaged build, so a built copy can be checked on a build machine without
 * a window appearing or a key being taken (they only hide and hold back; they change nothing else):
 *   SHOWSTEWARD_HIDDEN_WINDOW=1           create the window but never show it; hotkeys as below
 *   SHOWSTEWARD_HOTKEYS=record            never register global hotkeys with the system: record them, and let a
 *                                         test press them through globalThis.__showstewardHotkeys (hotkeys/host.ts)
 *   SHOWSTEWARD_HOTKEYS_TAKEN=<keys,...>  with recorded hotkeys: act as if another program held these keys
 */
const testHooks = {
  hidden: process.env.SHOWSTEWARD_HIDDEN_WINDOW === "1",
  closeAfterMs: app.isPackaged ? 0 : Number(process.env.SHOWSTEWARD_TEST_CLOSE_AFTER_MS) || 0,
  openStudio: app.isPackaged ? undefined : process.env.SHOWSTEWARD_TEST_OPEN,
  debugExit: !app.isPackaged && process.env.SHOWSTEWARD_DEBUG_EXIT === "1",
  launcher: app.isPackaged ? undefined : process.env.SHOWSTEWARD_TEST_LAUNCHER || undefined,
  control: app.isPackaged ? undefined : process.env.SHOWSTEWARD_TEST_CONTROL || undefined,
  faultsFile: app.isPackaged ? undefined : process.env.SHOWSTEWARD_TEST_FAULTS || undefined,
  /** Tests never take the owner's keys: hotkeys are recorded, not registered. */
  recordHotkeys: process.env.SHOWSTEWARD_HIDDEN_WINDOW === "1" || process.env.SHOWSTEWARD_HOTKEYS === "record",
  /** The test run's mark, for every program this one starts. */
  runMark: app.isPackaged ? [] : process.argv.filter((arg) => /^--showsteward-test-run=[\w.-]+$/.test(arg)).slice(0, 1),
};

/** Electron's global shortcuts, or (tests) a recording registrar a test can press through. */
function hotkeyRegistrar(): Registrar {
  if (!testHooks.recordHotkeys) return electronRegistrar(globalShortcut);
  const recording = recordingRegistrar();
  // A test can say some keys are taken by another program from the start (S-20's banner).
  recording.refuse((process.env.SHOWSTEWARD_HOTKEYS_TAKEN ?? "").split(",").filter(Boolean));
  (globalThis as { __showstewardHotkeys?: unknown }).__showstewardHotkeys = recording;
  return recording;
}

// Where ShowSteward was opened from. Paths given relative to it are made whole now, as it is left below (window/opened-from.ts).
const openedFrom = ((): string => {
  try {
    return process.cwd();
  } catch {
    // The folder was deleted.
    return path.dirname(process.execPath);
  }
})();
const openedWith = wholeArgs(process.argv, openedFrom);
Object.assign(process.env, wholeVariables(process.env, openedFrom));

// One data root for this process and the Core. Electron's own files (cache, local storage) go in
// a subfolder so they stay apart from settings and logs. Set before the single-instance lock,
// which is per userData folder, so a development copy never meets the installed one.
const dataRoot = process.env.SHOWSTEWARD_DATA_DIR ? path.resolve(process.env.SHOWSTEWARD_DATA_DIR) : app.getPath("userData");
app.setPath("userData", dataRoot);
app.setPath("sessionData", path.join(dataRoot, "window-cache"));

// The installed app leaves the folder it was opened from (Downloads, when a file there is double-clicked): Windows looks
// in the current folder first for a program started by its name, and the updater's signature check starts powershell.exe
// so. What was given relative to that folder is whole by now (openedWith, above).
if (app.isPackaged) process.chdir(path.dirname(process.execPath));

// An error nobody caught goes to the log (and the Core, once connected), never to Electron's error box,
// and this process carries on (window/faults.ts). First, so it covers every path below.
const faults = startFaultHandler({
  process,
  redactor: createRedactor(),
  storage: createFileLogStorage({ dir: path.join(dataRoot, "logs"), ...WINDOW_LOG_FILES }),
  ...(app.isPackaged ? {} : { echo: (text: string) => console.error(text) }),
  ...(testHooks.faultsFile ? { testFile: testHooks.faultsFile } : {}),
});

app.enableSandbox();
// Windows: the identity electron-builder gives the Start menu shortcut (its appId), so taskbar
// grouping and notifications (X-08) belong to ShowSteward. A development copy has an identity of its
// own: the "Electron" shortcut Electron makes for its notifications carries the identity, and with
// ours it gave the installed ShowSteward Electron's taskbar icon.
if (process.platform === "win32") app.setAppUserModelId(app.isPackaged ? "com.showsteward.app" : "com.showsteward.app.dev");
registerAppScheme();
hardenAllContents();

// Mac: a double-clicked shared animation arrives as 'open-file', which can come before 'ready', so
// it is heard from the very start and kept until the window process can open it (runWindow).
const filesAskedEarly: string[] = [];
let askToOpenFile = (file: string): void => void filesAskedEarly.push(file);
app.on("open-file", (event, file) => {
  event.preventDefault();
  askToOpenFile(file);
});

/** The overlay page OBS loads: a resource in the installed app, the player package's build output in development. */
function overlayPageDir(): string | undefined {
  const dir =
    process.env.SHOWSTEWARD_OVERLAY_PAGE_DIR ||
    (app.isPackaged ? path.join(process.resourcesPath, "overlay-page") : path.join(appDir, "..", "..", "packages", "player", "dist", "overlay-page"));
  return existsSync(path.join(dir, "index.html")) ? dir : undefined;
}

/** The music page, played in OBS and by the Listen player (S-M13): found as the overlay page is. */
function musicPageDir(): string | undefined {
  const dir =
    process.env.SHOWSTEWARD_MUSIC_PAGE_DIR ||
    (app.isPackaged ? path.join(process.resourcesPath, "music-page") : path.join(appDir, "..", "..", "packages", "player", "dist", "music-page"));
  return existsSync(path.join(dir, "index.html")) ? dir : undefined;
}

/** The web deck's page (roadmap 11.3): a resource in the installed app, this app's build output in development. */
function deckPageDir(): string | undefined {
  const dir =
    process.env.SHOWSTEWARD_DECK_PAGE_DIR || (app.isPackaged ? path.join(process.resourcesPath, "deck-page") : path.join(appDir, "dist", "deck-page"));
  return existsSync(path.join(dir, "index.html")) ? dir : undefined;
}

/**
 * The built-in sounds and fonts: a resource in the installed app. In development the Core finds
 * packages/core/built-in-assets beside its own code, so nothing is passed.
 */
function builtInAssetsDir(): string | undefined {
  const dir = process.env.SHOWSTEWARD_BUILT_IN_ASSETS_DIR || (app.isPackaged ? path.join(process.resourcesPath, "built-in-assets") : undefined);
  return dir && existsSync(dir) ? dir : undefined;
}

/**
 * Read aloud's model folder (decision record 40): pocket/ (Pocket TTS) and voices/ (the clips that
 * come with ShowSteward), a resource in the installed app staged by scripts/package.mjs. In
 * development, SHOWSTEWARD_TTS_MODELS points at a folder holding pocket/ (the model is never in git).
 */
function ttsModelsDir(): string | undefined {
  const dir = process.env.SHOWSTEWARD_TTS_MODELS || (app.isPackaged ? path.join(process.resourcesPath, "tts") : undefined);
  return dir && existsSync(dir) ? dir : undefined;
}

/** The voices that come with ShowSteward: in development, apps/desktop/packaging/tts-voices (Stuart Bell); installed, inside the model folder. */
function ttsVoicesDir(): string | undefined {
  const dir = process.env.SHOWSTEWARD_TTS_VOICES || (app.isPackaged ? undefined : path.join(appDir, "packaging", "tts-voices"));
  return dir && existsSync(dir) ? dir : undefined;
}

function trayHelperPath(): string | undefined {
  const name = process.platform === "win32" ? "showsteward-tray-helper.exe" : "showsteward-tray-helper";
  const file =
    process.env.SHOWSTEWARD_TRAY_HELPER ||
    (app.isPackaged ? path.join(process.resourcesPath, "tray-helper", name) : path.join(appDir, "..", "tray-helper", "target", "release", name));
  return existsSync(file) ? file : undefined;
}

/** Decision 81: the mixer's engine, for Windows only. "off" leaves it out (tests). */
function mixerEnginePath(): string | undefined {
  if (process.platform !== "win32") return undefined;
  const name = "showsteward-mixer.exe";
  const file =
    process.env.SHOWSTEWARD_MIXER_ENGINE ||
    (app.isPackaged ? path.join(process.resourcesPath, "mixer-engine", name) : path.join(appDir, "..", "mixer-engine", "target", "release", name));
  return existsSync(file) ? file : undefined;
}

/**
 * Windows takes a taskbar icon from the Start menu shortcut with the same identity, when there is one.
 * In development that is the "Electron" shortcut Electron makes for notifications, with Electron's
 * icon. An identity no shortcut has leaves the window its own icon. The installer's shortcut has ours.
 */
const DEV_TASKBAR_ID = "com.showsteward.app.dev-window";

/**
 * The window and taskbar icon. Development: the brand file used in place from assets/brand.
 * Packaged (task 1.11): copied next to the app's resources. Missing: Electron's own icon.
 */
function windowIconPath(): string | undefined {
  const name = process.platform === "win32" ? "showsteward-icon.ico" : "icon-512.png";
  const brand = path.join(appDir, "..", "..", "assets", "brand");
  const file = app.isPackaged
    ? path.join(process.resourcesPath, "icons", name)
    : process.platform === "win32"
      ? path.join(brand, name)
      : path.join(brand, "png", name);
  return existsSync(file) ? file : undefined;
}

function coreEntry(): string {
  const override = process.env.SHOWSTEWARD_CORE_ENTRY;
  if (override) return path.resolve(override);
  return path.join(path.dirname(fileURLToPath(import.meta.resolve("@showsteward/core"))), "app", "main.js");
}

/** The Core while it starts (packages/core, app/core.ts STARTING_FILE). */
const startingCore = (endpoint: string): Promise<number | null> => pidIn(path.join(dataRoot, "core-starting.json"), endpoint);

/** A Core that does not finish starting may be frozen or only slow. True: the streamer wants it ended and started again. */
async function askStartAgain(): Promise<boolean> {
  if (testHooks.hidden) return false;
  const { response } = await dialog.showMessageBox({
    type: "warning",
    title: "ShowSteward",
    message: "ShowSteward is taking a long time to start",
    detail: "Its background service has not finished starting. Until it has, alerts, commands and overlays may not work.",
    buttons: ["Start it again", "Keep waiting"],
    defaultId: 1,
    cancelId: 1,
  });
  return response === 0;
}

/** `asks`: the streamer is there to answer about a Core that does not finish starting. */
async function startCore(asks = true): Promise<EnsureCoreResult<CoreClient>> {
  for (;;) {
    let again = false;
    const slow = { pid: startingCore, startAgain: async () => (again = await askStartAgain()) };
    try {
      return await findOrStartCore(asks && !testHooks.hidden ? slow : null);
    } catch (err) {
      // The one that was ended had only just been started: once more.
      if (!again) throw err;
    }
  }
}

function findOrStartCore(slow: SlowStart | null): Promise<EnsureCoreResult<CoreClient>> {
  const endpoint = ipcEndpoint({ dataRoot });
  // A Core started from other code (an earlier build, or the version before an update) is replaced.
  const stale = staleCoreSteps({
    dataRoot,
    packaged: app.isPackaged,
    appVersion: app.getVersion(),
    build: async () => fingerprintCode(await coreCodeDirs(coreEntry())),
  });
  const readHint = () => readCoreHint(path.join(dataRoot, "core.json"));
  return ensureCore<CoreClient>({
    endpoint,
    readHint,
    connect: (endpoint) => openOrEndCore(endpoint, ipcKeyFile(dataRoot), readHint, slow),
    examine: stale.examine,
    stop: stale.stop,
    launch: async () => {
      const launched = await launchCore({
        execPath: process.execPath,
        args: [coreEntry(), ...testHooks.runMark],
        endpoint,
        launcher: testHooks.launcher ?? trayHelperPath(),
        env: coreEnvironment(process.env, {
          dataRoot,
          appVersion: app.getVersion(),
          trayHelper: trayHelperPath(),
          mixerEngine: mixerEnginePath(),
          overlayPageDir: overlayPageDir(),
          musicPageDir: musicPageDir(),
          deckPageDir: deckPageDir(),
          builtInAssetsDir: builtInAssetsDir(),
          ttsModelsDir: ttsModelsDir(),
          ttsVoicesDir: ttsVoicesDir(),
          country: process.env.SHOWSTEWARD_COUNTRY || app.getLocaleCountryCode(),
          // How the Core opens a window later: start this program again.
          windowCommand: { command: process.execPath, args: app.isPackaged ? [] : [appDir, ...testHooks.runMark] },
        }),
      });
      await stale.recordLaunch(launched);
      return launched;
    },
  });
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Mac: does this app carry a Developer ID signature? Squirrel.Mac installs updates only into one that does. */
function macSigned(): Promise<boolean> {
  if (process.platform !== "darwin" || !app.isPackaged) return Promise.resolve(false);
  const bundle = path.resolve(process.execPath, "..", "..", ".."); // ShowSteward.app/Contents/MacOS/ShowSteward
  return new Promise((resolve) => {
    execFile("/usr/bin/codesign", ["-dv", "--verbose=2", bundle], { timeout: 10_000 }, (_err, stdout, stderr) =>
      resolve(isDeveloperIdSigned(`${stdout}\n${stderr}`)),
    );
  });
}

/**
 * Stops the Core and waits until it has really gone: before an update replaces its files, and when a restore (decision 67)
 * is put in place at its next start.
 */
async function stopTheCore(client: CoreClient, endpoint: string): Promise<void> {
  const hint = await readCoreHint(path.join(dataRoot, "core.json"));
  await stopRunningCore({ connection: client, hint, endpoint, requestQuit: () => client.request("app.quit", {}, { timeoutMs: 2_000 }) });
}

/**
 * The update flow (task 1.11) for this window process. The feed comes from the build
 * (resources/app-update.yml) or, run from source, SHOWSTEWARD_UPDATE_URL; see updates/policy.ts.
 */
async function createUpdates(client: CoreClient, endpoint: string, settle: () => Promise<boolean>): Promise<UpdateController> {
  const log = (message: string, error?: unknown): void => {
    console.error(error === undefined ? message : `${message}: ${errorText(error)}`);
    // Why a check failed is on no screen, and an installed copy has no console.
    if (error !== undefined) faults.note(message, error);
  };
  const builtIn = app.isPackaged ? await readFile(path.join(process.resourcesPath, "app-update.yml"), "utf8").catch(() => null) : null;
  const feed = decideFeed({
    overrideUrl: process.env.SHOWSTEWARD_UPDATE_URL,
    builtInFeed: builtIn !== null,
    publisherNamed: builtIn !== null && namesPublisher(builtIn),
    packaged: app.isPackaged,
    platform: process.platform,
    macSigned: await macSigned(),
  });
  let prefs: UpdatesSettings = { channel: firstUpdateChannel(app.getVersion()), checkAutomatically: true };
  try {
    prefs = (await client.request("settings.get", { area: "updates" })).value as UpdatesSettings;
  } catch (err) {
    log("Update settings not loaded", err);
  }
  const controller = createUpdateController({
    feed,
    updater: feed.enabled ? createElectronUpdater({ overrideConfigFile: path.join(dataRoot, "window-cache", "update-feed-override.yml"), log }) : null,
    currentVersion: app.getVersion(),
    prefs,
    now: () => Date.now(),
    log,
    settle,
    core: {
      stop: () => stopTheCore(client, endpoint),
      // The window's client reconnects by itself once the Core is back.
      start: async () => (await startCore()).connection.close(),
    },
  });
  client.subscribe("settings.changed", ({ area, value }) => {
    if (area === "updates") controller.setPrefs(value as UpdatesSettings);
  });
  // X-09: never restart to update while the channel is live.
  client.subscribe("stream.live", ({ live }) => controller.setLive(live === true));
  controller.onChange(({ state }) => {
    if (state.kind !== "downloading") log(`updates: ${JSON.stringify(state)}`);
  });
  return controller;
}

async function runBackground(): Promise<void> {
  try {
    const core = await startCore(false);
    core.connection.close();
    app.exit(0);
  } catch (err) {
    console.error(errorText(err));
    app.exit(1);
  }
}

/**
 * The window process. `opening` false: started with --background, at login to hold the global hotkeys or
 * by the Core for the Listen player, with no window until one is asked for; it ends straight away if
 * neither needs it.
 */
async function runWindow(opening = true): Promise<void> {
  // The Dashboard and the Studio, at most one of each, and the streamer's extra windows (D-61).
  const windows = new Map<AppWindowId, BrowserWindow>();
  /** ShowSteward is quitting: no window may hold it up. */
  let quitting = false;
  /** D-03 from the tray: the dashboard as the compact strip. Replaced once the strip can be made. */
  let openCompact = (): void => openWindow("dashboard");
  /**
   * What a second start asked for before the Core was connected: opened once it is, so a copy started
   * at login (which opens nothing of its own) still shows the window asked for. X-13's answer says it heard.
   */
  let askedEarly: { kind: AppWindowId; route?: string } | null = null;
  // Replaced once the Core is connected; until then a second start only finds an open window.
  let openWindow = (kind: AppWindowId, route?: string, _asked?: boolean): void => {
    const win = windows.get(kind);
    if (!win || win.isDestroyed()) {
      askedEarly = { kind, route };
      return;
    }
    if (testHooks.hidden) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  // X-13: a second copy asks whether this one heard; one that does not answer gets the dialog (window/second-copy.ts).
  const answering: Promise<WindowAnswerHost | null> = startWindowAnswer({
    endpoint: windowEndpoint(ipcEndpoint({ dataRoot })),
    hintFile: path.join(dataRoot, "window.json"),
    answer: (ask) => {
      // "hello": Electron's 'second-instance' (below) has done what was asked. "front": Bring it to the front.
      if (ask === "front") openWindow("dashboard");
    },
    silent: () => !app.isPackaged && (globalThis as { __showstewardSecondCopy?: { silent?: boolean } }).__showstewardSecondCopy?.silent === true,
    log: (message) => console.error(message),
  }).catch((err: unknown) => {
    console.error(`X-13: a second copy cannot be answered: ${errorText(err)}`);
    return null;
  });
  app.once("will-quit", () => void answering.then((host) => host?.close()));
  // A shared animation the app was asked to open (window/open-file.ts); checked, then held until the Core is connected.
  let waitingFile: string | null = null;
  let openFile = (file: string): void => {
    waitingFile = file;
  };
  askToOpenFile = (file) => void openablePackage(file).then((ok) => ok && openFile(ok));
  for (const file of filesAskedEarly.splice(0)) askToOpenFile(file);
  const startFile = openablePackage(packageArg(openedWith));
  // Starting the app again (the Core's "Open ShowSteward", a second click) brings the Dashboard
  // forward; with a shared animation (Windows: a double-click), the Studio on Import with it.
  app.on("second-instance", (_event, argv, workingDirectory, said) => {
    const file = packageArg(wholeArgs(argv, openedFromOf(said, workingDirectory)));
    if (file) askToOpenFile(file);
    // A login start while this process already holds the hotkeys: nothing to open.
    else if (argv.includes("--background") || argv.includes(QUIT_BACKUP_ARG)) return;
    else if (argv.includes(STUDIO_ARG)) openWindow("studio", STUDIO_ROUTE);
    else if (argv.includes(COMPACT_ARG)) openCompact();
    else openWindow("dashboard");
  });
  // Replaced once the Core is connected; until then there is nothing to say goodbye to.
  let leave = (): void => app.quit();
  app.on("window-all-closed", () => leave());

  await app.whenReady();
  Menu.setApplicationMenu(null);
  // Media assets (showsteward://app/assets/<id>) come from the Core's overlay server; its port is
  // known once the Core is connected, and asked again now and then, as it moves if the Core restarts.
  let overlayPort = (): Promise<number | null> => Promise.resolve(null);
  const pageRoots = { static: path.join(appDir, "static"), scripts: path.join(here, "renderer") };
  serveAppFiles(session.defaultSession, pageRoots, { overlayPort: () => overlayPort() });
  denyPermissions(session.defaultSession);

  let client: CoreClient;
  let endpoint: string;
  try {
    ({ connection: client, endpoint } = await startCore());
  } catch (err) {
    dialog.showErrorBox("ShowSteward could not start", errorText(err));
    app.exit(1);
    return;
  }
  // From here an error nobody caught is also in the Core's log and Diagnostics (window/faults.ts).
  faults.tellCore((fault) => client.request("app.windowFault", fault, { timeoutMs: 2_000 }));
  let portAsked: { at: number; port: Promise<number | null> } | null = null;
  overlayPort = () => {
    if (!portAsked || Date.now() - portAsked.at > 5_000) {
      portAsked = {
        at: Date.now(),
        port: client.request("app.getStatus", {}, { timeoutMs: 2_000 }).then(
          (s) => s.overlay?.port ?? null,
          () => null,
        ),
      };
    }
    return portAsked.port;
  };
  const settler = createSettler(() =>
    [...windows.values()]
      .filter((win) => pageOf(win) !== null)
      .map((win) => ({
        ask: (id) => {
          pageOf(win)?.send(BRIDGE_CHANNELS.windowsSettle, id);
        },
        onGone: (run) => {
          const contents = pageOf(win);
          if (!contents) {
            queueMicrotask(run);
            return () => undefined;
          }
          win.once("closed", run);
          contents.once("render-process-gone", run);
          const stop = onNewPage(contents, run);
          return () => {
            win.off("closed", run);
            if (contents.isDestroyed()) return;
            contents.off("render-process-gone", run);
            stop();
          };
        },
        show: () => {
          if (testHooks.hidden || win.isDestroyed()) return;
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        },
      })),
  );
  startSettleHost(settler.answer);
  startTextSizeHost(setTextSize);
  const updates = await createUpdates(client, endpoint, settler.settle);
  // Decision 67: quitting while a scheduled backup is being made asks once, "Wait for it" or "Close now", before the
  // windows settle their unsaved work (window/backup-quit.ts).
  const backupBeforeQuit = createBackupQuitGate({
    state: () => client.request("backups.get", {}, { timeoutMs: 5_000 }).catch(() => null),
    ask: async (percent) => {
      const words = backupQuitWords(percent);
      const { response } = await dialog.showMessageBox({
        type: "question",
        title: "ShowSteward",
        message: words.message,
        detail: words.detail,
        buttons: [words.wait, words.close],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return response === 1 ? "close" : "wait";
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  // "Quit" in the tray, with a window open: nothing stops before its unsaved work is settled.
  client.subscribe("app.quitAsked", () => {
    void client.request("app.quitHeard", {}).catch(() => undefined);
    void backupBeforeQuit()
      .then(() => settler.settle())
      .then((ok) => ok && client.request("app.quit", {}).catch(() => undefined));
  });
  let closeWebPlayer = (): void => undefined;
  // Decision 67: a restore (or its undo) is staged, and the Core starts again to put it in place (window/restart-core.ts).
  const restart = createRestartCore({
    ending: () => ending(),
    stop: () => stopTheCore(client, endpoint),
    start: async () => (await startCore()).connection.close(),
    reload: () => reloadWindows(),
    keep: () => keeper.again(),
    log: (message, error) => coreLog(message, error),
  });
  /** Why ShowSteward or its Core is on its way out, if it is: the one answer for everything that has to know. */
  const ending = (): Ending | null => (quitting ? "quit" : restart.restarting() ? "restart" : updates.installing ? "install" : null);
  client.subscribe("app.stopping", () => {
    // The Core stops only to start again.
    if (restart.restarting()) return;
    closeWebPlayer();
    // While an update installs, the Core stops on this process's request, and this process waits
    // to hand over to the installer instead of quitting with it.
    if (updates.installing) return;
    quitting = true;
    // X-09: quitting installs a ready update if "When I next quit" was chosen (without opening ShowSteward again).
    void updates.installOnQuit().then((handedOver) => {
      if (!handedOver) app.quit();
    });
  });
  // Drop the connection before Electron's teardown, however the app quits (see IpcClient.close).
  app.once("will-quit", () => client.close());
  // The files each window was given in a file dialog or by a drop: the only ones it may add (S-A04);
  // and the shared animation it was opened with (S-A14).
  const grants = createFileGrants();
  const given = createGivenPackages(grants);
  startBridgeHost(client, grants);
  startUpdatesHost(updates);
  const control = testHooks.control ? (await import("./test-control.js")).startTestControl(testHooks.control, (kind) => windows.get(kind)) : undefined;
  startFilesHost(grants, async (contents, { filters, title, multiple, folder }) => {
    // A test's chosen files, granted exactly as the dialog's are; no dialog opens.
    const staged = control?.takePickedFiles();
    if (staged) return staged;
    const owner = BrowserWindow.fromWebContents(contents);
    // W-21 "Choose V1's folder" chooses a folder (file-grants.ts filePickDialog).
    const properties: ("openFile" | "openDirectory" | "multiSelections")[] = folder
      ? ["openDirectory"]
      : multiple
        ? ["openFile", "multiSelections"]
        : ["openFile"];
    const options = { title, properties, filters };
    const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  });
  startPackagesHost(client, given);
  startMusicHost(client);
  // S-O10: a test run exports into its own data folder, never the real Videos folder.
  app.once("will-quit", startLookPreviewHost({ overlayPort: () => overlayPort() }));
  const exportsFolder = control ? path.join(dataRoot, "exports") : undefined;
  startThemesHost(client, grants, { exportsFolder });
  startLooksHost(client, { exportsFolder });
  startGameFilesHost(client, { exportsFolder });
  startAppPagesHost(client, {
    dataRoot,
    appDir,
    builtInAssetsDir: builtInAssetsDir() ?? path.join(appDir, "..", "..", "packages", "core", "built-in-assets"),
    noticesFile: app.isPackaged ? path.join(process.resourcesPath, "THIRD-PARTY-NOTICES.md") : path.join(appDir, "packaging", "THIRD-PARTY-NOTICES.md"),
    licenceFile: app.isPackaged ? path.join(process.resourcesPath, "LICENSE.md") : path.join(appDir, "..", "..", "LICENSE.md"),
    electronDir: path.dirname(process.execPath),
    buildDir: here,
  });

  const isOpen = (kind: AppWindowId): boolean => {
    const w = windows.get(kind);
    return !!w && !w.isDestroyed();
  };
  /** The extra windows (D-61) there are now, by their own ids. */
  const extrasOpen = (): string[] => [...windows.keys()].flatMap((id) => (isOpen(id) ? (extraWindowOf(id) ?? []) : []));
  const reportWindows = (open: {
    dashboard: boolean;
    studio: boolean;
    hotkeys?: boolean;
    sound?: boolean;
    modView?: boolean;
    extra?: boolean;
  }): Promise<unknown> => client.request("app.reportWindows", { pid: process.pid, ...open }, { timeoutMs: 1_000 }).catch(() => null);
  const reportOpenWindows = (): Promise<unknown> => reportWindows({ dashboard: isOpen("dashboard"), studio: isOpen("studio"), extra: extrasOpen().length > 0 });
  app.once("will-quit", () => (quitting = true));
  // Roadmap 11.2: global hotkeys, held by this process. While real hotkeys are registered it stays
  // running with no window open (the Core leaves it, as the report says), so they work from the tray.
  let hotkeys: HotkeyHost | null = null;
  // S-M17: the web player goes on playing with every window closed, so it keeps the process as well.
  let webPlayer: WebPlayerHost | null = null;
  // S-M13 "Listen in ShowSteward": the hidden page that plays the music to the streamer, kept the same way.
  let listen: ListenHost | null = null;
  // MV-18: a mod view window left open after the dashboard and Studio closed keeps the process the same way.
  let modViewWindows: ModViewWindows | null = null;
  /** Start-up has opened its window, or decided to have none: from here on, nothing left to hold means leaving. */
  let settled = false;
  const sounding = (): boolean => webPlayer?.holding() === true || listen?.holding() === true;
  // "When I next quit" is held here too: this process is the one that installs.
  const holding = (): boolean => hotkeys?.holding() === true || updates.waitingForQuit;
  const modding = (): boolean => modViewWindows?.any() === true;
  const staying = (): boolean => holding() || sounding() || modding();
  const reportStaying = (): Promise<unknown> => reportWindows({ dashboard: false, studio: false, hotkeys: holding(), sound: sounding(), modView: modding() });
  /** What kept the process may have gone: with every window closed, it ends as it would have. */
  const stillNeeded = (): void => {
    if (windows.size > 0 || ending() !== null || !settled) return;
    if (staying()) void reportStaying();
    else quitNow();
  };
  let letGo = false;
  const quitNow = (): void => {
    // Once: the last mod view window closing asks here and through window-all-closed.
    if (letGo) return;
    letGo = true;
    // Say the windows are gone, let the last position saves be answered (at most 2 s), then let go
    // of the Core. The Core ends this process if it is somehow still alive 5 s later: a timer in
    // here would not fire once Electron is quitting (see createWindowsRegistry in the Core).
    let cap: ReturnType<typeof setTimeout> | undefined;
    webPlayer?.stop();
    void reportWindows({ dashboard: false, studio: false })
      .then(() => Promise.race([places.settled(), new Promise((resolve) => (cap = setTimeout(resolve, 2_000)))]))
      .then(() => {
        clearTimeout(cap);
        quitting = true;
        client.close();
        app.quit();
      });
  };
  leave = () => {
    // Every window closed while a restore starts the Core again: it is seen through, and the dashboard opens after it.
    if (updates.installing || restart.restarting()) return;
    if (staying()) void reportStaying();
    else quitNow();
  };
  // The Core crashed or was ended: started again, so alerts, commands and the tray icon come back on their own.
  const coreLog = (message: string, error?: unknown): void => console.error(error === undefined ? message : `${message}: ${errorText(error)}`);
  const coreExpected = (): boolean => ending() !== null;
  const keeper = keepCore({
    client,
    expected: coreExpected,
    start: async () => {
      const { connection, how } = await startCore();
      connection.close();
      return how;
    },
    gaveUp: () => {
      if (testHooks.hidden) return;
      void dialog
        .showMessageBox({
          type: "warning",
          title: "ShowSteward",
          message: "ShowSteward keeps stopping",
          detail: `Its background service stopped ${MAX_RESTARTS} times in ${RESTART_WINDOW_MS / 60_000} minutes, so it is not being started again by itself. Alerts, commands and overlays are off until it runs.`,
          buttons: ["Try again", "Not now"],
          cancelId: 1,
        })
        .then(({ response }) => {
          if (response === 0) keeper.again();
        });
    },
    log: coreLog,
  });
  app.once("will-quit", () => keeper.stop());
  // One that froze is ended, and the keeper starts another.
  const watcher = watchCore({
    client,
    expected: coreExpected,
    end: endCore,
    startingPid: () => startingCore(endpoint),
    startAgain: askStartAgain,
    log: coreLog,
  });
  app.once("will-quit", () => watcher.stop());
  updates.onChange(({ state }) => {
    if (state.kind !== "error" || state.during !== "install") return;
    keeper.again();
    stillNeeded();
  });
  setInterval(() => updates.look("running"), 60 * 60_000).unref();
  // A Core that came back does not know which windows are open.
  client.onStateChange((state) => {
    if (state !== "connected" || quitting) return;
    if (windows.size > 0) void reportOpenWindows();
    else if (staying()) void reportStaying();
    restart.connected();
  });

  const readPlaces = async (): Promise<WindowsSettings> => (await client.request("settings.get", { area: "windows" })).value as WindowsSettings;
  const places = createWindowPlaces({
    saved: await readPlaces().catch((err: unknown) => {
      console.error(`Window position not loaded: ${errorText(err)}`);
      return null;
    }),
    read: readPlaces,
    save: (value) => client.request("settings.set", { area: "windows", value }),
    notSaved: (err) =>
      console.error(
        quitting
          ? `Window position may not have been saved: no answer before ShowSteward closed (${errorText(err)})`
          : `Window position not saved: ${errorText(err)}`,
      ),
  });
  // Every window comes back where the streamer left it, on its monitor (window/memory.ts). UX-153: and none is left off
  // the screens when one is unplugged, turned or rescaled.
  const memory = createWindowMemory({ places, monitors: () => monitorsOf(screen), hidden: testHooks.hidden });
  const unfollowScreens = followScreens(screen, () => memory.screensChanged());
  app.once("will-quit", () => {
    unfollowScreens();
    memory.stop();
  });
  let keptDashboard: KeptWindow | null = null;
  // UX-101: the windows take S-19's theme for the system's controls and for what shows before a page draws.
  let appearanceTheme: unknown = "dark";
  try {
    appearanceTheme = readAppearance((await client.request("settings.get", { area: "appearance" })).value).theme;
  } catch (err) {
    console.error(`Appearance not loaded: ${errorText(err)}`);
  }
  const theme = (): WindowTheme => windowTheme(appearanceTheme, nativeTheme.shouldUseDarkColors);
  let themeNow = theme();
  const retheme = (): void => {
    const next = theme();
    if (next === themeNow) return;
    themeNow = next;
    for (const [kind, win] of windows) if (!win.isDestroyed()) applyWindowTheme(win, kind === "dashboard" && places.compact(), next);
    modViewWindows?.retheme(next);
  };
  client.subscribe("settings.changed", ({ area, value }) => {
    if (area !== "appearance") return;
    appearanceTheme = readAppearance(value).theme;
    retheme();
  });
  // Match Windows: Windows changing between light and dark.
  nativeTheme.on("updated", retheme);
  app.once("will-quit", () => nativeTheme.off("updated", retheme));
  // D-60, D-61: the streamer's extra windows open and close with the dashboard (window/extra-windows.ts).
  /** Every window is closing because the app or the computer is on its way out: before `ending` says so. */
  let allClosing = false;
  app.on("before-quit", () => (allClosing = true));
  const extras = createExtraWindows({
    read: async () => (await client.request("settings.get", { area: "dashboard-layout" })).value,
    openBefore: () => places.openExtras(),
    rememberOpen: (ids) => places.setOpenExtras(ids),
    open: (id, { editing, asked }) => openWindow(extraWindowKey(id), isOpen(extraWindowKey(id)) ? undefined : extraWindowRoute(id, editing), asked),
    close: (id) => windows.get(extraWindowKey(id))?.close(),
    openNow: extrasOpen,
    dashboardOpen: () => isOpen("dashboard"),
    leaving: () => allClosing || ending() !== null,
    changed: (open) => pageOf(windows.get("dashboard"))?.send(BRIDGE_CHANNELS.windowsExtrasChanged, open),
    log: (message, error) => coreLog(message, error),
  });
  void extras.load();
  client.subscribe("settings.changed", ({ area, value }) => {
    if (area === "dashboard-layout") extras.heard(value);
  });
  // A Core that came back may have other settings (a restore), and says nothing of what changed while it was away.
  client.onStateChange((state) => {
    if (state === "connected" && !quitting) void extras.load();
  });
  startExtraWindowsHost({
    asks: (contents) => pageOf(windows.get("dashboard")) === contents,
    open: (id, editing) => extras.ask(id, editing),
    openNow: extrasOpen,
  });
  /**
   * Opens one of the app's windows, or brings the open one forward (at a route, if given). `asked` false: it opens by
   * itself, and the streamer goes on where they are.
   */
  openWindow = (id, route, asked = true) => {
    const kind = windowKind(id);
    const existing = windows.get(id);
    if (existing && !existing.isDestroyed()) {
      // One whose page stopped and was left so: asked for again, it is opened again.
      if (pageOf(existing)?.isCrashed()) existing.webContents.reload();
      if (route) {
        // A page still loading hears it once loaded (the preload keeps it until the page listens).
        const send = (): void => pageOf(existing)?.send(BRIDGE_CHANNELS.windowsRoute, route);
        const page = pageOf(existing);
        if (page?.isLoading()) page.once("did-finish-load", send);
        else send();
      }
      // A hidden test run never shows a window, whichever opened it.
      if (testHooks.hidden) return;
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.moveTop();
      existing.focus();
      return;
    }
    const full = sized(DEFAULT_SIZES[kind]);
    // D-03: a dashboard that closed as the strip opens as one, where the strip was.
    const strip = kind === "dashboard" && places.compact();
    const placer = strip ? stripPlace(memory.opening(id, full).bounds) : full;
    const placeId = strip ? COMPACT_ID : id;
    const win = createAppWindow({
      kind,
      route,
      preload: path.join(here, "preload.cjs"),
      bounds: memory.opening(placeId, placer).bounds,
      devTools: !app.isPackaged,
      icon: windowIconPath(),
      theme: themeNow,
      ...(process.platform === "win32" && !app.isPackaged ? { taskbarId: DEV_TASKBAR_ID } : {}),
    });
    windows.set(id, win);
    // A page with unsaved work holds its window open and asks (shell/leave-guard.tsx). Not once
    // ShowSteward is quitting: the Core that would save it has gone.
    win.webContents.on("will-prevent-unload", (event) => {
      if (ending() !== null) event.preventDefault();
      // It stays, so nothing is on its way out.
      else allClosing = false;
    });
    win.on("session-end", () => (allClosing = true));
    // REL-12: a page that crashes is opened again, and is in the log and Diagnostics.
    const pageName = { dashboard: "The dashboard", studio: "The Studio", extra: "An extra window" }[kind];
    const rescue = createPageRescue({
      gone: () => win.isDestroyed() || ending() !== null,
      reload: () => pageOf(win)?.reload(),
      answered: () => win.webContents.executeJavaScript("true"),
      report: (what) => faults.record("page", Object.assign(new Error(`${pageName}'s page ${what}`), { name: "PageStopped" })),
      ask: (about, signal) => (testHooks.hidden ? Promise.resolve(false) : askAboutPage(win, pageName, about, signal)),
    });
    win.webContents.on("render-process-gone", (_event, { reason }) => rescue.stopped(reason));
    win.on("unresponsive", () => rescue.hangs());
    win.on("responsive", () => rescue.answers());
    win.on("closed", () => rescue.end());
    // The window was made with the dashboard's smallest size; the strip may be smaller.
    if (strip) applyCompactLook(win, true, themeNow);
    const kept = memory.keep(placeId, win, placer);
    if (kind === "dashboard") keptDashboard = kept;
    win.once("ready-to-show", () => {
      const front = asked ? null : BrowserWindow.getFocusedWindow();
      kept.show();
      if (!testHooks.hidden) front?.focus();
      void reportOpenWindows();
      if (kind !== "extra") updates.look("window-opened");
      if (kind !== "dashboard") return;
      // The extra windows go with the dashboard.
      const close = (): void => (["dashboard", "studio"] as const).forEach((w) => isOpen(w) && windows.get(w)?.close());
      if (testHooks.closeAfterMs > 0) setTimeout(close, testHooks.closeAfterMs);
    });
    win.on("closed", () => {
      if (windows.get(id) === win) windows.delete(id);
      const extra = extraWindowOf(id);
      if (extra !== null) extras.closed(extra);
      else if (kind === "dashboard") extras.dashboardClosed();
      // The last window closing ends this process (window-all-closed), which reports for itself. The
      // Listen player's hidden window keeps that event from coming, so it is asked here.
      if (windows.size > 0) void reportOpenWindows();
      else if ((listen?.holding() || modding()) && ending() === null) leave();
    });
    if (kind === "dashboard") extras.dashboardOpened();
  };
  startWindowsHost((target, route) => openWindow(target, route));

  const reloadWindows = async (): Promise<void> => {
    for (const [id, win] of windows) {
      if (win.isDestroyed() || win.webContents.isDestroyed()) continue;
      const contents = win.webContents;
      const target = pageAfterRestart(windowKind(id), contents.getURL());
      // The address is changed without moving the page (a hash change alone would), then the page starts again there.
      if (target !== contents.getURL())
        await contents.executeJavaScript(`history.replaceState(null, "", ${JSON.stringify(target)})`, true).catch(() => undefined);
      if (!contents.isDestroyed()) contents.reload();
    }
    openWindow("dashboard");
  };
  client.subscribe("backups.restartAsked", ({ reason }) => {
    // What was put back may have other windows: they open once the Core and the dashboard are there again.
    void restart.restart(reason).then(() => extras.load());
  });
  // MV-18 (decision record 64): the window for each channel this streamer mods for.
  modViewWindows = startModViewWindows({
    client,
    appPreload: path.join(here, "preload.cjs"),
    pagePreload: path.join(here, "modview-window", "preload.cjs"),
    devTools: !app.isPackaged,
    hidden: testHooks.hidden,
    memory,
    icon: windowIconPath(),
    theme: () => themeNow,
    openExternal: (url) => void shell.openExternal(url),
    onChange: stillNeeded,
    log: (message) => console.error(message),
  });
  app.once("will-quit", () => modViewWindows?.stop());

  /** D-03: the dashboard into the compact strip, or back into the full window where it was. */
  const setCompact = (on: boolean): void => {
    const win = windows.get("dashboard");
    if (!win || win.isDestroyed() || !keptDashboard || on === places.compact()) return;
    keptDashboard.become(on ? COMPACT_ID : "dashboard", on ? stripPlace(win.getNormalBounds()) : sized(DEFAULT_SIZES.dashboard), () => {
      places.setCompact(on);
      applyCompactLook(win, on, themeNow);
    });
    pageOf(win)?.send(BRIDGE_CHANNELS.windowsCompactChanged, on);
  };
  // The tray's "Compact mode": the dashboard opens (or comes forward) and becomes the strip, as
  // Compact in D-24's Layout menu makes it; its page hears the change (windowsCompactChanged).
  openCompact = () => {
    openWindow("dashboard");
    setCompact(true);
  };
  hotkeys = startHotkeyHost({
    registrar: hotkeyRegistrar(),
    core: client,
    pid: process.pid,
    windowAction: (action) => {
      if (action === "windows.dashboard") {
        const win = windows.get("dashboard");
        if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()) win.minimize();
        else openWindow("dashboard");
        return;
      }
      if (!isOpen("dashboard")) openWindow("dashboard");
      setCompact(!places.compact());
    },
    // No longer needed with every window closed: the process ends as it would have.
    onHolding: (holding) => {
      if (!holding) stillNeeded();
    },
    log: (message, error) => console.error(error === undefined ? message : `${message}: ${errorText(error)}`),
  });
  app.once("will-quit", () => hotkeys?.stop());
  const updateFeed = path.join(process.resourcesPath, "app-update.yml");
  webPlayer = startWebPlayerHost({
    client,
    roots: pageRoots,
    partitions: path.join(app.getPath("sessionData"), "Partitions"),
    shut: webPlayerInTests(dataRoot, os.tmpdir()),
    testOrigin: app.isPackaged ? null : webPlayerTestOrigin(process.env.SHOWSTEWARD_WEB_PLAYER_TEST_SITE, dataRoot, os.tmpdir()),
    hidden: testHooks.hidden,
    openExternal: (url) => void shell.openExternal(url),
    // Only the installed app, which asks the same address for updates.
    withdrawn:
      app.isPackaged && existsSync(updateFeed)
        ? async () => {
            const list = withdrawnListUrl(await readFile(updateFeed, "utf8"));
            return list ? fetchWithdrawn(list, fetch) : null;
          }
        : null,
    onHolding: stillNeeded,
    log: (message, error) => console.error(error === undefined ? message : `${message}: ${errorText(error)}`),
  });
  closeWebPlayer = () => webPlayer?.close();
  app.once("will-quit", () => webPlayer?.stop());
  listen = startListenHost({
    core: client,
    open: (page, onGone) => openListenWindow(page, { muted: testHooks.hidden, devTools: !app.isPackaged, onGone }),
    onHolding: stillNeeded,
    log: (message) => console.error(message),
  });
  app.once("will-quit", () => listen?.stop());
  startCompactHost({
    get: (contents) => places.compact() && pageOf(windows.get("dashboard")) === contents,
    set: (contents, on) => {
      if (pageOf(windows.get("dashboard")) !== contents) return false;
      setCompact(on);
      return true;
    },
  });

  // The Studio on Import, with the file granted to that window only; its page asks for it (packages.given).
  openFile = (file) => {
    openWindow("studio", IMPORT_OPENED_ROUTE);
    const page = pageOf(windows.get("studio"));
    if (page) given.give(page, file);
  };
  // X-08: while windows are open, this process sends the system notifications the Core leaves to it
  // (only when no window of ours can show the toast: all minimised or hidden; an extra window shows none). A warning while live (D-45) goes
  // even while a window is on screen: the streamer may be in a game.
  // A warning's message is kept by the warning's key and taken back from Windows' notification centre when no warning
  // with that key is on any more (lesson 80; WARN4-11).
  const warningNotes = new Map<string, Notification>();
  const notifySystem = (title: string, body: string, sound: boolean, always = false, about?: string): void => {
    if (testHooks.hidden || !Notification.isSupported()) return;
    const open = [windows.get("dashboard"), windows.get("studio")].filter((w) => w !== undefined && !w.isDestroyed()) as BrowserWindow[];
    if (open.length === 0 || (!always && open.some((w) => w.isVisible() && !w.isMinimized()))) return;
    const note = new Notification({ title, body, silent: !sound });
    note.on("click", () => openWindow("dashboard"));
    note.show();
    if (about) {
      warningNotes.get(about)?.close();
      warningNotes.set(about, note);
    }
  };
  client.subscribe("notifications.notice", (notice) => {
    if (notice.system) notifySystem(notice.title, notice.text, notice.sound, notice.always === true, notice.about);
  });
  client.subscribe("warnings.state", (state) => {
    const on = new Set(state.on.map(warningKey));
    for (const [about, note] of warningNotes) {
      if (on.has(about)) continue;
      note.close();
      warningNotes.delete(about);
    }
  });
  // X-08 "Update ready" goes to Windows (or macOS) too if its switch is on: the updater lives in this process, not the Core.
  let toldReady: string | null = null;
  updates.onChange(({ state, live }) => {
    if (state.kind !== "ready" || state.version === toldReady) return;
    toldReady = state.version;
    void client.request("settings.get", { area: "notifications" }).then(
      ({ value }) => {
        const route = routeNotice(parseNotificationPrefs(value), "update", live);
        if (route?.system) notifySystem(`Update ready: ${state.version}`, "It installs when you choose, never while you are live.", route.sound);
      },
      () => undefined,
    );
  });

  // What a second start asked for before the Core was connected (X-13 answered that it heard).
  const early = askedEarly as { kind: AppWindowId; route?: string } | null;
  if (!opening) {
    if (quitBackup) {
      // Decision 67: started by the Core for the tray's Quit with no window open while a backup is being made.
      void client.request("app.quitHeard", {}).catch(() => undefined);
      await backupBeforeQuit();
      await client.request("app.quit", {}).catch(() => undefined);
      return;
    }
    if (early) openWindow(early.kind, early.route);
    // Started with no window: stay only to hold hotkeys or play the music to the streamer.
    await Promise.race([Promise.all([hotkeys.ready(), listen.ready()]), new Promise((resolve) => setTimeout(resolve, 5_000))]);
    settled = true;
    if (windows.size > 0) return;
    if (staying()) void reportStaying();
    else quitNow();
    return;
  }
  const first = (await startFile) ?? waitingFile;
  if (first) openFile(first);
  else if (process.argv.includes(STUDIO_ARG)) openWindow("studio", STUDIO_ROUTE);
  else if (process.argv.includes(COMPACT_ARG)) openCompact();
  else openWindow("dashboard");
  if (early) openWindow(early.kind, early.route);
  if (testHooks.openStudio !== undefined && isWindowRoute(testHooks.openStudio)) openWindow("studio", testHooks.openStudio);
  settled = true;
  if (testHooks.debugExit) {
    for (const event of ["will-quit", "quit"] as const) {
      app.once(event as "quit", () => console.error(`[exit] ${event} at ${Date.now()}: ${JSON.stringify(process.getActiveResourcesInfo())}`));
    }
  }
}

if (background) {
  // At login: hold the hotkeys if no other window process does; otherwise only start the Core.
  if (app.requestSingleInstanceLock({ openedFrom })) void runWindow(false);
  else void runBackground();
} else if (!app.requestSingleInstanceLock({ openedFrom })) {
  // Another window process has this data root: Electron tells it ('second-instance') and it focuses its
  // window. If it does not say it heard, X-13's dialog offers to bring it forward or restart it.
  // This copy's Chromium files go apart from the running copy's.
  app.setPath("sessionData", path.join(dataRoot, "window-cache", "second-copy"));
  runSecondCopy({
    endpoint: windowEndpoint(ipcEndpoint({ dataRoot })),
    hintFile: path.join(dataRoot, "window.json"),
    dataRoot,
    pageRoots: { static: path.join(appDir, "static"), scripts: path.join(here, "renderer") },
    hidden: testHooks.hidden,
    devTools: !app.isPackaged,
    icon: windowIconPath(),
    restart: () => app.relaunch({ args: restartArgs(openedWith) }),
    exit: () => app.exit(0),
    log: (message) => console.error(message),
  });
} else {
  void runWindow();
}
