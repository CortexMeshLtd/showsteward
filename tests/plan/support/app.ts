/**
 * Starts the built ShowSteward through Playwright's Electron support, as `pnpm dev` would, but
 * apart from anything of the owner's:
 *   - its own temporary data folder (so its own single-instance lock and Core endpoint), and
 *     APPDATA, the Videos folder and the home folder pointed into it, so nothing the app writes
 *     (exports, the Claude Desktop config) lands in the owner's folders;
 *   - the overlay on a free port (never 8317, 4777 or 4778), assistants on a free port;
 *   - no Twitch (SHOWSTEWARD_TWITCH_CLIENT_ID=none), no OBS (SHOWSTEWARD_OBS=off) unless the group
 *     asks for the fake OBS (support/fake-obs.ts, on its own free port: never OBS's), and never the OBS
 *     program on this PC: the app can close OBS, open it and write its settings (W-05), so
 *     SHOWSTEWARD_OBS_PROGRAM=off keeps it from looking; a group that needs one makes a stand-in
 *     (support/obs-program.ts). No Firebot
 *     (SHOWSTEWARD_FIREBOT_URL=off unless a group gives its own fake one), secrets in memory,
 *     no tray helper (so no tray icon);
 *   - headless runs keep every window hidden (SHOWSTEWARD_HIDDEN_WINDOW=1); headed runs show them;
 *   - global hotkeys are recorded, never registered with the system (SHOWSTEWARD_HOTKEYS=record), so a
 *     run never takes the owner's keys; a test presses them with pressHotkey below;
 *   - the Remote API on free ports (it follows the overlay's port 0), never 8318 or 8320, and the
 *     connection file the Stream Deck and Loupedeck plugins look for in the sandbox
 *     (SHOWSTEWARD_CONNECTION_DIR), so the owner's decks never connect to a test;
 *   - Read aloud's test engine (SHOWSTEWARD_TTS=fake), and Chromium's fake microphone playing a
 *     made-up recording (fakeMicrophone below): the owner's microphone is never opened;
 *   - an error nobody caught in the window process is written to the sandbox's faults file
 *     (SHOWSTEWARD_TEST_FAULTS, apps/desktop/src/window/faults.ts) and never shows Electron's error box;
 *     useApp fails the test it happened in with its stack (ShowSteward.takeFaults).
 * File dialogs, "open the folder" and links are stubbed in the main process (see installStubs).
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import { readFaultFile, type TestFault } from "../../../apps/desktop/dist/window/fault-file.js";
import type { TestLimit } from "../../../packages/core/dist/app/test-limits.js";
import type { PretendClock } from "./clock.js";
import { realNow, until, within } from "./limits.js";
import { APP_DIR, assertBuilt, ELECTRON, ffmpegDir, LAUNCHER, OVERLAY_PAGE_DIR, REPO } from "./paths.js";
import { followToasts } from "./toasts.js";
import { checkoutAt, coresIn, currentRun, forgetLaunch, recordLaunch, runArg, runningOf, type Started, stopStarted } from "./processes.js";

/**
 * This checkout, and the test run this worker belongs to (run-guard.ts starts it in the runner). Every program a
 * copy starts carries the run's mark, and each launch writes a pid file in its sandbox (support/processes.ts), so
 * what a worker that died left running is stopped by the run's watcher, its end or the next run.
 */
const CHECKOUT = ((): ReturnType<typeof checkoutAt> => {
  const found = checkoutAt(REPO);
  return { ...found, electrons: [...new Set([...found.electrons, ELECTRON])] };
})();
const RUN = currentRun(CHECKOUT);

export type WindowKind = "dashboard" | "studio";

export interface LaunchOptions {
  /** Show the windows (pnpm test:plan:headed). */
  headed: boolean;
  /** Reuse this sandbox (a restart); a new one otherwise. */
  sandbox?: Sandbox;
  /** Connect to the fake OBS listening on this port (support/fake-obs.ts) instead of running without OBS. */
  obsPort?: number;
  /** More environment for the app (a group's own fake Firebot, 9i). */
  env?: Record<string, string>;
  /** More arguments for the window program, as the Core's tray gives them ("--compact", 2d/tray-opens-strip). */
  args?: readonly string[];
  /** Leaves the fake microphone out (a group that takes a window's sound). */
  noMicrophone?: boolean;
  /** Hidden windows drawn with the graphics card too, as a real copy's are: for measuring, and for a group that draws a streamer's HTML (below, at --disable-gpu). */
  graphicsCard?: boolean;
  /**
   * Decision 61: these fake OBS scenes are Main's from the first start, so ShowSteward puts "ShowSteward Overlay: Main" into
   * them when OBS connects, as a set-up streamer's scenes have it, and alerts play while they are on air.
   */
  layoutScenes?: readonly string[];
  /** Its time follows this clock (support/clock.ts). */
  clock?: PretendClock;
}

/** The temporary folders one app copy owns. */
export interface Sandbox {
  root: string;
  data: string;
  appData: string;
  home: string;
  videos: string;
  /** Files the tests make to add (pictures, sounds, fonts, videos). */
  files: string;
  /** A copy of the overlay page, so a test can give it a new build id (3/overlay-updates-itself). */
  overlayPage: string;
  /** Where every copy started on this sandbox writes the errors nobody caught in its window process (SHOWSTEWARD_TEST_FAULTS). */
  faults: string;
  /** Limits a test shortens for a while (shorten, below). */
  limits: string;
  /** How far the faults file has been read: shared by the copies a restart starts on the same sandbox. */
  faultsRead: number;
}

/**
 * The recording Chromium's fake microphone plays, over and over (S-32 "Make your own voice"): a
 * hum at a talking level, 0.8 s on and 0.2 s of silence, so a take passes all three checks (loud
 * enough, 10 seconds of talking in about 13 seconds, quiet behind it). 48 kHz, 16-bit, mono.
 */
function fakeMicrophone(file: string): string {
  if (existsSync(file)) return file;
  const rate = 48_000;
  const samples = rate * 20;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    const v = t % 1 < 0.8 ? 0.25 * Math.sin(2 * Math.PI * 180 * t) + 0.1 * Math.sin(2 * Math.PI * 360 * t) : 0;
    wav.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  writeFileSync(file, wav);
  return file;
}

/**
 * A new install starts with just Alerts on its layout (decision 61). The groups start with Alerts and Chat,
 * as an install from before did, each layout with its own source in OBS (`perLayout`). A spec about the first
 * start clears the settings folder (9d/four-overlay-themes). `scenes`: scene names given Main, still to be put into OBS.
 */
function writeUsualLayout(data: string, scenes: readonly string[] = []): void {
  const whole = { x: 0, y: 0, width: 1920, height: 1080, visible: true };
  const widgets = [
    { id: "alert-animations", type: "animation-stage", ...whole, layer: 10, props: { lane: "alerts" } },
    { id: "effect-animations", type: "animation-stage", ...whole, layer: 11, props: { lane: "effects" } },
    { id: "chat", type: "chat", x: 48, y: 486, width: 900, height: 540, layer: 5, visible: true, props: {} },
  ];
  const saved = {
    canvas: { width: 1920, height: 1080 },
    layouts: [{ id: "main", name: "Main", widgets, number: 1 }],
    nextNumber: 2,
    perLayout: true,
    defaultLayout: "main",
    scenes: scenes.map((name) => ({ name, uuid: null, layout: "main" })),
  };
  writeFileSync(path.join(data, "settings", "overlay-layout.json"), `${JSON.stringify({ schemaVersion: 4, data: saved })}\n`);
  if (scenes.length > 0) {
    const pending = scenes.map((name) => ({ name, uuid: null }));
    writeFileSync(path.join(data, "settings", "overlay-scenes.json"), `${JSON.stringify({ schemaVersion: 1, data: { pending } })}\n`);
  }
}

/** A port of its own for the mixer's engine, kept from the first start on: never the usual one, where the owner's may be listening. */
async function giveMixerPort(data: string): Promise<void> {
  const file = path.join(data, "settings", "mixer-here.json");
  if (existsSync(file)) return;
  const port = await new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const free = (server.address() as AddressInfo).port;
      server.close(() => resolve(free));
    });
  });
  writeFileSync(file, `${JSON.stringify({ schemaVersion: 1, data: { port } })}\n`);
}

export function newSandbox(): Sandbox {
  const root = mkdtempSync(path.join(tmpdir(), "showsteward-plan-"));
  const box: Sandbox = {
    root,
    data: path.join(root, "data"),
    appData: path.join(root, "home", "AppData", "Roaming"),
    home: path.join(root, "home"),
    videos: path.join(root, "home", "Videos"),
    files: path.join(root, "files"),
    overlayPage: path.join(root, "overlay-page"),
    faults: path.join(root, "window-faults.jsonl"),
    limits: path.join(root, "limits.json"),
    faultsRead: 0,
  };
  for (const dir of [box.data, box.appData, box.videos, box.files, path.join(box.home, "Documents"), path.join(box.home, "Desktop")])
    mkdirSync(dir, { recursive: true });
  cpSync(OVERLAY_PAGE_DIR, box.overlayPage, { recursive: true });
  // The first-use tips (X-11) would sit beside the top bar in every group: seen already. Group 1
  // turns them back on to check them, as "Show tips again" does.
  mkdirSync(path.join(box.data, "settings"), { recursive: true });
  writeFileSync(path.join(box.data, "settings", "guidance.json"), `${JSON.stringify({ schemaVersion: 1, data: { tipsDone: true, lastVersion: null } })}\n`);
  writeUsualLayout(box.data);
  return box;
}

/** Where this run's connection file goes (decision 44): never the owner's. */
export const connectionDir = (sandbox: Sandbox): string => path.join(sandbox.root, "connection");

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** What the stubbed dialogs were asked, and what "open" calls the app made. */
export interface StubLog {
  dialogs: { kind: "open" | "save"; title: string; defaultPath?: string }[];
  openedPaths: string[];
  external: string[];
  /** What S-02's "Start with Windows" asked of the login item (stubbed: the system is never changed). */
  loginItems: { openAtLogin: boolean; args: string[] }[];
}

/** Hidden windows still paint and run their clocks (animations, sound) as shown ones do. */
const DRAWS_HIDDEN = ["--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows"];

/**
 * A window that is never shown soon stops drawing frames (no animation frames, no screenshots). Capturing it now and then, still
 * hidden, keeps it drawing as a shown one does, without changing what the page sees (it stays "visible", no visibility events).
 */
const keepDrawing = (electron: ElectronApplication): Promise<void> =>
  electron.evaluate(({ BrowserWindow }) => {
    // A journey's app has a time that stands still (tests/features/run/app), and its windows are drawn all the same.
    const { showstewardRealTime } = globalThis as unknown as { showstewardRealTime?: { setInterval: typeof setInterval } };
    const drawing = (showstewardRealTime?.setInterval ?? setInterval)(() => {
      for (const win of BrowserWindow.getAllWindows()) {
        // A closing window's page can be gone (undefined) before the window is: reading it would throw here, uncaught.
        const page = win.isDestroyed() ? undefined : (win.webContents as typeof win.webContents | undefined);
        if (page && !page.isDestroyed() && !win.isVisible()) void page.capturePage(undefined, { stayHidden: true }).catch(() => null);
      }
    }, 250);
    drawing.unref();
  });

export class ShowSteward {
  /** Every copy started and not yet disposed of, so useApp can read their faults after each test. */
  private static readonly started = new Set<ShowSteward>();
  /** Faults read from a copy as it was disposed of, before its folder went. */
  private static readonly kept: TestFault[] = [];

  /** The errors nobody caught in any copy's window process since the last call (apps/desktop/src/window/faults.ts). */
  static takeFaults(): TestFault[] {
    for (const app of ShowSteward.started) app.readFaults();
    return ShowSteward.kept.splice(0);
  }

  private readFaults(): void {
    const { faults, next } = readFaultFile(this.sandbox.faults, this.sandbox.faultsRead);
    this.sandbox.faultsRead = next;
    ShowSteward.kept.push(...faults);
  }

  /**
   * The pid of the program Playwright started, kept: Playwright forgets it once the program has exited. On Windows
   * it is a shell (cmd.exe) that started Electron, so ending it leaves Electron running: see `windowPid`.
   */
  private readonly electronPid: number | undefined;
  /** When both were known to be running: a program that has one of their pids and started later is not this copy's. */
  private launchedBy = realNow();
  /** Electron's own pid (the window process), asked of it once it has started. */
  private windowPid: number | null = null;
  /** Its pid file in the sandbox (support/processes.ts). */
  private pidFile: string | undefined;
  /** Second copies a test started on this one's sandbox (startSecondCopy, startAgain): by Electron's pid, its pid file and when it ran. */
  private readonly others = new Map<number, { file: string; by: number }>();

  /** The last the window program itself said, Chromium's own words among them: why it ended, when it did by itself. */
  readonly said: string[] = [];

  private constructor(
    readonly electron: ElectronApplication,
    readonly sandbox: Sandbox,
    readonly headed: boolean,
  ) {
    this.electronPid = electron.process().pid;
    electron.process().stderr?.on("data", (part: Buffer) => {
      this.said.push(...String(part).split(/\r?\n/).filter(Boolean));
      this.said.splice(0, this.said.length - 100);
    });
  }

  /** Writes the pid file of an Electron program started on this copy's sandbox. */
  private record(pid: number): string {
    return recordLaunch(CHECKOUT, RUN, { sandbox: this.sandbox.root, data: this.sandbox.data, pid });
  }

  /** The window program, second copies and the Core, each as the process it was: never a later one given its pid. */
  private ours(): Started[] {
    return [
      ...(this.windowPid ? [{ pid: this.windowPid, by: this.launchedBy }] : []),
      ...[...this.others].map(([pid, { by }]) => ({ pid, by })),
      ...coresIn(this.sandbox.data),
    ];
  }

  private noteOther(pid: number): void {
    this.others.set(pid, { file: this.record(pid), by: realNow() });
  }

  /**
   * A worker that ends with copies still running (its run stopped, a hook that timed out) stops them as it goes. One
   * that is killed outright cannot (a killed runner takes its workers with it at once): the run's watcher
   * (run-watch.ts) or the next run's setup (run-guard.ts) stops what it left, by its mark and its pid files.
   */
  static {
    process.once("exit", () => {
      // At once, each with what it started: this cannot wait.
      stopStarted([...ShowSteward.started].flatMap((app) => app.ours()));
    });
  }

  static async launch(options: LaunchOptions): Promise<ShowSteward> {
    assertBuilt();
    const sandbox = options.sandbox ?? newSandbox();
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
    delete env.ELECTRON_RUN_AS_NODE; // Claude's shell sets it; Electron would start as Node
    Object.assign(env, {
      SHOWSTEWARD_DATA_DIR: sandbox.data,
      SHOWSTEWARD_CONNECTION_DIR: connectionDir(sandbox),
      SHOWSTEWARD_SECRET_STORE: "memory",
      SHOWSTEWARD_TWITCH_CLIENT_ID: "none",
      ...(options.obsPort ? {} : { SHOWSTEWARD_OBS: "off" }),
      // Never the OBS program on this PC, the fake OBS or not: a group gives a stand-in (createObsProgram) in options.env.
      SHOWSTEWARD_OBS_PROGRAM: "off",
      // Never the mixer's real engine, which opens the microphone (decision 81): group 90 gives Node, and the fake engine
      // (packages/core/dist/mixer/fake-engine-main.js) in SHOWSTEWARD_MIXER_ENGINE_ARGS, in options.env (support/mixer-engine.ts).
      SHOWSTEWARD_MIXER_ENGINE: "off",
      // Never the owner's own Firebot (the settings importer, 9i): a group gives its fake one in options.env.
      SHOWSTEWARD_FIREBOT_URL: "off",
      // Never Plex itself: a group gives a fake one (createFakePlex) in options.env.
      SHOWSTEWARD_PLEX: "off",
      // No starter music, so a music group's library holds only the songs it made.
      SHOWSTEWARD_STARTER_MUSIC: "off",
      // Never Tiltify, DonorDrive, Streamlabs or ShowSteward's own relay: a group gives a fake (createFakeTiltify, createFakeDonorDrive,
      // createFakeStreamlabs, createFakeRelay or the real relay on this PC) in options.env.
      SHOWSTEWARD_TILTIFY: "off",
      SHOWSTEWARD_DONORDRIVE: "off",
      SHOWSTEWARD_STREAMLABS: "off",
      SHOWSTEWARD_RELAY: "off",
      // With one of those relays: whose a donation link is, as nobody is signed in to Twitch here (startTwitchVoucher takes it).
      SHOWSTEWARD_RELAY_TWITCH: "streamer-1",
      // Never StreamElements.
      SHOWSTEWARD_STREAMELEMENTS: "off",
      // Never Patreon or Fourthwall (decision record 65): website/patreon-shots.spec.ts gives its fake (createFakePatreon) in options.env.
      SHOWSTEWARD_PATREON: "off",
      SHOWSTEWARD_FOURTHWALL: "off",
      // Never Discord: whoever needs it gives the fake one (packages/core's createFakeDiscord) in options.env.
      SHOWSTEWARD_DISCORD: "off",
      // Web request steps reach this computer only, and no program step starts anything:
      // group 69 gives "on" for programs, and runs Node with a script of its own.
      SHOWSTEWARD_WEB_REQUESTS: "loopback",
      SHOWSTEWARD_PROGRAMS: "off",
      // Amounts start in pounds whatever PC this runs on.
      SHOWSTEWARD_COUNTRY: "GB",
      // Not a new install to set up: a group about the setup wizard gives "on" in options.env.
      SHOWSTEWARD_SETUP: "off",
      SHOWSTEWARD_OVERLAY_PORT: "0",
      // Global hotkeys are recorded, never registered: the owner's keys are never taken (S-20, group 9m).
      SHOWSTEWARD_HOTKEYS: "record",
      // Read aloud's test engine: a tone as long as the words, voices "Stuart Bell",
      // "System One" and "System Two". No model, no PowerShell, no sound card.
      SHOWSTEWARD_TTS: "fake",
      SHOWSTEWARD_OVERLAY_PAGE_DIR: sandbox.overlayPage,
      SHOWSTEWARD_TEST_FAULTS: sandbox.faults,
      SHOWSTEWARD_TEST_LIMITS: sandbox.limits,
      // No tray helper: no tray icon. The Core is still started through the built one, as an installed copy does (lesson 311).
      SHOWSTEWARD_TRAY_HELPER: path.join(sandbox.root, "no-tray-helper"),
      ...(LAUNCHER ? { SHOWSTEWARD_TEST_LAUNCHER: LAUNCHER } : {}),
      APPDATA: sandbox.appData,
      LOCALAPPDATA: path.join(sandbox.home, "AppData", "Local"),
      // GitHub Copilot's MCP file ("Add to VS Code", 32a/ten-apps-to-connect) goes here, never into the owner's home folder.
      COPILOT_HOME: path.join(sandbox.home, ".copilot"),
      // Decision 67: the Core looks for backups (W-28) only in the sandbox's home folder, never the owner's Documents,
      // OneDrive, Dropbox or Google Drive.
      SHOWSTEWARD_BACKUP_HOME: sandbox.home,
    });
    if (options.obsPort) {
      // Only the fake OBS's port: never the default 4455 or OBS's own settings (APPDATA is the sandbox's).
      delete env.SHOWSTEWARD_OBS;
      mkdirSync(path.join(sandbox.data, "settings"), { recursive: true });
      writeFileSync(
        path.join(sandbox.data, "settings", "obs.json"),
        `${JSON.stringify({ schemaVersion: 1, data: { enabled: true, port: options.obsPort } })}\n`,
      );
      // Decision 90: opening the layout editor would change the fake OBS's scene under a test. 32d/demo-in-obs switches it on.
      const appFile = path.join(sandbox.data, "settings", "app.json");
      if (!existsSync(appFile)) writeFileSync(appFile, `${JSON.stringify({ schemaVersion: 1, data: { layoutDemo: false } })}\n`);
      if (options.layoutScenes && !options.sandbox) writeUsualLayout(sandbox.data, options.layoutScenes);
    }
    Object.assign(env, options.env ?? {}, options.clock?.env ?? {});
    if (env.SHOWSTEWARD_MIXER_ENGINE !== "off") await giveMixerPort(sandbox.data);
    const ffmpeg = ffmpegDir();
    if (ffmpeg) env.SHOWSTEWARD_FFMPEG_DIR = ffmpeg;
    if (options.headed) delete env.SHOWSTEWARD_HIDDEN_WINDOW;
    else env.SHOWSTEWARD_HIDDEN_WINDOW = "1";

    const electron = await _electron.launch({
      executablePath: ELECTRON,
      args: [
        ...(options.clock?.args ?? []),
        APP_DIR,
        ...DRAWS_HIDDEN,
        "--autoplay-policy=no-user-gesture-required",
        // Drawn without the graphics card: with a dozen copies open, a hidden window now and then never got a first frame
        // from it, and every press on it timed out (10 of 252 starts; none of 252 without it, 2026-12-24).
        // Without it Chromium's drawing process falls over now and then on a streamer's own HTML (three times in one run of group 87),
        // and after six times Chromium ends the whole program. With it, never in nine runs, eight of them side by side (2026-12-29).
        // Group 86 draws such HTML too, and fell over the same way twice that day.
        ...(options.headed || options.graphicsCard ? [] : ["--disable-gpu"]),
        // A fake microphone playing a made-up recording: never the owner's microphone.
        ...(options.noMicrophone
          ? []
          : [
              "--use-fake-device-for-media-stream",
              "--use-fake-ui-for-media-stream",
              `--use-file-for-fake-audio-capture=${fakeMicrophone(path.join(sandbox.root, "fake-microphone.wav"))}`,
            ]),
        ...(options.args ?? []),
        // This run's mark, passed on to the Core and to any window it opens (support/processes.ts).
        runArg(RUN),
      ],
      env,
      cwd: APP_DIR,
      timeout: 60_000,
    });
    await options.clock?.follow(electron.context());
    await followToasts(electron.context());
    const app = new ShowSteward(electron, sandbox, options.headed);
    ShowSteward.started.add(app);
    try {
      app.windowPid = await electron.evaluate(() => process.pid);
      app.launchedBy = realNow();
      app.pidFile = app.record(app.windowPid);
      await app.installStubs();
    } catch (err) {
      // Nobody gets this copy to stop: stopped here, its folder kept for the copy (if any) it was started for.
      await app.end(await app.programs(), 0).catch(() => undefined);
      ShowSteward.started.delete(app);
      throw err;
    }
    return app;
  }

  /** File dialogs answer what a test queued (or are cancelled); opening folders and links is recorded, never done. */
  private async installStubs(): Promise<void> {
    await this.electron.evaluate(
      ({ app, dialog, shell }, dirs) => {
        const plan = {
          open: [] as (string[] | null)[],
          save: [] as (string | null)[],
          log: { dialogs: [], openedPaths: [], external: [], loginItems: [] } as StubLog,
        };
        (globalThis as unknown as { __plan: typeof plan }).__plan = plan;
        app.setPath("home", dirs.home);
        app.setPath("videos", dirs.videos);
        // Save dialogs start in Documents or on the Desktop (S-25, S-23): the sandbox's, never the owner's.
        app.setPath("documents", dirs.documents);
        app.setPath("desktop", dirs.desktop);
        const optionsOf = (args: unknown[]): { title?: string; defaultPath?: string } => args[args.length - 1] ?? {};
        dialog.showOpenDialog = (...args: unknown[]) => {
          const options = optionsOf(args);
          plan.log.dialogs.push({ kind: "open", title: options.title ?? "" });
          const next = plan.open.shift();
          return Promise.resolve(next ? { canceled: false, filePaths: next } : { canceled: true, filePaths: [] });
        };
        dialog.showSaveDialog = (...args: unknown[]) => {
          const options = optionsOf(args);
          plan.log.dialogs.push({ kind: "save", title: options.title ?? "", ...(options.defaultPath ? { defaultPath: options.defaultPath } : {}) });
          const next = plan.save.shift();
          return Promise.resolve(next ? { canceled: false, filePath: next } : { canceled: true, filePath: "" });
        };
        shell.openPath = (p: string) => {
          plan.log.openedPaths.push(p);
          return Promise.resolve("");
        };
        shell.openExternal = (url: string) => {
          plan.log.external.push(url);
          return Promise.resolve();
        };
        shell.showItemInFolder = (p: string) => void plan.log.openedPaths.push(p);
        // Never a box on the owner's screen: one the app shows is a fault, and fails the test.
        dialog.showErrorBox = (title: string, content: string) => {
          const fault = { kind: "exception", name: "Error box", message: `${title}\n${content}`, stack: null, time: new Date().toISOString() };
          process.getBuiltinModule("node:fs").appendFileSync(dirs.faults, `${JSON.stringify(fault)}\n`, "utf8");
        };
        // S-02's "Start with Windows": recorded and remembered here, never written to the system. As on Windows, it is kept under
        // the name given, and read back as `openAtLogin` only by the app's id, which nothing here is named after.
        let openAtLogin = false;
        let name = "";
        app.setLoginItemSettings = (settings: { openAtLogin?: boolean; args?: string[]; name?: string }) => {
          openAtLogin = settings.openAtLogin === true;
          name = settings.name ?? "";
          plan.log.loginItems.push({ openAtLogin, args: settings.args ?? [] });
        };
        app.getLoginItemSettings = () =>
          ({
            openAtLogin: process.platform === "win32" ? false : openAtLogin,
            executableWillLaunchAtLogin: openAtLogin,
            launchItems: openAtLogin ? [{ name, path: process.execPath, args: [], scope: "user", enabled: true }] : [],
          }) as unknown as ReturnType<typeof app.getLoginItemSettings>;
      },
      {
        home: this.sandbox.home,
        videos: this.sandbox.videos,
        documents: path.join(this.sandbox.home, "Documents"),
        desktop: path.join(this.sandbox.home, "Desktop"),
        faults: this.sandbox.faults,
      },
    );
    if (!this.headed) await keepDrawing(this.electron);
  }

  /** The next open dialog answers these files (null: the streamer cancels). */
  async answerOpenDialog(files: string[] | null): Promise<void> {
    await this.electron.evaluate((_e, files) => void (globalThis as unknown as { __plan: { open: (string[] | null)[] } }).__plan.open.push(files), files);
  }

  /** The next save dialog answers this path (null: cancelled). */
  async answerSaveDialog(file: string | null): Promise<void> {
    await this.electron.evaluate((_e, file) => void (globalThis as unknown as { __plan: { save: (string | null)[] } }).__plan.save.push(file), file);
  }

  /** The open window of a kind, if any. */
  windowOf(kind: WindowKind): Page | undefined {
    const file = kind === "dashboard" ? "/index.html" : "/studio.html";
    // A window that hasn't loaded yet, such as the hidden one that draws widgets' HTML, has no address.
    return this.electron.windows().find((page) => !page.isClosed() && URL.canParse(page.url()) && new URL(page.url()).pathname === file);
  }

  /** Waits for the window of a kind (the app opens it), and for its page to be ready. */
  async window(kind: WindowKind, timeoutMs = 30_000): Promise<Page> {
    if (!(await until(() => this.windowOf(kind) !== undefined, timeoutMs))) throw new Error(`the ${kind} window did not open`);
    const page = this.windowOf(kind)!;
    await page.waitForLoadState("domcontentloaded");
    await page.waitForFunction(() => document.body?.innerText.trim().length > 0, undefined, { timeout: timeoutMs });
    return page;
  }

  async dashboard(): Promise<Page> {
    return this.window("dashboard");
  }

  async studio(): Promise<Page> {
    return this.window("studio");
  }

  /** How many app windows (Dashboard, Studio) are open. */
  async windowCount(): Promise<{ dashboard: number; studio: number }> {
    return this.electron.evaluate(({ BrowserWindow }) => {
      // A window part-way through closing can pass isDestroyed() while its page is already gone.
      const urls = BrowserWindow.getAllWindows().flatMap((w) => {
        try {
          return w.isDestroyed() || w.webContents.isDestroyed() ? [] : [w.webContents.getURL()];
        } catch {
          return [];
        }
      });
      return { dashboard: urls.filter((u) => u.includes("/index.html")).length, studio: urls.filter((u) => u.includes("/studio.html")).length };
    });
  }

  /**
   * Runs `during` with some of the app's real-time limits shorter, then puts them back (packages/core/src/app/test-limits.ts).
   * Only for a wait of half a minute or more whose real length a unit test checks on a fake clock (decision 75).
   */
  async shorten(limits: Partial<Record<TestLimit, number>>, during: () => Promise<void>): Promise<void> {
    writeFileSync(this.sandbox.limits, JSON.stringify(limits));
    try {
      await during();
    } finally {
      rmSync(this.sandbox.limits, { force: true });
    }
  }

  /** Closes a window as its X button does. */
  async closeWindow(kind: WindowKind): Promise<void> {
    // A window on its way out is still listed for a moment, and what is asked through it then is lost. One that asks first stays.
    const closed = this.windowOf(kind)
      ?.waitForEvent("close", { timeout: 1_000 })
      .catch(() => undefined);
    await this.electron.evaluate(
      ({ BrowserWindow }, file) => {
        BrowserWindow.getAllWindows()
          .find((w) => {
            const page = w.isDestroyed() ? undefined : (w.webContents as typeof w.webContents | undefined);
            return !!page && !page.isDestroyed() && page.getURL().includes(file);
          })
          ?.close();
      },
      kind === "dashboard" ? "/index.html" : "/studio.html",
    );
    await closed;
  }

  /** A window's bounds, or sets them (as the streamer moving and resizing it). */
  async bounds(
    kind: WindowKind,
    set?: { x: number; y: number; width: number; height: number },
  ): Promise<{ x: number; y: number; width: number; height: number } | null> {
    return this.electron.evaluate(
      ({ BrowserWindow }, { file, set }) => {
        const win = BrowserWindow.getAllWindows().find((w) => {
          const page = w.isDestroyed() ? undefined : (w.webContents as typeof w.webContents | undefined);
          return !!page && !page.isDestroyed() && page.getURL().includes(file);
        });
        if (!win) return null;
        if (set) win.setBounds(set);
        return win.getNormalBounds();
      },
      { file: kind === "dashboard" ? "/index.html" : "/studio.html", set },
    );
  }

  /**
   * The Core has read OBS's scenes and put each layout's source in those given one (`layoutScenes`). Until then it takes the scene on
   * air for one without an overlay: an alert sent before that is stopped as soon as it has begun.
   */
  async overlayInScenes(): Promise<void> {
    await expect
      .poll(
        async () => {
          const { obsOpen, scenes } = await this.request<{ obsOpen: boolean; scenes: { layout: string | null; onAir: boolean; holds: string[] }[] }>(
            "overlayLayouts.get",
            {},
          );
          return obsOpen && scenes.some((s) => s.onAir) && scenes.every((s) => s.layout === null || s.holds.includes(s.layout));
        },
        { message: "the overlay is in every scene that has a layout", timeout: 20_000 },
      )
      .toBe(true);
  }

  /** Calls a Core method through a window's bridge, as the window itself would. */
  async request<T = unknown>(method: string, params: unknown = {}): Promise<T> {
    const page = this.windowOf("dashboard") ?? this.windowOf("studio");
    if (!page) throw new Error("no window is open to call the Core from");
    return page.evaluate(
      async ([m, p]) => {
        const { showsteward } = window as unknown as { showsteward: { request(m: string, p: unknown): Promise<unknown> } };
        try {
          return await showsteward.request(m, p);
        } catch (error) {
          // The bridge refuses with a plain object, of which Playwright would say only "Object".
          const { code, message } = error as { code?: string; message?: string };
          throw new Error(`${m} was refused: ${message ?? String(error)}${code ? ` (${code})` : ""}`, { cause: error });
        }
      },
      [method, params] as const,
    ) as Promise<T>;
  }

  /** The overlay page's address, as ShowSteward gives it to OBS: with the page key, without which it gets no replays, readings or mixer. */
  async overlayPage(): Promise<string> {
    const { layouts } = await this.request<{ layouts: { address: string | null }[] }>("overlayLayouts.get", {});
    return this.overlayUrl() + new URL(layouts.find((l) => l.address !== null)!.address!).search;
  }

  /** The overlay page's address without the page key, as the windows show it. */
  overlayUrl(): string {
    const hint = JSON.parse(readFileSync(path.join(this.sandbox.data, "core.json"), "utf8")) as { overlayPort: number | null };
    if (!hint.overlayPort) throw new Error("the Core has no overlay server");
    // Decision 61: the default layout's own address, which OBS shows in its scenes.
    return `http://127.0.0.1:${hint.overlayPort}/overlay/1`;
  }

  private corePid(): number | null {
    try {
      return (JSON.parse(readFileSync(path.join(this.sandbox.data, "core.json"), "utf8")) as { pid: number }).pid;
    } catch {
      return null;
    }
  }

  /**
   * Starts the window program a second time while this one runs (the Core's "Open ShowSteward", a
   * second click): it hands over to the running one, which brings its Dashboard forward, and exits.
   * Resolves with its exit code. For a start when no window program is running, use launch().
   * `args` as the tray gives them ("--studio" for Open Studio).
   */
  async startAgain(args: readonly string[] = []): Promise<number | null> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
    delete env.ELECTRON_RUN_AS_NODE;
    Object.assign(env, {
      SHOWSTEWARD_DATA_DIR: this.sandbox.data,
      SHOWSTEWARD_CONNECTION_DIR: connectionDir(this.sandbox),
      SHOWSTEWARD_HIDDEN_WINDOW: this.headed ? "" : "1",
      SHOWSTEWARD_HOTKEYS: "record",
      SHOWSTEWARD_TEST_FAULTS: this.sandbox.faults,
    });
    // Started straight, not through a shell: its pid is Electron's own.
    const second = spawn(ELECTRON, [APP_DIR, ...args, runArg(RUN)], { env, windowsHide: true, stdio: "ignore" });
    const exited = new Promise<number | null>((resolve) => second.once("exit", (exit) => resolve(exit)));
    if (second.pid) this.noteOther(second.pid);
    const code = await within(20_000, exited, "running" as const);
    if (code === "running") {
      this.stopOther(second.pid!);
      throw new Error("the second start did not hand over to the running app");
    }
    this.stopOther(second.pid!);
    return code;
  }

  /** Stops a second copy with everything it started, if it is still running, and forgets it. */
  private stopOther(pid: number): void {
    const other = this.others.get(pid);
    if (!other) return;
    stopStarted([{ pid, by: other.by }]);
    forgetLaunch(other.file);
    this.others.delete(pid);
  }

  /**
   * X-13: as startAgain, but this test drives the second copy, which stays while it shows its dialog
   * (when this one does not answer: `stuck(true)`). Close it with its own buttons, or `.close()`.
   */
  async startSecondCopy(): Promise<ElectronApplication> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
    delete env.ELECTRON_RUN_AS_NODE;
    Object.assign(env, {
      SHOWSTEWARD_DATA_DIR: this.sandbox.data,
      SHOWSTEWARD_CONNECTION_DIR: connectionDir(this.sandbox),
      SHOWSTEWARD_HOTKEYS: "record",
      SHOWSTEWARD_TEST_FAULTS: this.sandbox.faults,
    });
    if (this.headed) delete env.SHOWSTEWARD_HIDDEN_WINDOW;
    else env.SHOWSTEWARD_HIDDEN_WINDOW = "1";
    // Drawn as the first copy is. Left out, each picture of its window waited 15 seconds and came to nothing, and a press on it, or its
    // end, hung with the graphics card's drawing on a full computer (2c/already-running-window, 2026-12-31).
    const args = [APP_DIR, ...DRAWS_HIDDEN, ...(this.headed ? [] : ["--disable-gpu"]), runArg(RUN)];
    const second = await _electron.launch({ executablePath: ELECTRON, args, env, cwd: APP_DIR, timeout: 60_000 });
    if (!this.headed) await keepDrawing(second);
    // Stopped with this copy if the test does not close it. Electron's own pid: Playwright's is a shell's on Windows.
    const pid = await second.evaluate(() => process.pid).catch(() => second.process().pid);
    if (pid) this.noteOther(pid);
    return second;
  }

  /** X-13: this copy leaves a second copy's asks unanswered, as a stuck one would (main.ts, development only). */
  async stuck(on: boolean): Promise<void> {
    await this.electron.evaluate((_electron, silent) => {
      (globalThis as { __showstewardSecondCopy?: { silent: boolean } }).__showstewardSecondCopy = { silent };
    }, on);
  }

  /**
   * Global hotkeys (S-20): the plan never registers them with the system (SHOWSTEWARD_HOTKEYS=record).
   * pressHotkey acts as if the keys were pressed while another program had focus; false when nothing holds them.
   */
  async pressHotkey(keys: string): Promise<boolean> {
    return this.electron.evaluate((_electron, k) => {
      const hotkeys = (globalThis as { __showstewardHotkeys?: { press(keys: string): boolean } }).__showstewardHotkeys;
      return hotkeys ? hotkeys.press(k) : false;
    }, keys);
  }

  /** Quits as "Quit" in the tray does: the Core stops, and the windows with it. Keeps the data. */
  async quit(): Promise<void> {
    const programs = await this.programs();
    await this.request("app.quit", {}).catch(() => this.quitFromWindow());
    // The Core is asked to quit: it is given 10 seconds to do it by itself.
    await this.end(programs, 10_000);
    // What it threw while quitting is read now; a copy started again on this sandbox reads on from here.
    this.readFaults();
    ShowSteward.started.delete(this);
  }

  /**
   * Asks the Core to quit from the dashboard ShowSteward opened again after its page crashed (9.0): Playwright still has the
   * page that has gone, so `request` fails, and a Core nobody asked was ended 20 seconds later, holding its files.
   */
  private async quitFromWindow(): Promise<void> {
    const asked = this.electron.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/index.html") && !w.webContents.isCrashed());
      await win?.webContents.executeJavaScript('window.showsteward.request("app.quit", {}).then(() => undefined, () => undefined)');
    });
    await within(
      5_000,
      asked.catch(() => undefined),
      undefined,
    );
  }

  /** Stops everything this copy started and removes its folders (unless PLAN_KEEP_DATA is set). */
  async dispose(): Promise<void> {
    // As Quit in the tray, so the Core and Electron close their own files. Ended from outside, a process that has
    // stopped running can go on holding them on a busy computer (the music library's database: EBUSY).
    await this.quit();
    if (!process.env.PLAN_KEEP_DATA && existsSync(this.sandbox.root)) {
      // Not rmSync: Node 24's gives up at once when Windows refuses (EPERM), however many tries it is given.
      await rm(this.sandbox.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }

  /**
   * This copy's processes: the program Playwright started, Electron itself and every process it runs (pages, the GPU,
   * helpers), and the Core. They hold the sandbox's files (Chromium's profile is in data/) until they have ended.
   */
  private async programs(): Promise<Started[]> {
    const window = await within(
      5_000,
      this.electron.evaluate(({ app }) => [process.pid, ...app.getAppMetrics().map((m) => m.pid)]).catch(() => [] as number[]),
      [] as number[],
    );
    // Also second copies, and a Core part-way through starting (core-starting.json).
    const now = Date.now();
    const shell = this.electronPid ? [{ pid: this.electronPid, by: this.launchedBy }] : [];
    // By pid: Electron names itself too, and what it says it runs now is the newest known.
    const all = [...shell, ...this.ours(), ...window.map((pid) => ({ pid, by: now }))];
    return [...new Map(all.map((program) => [program.pid, program])).values()];
  }

  /**
   * Closes the windows, gives `programs` `graceMs` more to end by themselves, ends those still running, and returns only
   * once none of them runs. Not only the program Playwright started: on Windows that is a shell, and ending it left
   * Electron, its GPU process and the Core holding the sandbox's files.
   *
   * With many copies starting, Windows gives the pid of a program that has just ended to another copy's. So one still in use
   * after three seconds is looked up: ending it by its pid alone took another test's copy away (91/close-keeps-it, 2026-12-30).
   */
  private async end(programs: Started[], graceMs: number): Promise<void> {
    await within(
      10_000,
      this.electron.close().catch(() => undefined),
      undefined,
    );
    let left = programs;
    const gone = (): boolean => (left = left.filter(({ pid }) => alive(pid))).length === 0;
    const quick = Math.min(graceMs, 3_000);
    if (!(await until(gone, quick))) {
      left = runningOf(left);
      await until(gone, graceMs - quick);
      stopStarted(left);
      if (!(await until(gone, 10_000)) && (left = runningOf(left)).length > 0)
        throw new Error(`ShowSteward's processes ${left.map(({ pid }) => pid).join(", ")} were ended but still run 10 seconds later.`);
    }
    for (const pid of [...this.others.keys()]) this.stopOther(pid);
    if (this.pidFile) forgetLaunch(this.pidFile);
  }
}
