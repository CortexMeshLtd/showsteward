/**
 * The app's windows (architecture section 1: a Dashboard window, a Studio window and the streamer's extra windows): locked-down
 * web preferences, the app's own title bar (frame.ts). window/memory.ts remembers where each was, and shows it.
 */
import { BrowserWindow } from "electron";
import type { Rect } from "./bounds.js";
import type { ExtraWindowKey } from "./extra-windows.js";
import { frameOptions, WINDOW_BACKGROUND, type WindowTheme } from "./frame.js";
import { APP_ORIGIN } from "./policy.js";

export type AppWindowKind = "dashboard" | "studio" | "extra";

/** Each of the app's windows: at most one Dashboard and one Studio, and any number of extra ones (D-61). Its place is kept by this. */
export type AppWindowId = "dashboard" | "studio" | ExtraWindowKey;
export const windowKind = (id: AppWindowId): AppWindowKind => (id === "dashboard" || id === "studio" ? id : "extra");

/** Default sizes. The Studio is a full-size editing window (decision record 11). */
export const DEFAULT_SIZES: Readonly<Record<AppWindowKind, { width: number; height: number }>> = {
  dashboard: { width: 1100, height: 720 },
  studio: { width: 1280, height: 800 },
  extra: { width: 600, height: 640 },
};

const PAGES: Readonly<Record<AppWindowKind, { file: string; title: string; minWidth: number; minHeight: number }>> = {
  dashboard: { file: "index.html", title: "ShowSteward", minWidth: 640, minHeight: 420 },
  studio: { file: "studio.html", title: "ShowSteward Studio", minWidth: 800, minHeight: 520 },
  // One panel on a small monitor is enough of a window.
  extra: { file: "extra-window.html", title: "ShowSteward", minWidth: 340, minHeight: 240 },
};

/** The smallest a window of this kind may be made (D-03's compact strip sets its own while it shows). */
export function minimumSize(kind: AppWindowKind): { width: number; height: number } {
  return { width: PAGES[kind].minWidth, height: PAGES[kind].minHeight };
}

export interface AppWindowOptions {
  kind: AppWindowKind;
  /** Absolute path of the compiled preload (preload.cjs). */
  preload: string;
  bounds: Rect;
  devTools: boolean;
  /** Window and taskbar icon (.ico on Windows, PNG elsewhere); Electron's own when absent. */
  icon?: string;
  /** Windows, development only: the identity the window has on the taskbar, when it must not be the app's own. */
  taskbarId?: string;
  /** A route to open at (the page's location hash, "#overlay-themes"); checked by the caller. */
  route?: string;
  platform?: NodeJS.Platform;
  /** The look the streamer chose (S-19), for the system's controls and what shows before the page draws. Dark when absent. */
  theme?: WindowTheme;
}

/** Not shown yet: that is window/memory.ts's to do, once its page has drawn. */
export function createAppWindow(options: AppWindowOptions): BrowserWindow {
  const page = PAGES[options.kind];
  const win = new BrowserWindow({
    ...options.bounds,
    minWidth: page.minWidth,
    minHeight: page.minHeight,
    show: false,
    title: page.title,
    icon: options.icon,
    // UX-101: the saved theme's colours, so a light window neither flashes dark nor has dark controls.
    backgroundColor: WINDOW_BACKGROUND[options.theme ?? "dark"],
    ...frameOptions(options.platform ?? process.platform, options.theme ?? "dark"),
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      safeDialogs: true,
      devTools: options.devTools,
    },
  });

  if (options.taskbarId) win.setAppDetails({ appId: options.taskbarId });

  void win.loadURL(`${APP_ORIGIN}/${page.file}${options.route ?? ""}`);
  return win;
}
