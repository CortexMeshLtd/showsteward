/**
 * S-O43: a small, still picture of a theme's page. The real page, written to a temp folder, is opened
 * in a window that is never shown, with nothing of the app in it: a session of its own, no preload, no
 * network and no permissions. `#still=1` asks the page to keep still, and it says when its picture and
 * fonts are in.
 */
import { pathToFileURL } from "node:url";
import { BrowserWindow, session, type Session } from "electron";

/** Not "persist:": nothing it loads is kept on disk. */
const PARTITION = "theme-page-picture";
const SIZE = { width: 1280, height: 800 };
/** Twice S-O43's size, for a sharp picture on a sharp screen. */
const PICTURE_WIDTH = 640;
const LONGEST_MS = 15_000;

/** What the page may load: itself, and the picture it makes from its own text. */
export const allowedRequest = (url: string, page: string): boolean => url.split("#")[0] === page || url.startsWith("blob:") || url.startsWith("data:");

function pageSession(page: string): Session {
  const own = session.fromPartition(PARTITION);
  own.setPermissionCheckHandler(() => false);
  own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  own.setDevicePermissionHandler(() => false);
  own.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !allowedRequest(details.url, page) }));
  own.removeAllListeners("will-download");
  own.on("will-download", (event) => event.preventDefault());
  return own;
}

const READY = `new Promise((done) => {
  const look = () => (document.documentElement.dataset.ready ? requestAnimationFrame(() => requestAnimationFrame(() => done(true))) : setTimeout(look, 50));
  look();
})`;

let last: Promise<unknown> = Promise.resolve();

/** One at a time: they share a session, which lets one page load. */
export function pictureOfPage(file: string): Promise<string | null> {
  const next = last.then(() => draw(file));
  last = next.catch(() => undefined);
  return next;
}

async function draw(file: string): Promise<string | null> {
  const page = pathToFileURL(file).href;
  const win = new BrowserWindow({
    ...SIZE,
    show: false,
    skipTaskbar: true,
    useContentSize: true,
    title: "ShowSteward theme page",
    webPreferences: {
      session: pageSession(page),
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
  win.webContents.setAudioMuted(true);
  let timer: NodeJS.Timeout | undefined;
  try {
    const drawn = (async () => {
      await win.loadURL(`${page}#still=1`);
      await win.webContents.insertCSS("::-webkit-scrollbar { display: none; }");
      await win.webContents.executeJavaScript(READY);
      // Counted as visible while it is captured, or the window would have drawn nothing yet.
      const image = await win.webContents.capturePage(undefined, { stayHidden: false });
      return image.isEmpty() ? null : `data:image/jpeg;base64,${image.resize({ width: PICTURE_WIDTH, quality: "best" }).toJPEG(85).toString("base64")}`;
    })();
    const tooLong = new Promise<null>((done) => (timer = setTimeout(() => done(null), LONGEST_MS)));
    return await Promise.race([drawn, tooLong]);
  } finally {
    clearTimeout(timer);
    if (!win.isDestroyed()) win.destroy();
  }
}
