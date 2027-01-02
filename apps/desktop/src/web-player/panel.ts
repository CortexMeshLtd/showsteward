/**
 * The web player's panel: one site's own website, in a view of its own laid over the Studio's page.
 * It is a guest. It has no preload, no Node, nothing of ShowSteward's, and its own session
 * (site-session.ts). No script is put into it and nothing is read from it but what any browser shows
 * around a page: its address, whether it is loading, and whether it makes sound.
 *
 * It belongs to no window: the Studio's page says where to lay it, and takes it off again when the
 * streamer goes elsewhere or closes the Studio. It goes on playing meanwhile.
 */
import { net, type BrowserWindow, View, WebContentsView, type Session, type WebContents } from "electron";
import { pageOf } from "../window/page-of.js";
import { checkPage, createPresses, newWindow, OUTSIDE_LINKS_MS, shownAddress, toWindow, type GuardOptions, type Placement } from "./guards.js";

/** The corners of the card it sits in are drawn by the page; the panel's own are square. */
const BACKGROUND = "#ffffff";
const SIGN_IN_SIZE = { width: 520, height: 700 };
/**
 * A reload waits for the page's own process. One that does nothing with the site's answer for this long is
 * taken to be stuck. A site that is only slow has not answered yet, and its page goes on meanwhile.
 */
const RELOAD_WITHIN_MS = 5_000;

export interface PanelState {
  /** The address shown, without "https://". "" until a page has loaded. */
  address: string;
  loading: boolean;
  canGoBack: boolean;
  /** A page that was not opened, and why. The page before it is still there. */
  refused: string | null;
  /** The page is not there: it would not load, or it stopped working. */
  failed: string | null;
}

export interface PanelOptions extends GuardOptions {
  session: Session;
  home: string;
  /** Tests: nothing is ever shown on the screen. */
  hidden: boolean;
  openOutside: (url: string) => void;
  onChange(): void;
  onAudible(): void;
  log: (message: string) => void;
}

export interface Panel {
  readonly contents: WebContents;
  state(): PanelState;
  load(): void;
  back: () => void;
  reload: () => void;
  openInBrowser: () => void;
  focus: () => void;
  audible(): boolean;
  /** What the page calls itself, as a browser's tab has it. */
  title(): string;
  /** Its sound is not being taken, so it must not be heard on its own. */
  silence(on: boolean): void;
  place(window: BrowserWindow | null, placement: Placement | null, zoom: number): void;
  /** Whose page it is laid over now. */
  window(): BrowserWindow | null;
  refused(contentsId: number, why: string): void;
  /** The site has sent the page that was asked for. */
  answered(contentsId: number): void;
  close(): void;
}

const ABORTED = -3;
const BLOCKED_BY_US = -20;
/** What the browser makes of any refusal of the gate's, and being offline is one: it never says so itself (Electron 45). */
const NOT_LET_THROUGH = -111;
const failure = (code: number): string => {
  if (code === -106 || (code === NOT_LET_THROUGH && !net.isOnline())) return "This computer is offline. Connect to the internet, then reload.";
  if (code === -118 || code === -7) return "The site took too long to answer. Reload to try again.";
  if (code <= -200 && code > -300) return "The site's security certificate isn't right, so it was not opened.";
  return "The site couldn't be reached. Check your internet connection, then reload.";
};

export function createPanel(options: PanelOptions): Panel {
  const view = new WebContentsView({
    webPreferences: {
      session: options.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      safeDialogs: true,
      devTools: false,
      backgroundThrottling: false,
      autoplayPolicy: "document-user-activation-required",
    },
  });
  view.setBackgroundColor(BACKGROUND);
  // Cuts the panel to the part of it that can be seen.
  const frame = new View();
  frame.addChildView(view);
  const contents = view.webContents;
  const signIns = new Set<BrowserWindow>();
  const links: number[] = [];
  let window: BrowserWindow | null = null;
  let refusedWhy: string | null = null;
  let failed: string | null = null;
  let closed = false;
  /** Reload was pressed, and the page has not come yet. */
  let waiting = false;
  let reloading: ReturnType<typeof setTimeout> | undefined;
  let stuck = false;
  let saidUnasked = false;

  const gone = (): boolean => closed || contents.isDestroyed();
  const changed = (): void => {
    if (!gone()) options.onChange();
  };

  /** Somebody can be looking at the panel, so a press in it can be theirs. */
  const seen = (): boolean =>
    frame.getVisible() && window !== null && !window.isDestroyed() && (options.hidden || (window.isVisible() && !window.isMinimized()));

  /** The rules every page here is under: the panel's, and its sign-in windows'. */
  function guard(guest: WebContents, refuse: (why: string) => void, inSight: () => boolean): void {
    const presses = createPresses();
    // Hears a press in a frame from another site too, which "input-event" does not: "Sign in with Google" is often in one.
    guest.on("before-mouse-event", (_event, mouse) => {
      if (mouse.type === "mouseDown") presses.down();
      else if (mouse.type === "mouseUp") presses.up();
    });
    guest.on("before-input-event", (_event, input) => {
      if (input.key === "Escape" || input.isAutoRepeat) return;
      if (input.type === "keyDown") presses.down();
      else if (input.type === "keyUp") presses.up();
    });
    // A finger on a touch screen is neither.
    guest.on("input-event", (_event, input) => {
      if (input.type === "gestureTap") presses.down();
    });
    // WebRTC keeps to the gate too, which lets none of it out.
    guest.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
    const look = (event: { preventDefault(): void; url: string; isMainFrame: boolean }): void => {
      const verdict = checkPage(event.url, options, event.isMainFrame ? "top" : "inner");
      // An upgrade happens on the way out (site-session.ts), where a redirect's is caught as well.
      if (verdict.do !== "refuse") return;
      event.preventDefault();
      if (event.isMainFrame) refuse(verdict.why);
    };
    guest.on("will-frame-navigate", look);
    guest.on("will-redirect", look);
    guest.on("will-attach-webview", (event) => event.preventDefault());
    // A site may not hold the panel by asking whether to leave.
    guest.on("will-prevent-unload", (event) => event.preventDefault());
    guest.on("select-client-certificate", (event, _url, _list, done) => {
      event.preventDefault();
      (done as () => void)(); // none: the site gets no certificate of the streamer's
    });
    guest.on("select-bluetooth-device", (event, _devices, done) => {
      event.preventDefault();
      done("");
    });
    guest.setWindowOpenHandler(({ url, disposition }) => {
      const now = Date.now();
      while (links.length > 0 && links[0]! < now - OUTSIDE_LINKS_MS) links.shift();
      let what = newWindow({ url, disposition }, { signInWindows: signIns.size, recentLinks: links.length }, options);
      if (what !== "refuse" && !(inSight() && presses.take())) {
        what = "refuse";
        if (!saidUnasked) options.log("The web player's site tried to open a window or a link with nobody pressing anything, so it was not opened");
        saidUnasked = true;
      }
      if (what === "browser") {
        links.push(now);
        options.openOutside(url);
      }
      if (what !== "sign-in") return { action: "deny" };
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          ...SIGN_IN_SIZE,
          ...(window && !window.isDestroyed() ? { parent: window } : {}),
          show: !options.hidden,
          title: shownAddress(url) || "Sign in",
          autoHideMenuBar: true,
          fullscreenable: false,
          backgroundColor: BACKGROUND,
          webPreferences: {
            session: options.session,
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webviewTag: false,
            spellcheck: false,
            safeDialogs: true,
            devTools: false,
            preload: undefined,
          },
        },
      };
    });
    guest.on("did-create-window", (win) => {
      signIns.add(win);
      win.once("closed", () => signIns.delete(win));
      win.removeMenu();
      // Music comes from the panel alone.
      win.webContents.setAudioMuted(true);
      // The title says whose page it is, not what the page calls itself.
      const name = (): void => win.setTitle(shownAddress(win.webContents.getURL()).split("/")[0] || "Sign in");
      win.on("page-title-updated", (event) => {
        event.preventDefault();
        name();
      });
      win.webContents.on("did-navigate", name);
      guard(
        win.webContents,
        () => undefined,
        () => true,
      );
    });
  }

  guard(
    contents,
    (why) => {
      refusedWhy = why;
      changed();
    },
    seen,
  );
  contents.on("did-start-loading", changed);
  contents.on("did-stop-loading", changed);
  contents.on("did-start-navigation", (details) => {
    if (!details.isMainFrame || details.isSameDocument) return;
    refusedWhy = null;
    changed();
  });
  function reloaded(): void {
    waiting = false;
    clearTimeout(reloading);
    reloading = undefined;
  }
  contents.on("did-navigate", () => {
    reloaded();
    failed = null;
    changed();
  });
  contents.on("did-navigate-in-page", changed);
  contents.on("page-title-updated", changed);
  contents.on("did-fail-load", (_event, code, text, _url, isMainFrame) => {
    if (!isMainFrame || code === ABORTED) return;
    reloaded();
    options.log(`The web player's page did not load (${text || code})`);
    failed = code === BLOCKED_BY_US ? (refusedWhy ?? "That page was not opened.") : failure(code);
    changed();
  });
  contents.on("render-process-gone", (_event, { reason }) => {
    if (gone()) return;
    reloaded();
    if (stuck) {
      stuck = false;
      // Not from inside this event: the page that went is still being cleared away.
      setImmediate(() => !gone() && contents.reload());
      return;
    }
    options.log(`The web player's site stopped working (${reason})`);
    failed = "The site stopped working. Reload it to carry on.";
    changed();
  });
  contents.on("audio-state-changed", () => {
    if (!gone()) options.onAudible();
  });
  // F6 takes the keyboard back out, as the panel's button in the page says.
  contents.on("before-input-event", (event, input) => {
    const page = pageOf(window);
    if (input.type !== "keyDown" || input.key !== "F6" || !page) return;
    event.preventDefault();
    page.focus();
  });

  /** A page that hangs holds up its own reload for ever, so its process is ended and it is opened again. */
  function unstick(): void {
    reloaded();
    if (gone() || !contents.isLoadingMainFrame()) return;
    options.log("The web player's site stopped answering, so it was closed and opened again");
    failed = "The site stopped answering. Opening it again…";
    stuck = true;
    contents.forcefullyCrashRenderer();
    changed();
  }

  function detach(): void {
    const was = window;
    window = null;
    if (was && !was.isDestroyed()) was.contentView.removeChildView(frame);
  }

  return {
    contents,
    state: () => ({
      address: gone() ? "" : shownAddress(contents.getURL()),
      loading: !gone() && contents.isLoadingMainFrame(),
      canGoBack: !gone() && contents.navigationHistory.canGoBack(),
      refused: refusedWhy,
      failed,
    }),
    load: () => void contents.loadURL(options.home).catch(() => undefined),
    back() {
      if (!gone() && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
    },
    reload() {
      if (gone()) return;
      refusedWhy = null;
      // A page that never loaded has nothing to reload but its front page.
      if (shownAddress(contents.getURL()) === "") void contents.loadURL(options.home).catch(() => undefined);
      else {
        waiting = true;
        contents.reload();
      }
      changed();
    },
    openInBrowser() {
      const url = gone() ? "" : contents.getURL();
      options.openOutside(shownAddress(url) === "" ? options.home : url);
    },
    focus() {
      if (!gone() && window) contents.focus();
    },
    audible: () => !gone() && contents.isCurrentlyAudible(),
    title: () => (gone() ? "" : contents.getTitle()),
    silence(on) {
      if (!gone()) contents.setAudioMuted(on);
    },
    place(next, placement, zoom) {
      if (gone()) return;
      if (!next || next.isDestroyed()) return detach();
      if (window !== next) {
        detach();
        window = next;
        next.contentView.addChildView(frame);
      }
      const at = placement && toWindow(placement, zoom);
      if (at) {
        frame.setBounds(at.frame);
        view.setBounds(at.inside);
      }
      frame.setVisible(at !== null);
    },
    window: () => window,
    answered(id) {
      // Pressed again while it waits, it does not wait longer.
      if (waiting && !gone() && contents.id === id) reloading ??= setTimeout(unstick, RELOAD_WITHIN_MS);
    },
    refused(id, why) {
      if (gone() || contents.id !== id) return;
      refusedWhy = why;
      changed();
    },
    close() {
      if (closed) return;
      detach();
      closed = true;
      clearTimeout(reloading);
      for (const win of signIns) if (!win.isDestroyed()) win.destroy();
      if (!contents.isDestroyed()) contents.close();
    },
  };
}
