/**
 * The Listen player's window: never shown, never in the taskbar, and with nothing of the app in it. It
 * loads the Core's own music page (127.0.0.1) in a session of its own with no preload, so the page has no
 * way to ShowSteward but its channel, and may do one thing a browser page may not: play to a chosen sound
 * device and read the devices' names. The microphone and everything else are refused.
 */
import { BrowserWindow, session, type Session } from "electron";
import type { ListenWindow } from "./host.js";

/** Not "persist:": nothing it loads is kept on disk. */
const PARTITION = "listen-player";

/** Names of sound devices need the "media" check for sound; setSinkId needs "speaker-selection". */
export function allowsListenPermission(permission: string, mediaType?: string): boolean {
  return permission === "speaker-selection" || (permission === "media" && mediaType !== "video");
}

function listenSession(): Session {
  const own = session.fromPartition(PARTITION);
  const ours = (origin: string): boolean => {
    try {
      return new URL(origin).hostname === "127.0.0.1";
    } catch {
      return false;
    }
  };
  own.setPermissionCheckHandler((_contents, permission, origin, details) => ours(origin) && allowsListenPermission(permission, details.mediaType));
  // Never a microphone or camera: only choosing the device.
  own.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback((permission as string) === "speaker-selection" && ours(details.requestingUrl)),
  );
  own.setDevicePermissionHandler(() => false);
  return own;
}

export function openListenWindow(page: string, options: { muted: boolean; devTools: boolean; onGone: (why: string) => void }): ListenWindow {
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 120,
    skipTaskbar: true,
    title: "ShowSteward music",
    webPreferences: {
      session: listenSession(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      devTools: options.devTools,
      // Nobody clicks in it, and it must keep time while nothing shows.
      autoplayPolicy: "no-user-gesture-required",
      backgroundThrottling: false,
    },
  });
  // Test runs never make a sound.
  if (options.muted) win.webContents.setAudioMuted(true);
  let closed = false;
  const gone = (why: string): void => {
    if (!closed) options.onGone(why);
  };
  win.webContents.on("render-process-gone", (_event, details) => gone(details.reason));
  win.webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame) gone(description || String(code));
  });
  win.on("closed", () => {
    gone("closed");
    closed = true;
  });
  win.loadURL(page).catch(() => undefined); // did-fail-load says so
  return {
    close() {
      closed = true;
      if (!win.isDestroyed()) win.destroy();
    },
  };
}
