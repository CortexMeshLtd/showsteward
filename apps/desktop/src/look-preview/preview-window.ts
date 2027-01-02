/**
 * The overlay's own page, drawn where nobody sees it, for the Studio's preview of widgets' looks (decision 72). It is the
 * page OBS has, from the same server, with the same closed frames and policy; its name (LOOK_PREVIEW_OVERLAY) is all that
 * differs, and the server refuses that one in OBS. It has a session of its own with nothing kept, no preload and no
 * permissions, and may load from the overlay server alone.
 *
 * It paints into a picture (offscreen rendering), and only the pixels leave it, one picture at a time (pictures.ts).
 */
import { BrowserWindow, session, type Session } from "electron";
import type { LookSheet } from "../bridge/look-preview-api.js";
import { createPictures, type PictureDeps } from "./pictures.js";
import { isDrawn, previewMayLoad, previewPage, sheetSize, stageAreas } from "./sheet.js";

/** Not "persist:": nothing it loads is kept on disk. */
const PARTITION = "look-preview";
/** Enough to judge a movement by, at half the cost. */
const FRAMES_A_SECOND = 30;
const LOOK_AGAIN_MS = 60;
const LOAD_AGAIN_MS = 1_500;
/** After a rest, for a page with nothing that moves: by then it has drawn what changed meanwhile. */
const PAINT_AGAIN_MS = 1_000;
/**
 * The page is asked for a sign of life now and then, and started again when there is none for this long: a look that never
 * finishes drawing (decision 72) may have a process of its own, or share the page's. The page itself says which look it was
 * well before this in the first case; in the second no look can be put to use from here, as none is ever said to be drawn.
 */
const ALIVE_EVERY_MS = 3_000;
const HUNG_MS = 12_000;
/** One picture that does this again and again is left alone until another is asked for. */
const HUNG_MOST = 3;

export interface PreviewWindow {
  arrange(sheet: LookSheet, port: number): void;
  /** Loads the page with no picture asked of it: for HTML that is looked at out of sight, which the page does by itself. */
  open(port: number): void;
  /** Stops and starts painting: nobody can see the Studio. */
  rest(on: boolean): void;
  /** The Studio has drawn this picture. */
  answered(picture: number): void;
  close(): void;
}

const windows = new WeakSet<BrowserWindow>();
/** Whether it is one of these, and no window of the streamer's. */
export const isPreviewWindow = (window: BrowserWindow): boolean => windows.has(window);

/** The port the one session may load from now. */
let allowed: number | null = null;

function previewSession(): Session {
  const own = session.fromPartition(PARTITION);
  own.setPermissionCheckHandler(() => false);
  own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  own.setDevicePermissionHandler(() => false);
  own.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !previewMayLoad(details.url, allowed) }));
  own.removeAllListeners("will-download");
  own.on("will-download", (event) => event.preventDefault());
  return own;
}

export function openPreviewWindow(send: PictureDeps["send"]): PreviewWindow {
  const win = new BrowserWindow({
    show: false,
    width: 64,
    height: 64,
    useContentSize: true,
    enableLargerThanScreen: true,
    frame: false,
    transparent: true,
    skipTaskbar: true,
    title: "ShowSteward look preview",
    webPreferences: {
      offscreen: { deviceScaleFactor: 1 },
      session: previewSession(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      devTools: false,
      backgroundThrottling: false,
    },
  });
  windows.add(win);
  const { webContents: page } = win;
  page.setAudioMuted(true);
  page.setFrameRate(FRAMES_A_SECOND);
  let closed = false;
  let sheet: LookSheet | null = null;
  let isAsked = false;
  /** The sheet the page is known to show. Until then what it paints is a mixture, and stays here. */
  let drawn: number | null = null;
  let looking: NodeJS.Timeout | undefined;
  let loading: NodeJS.Timeout | undefined;
  let waking: NodeJS.Timeout | undefined;
  let hung = 0;
  let askedAt: number | null = null;
  const repaint = (): void => {
    if (!closed && !page.isCrashed()) page.invalidate();
  };
  const pictures = createPictures({
    send,
    repaint,
    later: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
  });

  const load = (): void => {
    clearTimeout(loading);
    if (!closed && allowed !== null) page.loadURL(previewPage(allowed)).catch(() => undefined); // did-fail-load tries again
  };
  const later = (): void => {
    clearTimeout(loading);
    loading = setTimeout(load, LOAD_AGAIN_MS);
  };
  page.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
    // -3 is one load taking another's place.
    if (isMainFrame && code !== -3) later();
  });
  page.on("render-process-gone", () => {
    drawn = null;
    pictures.show(null);
    askedAt = null;
    if (hung < HUNG_MOST) later();
  });
  // Started again after it had drawn the sheet, it is looked at again until it has.
  page.on("did-finish-load", () => {
    if (drawn === null) look();
  });
  const alive = setInterval(() => {
    if (closed || !isAsked || page.isCrashed() || page.isLoadingMainFrame()) return void (askedAt = null);
    if (askedAt === null) {
      const mine = (askedAt = performance.now());
      const answered = (): void => void (askedAt === mine && (askedAt = null));
      page.executeJavaScript("1").then(answered, answered);
    } else if (performance.now() - askedAt >= HUNG_MS) {
      hung++;
      page.forcefullyCrashRenderer();
    }
  }, ALIVE_EVERY_MS);

  /** However the window goes: ShowSteward quitting takes it without asking here, and a timer would then find nothing. */
  const stop = (): void => {
    closed = true;
    clearInterval(alive);
    clearTimeout(looking);
    clearTimeout(loading);
    clearTimeout(waking);
    pictures.stop();
  };
  win.once("closed", stop);
  page.once("destroyed", stop);

  /** Only the last to look goes on looking. */
  let looks = 0;
  const look = (): void => {
    clearTimeout(looking);
    const wanted = sheet;
    if (closed || !wanted) return;
    const mine = ++looks;
    const settle = (is: unknown): void => {
      if (closed || mine !== looks) return;
      if (is === true) {
        drawn = wanted.number;
        pictures.show({ number: wanted.number, areas: stageAreas(wanted) });
        page.invalidate();
      } else looking = setTimeout(look, LOOK_AGAIN_MS);
    };
    page.executeJavaScript(isDrawn(wanted)).then(settle, () => settle(false));
  };

  page.on("paint", (_event, dirty, image) => {
    if (closed || drawn === null || sheet?.number !== drawn) return;
    const all = image.getSize();
    const size = sheetSize(sheet);
    // One from before the page changed size.
    if (all.width !== size.width || all.height !== size.height) return;
    const x = Math.max(0, Math.floor(dirty.x));
    const y = Math.max(0, Math.floor(dirty.y));
    const area = {
      x,
      y,
      width: Math.min(all.width, Math.ceil(dirty.x + dirty.width)) - x,
      height: Math.min(all.height, Math.ceil(dirty.y + dirty.height)) - y,
    };
    if (area.width > 0 && area.height > 0) pictures.painted(area, image);
  });

  return {
    arrange(next, port) {
      if (closed) return;
      const moved = allowed !== port;
      allowed = port;
      const first = !isAsked;
      isAsked = true;
      sheet = next;
      drawn = null;
      pictures.show(null);
      const { width, height } = sheetSize(next);
      win.setContentSize(width, height);
      // Left alone for hanging: this may be another picture.
      const again = page.isCrashed() && hung >= HUNG_MOST;
      hung = 0;
      if (first || moved || again) load();
      look();
    },
    open(port) {
      if (closed) return;
      allowed = port;
      isAsked = true;
      load();
    },
    rest(on) {
      if (closed) return;
      clearTimeout(waking);
      if (on) page.stopPainting();
      else if (!page.isPainting()) {
        pictures.awake();
        page.startPainting();
        page.invalidate();
        waking = setTimeout(repaint, PAINT_AGAIN_MS);
      }
    },
    answered: (picture) => pictures.answered(picture),
    close() {
      if (closed) return;
      stop();
      if (!win.isDestroyed()) win.destroy();
    },
  };
}
