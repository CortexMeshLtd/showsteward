/**
 * Starts the Core again when it goes without being asked to: it crashed, or something ended its
 * process. The window's connection tells: it drops with no `app.stopping` before it. A Core that
 * keeps going is started a few times and then left, with a word to the streamer. Electron-free.
 *
 * Two copies cannot come of it: a Core that finds another on its endpoint leaves again, and
 * ensureCore uses one that answers.
 */
import type { EnsureCoreResult } from "./ensure-core.js";

/** How long the connection may be gone before the Core counts as gone: a reconnect takes less. */
export const CORE_GONE_MS = 1_500;
/** How long until another try after one that failed, or that started a Core the window has not reached yet. */
export const CORE_RETRY_MS = 10_000;
/** At most this many starts within RESTART_WINDOW_MS. */
export const MAX_RESTARTS = 3;
export const RESTART_WINDOW_MS = 10 * 60_000;
/** What is asked once it isn't started again by itself. The first answer: `again()`. */
export const KEEPS_STOPPING_WORDS = {
  message: "ShowSteward keeps stopping",
  detail: `Its background service stopped ${MAX_RESTARTS} times in ${RESTART_WINDOW_MS / 60_000} minutes, so it is not being started again by itself. Alerts, commands and overlays are off until it runs.`,
  buttons: ["Try again", "Not now"],
};

export interface KeepCoreDeps {
  client: { readonly state: string; onStateChange(listener: () => void): () => void };
  /** The Core is meant to be gone: ShowSteward is quitting, or an update is replacing it. */
  expected: () => boolean;
  /** Finds or starts the Core; resolves with how. The window's own connection comes back by itself. */
  start: () => Promise<EnsureCoreResult<unknown>["how"]>;
  /** It went too often to start it once more. Called once each time that is so. */
  gaveUp: () => void;
  log: (message: string, error?: unknown) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export interface KeepCore {
  /** Starts counting afresh, and tries now ("Try again"). */
  again(): void;
  stop(): void;
}

export function keepCore(deps: KeepCoreDeps): KeepCore {
  const now = deps.now ?? Date.now;
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    });
  let starts: number[] = [];
  let cancel: (() => void) | null = null;
  let busy = false;
  let stopped = false;

  const gone = (): boolean => !stopped && deps.client.state === "connecting" && !deps.expected();

  function checkIn(ms: number): void {
    if (stopped || busy || cancel) return;
    cancel = setTimer(() => {
      cancel = null;
      void check();
    }, ms);
  }

  async function check(): Promise<void> {
    if (!gone()) return;
    const at = now();
    starts = starts.filter((t) => t > at - RESTART_WINDOW_MS);
    if (starts.length >= MAX_RESTARTS) {
      deps.log(`the background service went ${MAX_RESTARTS} times in ${RESTART_WINDOW_MS / 60_000} minutes; it is not started again`);
      deps.gaveUp();
      return;
    }
    starts.push(at);
    busy = true;
    try {
      const how = await deps.start();
      // One was running after all (a short break in the connection): not a restart.
      if (how === "found" || how === "joined") starts.pop();
      deps.log(`the background service had gone without being asked to; ${how}`);
    } catch (err) {
      deps.log("the background service could not be started again", err);
    } finally {
      busy = false;
    }
    if (gone()) checkIn(CORE_RETRY_MS);
  }

  const unsubscribe = deps.client.onStateChange(() => {
    if (gone()) checkIn(CORE_GONE_MS);
    else {
      cancel?.();
      cancel = null;
    }
  });

  return {
    again() {
      starts = [];
      checkIn(0);
    },
    stop() {
      stopped = true;
      unsubscribe();
      cancel?.();
      cancel = null;
    },
  };
}
