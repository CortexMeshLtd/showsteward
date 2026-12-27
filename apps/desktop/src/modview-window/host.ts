/**
 * MV-18 (decision record 64): a window for each channel this streamer mods for, opened from D-53. The window's top is
 * ShowSteward's own page (renderer/modview-dash/window-top.tsx: the title bar and the line that says whose channel
 * it is, in that channel's colour); under it, in a view of its own, the relay's mod view page for that channel, signed
 * in with this ShowSteward's own Twitch sign-in: the Core makes the session (`modView.windowSession`) and does the
 * page's Twitch work (`modView.windowCall`), so the token never reaches the page.
 *
 * The page is a guest from the internet (lesson 105). It has no Node, its own sandboxed process with context isolation,
 * and a preload (preload.cts) that gives it exactly `window.showstewardModView = { session, call }` for its own
 * channel. It may load and talk to the relay's origin only (page-session.ts), move between the relay's /mods pages
 * only, open no window, attach no web view, download nothing, get no permission or device, and hold nothing open when
 * the window closes; a plain https link pressed in it opens in the browser, at most a few at a time. Its sound is off:
 * nothing from their channel plays here, is read aloud, or sets off rules (it feeds nothing to the Core but `call`).
 * A page that stops answering is closed and opened again.
 *
 * Closing a window ends nothing on the channel's side. Which windows are open goes to the Core
 * (`modView.reportWindows`), for the "Modding comedymonkey" chip (D-53); a channel that takes the mod view away
 * while its window is open has its window closed.
 */
import { BrowserWindow, WebContentsView, type IpcMainInvokeEvent } from "electron";
import type { IpcClient } from "@showsteward/core/ipc-client";
import { modLoginSchema, type AppContract, type ModViewState, type MvSession } from "@showsteward/protocol";
import { MODVIEW_WINDOW_CHANNELS } from "../bridge/modview-windows-api.js";
import { handle, handleFrom, refuse, stopHandling } from "../bridge/trusted.js";
import { createPresses } from "../web-player/guards.js";
import { sized } from "../window/bounds.js";
import { frameOptions, TITLE_BAR, WINDOW_BACKGROUND, type WindowTheme } from "../window/frame.js";
import type { WindowMemory } from "../window/memory.js";
import { APP_ORIGIN } from "../window/policy.js";
import {
  devicePublicKey,
  mayNavigate,
  mayOpenOutside,
  MAX_OUTSIDE_LINKS,
  OUTSIDE_LINKS_MS,
  pageAddress,
  readCall,
  sessionFresh,
  windowTitle,
  type PageAddress,
} from "./guards.js";
import { modViewSession } from "./page-session.js";
import { applyWindowTheme } from "../window/compact-window.js";
import { askAboutPage } from "../window/page-question.js";
import { createPageRescue } from "../window/page-rescue.js";

/** The window's top, ShowSteward's own page: the title bar and the channel's line under it (modview-dashboard.css .mvw-top). */
export const TOP_HEIGHT = TITLE_BAR.height + 58;
/** Where a channel's window opens, and how large, until the streamer moves it. */
const FIRST_PLACE = sized({ width: 1200, height: 820 });
/** A page that hasn't answered for this long is closed and opened again. */
const STUCK_MS = 10_000;
/** How long the Core may take to make a session or do a Twitch call. */
const CORE_WAIT_MS = 20_000;
const NO_ANSWER = "ShowSteward's background service did not answer. Try again.";

export interface ModViewWindowsDeps {
  client: IpcClient<AppContract>;
  /** The app's own preload (preload.cjs), for the window's top. */
  appPreload: string;
  /** The page's preload (modview-window/preload.cjs). */
  pagePreload: string;
  devTools: boolean;
  /** Tests: the windows are made but never shown. */
  hidden: boolean;
  /** Where each channel's window was. */
  memory: Pick<WindowMemory, "opening" | "keep">;
  icon?: string | undefined;
  theme: () => WindowTheme;
  openExternal: (url: string) => void;
  /** A window opened or closed: the process may be needed for it, or no longer. */
  onChange: () => void;
  log: (message: string) => void;
}

export interface ModViewWindows {
  /** Opens the channel's window, or brings it forward. Null when done; the words why not otherwise. */
  open(channel: string): Promise<string | null>;
  closeAll(): void;
  /** Whether any is open. */
  any(): boolean;
  /** S-19 changed between light and dark: the windows' own controls and background follow. */
  retheme(theme: WindowTheme): void;
  stop(): void;
}

interface Entry {
  channel: string;
  win: BrowserWindow;
  view: WebContentsView;
  address: PageAddress;
  /** The session the page is given; a new one when it nears its end. */
  session: MvSession | null;
  /** The device key the session was made for: null for the first one, made before the page said its key. */
  sessionKey: string | null;
}

export function startModViewWindows(deps: ModViewWindowsDeps): ModViewWindows {
  const { client, log } = deps;
  const windows = new Map<string, Entry>();
  /** Opens under way, so a second press waits on the first. */
  const opening = new Map<string, Promise<string | null>>();
  let stopped = false;

  const origins = (): ReadonlySet<string> => new Set([...windows.values()].map((e) => e.address.origin));
  /** Electron drops a view's webContents once its window has closed, so it is read as maybe gone. */
  const viewGone = (view: WebContentsView): boolean => {
    const contents = view.webContents as WebContentsView["webContents"] | undefined;
    return !contents || contents.isDestroyed();
  };
  const live = (e: Entry): boolean => !e.win.isDestroyed() && !viewGone(e.view);

  const report = (): void => {
    if (stopped) return;
    const open = [...windows.values()].filter(live).map((e) => e.channel);
    void client.request("modView.reportWindows", { open }, { timeoutMs: 2_000 }).catch(() => null);
  };

  const bringForward = (win: BrowserWindow): void => {
    if (deps.hidden || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.moveTop();
    win.focus();
  };

  /** The rules the page lives under (lesson 105). */
  function guard(entry: Entry, name: string): void {
    const contents = entry.view.webContents;
    const presses = createPresses();
    const links: number[] = [];
    contents.on("before-mouse-event", (_event, mouse) => {
      if (mouse.type === "mouseDown") presses.down();
      else if (mouse.type === "mouseUp") presses.up();
    });
    contents.on("before-input-event", (_event, input) => {
      if (input.isAutoRepeat) return;
      if (input.type === "keyDown") presses.down();
      else if (input.type === "keyUp") presses.up();
    });
    /** A plain https link somebody pressed: in the streamer's own browser, a few at a time. */
    const outside = (url: string): void => {
      const now = Date.now();
      while (links.length > 0 && links[0]! < now - OUTSIDE_LINKS_MS) links.shift();
      if (!mayOpenOutside(url) || links.length >= MAX_OUTSIDE_LINKS || !presses.take()) return;
      links.push(now);
      deps.openExternal(url);
    };
    contents.on("will-frame-navigate", (event) => {
      if (event.isMainFrame && mayNavigate(event.url, entry.address.origin)) return;
      event.preventDefault();
      if (event.isMainFrame) outside(event.url);
    });
    contents.on("will-redirect", (event) => {
      if (!(event.isMainFrame && mayNavigate(event.url, entry.address.origin))) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) => {
      outside(url);
      return { action: "deny" };
    });
    contents.on("will-attach-webview", (event) => event.preventDefault());
    // The page may not hold its window open by asking whether to leave.
    contents.on("will-prevent-unload", (event) => event.preventDefault());
    contents.on("select-client-certificate", (event, _url, _list, done) => {
      event.preventDefault();
      (done as () => void)(); // none: the page gets no certificate of the streamer's
    });
    contents.on("select-bluetooth-device", (event, _devices, done) => {
      event.preventDefault();
      done("");
    });
    // Nothing from their channel plays here.
    contents.setAudioMuted(true);

    // Electron rescues no hung page: one that stops answering is closed and opened again.
    let stuck: ReturnType<typeof setTimeout> | undefined;
    // One that stops again soon waits out the gap, and one that keeps stopping is asked about (REL-22).
    const rescue = createPageRescue({
      gone: () => stopped || !live(entry),
      reload: () => void contents.loadURL(entry.address.url).catch(() => undefined),
      answered: () => contents.executeJavaScript("true"),
      report: (what) => log(`The mod view window's page for ${entry.channel} ${what}`),
      ask: (about, signal) => (deps.hidden ? Promise.resolve(false) : askAboutPage(entry.win, `The mod view for ${name}`, about, signal)),
      gapMs: STUCK_MS,
    });
    contents.on("unresponsive", () => {
      clearTimeout(stuck);
      stuck = setTimeout(() => {
        if (!live(entry)) return;
        log(`The mod view window for ${entry.channel} stopped answering, so its page was opened again`);
        contents.forcefullyCrashRenderer();
      }, STUCK_MS);
    });
    contents.on("responsive", () => clearTimeout(stuck));
    contents.on("render-process-gone", (_event, { reason }) => {
      clearTimeout(stuck);
      rescue.stopped(reason);
    });
    contents.on("did-fail-load", (_event, code, text, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) log(`The mod view window's page for ${entry.channel} did not load (${text || code})`);
    });
    contents.once("destroyed", () => {
      clearTimeout(stuck);
      rescue.end();
    });
  }

  function create(channel: string, address: PageAddress, session: MvSession): void {
    const name = session.channels.find((c) => c.login === channel)?.name ?? channel;
    const theme = deps.theme();
    const placeId = `mod-view:${channel}`;
    const win = new BrowserWindow({
      ...deps.memory.opening(placeId, FIRST_PLACE).bounds,
      minWidth: 720,
      minHeight: 520,
      show: false,
      title: windowTitle(name),
      icon: deps.icon,
      backgroundColor: WINDOW_BACKGROUND[theme],
      ...frameOptions(process.platform, theme),
      webPreferences: {
        preload: deps.appPreload,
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
        devTools: deps.devTools,
      },
    });
    win.removeMenu();
    // The title says whose channel it is, never what a page calls itself.
    win.on("page-title-updated", (event) => event.preventDefault());
    const view = new WebContentsView({
      webPreferences: {
        session: modViewSession({ origins, log }),
        preload: deps.pagePreload,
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
        devTools: deps.devTools,
      },
    });
    view.setBackgroundColor(WINDOW_BACKGROUND[theme]);
    win.contentView.addChildView(view);
    const place = (): void => {
      if (win.isDestroyed()) return;
      const [width = 0, height = 0] = win.getContentSize();
      view.setBounds({ x: 0, y: TOP_HEIGHT, width, height: Math.max(0, height - TOP_HEIGHT) });
    };
    place();
    win.on("resize", place);
    const kept = deps.memory.keep(placeId, win, FIRST_PLACE);
    const entry: Entry = { channel, win, view, address, session, sessionKey: null };
    windows.set(channel, entry);
    guard(entry, name);
    win.once("ready-to-show", () => {
      if (deps.hidden || win.isDestroyed()) return;
      kept.show();
      if (!viewGone(view)) view.webContents.focus();
    });
    win.on("closed", () => {
      if (windows.get(channel) === entry) windows.delete(channel);
      if (!viewGone(view)) view.webContents.close();
      report();
      if (!stopped) deps.onChange();
    });
    void win.loadURL(`${APP_ORIGIN}/modview-window.html#${channel}`).catch(() => undefined);
    void view.webContents.loadURL(address.url).catch(() => undefined);
    report();
    deps.onChange();
  }

  async function openNow(channel: string): Promise<string | null> {
    let answer;
    try {
      answer = await client.request("modView.windowSession", { channel }, { timeoutMs: CORE_WAIT_MS });
    } catch {
      return NO_ANSWER;
    }
    // After the wait (lesson 18): still wanted, and not opened meanwhile.
    if (stopped) return null;
    const have = windows.get(channel);
    if (have && live(have)) {
      bringForward(have.win);
      return null;
    }
    if (!answer.ok || !answer.session) return answer.message ?? "The mod view for this channel can't be opened now.";
    const address = pageAddress(answer.url, channel);
    if (!address) {
      log(`The mod view's address for ${channel} isn't one a window may load, so it was not opened`);
      return "The mod view's address wasn't right, so it was not opened.";
    }
    create(channel, address, answer.session);
    return null;
  }

  async function open(channel: string): Promise<string | null> {
    if (stopped) return null;
    if (!modLoginSchema.safeParse(channel).success) return "That isn't a Twitch channel.";
    const have = windows.get(channel);
    if (have && live(have)) {
      bringForward(have.win);
      return null;
    }
    const waiting = opening.get(channel);
    if (waiting) return waiting;
    const now = openNow(channel).finally(() => opening.delete(channel));
    opening.set(channel, now);
    return now;
  }

  function closeAll(): void {
    for (const e of [...windows.values()]) if (!e.win.isDestroyed()) e.win.close();
  }

  /** The window whose page asks, when it is that page's own top frame on the relay's origin. */
  function entryOf(event: IpcMainInvokeEvent): Entry | null {
    const entry = [...windows.values()].find((e) => live(e) && e.view.webContents === event.sender);
    const frame = event.senderFrame;
    if (!entry || frame === null || frame !== event.sender.mainFrame) return null;
    try {
      return new URL(frame.url).origin === entry.address.origin ? entry : null;
    } catch {
      return null;
    }
  }

  handle(MODVIEW_WINDOW_CHANNELS.open, async (_event, channel) => {
    if (typeof channel !== "string") return refuse("bad_request", "That isn't a Twitch channel.");
    const problem = await open(channel);
    return problem === null ? { ok: true, result: null } : refuse("refused", problem);
  });
  handle(MODVIEW_WINDOW_CHANNELS.closeAll, () => {
    closeAll();
    return { ok: true, result: null };
  });
  const NOT_THEIRS = "Only a mod view window's own page may ask.";
  handleFrom(MODVIEW_WINDOW_CHANNELS.session, entryOf, NOT_THEIRS, async (entry, device) => {
    // The session is made for the page's own device key, so the relay knows the key its sealed hello is signed with.
    const publicKey = devicePublicKey(device);
    if (publicKey === null) return refuse("bad_request", "The page didn't say its key.");
    if (entry.session && entry.sessionKey === publicKey && sessionFresh(entry.session.expiresAt, Date.now())) return { ok: true, result: entry.session };
    try {
      const answer = await client.request("modView.windowSession", { channel: entry.channel, publicKey }, { timeoutMs: CORE_WAIT_MS });
      if (!answer.ok || !answer.session) return refuse("refused", answer.message ?? "The mod view for this channel can't be opened now.");
      if (live(entry)) {
        entry.session = answer.session;
        entry.sessionKey = publicKey;
      }
      return { ok: true, result: answer.session };
    } catch {
      return refuse("no_answer", NO_ANSWER);
    }
  });
  handleFrom(MODVIEW_WINDOW_CHANNELS.call, entryOf, NOT_THEIRS, async (entry, params) => {
    const read = readCall(params, entry.channel);
    if (!read.ok) return { ok: true, result: { ok: false, message: read.message } };
    try {
      return { ok: true, result: await client.request("modView.windowCall", read.params, { timeoutMs: CORE_WAIT_MS }) };
    } catch {
      // Lesson 11: after a call that got no answer, nobody knows whether Twitch did it.
      return { ok: true, result: { ok: false, message: "ShowSteward's background service did not answer, so it isn't known whether that was done." } };
    }
  });

  // D-53 "Access taken away while open": a channel that no longer gives the mod view has its window closed. Only from
  // one connection's states: a Core that came back says again what it has before anything is closed.
  let known: Set<string> | null = null;
  const stopState = client.subscribe("modView.state", (state: ModViewState) => {
    const now = new Set(state.channels.channels.map((c) => c.login));
    if (known)
      for (const e of [...windows.values()]) {
        if (!known.has(e.channel) || now.has(e.channel) || e.win.isDestroyed()) continue;
        log(`${e.channel} took the mod view away, so its window was closed`);
        e.win.close();
      }
    known = now;
  });
  const stopConnection = client.onStateChange((state) => {
    known = null;
    // A Core that came back does not know which windows are open.
    if (state === "connected") report();
  });

  return {
    open,
    closeAll,
    any: () => [...windows.values()].some(live),
    retheme(theme) {
      for (const e of windows.values()) {
        if (!live(e)) continue;
        applyWindowTheme(e.win, false, theme);
        e.view.setBackgroundColor(WINDOW_BACKGROUND[theme]);
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      stopState();
      stopConnection();
      stopHandling(Object.values(MODVIEW_WINDOW_CHANNELS));
      for (const e of [...windows.values()]) if (!e.win.isDestroyed()) e.win.destroy();
      windows.clear();
    },
  };
}
