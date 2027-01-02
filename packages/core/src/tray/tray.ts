/**
 * Runs the tray helper as a child of the Core: starts it, feeds it status lines, acts on its
 * commands, restarts it if it dies (a few times, then gives up and says so in health), and closes
 * its stdin to stop it. The helper exits by itself when that pipe closes, so it cannot outlive the
 * Core even if the Core is killed.
 */
import { spawn as nodeSpawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { HealthStatus } from "../diagnostics/index.js";
import { systemClock, type Clock, type Logger } from "../ports/index.js";
import {
  formatAlertsLine,
  formatLiveLine,
  formatMediaDoLine,
  formatMediaLine,
  formatMusicLine,
  formatNotifyGoneLine,
  formatNotifyLine,
  formatPanicLine,
  formatStatusLine,
  parseMediaLine,
  parseTrayCommand,
  type TrayLive,
  type TrayMediaAction,
  type TrayMediaRequest,
  type TrayMediaSession,
  type TrayMusic,
  type TrayStatus,
} from "./protocol.js";

/** A started helper process, as much of it as the tray needs. Tests pass a fake. */
export interface HelperProcess {
  readonly pid: number | undefined;
  /** Writes text to the helper's stdin. Errors are dropped: a dead helper is reported by onExit. */
  send(text: string): void;
  /** Closes the helper's stdin: its signal to remove the icon and exit. */
  closeInput(): void;
  kill(): void;
  onLine(listener: (line: string) => void): void;
  /** Called once, when the process exited or could not be started. */
  onExit(listener: (code: number | null, error?: Error) => void): void;
}

export type SpawnHelper = (command: string, args: readonly string[]) => HelperProcess;

/** How often the helper hears that the Core is there; its own count of a silence is in apps/tray-helper/src/watch.rs. */
export const ALIVE_MS = 5_000;

export interface HelperCommand {
  command: string;
  args?: readonly string[];
}

export interface TrayDeps {
  helper: HelperCommand;
  logger: Logger;
  /** "Open dashboard" or a left click on the icon. */
  onOpen: () => void;
  /** "Quit ShowSteward". */
  onQuit: () => void;
  /** D-26 "Open Studio". Without it the item opens the dashboard. */
  onStudio?: () => void;
  /** D-26 "Compact mode": the dashboard as D-03's strip. Without it the item opens the dashboard. */
  onCompact?: () => void;
  /** D-26 "Pause alerts" (true) and "Resume alerts" (false). */
  onPauseAlerts?: (paused: boolean) => void;
  /** D-26 "Pause music" (true) and "Play music" (false). */
  onPauseMusic?: (paused: boolean) => void;
  /** D-26 "Panic" (true) and "Undo the panic button" (false). */
  onPanic?: (on: boolean) => void;
  /** Windows is signing out or shutting down: saves what is kept in memory. Windows waits a moment for it (REL-21). */
  onSessionEnding?: () => Promise<void>;
  /** Default: a real child process with piped stdin and stdout. */
  spawn?: SpawnHelper;
  clock?: Clock;
  /** At most `max` restarts within `windowMs`, each `delayMs` after the exit. Defaults 5, 10 minutes, 1 s. */
  restarts?: { max?: number; windowMs?: number; delayMs?: number };
  /** How long stop() waits for the helper to exit before killing it. Default 2 s. */
  stopTimeoutMs?: number;
}

export interface Tray {
  /** Starts the helper. Call once. */
  start(): void;
  /** Shows this status now and after any restart. */
  setStatus(status: TrayStatus): void;
  /** D-26: the live heading and dot, now and after any restart. */
  setLive(live: TrayLive): void;
  /** D-26: "Pause alerts" or "Resume alerts", now and after any restart. */
  setAlertsPaused(paused: boolean): void;
  /** D-26: "Pause music" or "Play music" and the track's title, now and after any restart. */
  setMusic(music: TrayMusic): void;
  /** D-26: "Panic" or "Undo the panic button", now and after any restart. */
  setPanic(on: boolean): void;
  /** X-08: a system notification. Dropped while the helper is not running. */
  notify(title: string, text: string, sound: boolean): void;
  /** Takes back the notifications with this title: what they told of is over. */
  notifyGone(title: string): void;
  /** The computer's media sessions (other-apps): whose to read, now and after any restart. null: nobody's. */
  setMedia(request: TrayMediaRequest): void;
  /** Play, pause, next or previous to one session being read. Dropped while the helper is not running. */
  mediaDo(action: TrayMediaAction, session: string): void;
  /** What is being read, after each change. null: this computer doesn't offer it. One listener. */
  onMedia(listener: (sessions: readonly TrayMediaSession[] | null) => void): void;
  /** Whether the helper runs now: while it doesn't, nobody reads or presses anything. */
  running(): boolean;
  /** Called after `running` changed. One listener. */
  onRunning(listener: () => void): void;
  /** The Core is about to stop, and means to: from here on its silence is no freeze. Before anything that may take long. */
  stopping(): void;
  /** For the diagnostics health registry. */
  health(): HealthStatus;
  /** Closes the helper's stdin and waits for it to exit (kills it after the timeout). No restarts after this. */
  stop(): Promise<void>;
}

/** The real helper process. */
export const spawnHelperProcess: SpawnHelper = (command, args) => {
  const child = nodeSpawn(command, [...args], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  child.stdin.on("error", () => undefined); // EPIPE once the helper has gone; its exit is reported below
  const lines = createInterface({ input: child.stdout });
  const exitListeners: ((code: number | null, error?: Error) => void)[] = [];
  let exited = false;
  const exit = (code: number | null, error?: Error): void => {
    if (exited) return;
    exited = true;
    lines.close();
    for (const listener of exitListeners) listener(code, error);
  };
  child.once("error", (err) => exit(null, err)); // could not start (missing file, no permission)
  child.once("exit", (code) => exit(code));
  return {
    pid: child.pid,
    send: (text) => {
      if (child.stdin.writable) child.stdin.write(text);
    },
    closeInput: () => child.stdin.end(),
    kill: () => child.kill(),
    onLine: (listener) => lines.on("line", listener),
    onExit: (listener) => exitListeners.push(listener),
  };
};

export function createTray(deps: TrayDeps): Tray {
  const logger = deps.logger.child("tray");
  const spawn = deps.spawn ?? spawnHelperProcess;
  const clock = deps.clock ?? systemClock;
  const maxRestarts = deps.restarts?.max ?? 5;
  const windowMs = deps.restarts?.windowMs ?? 10 * 60_000;
  const delayMs = deps.restarts?.delayMs ?? 1_000;
  const stopTimeoutMs = deps.stopTimeoutMs ?? 2_000;

  let current: HelperProcess | null = null;
  let exitedCurrent: Promise<void> = Promise.resolve();
  let status: TrayStatus | null = null;
  let live: TrayLive | null = null;
  let alertsPaused: boolean | null = null;
  /** The last line sent about the music: the player's state changes far more often than this does. */
  let music: string | null = null;
  let panic: boolean | null = null;
  let media: TrayMediaRequest = null;
  let mediaListener: ((sessions: readonly TrayMediaSession[] | null) => void) | null = null;
  let runningListener: (() => void) | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let aliveTimer: ReturnType<typeof setInterval> | null = null;
  const sayAlive = (): void => current?.send("alive\n");
  const restartTimes: number[] = [];
  let state: "idle" | "running" | "restarting" | "gave-up" | "stopped" = "idle";

  const launch = (): void => {
    let helper: HelperProcess;
    try {
      helper = spawn(deps.helper.command, deps.helper.args ?? []);
    } catch (err) {
      logger.error("Tray helper could not be started", { error: err });
      onExit(null, null, err instanceof Error ? err : new Error(String(err)));
      return;
    }
    current = helper;
    state = "running";
    exitedCurrent = new Promise((resolve) => helper.onExit(() => resolve()));
    helper.onLine((line) => {
      const sessions = parseMediaLine(line);
      if (sessions !== undefined) return mediaListener?.(sessions);
      const command = parseTrayCommand(line);
      if (command === "ready") logger.info("Tray icon shown", { pid: helper.pid });
      else if (command === "open") deps.onOpen();
      else if (command === "studio") (deps.onStudio ?? deps.onOpen)();
      else if (command === "compact") (deps.onCompact ?? deps.onOpen)();
      else if (command === "pause-alerts") deps.onPauseAlerts?.(true);
      else if (command === "resume-alerts") deps.onPauseAlerts?.(false);
      else if (command === "pause-music") deps.onPauseMusic?.(true);
      else if (command === "play-music") deps.onPauseMusic?.(false);
      else if (command === "panic") deps.onPanic?.(true);
      else if (command === "undo-panic") deps.onPanic?.(false);
      else if (command === "ending") {
        logger.info("Windows is signing out or shutting down");
        void Promise.resolve(deps.onSessionEnding?.())
          .catch((err: unknown) => logger.error("Not everything could be saved before Windows signs out", { error: err }))
          .then(() => helper.send("saved\n"));
      } else if (command === "quit") {
        logger.info("Quit chosen in the tray");
        deps.onQuit();
      }
    });
    helper.onExit((code, error) => onExit(helper, code, error));
    if (status) helper.send(formatStatusLine(status));
    if (live) helper.send(formatLiveLine(live));
    if (alertsPaused !== null) helper.send(formatAlertsLine(alertsPaused));
    if (music !== null) helper.send(music);
    if (panic !== null) helper.send(formatPanicLine(panic));
    if (media) helper.send(formatMediaLine(media));
    if (aliveTimer) sayAlive();
    runningListener?.();
  };

  function onExit(helper: HelperProcess | null, code: number | null, error?: Error): void {
    if (helper && current !== helper) return;
    current = null;
    if (media) mediaListener?.([]); // until the next helper answers
    if (state === "stopped") return;
    runningListener?.();
    const now = clock.now().getTime();
    while (restartTimes.length > 0 && now - restartTimes[0]! > windowMs) restartTimes.shift();
    if (restartTimes.length >= maxRestarts) {
      state = "gave-up";
      logger.error("Tray helper keeps exiting; not restarting it", { code, error, restarts: restartTimes.length });
      return;
    }
    restartTimes.push(now);
    state = "restarting";
    logger.warn("Tray helper exited unexpectedly; restarting it", { code, error });
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (state === "restarting") launch();
    }, delayMs);
    restartTimer.unref?.();
  }

  function stopping(): void {
    if (!aliveTimer) return;
    clearInterval(aliveTimer);
    aliveTimer = null;
    current?.send("stopping\n");
  }

  return {
    start() {
      if (state !== "idle") throw new Error(`Tray.start() called while ${state}`);
      aliveTimer = setInterval(sayAlive, ALIVE_MS);
      aliveTimer.unref();
      launch();
    },

    setStatus(next) {
      status = next;
      current?.send(formatStatusLine(next));
    },

    setLive(next) {
      if (live && live.live === next.live && live.text === next.text) return;
      live = next;
      current?.send(formatLiveLine(next));
    },

    setAlertsPaused(paused) {
      if (alertsPaused === paused) return;
      alertsPaused = paused;
      current?.send(formatAlertsLine(paused));
    },

    setMusic(next) {
      const line = formatMusicLine(next);
      if (music === line) return;
      music = line;
      current?.send(line);
    },

    setPanic(on) {
      if (panic === on) return;
      panic = on;
      current?.send(formatPanicLine(on));
    },

    notify(title, text, sound) {
      current?.send(formatNotifyLine(title, text, sound));
    },

    notifyGone(title) {
      current?.send(formatNotifyGoneLine(title));
    },

    setMedia(request) {
      media = request;
      current?.send(formatMediaLine(request));
    },

    mediaDo(action, session) {
      current?.send(formatMediaDoLine(action, session));
    },

    onMedia(listener) {
      mediaListener = listener;
    },

    running: () => current !== null,

    onRunning(listener) {
      runningListener = listener;
    },

    stopping,

    health() {
      switch (state) {
        case "gave-up":
          return { state: "degraded", reason: "The tray icon kept closing and was not restarted. Quit and reopen ShowSteward to get it back." };
        case "restarting":
          return { state: "degraded", reason: "The tray icon closed unexpectedly and is being restarted." };
        case "stopped":
          return { state: "ok", reason: "The tray icon has been removed." };
        default:
          return { state: "ok", reason: "The tray icon is shown." };
      }
    },

    async stop() {
      if (state === "stopped") return;
      stopping();
      state = "stopped";
      if (restartTimer) clearTimeout(restartTimer);
      const helper = current;
      if (!helper) return;
      helper.closeInput();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = await Promise.race([
        exitedCurrent.then(() => false),
        new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(true), stopTimeoutMs))),
      ]);
      clearTimeout(timer);
      if (timedOut) {
        logger.warn("Tray helper did not exit when asked; killing it", { pid: helper.pid });
        helper.kill();
      }
    },
  };
}
