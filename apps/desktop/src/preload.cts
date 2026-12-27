/**
 * The preload for every app window. Runs sandboxed with context isolation, so it can load only
 * `electron` and must be CommonJS (hence .cts). It exposes one narrow object, `window.showsteward`
 * (see bridge/api.ts), and nothing of Electron itself: no ipcRenderer, no channel names, no events.
 */
// A sandboxed preload is CommonJS and may load only "electron"; this is how TypeScript writes that require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import electron = require("electron");
import type { BridgeChannel, BridgeError, BridgeResponse, ConnectionState, PickedFile, SettleAnswer, ShowStewardBridge, UpdateSnapshot } from "./bridge/api.js";
import type { APP_PAGE_CHANNELS } from "./bridge/app-pages-api.js";
import type { GAME_FILE_CHANNELS } from "./bridge/game-files-api.js";
import type { LOOK_PREVIEW_CHANNELS, LookPainting } from "./bridge/look-preview-api.js";
import type { LOOK_CHANNELS } from "./bridge/looks-api.js";
import type { MODVIEW_WINDOW_CHANNELS } from "./bridge/modview-windows-api.js";
import type { MUSIC_CHANNELS } from "./bridge/music-api.js";
import type { PACKAGE_CHANNELS } from "./bridge/packages-api.js";
import type { THEME_CHANNELS } from "./bridge/themes-api.js";
import type { WEB_PLAYER_CHANNELS, WebPanelState } from "./bridge/web-player-api.js";

const { contextBridge, ipcRenderer, webFrame, webUtils } = electron;

// Same values as BRIDGE_CHANNELS in bridge/api.ts; a sandboxed preload cannot import it.
const CH = {
  request: "showsteward:request",
  subscribe: "showsteward:subscribe",
  unsubscribe: "showsteward:unsubscribe",
  event: "showsteward:event",
  connection: "showsteward:connection",
  connectionChanged: "showsteward:connection-changed",
  updates: "showsteward:updates",
  updatesAction: "showsteward:updates-action",
  updatesChanged: "showsteward:updates-changed",
  windowsOpen: "showsteward:windows-open",
  windowsRoute: "showsteward:windows-route",
  windowsCompact: "showsteward:windows-compact",
  windowsSetCompact: "showsteward:windows-set-compact",
  windowsCompactChanged: "showsteward:windows-compact-changed",
  windowsOpenExtra: "showsteward:windows-open-extra",
  windowsExtras: "showsteward:windows-extras",
  windowsExtrasChanged: "showsteward:windows-extras-changed",
  windowsSettle: "showsteward:windows-settle",
  windowsSettled: "showsteward:windows-settled",
  filesPick: "showsteward:files-pick",
  filesDropped: "showsteward:files-dropped",
} as const satisfies Record<string, BridgeChannel>;

/** Most files one drop may give (as MAX_FILES_AT_ONCE in bridge/file-grants.ts, which checks again). */
const MAX_DROPPED = 100;

/**
 * What a failed call rejects with: a plain object, not an Error. The context bridge copies an Error
 * with its message only, so `code` would be lost on the way to the page; a plain object arrives
 * whole, and the page turns it back into an Error with its code (renderer/bridge.tsx pageBridge).
 */
function failure(error: { code: string; message: string }): Pick<BridgeError, "name" | "message" | "code"> {
  return { name: "BridgeError", message: error.message, code: error.code };
}

async function answer<T>(promise: Promise<unknown>): Promise<T> {
  const response = (await promise) as BridgeResponse;
  if (response.ok) return response.result as T;
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- see failure()
  throw failure(response.error);
}

// Same values as PACKAGE_CHANNELS in bridge/packages-api.ts.
const PACKAGES = {
  open: "showsteward:packages-open",
  save: "showsteward:packages-save",
  showFolder: "showsteward:packages-show-folder",
  given: "showsteward:packages-given",
  openPack: "showsteward:packages-open-pack",
  savePack: "showsteward:packages-save-pack",
} as const satisfies Record<string, (typeof PACKAGE_CHANNELS)[keyof typeof PACKAGE_CHANNELS]>;

// Same values as APP_PAGE_CHANNELS in bridge/app-pages-api.ts.
const APP_PAGES = {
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
} as const satisfies Record<string, (typeof APP_PAGE_CHANNELS)[keyof typeof APP_PAGE_CHANNELS]>;

// Same values as THEME_CHANNELS in bridge/themes-api.ts.
const THEMES = {
  exportFile: "showsteward:themes-export",
  saveCopy: "showsteward:themes-save-copy",
  makePage: "showsteward:themes-make-page",
  openPage: "showsteward:themes-open-page",
  showFile: "showsteward:themes-show-file",
  pagePicture: "showsteward:themes-page-picture",
} as const satisfies Record<string, (typeof THEME_CHANNELS)[keyof typeof THEME_CHANNELS]>;

// Same values as LOOK_PREVIEW_CHANNELS in bridge/look-preview-api.ts.
const LOOK_PREVIEW = {
  arrange: "showsteward:look-preview-arrange",
  close: "showsteward:look-preview-close",
  painted: "showsteward:look-preview-painted",
  drawn: "showsteward:look-preview-drawn",
  unseen: "showsteward:look-preview-unseen",
} as const satisfies Record<string, (typeof LOOK_PREVIEW_CHANNELS)[keyof typeof LOOK_PREVIEW_CHANNELS]>;
const lookPreviewListeners = new Set<(painting: LookPainting) => void>();
ipcRenderer.on(LOOK_PREVIEW.painted, (_event, painting: LookPainting) => {
  try {
    for (const listener of [...lookPreviewListeners]) listener(painting);
  } finally {
    // Said whatever became of it, or the preview would wait for nothing (look-preview/pictures.ts).
    ipcRenderer.send(LOOK_PREVIEW.drawn, painting.picture);
  }
});
/** The one thing of the page read here; the window code is compiled without a page's types. */
declare const document: { readonly hidden: boolean; addEventListener(type: "visibilitychange", listener: () => void): void };
/** Hidden, minimised or wholly covered: the preview of looks rests. Said at the start too, as the page before may have been. */
const sayUnseen = (): void => ipcRenderer.send(LOOK_PREVIEW.unseen, document.hidden);
document.addEventListener("visibilitychange", sayUnseen);
sayUnseen();
// Same values as LOOK_CHANNELS in bridge/looks-api.ts.
const LOOKS = {
  exportFile: "showsteward:looks-export",
  saveCopy: "showsteward:looks-save-copy",
  showFile: "showsteward:looks-show-file",
} as const satisfies Record<string, (typeof LOOK_CHANNELS)[keyof typeof LOOK_CHANNELS]>;

// Same values as GAME_FILE_CHANNELS in bridge/game-files-api.ts.
const GAME_FILES = {
  exportFile: "showsteward:game-files-export",
  saveCopy: "showsteward:game-files-save-copy",
  showFile: "showsteward:game-files-show-file",
} as const satisfies Record<string, (typeof GAME_FILE_CHANNELS)[keyof typeof GAME_FILE_CHANNELS]>;

// Same values as MUSIC_CHANNELS in bridge/music-api.ts.
const MUSIC = {
  addFolder: "showsteward:music-add-folder",
  chooseFolder: "showsteward:music-choose-folder",
  addFolderAt: "showsteward:music-add-folder-at",
  findFolder: "showsteward:music-find-folder",
  findFile: "showsteward:music-find-file",
  useSuggestion: "showsteward:music-use-suggestion",
  importPlaylist: "showsteward:music-import-playlist",
  exportPlaylist: "showsteward:music-export-playlist",
  openFolder: "showsteward:music-open-folder",
} as const satisfies Record<string, (typeof MUSIC_CHANNELS)[keyof typeof MUSIC_CHANNELS]>;

// Same values as WEB_PLAYER_CHANNELS in bridge/web-player-api.ts.
const WEB_PLAYER = {
  state: "showsteward:web-player-state",
  open: "showsteward:web-player-open",
  place: "showsteward:web-player-place",
  run: "showsteward:web-player-run",
  clear: "showsteward:web-player-clear",
  changed: "showsteward:web-player-changed",
} as const satisfies Record<string, (typeof WEB_PLAYER_CHANNELS)[keyof typeof WEB_PLAYER_CHANNELS]>;
const webPlayerListeners = new Set<(state: WebPanelState) => void>();
ipcRenderer.on(WEB_PLAYER.changed, (_event, state: WebPanelState) => {
  for (const listener of [...webPlayerListeners]) listener(state);
});

// Same values as MODVIEW_WINDOW_CHANNELS in bridge/modview-windows-api.ts (the two an app page may use).
const MODVIEW_WINDOWS = {
  open: "showsteward:modview-open",
  closeAll: "showsteward:modview-close-all",
} as const satisfies Record<string, (typeof MODVIEW_WINDOW_CHANNELS)[keyof typeof MODVIEW_WINDOW_CHANNELS]>;

function invokePackages(channel: string, ...args: unknown[]): Promise<unknown> {
  return answer(ipcRenderer.invoke(channel, ...args));
}

/** What the sound devices need of the page's own navigator; this project has no browser types. */
const { mediaDevices } = navigator as unknown as {
  mediaDevices: {
    enumerateDevices(): Promise<{ kind: string; deviceId: string; label: string }[]>;
    addEventListener(type: "devicechange", listener: () => void): void;
    removeEventListener(type: "devicechange", listener: () => void): void;
  };
};

const topicListeners = new Map<string, Set<(payload: unknown) => void>>();
/** The latest payload of each topic that is state (the Core sent its current state), for listeners that join later. */
const latestState = new Map<string, unknown>();
const connectionListeners = new Set<(state: ConnectionState) => void>();
const updateListeners = new Set<(snapshot: UpdateSnapshot) => void>();
const routeListeners = new Set<(route: string) => void>();
const compactListeners = new Set<(on: boolean) => void>();
const extrasListeners = new Set<(open: readonly string[]) => void>();

/** A route asked for before the page listened (its window was opened again while it loaded); given to the first listener. */
let waitingRoute: string | null = null;

ipcRenderer.on(CH.windowsRoute, (_event, route: unknown) => {
  if (typeof route !== "string") return;
  if (routeListeners.size === 0) waitingRoute = route;
  for (const listener of [...routeListeners]) listener(route);
});

ipcRenderer.on(CH.windowsCompactChanged, (_event, on: unknown) => {
  if (typeof on !== "boolean") return;
  for (const listener of [...compactListeners]) listener(on);
});

ipcRenderer.on(CH.windowsExtrasChanged, (_event, open: readonly string[]) => {
  for (const listener of [...extrasListeners]) listener(open);
});

let settleListener: ((asking: () => void) => Promise<boolean>) | null = null;
ipcRenderer.on(CH.windowsSettle, (_event, id: unknown) => {
  const say = (answer: SettleAnswer): void => ipcRenderer.send(CH.windowsSettled, id, answer);
  say("here");
  if (!settleListener) return say("settled");
  settleListener(() => say("asking")).then(
    (ok) => say(ok ? "settled" : "kept"),
    () => say("settled"),
  );
});

ipcRenderer.on(CH.updatesChanged, (_event, snapshot: UpdateSnapshot) => {
  for (const listener of [...updateListeners]) listener(snapshot);
});

ipcRenderer.on(CH.event, (_event, topic: string, payload: unknown, isState: unknown) => {
  if (isState === true && topicListeners.has(topic)) latestState.set(topic, payload);
  for (const listener of [...(topicListeners.get(topic) ?? [])]) listener(payload);
});
ipcRenderer.on(CH.connectionChanged, (_event, state: ConnectionState) => {
  for (const listener of [...connectionListeners]) listener(state);
});

const bridge: ShowStewardBridge = {
  request(method, params) {
    return answer<never>(ipcRenderer.invoke(CH.request, method, params));
  },

  subscribe(topic, listener) {
    let listeners = topicListeners.get(topic);
    if (!listeners) {
      listeners = new Set();
      topicListeners.set(topic, listeners);
      ipcRenderer.send(CH.subscribe, topic);
    }
    const entry = listener as (payload: unknown) => void;
    const joining = listeners.size > 0;
    listeners.add(entry);
    // A later listener on this page gets the topic's current state now (the Core sent it to the first).
    if (joining && latestState.has(topic)) {
      const current = latestState.get(topic);
      queueMicrotask(() => {
        if (listeners.has(entry)) entry(current);
      });
    }
    return () => {
      if (!listeners.delete(entry) || listeners.size > 0) return;
      topicListeners.delete(topic);
      latestState.delete(topic);
      ipcRenderer.send(CH.unsubscribe, topic);
    };
  },

  async connectionState() {
    return ((await ipcRenderer.invoke(CH.connection)) as ConnectionState | null) ?? "closed";
  },

  onConnectionChange(listener) {
    connectionListeners.add(listener);
    return () => connectionListeners.delete(listener);
  },

  updates: {
    async snapshot() {
      return (await ipcRenderer.invoke(CH.updates)) as UpdateSnapshot;
    },
    async run(action) {
      await answer(ipcRenderer.invoke(CH.updatesAction, action));
    },
    onChange(listener) {
      updateListeners.add(listener);
      return () => updateListeners.delete(listener);
    },
  },

  windows: {
    async open(target, route) {
      await answer(ipcRenderer.invoke(CH.windowsOpen, target, route));
    },
    onRoute(listener) {
      routeListeners.add(listener);
      queueMicrotask(() => {
        const waiting = waitingRoute;
        if (waiting === null || !routeListeners.has(listener)) return;
        waitingRoute = null;
        listener(waiting);
      });
      return () => routeListeners.delete(listener);
    },
    async compact() {
      return (await ipcRenderer.invoke(CH.windowsCompact)) === true;
    },
    async setCompact(on) {
      await answer(ipcRenderer.invoke(CH.windowsSetCompact, on));
    },
    onCompactChange(listener) {
      compactListeners.add(listener);
      return () => compactListeners.delete(listener);
    },
    async openExtra(id, editing) {
      await answer(ipcRenderer.invoke(CH.windowsOpenExtra, id, editing));
    },
    async extras() {
      return (await ipcRenderer.invoke(CH.windowsExtras)) as readonly string[];
    },
    onExtrasChange(listener) {
      extrasListeners.add(listener);
      return () => extrasListeners.delete(listener);
    },
    onSettle(listener) {
      settleListener = listener;
      return () => {
        if (settleListener === listener) settleListener = null;
      };
    },
    setTextSize(percent) {
      if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 50 || percent > 300) return;
      if (Math.abs(webFrame.getZoomFactor() - percent / 100) > 0.001) webFrame.setZoomFactor(percent / 100);
    },
  },

  files: {
    pick(kind) {
      return answer<PickedFile[]>(ipcRenderer.invoke(CH.filesPick, kind));
    },
    // The path is read here, from the dropped file itself; the page never supplies one. A file the
    // page made (not one dropped from this computer) has no path and is left out.
    dropped(files) {
      const paths: string[] = [];
      for (const file of Array.from(files ?? []).slice(0, MAX_DROPPED)) {
        let found: string;
        try {
          found = webUtils.getPathForFile(file);
        } catch {
          found = "";
        }
        if (found) paths.push(found);
      }
      return paths.length === 0 ? Promise.resolve([]) : answer<PickedFile[]>(ipcRenderer.invoke(CH.filesDropped, paths));
    },
  },

  packages: {
    open: () => invokePackages(PACKAGES.open) as never,
    save: (options, fileName) => invokePackages(PACKAGES.save, options, fileName) as never,
    showFolder: async () => {
      await invokePackages(PACKAGES.showFolder);
    },
    given: () => invokePackages(PACKAGES.given) as never,
    openPack: () => invokePackages(PACKAGES.openPack) as never,
    savePack: (options, fileName) => invokePackages(PACKAGES.savePack, options, fileName) as never,
  },

  themes: {
    exportFile: (id, options) => invokePackages(THEMES.exportFile, id, options) as never,
    saveCopy: (id, kind, looks) => invokePackages(THEMES.saveCopy, id, kind, looks) as never,
    makePage: (page) => invokePackages(THEMES.makePage, page) as never,
    openPage: async (file) => {
      await invokePackages(THEMES.openPage, file);
    },
    showFile: async (file) => {
      await invokePackages(THEMES.showFile, file);
    },
    pagePicture: (id, looks) => invokePackages(THEMES.pagePicture, id, looks) as never,
  },

  looks: {
    exportFile: (id) => invokePackages(LOOKS.exportFile, id) as never,
    saveCopy: (id) => invokePackages(LOOKS.saveCopy, id) as never,
    showFile: async (file) => {
      await invokePackages(LOOKS.showFile, file);
    },
  },

  gameFiles: {
    exportFile: (id, theme) => invokePackages(GAME_FILES.exportFile, id, theme) as never,
    saveCopy: (id, theme) => invokePackages(GAME_FILES.saveCopy, id, theme) as never,
    showFile: async (file) => {
      await invokePackages(GAME_FILES.showFile, file);
    },
  },

  music: {
    addFolder: (options) => invokePackages(MUSIC.addFolder, options?.label) as never,
    chooseFolder: () => invokePackages(MUSIC.chooseFolder) as never,
    addFolderAt: (folder, options) => invokePackages(MUSIC.addFolderAt, { path: folder, label: options?.label }) as never,
    findFolder: (group) => invokePackages(MUSIC.findFolder, group) as never,
    findFile: (group) => invokePackages(MUSIC.findFile, group) as never,
    useSuggestion: (group) => invokePackages(MUSIC.useSuggestion, group) as never,
    importPlaylist: () => invokePackages(MUSIC.importPlaylist) as never,
    exportPlaylist: (id) => invokePackages(MUSIC.exportPlaylist, id) as never,
    openFolder: (source, path) => invokePackages(MUSIC.openFolder, source, path) as never,
    // The list is the page's own (its permission to read the names is in window/policy.ts).
    async outputDevices() {
      const all = await mediaDevices.enumerateDevices();
      return all
        .filter((d) => d.kind === "audiooutput" && !["", "default", "communications"].includes(d.deviceId))
        .map((d) => ({ id: d.deviceId.slice(0, 300), name: d.label.slice(0, 200) }));
    },
    onOutputDevicesChange(listener) {
      const heard = (): void => listener();
      mediaDevices.addEventListener("devicechange", heard);
      return () => mediaDevices.removeEventListener("devicechange", heard);
    },
  },

  lookPreview: {
    arrange: async (sheet) => {
      await invokePackages(LOOK_PREVIEW.arrange, sheet);
    },
    close: () => ipcRenderer.send(LOOK_PREVIEW.close),
    onPainted(listener) {
      lookPreviewListeners.add(listener);
      return () => lookPreviewListeners.delete(listener);
    },
  },

  webPlayer: {
    state: () => ipcRenderer.invoke(WEB_PLAYER.state) as never,
    open: (site) => invokePackages(WEB_PLAYER.open, site) as never,
    place: (placement) => ipcRenderer.send(WEB_PLAYER.place, placement),
    run: async (action) => {
      await invokePackages(WEB_PLAYER.run, action);
    },
    clearSignIn: async (site) => {
      await invokePackages(WEB_PLAYER.clear, site);
    },
    onChange(listener) {
      webPlayerListeners.add(listener);
      return () => webPlayerListeners.delete(listener);
    },
  },

  appPages: {
    about: () => invokePackages(APP_PAGES.about) as never,
    notices: () => invokePackages(APP_PAGES.notices) as never,
    openLink: async (link) => {
      await invokePackages(APP_PAGES.openLink, link);
    },
    open: async (what) => {
      await invokePackages(APP_PAGES.open, what);
    },
    startup: () => invokePackages(APP_PAGES.startup) as never,
    setStartup: (on) => invokePackages(APP_PAGES.setStartup, on) as never,
    saveBundle: () => invokePackages(APP_PAGES.saveBundle) as never,
    showBundle: async () => {
      await invokePackages(APP_PAGES.showBundle);
    },
    exportProfile: (choice) => invokePackages(APP_PAGES.exportProfile, choice) as never,
    pickProfile: () => invokePackages(APP_PAGES.pickProfile) as never,
    importProfile: (viewers, shared) => invokePackages(APP_PAGES.importProfile, viewers, shared) as never,
    saveNotices: () => invokePackages(APP_PAGES.saveNotices) as never,
    openSite: async (id) => {
      await invokePackages(APP_PAGES.openSite, id);
    },
    saveImportList: (session) =>
      (session === undefined ? invokePackages(APP_PAGES.saveImportList) : invokePackages(APP_PAGES.saveImportList, session)) as never,
    saveQuotes: () => invokePackages(APP_PAGES.saveQuotes) as never,
    saveGiveaways: () => invokePackages(APP_PAGES.saveGiveaways) as never,
    signInHomeAssistant: (address) => invokePackages(APP_PAGES.signInHomeAssistant, address) as never,
    chooseBackupFolder: () => invokePackages(APP_PAGES.chooseBackupFolder) as never,
    pickBackup: (found) => invokePackages(APP_PAGES.pickBackup, found === true) as never,
  },

  modViewWindows: {
    open: async (channel) => {
      await invokePackages(MODVIEW_WINDOWS.open, channel);
    },
    closeAll: async () => {
      await invokePackages(MODVIEW_WINDOWS.closeAll);
    },
  },
};

contextBridge.exposeInMainWorld("showsteward", bridge);
