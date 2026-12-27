/**
 * X-13 (UX-098): what a second copy of the window program does when another copy holds the
 * single-instance lock. Electron has already passed on what was asked for (the 'second-instance'
 * event); this asks the copy that is running whether it heard (second-copy-link.ts) and, if it does
 * not answer, shows the X-13 dialog in a small window of its own, as second-copy.ts decides.
 *
 * Ending a stuck copy ends only its window process: the Core runs as a process of its own (started
 * detached, core-launch/launch-core.ts) and keeps running, saving as it does, and the window started
 * again connects to it.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { app, BrowserWindow, nativeTheme, session } from "electron";
import { readAppearance } from "@showsteward/protocol";
import { pidAlive } from "../core-launch/launch-core.js";
import { frameOptions, WINDOW_BACKGROUND, windowTheme } from "./frame.js";
import { APP_ORIGIN, type AppFileRoots } from "./policy.js";
import { denyPermissions, serveAppFiles } from "./security.js";
import {
  ANSWER_MS,
  SECOND_COPY_CHOICES,
  SECOND_COPY_PAGE_GLOBAL,
  SECOND_COPY_START,
  secondCopyStep,
  type SecondCopyChoice,
  type SecondCopyEffect,
  type SecondCopyEvent,
  type SecondCopyPageState,
} from "./second-copy.js";
import { askRunningCopy, readStuckProcess } from "./second-copy-link.js";

/** The dialog's page size (mock-up X-13): room for the banner once it is open. */
const SIZE = { width: 540, height: 470 } as const;
/** How long the stuck copy has to go once it is ended. */
const END_WAIT_MS = 5_000;
/** An in-memory session of its own: the copy that is running owns the window cache on disk. */
const PARTITION = "second-copy";

export interface SecondCopyOptions {
  /** windowEndpoint(): where the copy that is running answers. */
  endpoint: string;
  /** window.json in the data folder: the running copy's process. */
  hintFile: string;
  dataRoot: string;
  pageRoots: AppFileRoots;
  /** Test runs and build checks: the dialog is made but never shown. */
  hidden: boolean;
  devTools: boolean;
  icon?: string;
  /** Start the window program again (app.relaunch with this copy's arguments). */
  restart: () => void;
  /** This copy goes. */
  exit: () => void;
  log: (message: string) => void;
}

/** S-19's theme and accent from the saved settings (the Core is not asked: it may be what is stuck). */
async function savedLook(dataRoot: string): Promise<Pick<SecondCopyPageState, "theme" | "accent">> {
  let saved: unknown = null;
  try {
    saved = (JSON.parse(await readFile(path.join(dataRoot, "settings", "appearance.json"), "utf8")) as { data?: unknown }).data;
  } catch {
    // Not saved yet, or unreadable: the default look.
  }
  const value = readAppearance(saved);
  // Windows' own light or dark is known once the app is ready.
  await app.whenReady();
  return { theme: windowTheme(value.theme, nativeTheme.shouldUseDarkColors), accent: value.accent };
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Call before app is ready: the first ask goes at once. */
export function runSecondCopy(options: SecondCopyOptions): void {
  let state = SECOND_COPY_START;
  let win: BrowserWindow | null = null;
  let loaded: Promise<unknown> | null = null;
  let exiting = false;
  const look = savedLook(options.dataRoot);

  const run = (event: SecondCopyEvent): void => {
    const step = secondCopyStep(state, event);
    state = step.state;
    for (const effect of step.effects) act(effect);
  };

  const act = (effect: SecondCopyEffect): void => {
    if (effect === "show") void show().catch((err: unknown) => options.log(`X-13 dialog: ${String(err)}`));
    else if (effect === "ask") void ask("front");
    else if (effect === "end-first") void endFirst();
    else if (effect === "restart") options.restart();
    else if (!exiting) {
      exiting = true;
      options.exit();
    }
  };

  const ask = async (what: "hello" | "front"): Promise<void> => {
    const answered = await askRunningCopy(options.endpoint, what, ANSWER_MS, () => run({ kind: "answered" }));
    run({ kind: answered ? "answered" : "no-answer" });
  };

  const call = <T>(code: string): Promise<T> => {
    const contents = win?.webContents;
    if (!contents || contents.isDestroyed()) return Promise.reject(new Error("the dialog is gone"));
    return contents.executeJavaScript(`${SECOND_COPY_PAGE_GLOBAL}.${code}`, true) as Promise<T>;
  };

  const listen = async (): Promise<void> => {
    for (;;) {
      const choice = await call<SecondCopyChoice>("next()");
      if (SECOND_COPY_CHOICES.includes(choice)) run({ kind: choice });
    }
  };

  const make = async (): Promise<void> => {
    await app.whenReady();
    const { theme } = await look;
    const own = session.fromPartition(PARTITION);
    serveAppFiles(own, options.pageRoots);
    denyPermissions(own);
    const made = new BrowserWindow({
      width: SIZE.width,
      height: SIZE.height,
      useContentSize: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      title: "ShowSteward",
      icon: options.icon,
      backgroundColor: WINDOW_BACKGROUND[theme],
      ...frameOptions(process.platform, theme),
      webPreferences: {
        session: own,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
        navigateOnDragDrop: false,
        spellcheck: false,
        devTools: options.devTools,
      },
    });
    win = made;
    made.on("closed", () => {
      win = null;
      run({ kind: "close" });
    });
    await made.webContents.loadURL(`${APP_ORIGIN}/second-copy.html`);
    // Ends with the window (its call fails once the page is gone).
    void listen().catch(() => undefined);
  };

  const show = async (): Promise<void> => {
    if (!loaded) loaded = make();
    await loaded;
    if (!win || win.isDestroyed()) return;
    const page: SecondCopyPageState = { ...state, ...(await look) };
    await call(`show(${JSON.stringify(page)})`);
    // Shown once it has something to show; a test run never shows it.
    if (!options.hidden && !win.isVisible()) {
      win.show();
      win.focus();
    }
  };

  const endFirst = async (): Promise<void> => {
    const pid = await readStuckProcess(options.hintFile, options.endpoint);
    if (pid === null) return run({ kind: "not-ended" });
    if (pidAlive(pid)) {
      try {
        // At once: a stuck process would not act on a polite request.
        process.kill(pid, "SIGKILL");
      } catch (err) {
        options.log(`X-13: the stuck copy (${pid}) could not be ended: ${String(err)}`);
        return run({ kind: "not-ended" });
      }
      for (let waited = 0; waited < END_WAIT_MS && pidAlive(pid); waited += 100) await delay(100);
    }
    run({ kind: pidAlive(pid) ? "not-ended" : "ended" });
  };

  // This copy decides when it ends: closing the dialog during a restart must not end it first.
  app.on("window-all-closed", () => undefined);
  void ask("hello");
}
