/**
 * The update flow in the window process: check, download, and install on request. A decision
 * over injected ports (the updater, the Core), so it is tested without Electron.
 *
 * Installing replaces the program files the Core and the tray helper run from, so they are
 * stopped first: the Core is asked to quit (app.quit), it stops the tray helper, and the install
 * starts only once the Core has exited. The installer then starts ShowSteward again, and the new
 * window process starts the new Core as it always does. If anything fails after the Core was
 * asked to stop, the Core is started again before the error is shown.
 *
 * X-09: a download can be paused and resumed; ShowSteward never restarts to update while the
 * channel is live (the update waits, with no countdown); and a ready update installs when the
 * streamer quits ShowSteward only if they pressed "When I next quit", without opening it again.
 */
import type { UpdateChannel, UpdateSnapshot, UpdateState } from "../bridge/api.js";
import { InstallerRefused } from "./installer-version.js";
import { updaterChannel, type FeedDecision } from "./policy.js";

export interface UpdaterCheck {
  available: boolean;
  /** The newest version in the feed for this channel. */
  version: string;
}

/** The parts of electron-updater the flow uses (see electron-updater.ts). */
export interface UpdaterPort {
  /** Before each check: the feed (null: the built-in one) and the updater's channel. */
  configure(options: { url: string | null; channel: "latest" | "beta"; allowPrerelease: boolean }): void;
  check(): Promise<UpdaterCheck>;
  /**
   * Resolves once the update is downloaded, its checksum and signature matched and it is the version promised. Rejects if
   * `signal` aborts it (X-09 Pause), and with InstallerRefused when the file isn't what it should be.
   */
  download(onProgress: (percent: number) => void, signal?: AbortSignal): Promise<void>;
  /**
   * Quits this process and runs the installer, which starts ShowSteward again afterwards unless
   * `restart` is false (quitting). Resolves never (the process ends); rejects if the hand-over failed.
   */
  install(options?: { restart: boolean }): Promise<void>;
}

export interface CorePort {
  /** Asks the Core to quit and resolves once its process has exited (it stops the tray helper first). */
  stop(): Promise<void>;
  /** Starts the Core again (after a failed install). */
  start(): Promise<void>;
}

export interface UpdatePrefs {
  channel: UpdateChannel;
  checkAutomatically: boolean;
}

export interface UpdateControllerDeps {
  feed: FeedDecision;
  /** Not used (and may be null) when the feed is off. */
  updater: UpdaterPort | null;
  core: CorePort;
  /** The open windows settle their unsaved work. False: the streamer keeps editing, so nothing is installed now. */
  settle(): Promise<boolean>;
  currentVersion: string;
  prefs: UpdatePrefs;
  now(): number;
  /** Details for the developer console; the page only sees the state. */
  log(message: string, error?: unknown): void;
}

/** A window opening looks again when the last look is this old. */
export const LOOK_ON_OPEN_MS = 4 * 60 * 60_000;
/** With ShowSteward left running, it looks again when the last look is this old. */
export const LOOK_WHILE_RUNNING_MS = 24 * 60 * 60_000;

export interface UpdateController {
  snapshot(): UpdateSnapshot;
  onChange(listener: (snapshot: UpdateSnapshot) => void): () => void;
  /**
   * Checks if the user lets it check by itself and the last look is old enough: when a window opens
   * (or the last look failed), and now and then while ShowSteward runs.
   */
  look(when: "window-opened" | "running"): void;
  /** Checks, and downloads anything new (an unsigned copy only says it is out). Ignored while busy, when off, or once an update is ready. */
  check(): Promise<void>;
  /** Only when an update is ready, the channel is not live and no work is left unsaved: stop the Core, then hand over to the installer. */
  install(): Promise<void>;
  /** X-09 Pause: stops a download where it is. */
  pause(): void;
  /** X-09: carries on a paused download (from the start of the file, or what the updater kept). */
  resume(): Promise<void>;
  /** X-09 "When I next quit": nothing now; the ready update installs when ShowSteward quits. */
  later(): void;
  /**
   * ShowSteward is quitting (the Core said so). With an update ready, "When I next quit" chosen and
   * the channel not live: wait for the Core to exit, then install without opening ShowSteward again.
   * Resolves true once handed over (the process ends), false when there was nothing to install or
   * the hand-over failed (quit as usual then).
   */
  installOnQuit(): Promise<boolean>;
  /** "When I next quit" was chosen for the ready update. Only this process knows, so it stays until ShowSteward quits. */
  readonly waitingForQuit: boolean;
  /** Whether the channel is live: restarting to update waits until it is not. */
  setLive(live: boolean): void;
  /** The updates settings changed (channel or automatic checks). */
  setPrefs(prefs: UpdatePrefs): void;
  /** True from the moment an install begins: the Core's app.stopping must not close this process. */
  readonly installing: boolean;
}

const BUSY: ReadonlySet<UpdateState["kind"]> = new Set(["checking", "downloading", "paused", "installing"]);

export function createUpdateController(deps: UpdateControllerDeps): UpdateController {
  const listeners = new Set<(snapshot: UpdateSnapshot) => void>();
  let prefs = deps.prefs;
  let state: UpdateState = deps.feed.enabled ? { kind: "idle" } : { kind: "off", reason: deps.feed.reason };
  const updater = deps.feed.enabled ? deps.updater : null;
  let live = false;
  let deferred = false;
  let downloading: AbortController | null = null;
  let lookedAt: number | null = null;

  const tellsOnly = deps.feed.enabled && !deps.feed.installs;

  const snapshot = (): UpdateSnapshot => ({ current: deps.currentVersion, channel: prefs.channel, state, live, deferred, ...(tellsOnly ? { tellsOnly } : {}) });
  const set = (next: UpdateState): void => {
    state = next;
    const shot = snapshot();
    for (const listener of [...listeners]) listener(shot);
  };

  async function check(): Promise<void> {
    if (!updater || !deps.feed.enabled || BUSY.has(state.kind) || state.kind === "ready") return;
    lookedAt = deps.now();
    set({ kind: "checking" });
    let found: UpdaterCheck;
    try {
      updater.configure({ url: deps.feed.url, ...updaterChannel(prefs.channel) });
      found = await updater.check();
    } catch (err) {
      deps.log("Update check failed", err);
      set({ kind: "error", during: "check", at: deps.now() });
      return;
    }
    if (!found.available) {
      set({ kind: "up-to-date", checkedAt: deps.now() });
      return;
    }
    if (tellsOnly) {
      set({ kind: "out", version: found.version });
      return;
    }
    await download(found.version, 0);
  }

  async function download(version: string, from: number): Promise<void> {
    if (!updater) return;
    const abort = new AbortController();
    downloading = abort;
    set({ kind: "downloading", version, percent: from });
    try {
      await updater.download((percent) => {
        if (state.kind === "downloading" && downloading === abort)
          set({ kind: "downloading", version, percent: Math.max(0, Math.min(100, Math.round(percent))) });
      }, abort.signal);
    } catch (err) {
      if (abort.signal.aborted) return; // paused: pause() already said so
      deps.log("Update download failed", err);
      set({ kind: "error", during: err instanceof InstallerRefused ? "verify" : "download", at: deps.now() });
      return;
    } finally {
      if (downloading === abort) downloading = null;
    }
    if (abort.signal.aborted) return;
    deferred = false;
    set({ kind: "ready", version });
  }

  function mayInstall(): boolean {
    if (state.kind === "ready" && live) deps.log("Not restarting to update: the channel is live");
    return state.kind === "ready" && !live;
  }

  async function install(): Promise<void> {
    if (!updater || state.kind !== "ready") return;
    if (!mayInstall()) return;
    // Nothing is stopped yet, so the Core can still save. The question may take a while: what was true is asked again.
    if (!(await deps.settle()) || !mayInstall()) return;
    const { version } = state;
    set({ kind: "installing", version });
    try {
      await deps.core.stop();
      await updater.install();
    } catch (err) {
      deps.log("Update install failed", err);
      // Also when it did not stop in time: it was told to, and may still go.
      await deps.core.start().catch((startErr: unknown) => deps.log("The background service did not start again", startErr));
      set({ kind: "error", during: "install", at: deps.now() });
    }
  }

  const waitingForQuit = (): boolean => state.kind === "ready" && deferred;

  return {
    snapshot,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    look(when) {
      if (!prefs.checkAutomatically) return;
      const age = lookedAt === null ? Infinity : deps.now() - lookedAt;
      const failed = state.kind === "error" && state.during !== "install";
      const due = when === "running" ? age >= LOOK_WHILE_RUNNING_MS : failed || age >= LOOK_ON_OPEN_MS;
      if (due) void check();
    },
    check,
    install,
    pause() {
      if (state.kind !== "downloading" || !downloading) return;
      const { version, percent } = state;
      downloading.abort();
      downloading = null;
      set({ kind: "paused", version, percent });
    },
    async resume() {
      if (state.kind !== "paused") return;
      await download(state.version, state.percent);
    },
    later() {
      if (state.kind !== "ready" || deferred) return;
      deferred = true;
      set(state);
    },
    async installOnQuit() {
      if (!updater || state.kind !== "ready" || !deferred || live) return false;
      const version = state.version;
      set({ kind: "installing", version });
      try {
        // The Core is already stopping; this waits until it has exited and let go of its files.
        await deps.core.stop();
        await updater.install({ restart: false });
        return true;
      } catch (err) {
        deps.log("Update install on quit failed", err);
        set({ kind: "error", during: "install", at: deps.now() });
        return false;
      }
    },
    setLive(next) {
      if (next === live) return;
      live = next;
      set(state);
    },
    setPrefs(next) {
      const channelChanged = next.channel !== prefs.channel;
      prefs = next;
      if (channelChanged && state.kind !== "ready" && !BUSY.has(state.kind) && state.kind !== "off") {
        set({ kind: "idle" });
        if (prefs.checkAutomatically) void check();
        return;
      }
      set(state); // the snapshot's channel changed
    },
    get installing() {
      return state.kind === "installing";
    },
    get waitingForQuit() {
      return waitingForQuit();
    },
  };
}
