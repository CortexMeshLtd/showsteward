/**
 * Starting the Core as its own background process: the Electron program run in plain-Node mode
 * (ELECTRON_RUN_AS_NODE=1, so no Chromium), detached, so it keeps running after this window
 * process exits. Electron-free, so the integration test runs it from plain Node.
 *
 * On Windows the Core is started through the tray helper's launch mode (apps/tray-helper/src/launch.rs),
 * which starts it with no inherited handles. Started straight from here, the Core inherits every
 * handle Electron marked inheritable (Node always starts children with inheritance on), and the
 * window process then often cannot exit until that Core exits. Measured in task 1.8: it stayed
 * stuck after the Core had closed all its IPC connections, and was freed only by the Core exiting. The Core also
 * holds the line to Chromium's drawing process then: when that ends (a graphics driver, a busy computer), nobody
 * hears of it, no other is started, and every window stands still (PLAN-86.11, lesson 311).
 */
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { listening } from "./connect.js";
import type { CoreLaunchResult } from "./ensure-core.js";

export interface CoreCommand {
  /** The Electron program (process.execPath in the window process). */
  execPath: string;
  /** The Core's entry script, plus any Node flags before it. */
  args: readonly string[];
  /** The Core's whole environment; see coreEnvironment(). */
  env: NodeJS.ProcessEnv;
  /** The folder it runs in. Default: the program's own, never the one this app happened to be opened from (Downloads, say). */
  cwd?: string;
  /**
   * Windows: the tray helper program, used in its launch mode. Without it (or elsewhere) the Core
   * is started directly; macOS and Linux close inherited descriptors on exec (untested).
   */
  launcher?: string;
  /** Where the Core will listen: ipcEndpoint({ dataRoot }). */
  endpoint: string;
  /** How long the Core has to start listening. Default 20 s (a cold PC is slow). */
  timeoutMs?: number;
  /** Tests only. Default: try to connect to the endpoint. */
  isListening?: (endpoint: string) => Promise<boolean>;
  pollMs?: number;
}

export interface CoreEnvironmentOptions {
  dataRoot: string;
  appVersion: string;
  /** The tray helper program, if there is one to run. */
  trayHelper?: string;
  /** The mixer's engine (decision 81), if there is one to run. */
  mixerEngine?: string;
  /** The built overlay page folder, if it exists. */
  overlayPageDir?: string;
  /** The built music page folder (S-M13), if it exists. */
  musicPageDir?: string;
  /** The built web deck page folder (roadmap 11.3), if it exists. */
  deckPageDir?: string;
  /** The built-in sounds and fonts folder; without it the Core uses the one beside its own code. */
  builtInAssetsDir?: string;
  /** Read aloud's model folder (pocket/ and voices/), if there is one (decision record 40). */
  ttsModelsDir?: string;
  /** The voices that come with ShowSteward, when they are not in the model folder (development). */
  ttsVoicesDir?: string;
  /** The country of the computer's region settings, two letters. */
  country?: string;
  /** How the Core starts this window program when the tray asks for a window. */
  windowCommand: { command: string; args: readonly string[] };
}

/** The Core's environment: this process's, plus what the Core needs to know (see packages/core/src/app/main.ts). */
export function coreEnvironment(base: NodeJS.ProcessEnv, options: CoreEnvironmentOptions): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...base,
    ELECTRON_RUN_AS_NODE: "1",
    SHOWSTEWARD_DATA_DIR: options.dataRoot,
    SHOWSTEWARD_APP_VERSION: options.appVersion,
    SHOWSTEWARD_WINDOW_COMMAND: options.windowCommand.command,
    SHOWSTEWARD_WINDOW_ARGS: JSON.stringify(options.windowCommand.args),
  };
  if (options.trayHelper) env.SHOWSTEWARD_TRAY_HELPER = options.trayHelper;
  else delete env.SHOWSTEWARD_TRAY_HELPER;
  if (options.mixerEngine) env.SHOWSTEWARD_MIXER_ENGINE = options.mixerEngine;
  else delete env.SHOWSTEWARD_MIXER_ENGINE;
  if (options.overlayPageDir) env.SHOWSTEWARD_OVERLAY_PAGE_DIR = options.overlayPageDir;
  else delete env.SHOWSTEWARD_OVERLAY_PAGE_DIR;
  if (options.musicPageDir) env.SHOWSTEWARD_MUSIC_PAGE_DIR = options.musicPageDir;
  else delete env.SHOWSTEWARD_MUSIC_PAGE_DIR;
  if (options.deckPageDir) env.SHOWSTEWARD_DECK_PAGE_DIR = options.deckPageDir;
  else delete env.SHOWSTEWARD_DECK_PAGE_DIR;
  if (options.builtInAssetsDir) env.SHOWSTEWARD_BUILT_IN_ASSETS_DIR = options.builtInAssetsDir;
  else delete env.SHOWSTEWARD_BUILT_IN_ASSETS_DIR;
  if (options.ttsModelsDir) env.SHOWSTEWARD_TTS_MODELS = options.ttsModelsDir;
  else delete env.SHOWSTEWARD_TTS_MODELS;
  if (options.ttsVoicesDir) env.SHOWSTEWARD_TTS_VOICES = options.ttsVoicesDir;
  else delete env.SHOWSTEWARD_TTS_VOICES;
  if (options.country) env.SHOWSTEWARD_COUNTRY = options.country;
  return env;
}

/** A started Core: its pid, and whether it has exited yet. */
interface Started {
  pid: number;
  /** undefined while running; the exit code (null if not known) once it has exited. */
  exitCode(): number | null | undefined;
}

/** Is the process running? (EPERM: it is, but belongs to someone else.) */
export const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
};

function startDirect(command: CoreCommand, env: NodeJS.ProcessEnv): Promise<Started> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.execPath, [...command.args], { cwd: command.cwd, env, detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
    let code: number | null | undefined;
    child.once("exit", (exit) => (code = exit));
    child.once("error", reject);
    child.once("spawn", () => resolve({ pid: child.pid!, exitCode: () => code }));
  });
}

function startViaLauncher(launcher: string, command: CoreCommand, env: NodeJS.ProcessEnv): Promise<Started> {
  return new Promise((resolve, reject) => {
    execFile(launcher, ["launch", command.execPath, ...command.args], { cwd: command.cwd, env, windowsHide: true, timeout: 10_000 }, (err, stdout, stderr) => {
      const pid = Number.parseInt(stdout.trim(), 10);
      if (err || !Number.isInteger(pid) || pid <= 0) {
        reject(new Error(`the launcher failed: ${stderr.trim() || (err ? err.message : stdout.trim())}`));
        return;
      }
      resolve({ pid, exitCode: () => (pidAlive(pid) ? undefined : null) });
    });
  });
}

/**
 * Starts the Core detached and resolves once its endpoint accepts connections. The Core is left
 * running.
 *
 * No pipes: the Core's stdio is not connected to this process, and readiness is seen on the IPC
 * endpoint instead of its stdout line. Start-up errors are in the Core's log folder.
 */
export async function launchCore(command: CoreCommand): Promise<CoreLaunchResult> {
  const isListening = command.isListening ?? listening;
  const pollMs = command.pollMs ?? 100;
  const env = { ...command.env, ELECTRON_RUN_AS_NODE: "1" };
  const fixed: CoreCommand = { ...command, cwd: command.cwd ?? path.dirname(command.execPath) };
  const started = command.launcher && process.platform === "win32" ? await startViaLauncher(command.launcher, fixed, env) : await startDirect(fixed, env);
  const deadline = Date.now() + (command.timeoutMs ?? 20_000);
  for (;;) {
    const exited = started.exitCode();
    if (await isListening(command.endpoint)) {
      // Exited already, also while the endpoint was being tried: it found another Core on this data
      // root and left; that one answered. (One still on its way out is caught by recordLaunch's pid check.)
      const gone = exited !== undefined || started.exitCode() !== undefined;
      return gone ? { kind: "already-running", endpoint: command.endpoint } : { kind: "ready", endpoint: command.endpoint, pid: started.pid };
    }
    if (exited !== undefined && exited !== 0)
      throw new Error(`it exited during start-up${exited === null ? "" : ` with code ${exited}`}; see the logs folder in the data folder`);
    if (Date.now() > deadline) {
      try {
        process.kill(started.pid);
      } catch {
        // already gone
      }
      throw new Error("it did not start listening in time");
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
