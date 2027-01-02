/**
 * Notices a Core that is connected but frozen: its one thread never comes back, so alerts, the
 * overlay and the panic button have all stopped while the connection looks fine. The window process
 * asks it for a small answer every few seconds. One that has said nothing for FROZEN_MS is ended, the
 * connection drops, and keepCore starts another as it does after a crash. Electron-free.
 *
 * Only a Core that has said, on this connection, that it has finished starting is ended without asking,
 * by the process id it gave. The connection is still open, so that id still belongs to it. One that has
 * not finished for SLOW_START_MS may be frozen or only slow: the streamer is asked.
 */
import { createSilence } from "./silence.js";

export const CHECK_MS = 2_000;
/** Far longer than anything the Core does in one go (the longest is measured in seconds). */
export const FROZEN_MS = 20_000;

/** Far longer than a start takes on a slow PC with a large music library. */
export const SLOW_START_MS = 3 * 60_000;
/** What is asked about it then. The first answer: end it, and start another. */
export const SLOW_START_WORDS = {
  message: "ShowSteward is taking a long time to start",
  detail: "Its background service has not finished starting. Until it has, alerts, commands and overlays may not work.",
  buttons: ["Start it again", "Keep waiting"],
};

export interface WatchCoreDeps {
  client: {
    readonly state: string;
    onStateChange(listener: () => void): () => void;
    request(method: "app.heartbeat", params: object, options: { timeoutMs: number }): Promise<{ pid: number; started: boolean }>;
  };
  /** The Core is meant to be going: ShowSteward is quitting, or an update is replacing it. */
  expected: () => boolean;
  end: (pid: number) => void;
  /** The process of the Core that is starting, when it has not said so itself; null when that is not known. */
  startingPid: () => Promise<number | null>;
  /** Asks the streamer whether to end a Core that does not finish starting, and start it again. False: wait longer. */
  startAgain: () => Promise<boolean>;
  log: (message: string, error?: unknown) => void;
  now?: () => number;
  /** Calls `fn` every `ms`; returns how to stop. */
  every?: (fn: () => void, ms: number) => () => void;
}

export function watchCore(deps: WatchCoreDeps): { stop(): void } {
  const every =
    deps.every ??
    ((fn: () => void, ms: number) => {
      const t = setInterval(fn, ms);
      return () => clearInterval(t);
    });
  const silence = createSilence(CHECK_MS, deps.now);
  /** How long the Core on this connection has been starting; `heard` is its word that it has started. */
  const starting = createSilence(CHECK_MS, deps.now);
  /** What it called itself while it starts. */
  let startingAs: number | null = null;
  let asking = false;
  /** The started Core on this connection. */
  let pid: number | null = null;
  let waiting = false;
  /** Counts questions, so an answer to one from before a reconnect is dropped. */
  let question = 0;
  let connection = 0;

  function afresh(): void {
    question++;
    connection++;
    waiting = false;
    pid = startingAs = null;
    silence.heard();
    starting.heard();
  }

  /** `connection` is compared, so an answer about a Core that has gone meanwhile ends nothing. */
  async function askStreamer(): Promise<void> {
    asking = true;
    const about = connection;
    try {
      const slow = startingAs ?? (await deps.startingPid());
      if (slow === null || !(await deps.startAgain()) || about !== connection || pid !== null) return;
      deps.log("the background service did not finish starting; it is ended and started again");
      deps.end(slow);
    } catch (err) {
      deps.log("the background service could not be ended", err);
    } finally {
      asking = false;
      starting.heard();
    }
  }

  function ask(): void {
    const mine = ++question;
    waiting = true;
    deps.client.request("app.heartbeat", {}, { timeoutMs: 10 * FROZEN_MS }).then(
      (answer) => {
        if (mine !== question) return;
        waiting = false;
        pid = answer.started ? answer.pid : null;
        startingAs = answer.pid;
      },
      () => {
        if (mine === question) waiting = false;
      },
    );
  }

  const cancel = every(() => {
    if (deps.client.state !== "connected" || deps.expected()) return afresh();
    const silent = silence.pass();
    const slow = starting.pass();
    if (pid !== null) starting.heard();
    else if (slow >= SLOW_START_MS && !asking) void askStreamer();
    if (!waiting) {
      silence.heard();
      return ask();
    }
    if (silent < FROZEN_MS || pid === null) return;
    const frozen = pid;
    afresh();
    deps.log(`the background service has not answered for ${Math.round(silent / 1000)} seconds; it is ended and started again`);
    try {
      deps.end(frozen);
    } catch (err) {
      deps.log("the background service could not be ended", err);
    }
  }, CHECK_MS);
  const unsubscribe = deps.client.onStateChange(afresh);

  return {
    stop() {
      cancel();
      unsubscribe();
    },
  };
}
