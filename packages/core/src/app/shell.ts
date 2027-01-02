/**
 * What the Core knows about the window process (task 1.8): how to start it when the tray asks for
 * a window, and which windows it last said were open. The Core has no Electron, so opening a
 * window means starting the window program; if one is already running, Electron's single-instance
 * lock hands over to it and it focuses its window.
 */
import { spawn } from "node:child_process";
import type { Clock, Logger } from "../ports/index.js";
import type { WindowsOpen } from "./handlers.js";

/** The window program and its arguments, e.g. ShowSteward.exe, or electron.exe <app folder> in development. */
export interface WindowCommand {
  command: string;
  args: readonly string[];
}

export interface WindowLauncherDeps {
  /** Undefined when the shell did not say how (tests, a Core started by hand): open() only logs. */
  command: WindowCommand | undefined;
  logger: Logger;
  clock: Clock;
  /** Default: start the program detached, so it outlives neither more nor less than it should. */
  launch?: (command: WindowCommand) => void;
}

/** A double click in the tray should not start two window programs. */
const OPEN_DEBOUNCE_MS = 1_500;

function launchDetached(logger: Logger): (command: WindowCommand) => void {
  return ({ command, args }) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE; // the window program must start as Electron, not as Node
    const child = spawn(command, [...args], { detached: true, stdio: "ignore", env, windowsHide: false });
    child.once("error", (err) => logger.error("The window program could not be started", { error: err }));
    child.unref();
  };
}

/** Asks the window program for the Studio rather than the dashboard (D-26 "Open Studio"). */
export const STUDIO_ARG = "--studio";
/** Asks the window program for the dashboard as the compact strip (D-26 "Compact mode", D-03). */
export const COMPACT_ARG = "--compact";

/**
 * With every window closed, a Core that stops after an error is started again (by the window program, with
 * no window) only when it had run this long: one that always fails must not go round and round.
 */
export const START_AGAIN_AFTER_MS = 5 * 60_000;

/** Starts the window program with no window: at login for the hotkeys, for the Listen player (music), and to start the Core again. */
export const BACKGROUND_ARG = "--background";

/**
 * Decision 67: starts the window program with no window to ask "A backup is being made" when Quit is pressed in the tray
 * with no window open. It asks, waits if told to, then quits ShowSteward.
 */
export const QUIT_BACKUP_ARG = "--quit-backup";

export type WindowTarget = "dashboard" | "studio" | "compact" | "background" | "quit-backup";
const TARGET_ARGS: Readonly<Record<WindowTarget, readonly string[]>> = {
  dashboard: [],
  studio: [STUDIO_ARG],
  compact: [COMPACT_ARG],
  background: [BACKGROUND_ARG],
  "quit-backup": [QUIT_BACKUP_ARG],
};

export function createWindowLauncher(deps: WindowLauncherDeps): { open(target?: WindowTarget): void } {
  const logger = deps.logger.child("shell");
  const launch = deps.launch ?? launchDetached(logger);
  const never = Number.NEGATIVE_INFINITY;
  const lastOpen: Record<WindowTarget, number> = { dashboard: never, studio: never, compact: never, background: never, "quit-backup": never };
  return {
    open(target = "dashboard") {
      if (!deps.command) {
        logger.warn("A window was asked for, but the Core was not told how to start the window program");
        return;
      }
      const now = deps.clock.now().getTime();
      if (now - lastOpen[target] < OPEN_DEBOUNCE_MS) return;
      lastOpen[target] = now;
      logger.info("Starting the window program", { target });
      launch(TARGET_ARGS[target].length ? { command: deps.command.command, args: [...deps.command.args, ...TARGET_ARGS[target]] } : deps.command);
    },
  };
}

export interface WindowsReport extends WindowsOpen {
  pid: number;
  /** With no window open, the process stays to hold the global hotkeys (roadmap 11.2): it is left running. */
  hotkeys?: boolean | undefined;
  /** The same, for what plays with every window closed: the web player, and the Listen player. */
  sound?: boolean | undefined;
  /** The same, for a mod view window (MV-18) still open. */
  modView?: boolean | undefined;
  /** The same, for an extra window (D-61) still asking about its unsaved work. */
  extra?: boolean | undefined;
}

const NONE: WindowsOpen = { dashboard: false, studio: false };

/** True while a process with this pid exists. */
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export interface WindowsRegistryDeps {
  logger: Logger;
  /** Tests only. */
  isAlive?: (pid: number) => boolean;
  kill?: (pid: number) => void;
  schedule?: (run: () => void, ms: number) => void;
}

/**
 * How long a window process may take to exit after saying it has no windows left. It needs well
 * under a second; this is only for one that is stuck.
 */
export const WINDOW_EXIT_GRACE_MS = 5_000;
/** How often the guard looks at the process during the grace period. */
export const WINDOW_EXIT_CHECK_MS = 500;

/**
 * The last app.reportWindows, counted only while the process that sent it is alive.
 *
 * Exit guard: a window process with no windows left is on its way out (it runs only while a window
 * is open). If it is still alive WINDOW_EXIT_GRACE_MS later, and has not reported a window since,
 * the Core ends it. The pid comes from the window process itself over IPC (same user only), so the
 * guard checks every WINDOW_EXIT_CHECK_MS that the process has been alive throughout. Task 1.8 saw window processes hang in Electron's shutdown after app.quit()
 * (when they had started the Core themselves); a timer inside the stuck process never fired, on
 * the main thread or a worker, so the guard has to live outside it.
 */
export function createWindowsRegistry(deps: WindowsRegistryDeps): {
  report(report: WindowsReport): void;
  current(): WindowsOpen;
  /** A window process is running and staying: it has a window, or holds the hotkeys or the Listen player. */
  running(): boolean;
} {
  const logger = deps.logger.child("shell");
  const isAlive = deps.isAlive ?? processAlive;
  const kill = deps.kill ?? ((pid: number) => process.kill(pid, "SIGKILL"));
  const schedule = deps.schedule ?? ((run: () => void, ms: number) => setTimeout(run, ms).unref());
  let last: WindowsReport | null = null;
  return {
    report(report) {
      last = report;
      if (report.dashboard || report.studio || report.hotkeys || report.sound || report.modView || report.extra) return;
      // Check often, not once at the end: if the pid is ever seen gone, the process exited, and a
      // later process that reuses the number must not be ended in its place.
      let checksLeft = WINDOW_EXIT_GRACE_MS / WINDOW_EXIT_CHECK_MS;
      const check = (): void => {
        if (last !== report || !isAlive(report.pid)) return;
        checksLeft -= 1;
        if (checksLeft > 0) {
          schedule(check, WINDOW_EXIT_CHECK_MS);
          return;
        }
        logger.warn("The window process did not exit after its last window closed; ending it", { pid: report.pid });
        try {
          kill(report.pid);
        } catch (err) {
          logger.warn("The window process could not be ended", { pid: report.pid, error: err });
        }
      };
      schedule(check, WINDOW_EXIT_CHECK_MS);
    },
    current() {
      if (!last || !isAlive(last.pid)) return NONE;
      return { dashboard: last.dashboard, studio: last.studio };
    },
    running: () =>
      last !== null &&
      (last.dashboard || last.studio || last.hotkeys === true || last.sound === true || last.modView === true || last.extra === true) &&
      isAlive(last.pid),
  };
}

/** How long the window process may take to say it heard that ShowSteward is asked to quit; after that it is stuck. */
export const QUIT_HEARD_MS = 5_000;
/** The same, for a window program started only to ask about a backup being made (it has to start first). */
export const QUIT_ASKER_START_MS = 30_000;

export interface QuitAskerDeps {
  /** A window is open now (the window process's last report). */
  windowOpen: () => boolean;
  /** Tells the window process (app.quitAsked): it settles unsaved work, then calls app.quit. */
  tell: () => void;
  quit: () => void;
  /** Decision 67: a backup is being made, or is due. */
  backupToAsk?: () => boolean;
  /** A window process is running with no window (it holds the hotkeys or plays music): it hears app.quitAsked. */
  windowProcess?: () => boolean;
  /** Starts the window program with no window, to ask about the backup (QUIT_BACKUP_ARG). */
  startAsker?: () => void;
}

/**
 * "Quit" in the tray: straight away with no window open; otherwise the windows first ask about what is not saved. While a
 * backup is being made or due (decision 67) it asks about that too, with no window open: through the window process that is
 * running without a window, or one started only to ask.
 */
export function createQuitAsker(deps: QuitAskerDeps): { ask: () => void; heard: () => void } {
  let stuck: ReturnType<typeof setTimeout> | undefined;
  const heard = (): void => {
    clearTimeout(stuck);
    stuck = undefined;
  };
  return {
    ask() {
      if (!deps.windowOpen()) {
        if (!deps.backupToAsk?.()) return deps.quit();
        if (!deps.windowProcess?.()) {
          if (!deps.startAsker) return deps.quit();
          deps.startAsker();
          stuck ??= setTimeout(deps.quit, QUIT_ASKER_START_MS);
          return;
        }
      }
      deps.tell();
      stuck ??= setTimeout(deps.quit, QUIT_HEARD_MS);
    },
    heard,
  };
}

export interface GoLiveOpenerDeps {
  /** S-02 "Open the dashboard when I go live". */
  enabled: () => boolean;
  /** The dashboard is open now (the window process's last report). */
  dashboardOpen: () => boolean;
  /** Starts the window program, which opens the dashboard (see createWindowLauncher). */
  open: () => void;
  logger: Logger;
}

/**
 * S-02 "Open the dashboard when I go live": told each time the stream status is known (live, not
 * live, or unknown), it opens the dashboard when the channel goes from not live to live, if the
 * setting is on and the dashboard is not open already. A status first learned as live (ShowSteward
 * started mid-stream) is not "going live", so it opens nothing.
 */
export function createGoLiveOpener(deps: GoLiveOpenerDeps): (live: boolean | null) => void {
  let wasOffline = false;
  return (live) => {
    if (live === true && wasOffline && deps.enabled() && !deps.dashboardOpen()) {
      deps.logger.child("shell").info("The stream went live: opening the dashboard");
      deps.open();
    }
    if (live !== null) wasOffline = !live;
  };
}
