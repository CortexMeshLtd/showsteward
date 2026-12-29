/**
 * A restore, or its undo, is staged (decision 67): the Core is stopped and started again, as an update does it, and
 * puts the backup in place before anything reads it. This process stays, and the windows' connection comes back by
 * itself. Then every window loads again, so nothing shows what was there before. Electron-free.
 */

/** Why ShowSteward, or its Core, is on its way out. Nothing may hold a window or start the Core again meanwhile. */
export type Ending =
  /** The Core starts again to put a restore in place; this process stays. */
  | "restart"
  /** ShowSteward quits. */
  | "quit"
  /** An update is being installed. One that fails ends this; quitting does not. */
  | "install";

export interface RestartCoreDeps {
  ending: () => Ending | null;
  /** Stops the Core, and resolves once it has really gone. */
  stop: () => Promise<void>;
  start: () => Promise<void>;
  /** Loads every window again (pageAfterRestart says where). */
  reload: () => Promise<void>;
  /** The Core did not come back by itself: it is started as it would be after a crash (keep-core.ts). */
  keep: () => void;
  log: (message: string, error?: unknown) => void;
}

export interface RestartCore {
  restart(reason: "restore" | "undo"): Promise<void>;
  restarting(): boolean;
  /** The windows' connection to the Core is there again. */
  connected(): void;
}

export function createRestartCore(deps: RestartCoreDeps): RestartCore {
  let busy = false;
  /** The keeper finishes this one: the windows load again once its Core is connected. */
  let reloadWhenBack = false;

  async function reload(): Promise<void> {
    if (deps.ending() === "quit") return;
    await deps.reload().catch((err: unknown) => deps.log("backups: the windows could not be reloaded", err));
  }

  return {
    async restart(reason) {
      if (deps.ending() !== null) return;
      busy = true;
      deps.log(`backups: the background service starts again to finish the ${reason === "undo" ? "undo of a restore" : "restore"}`);
      try {
        await deps.stop();
        await deps.start();
      } catch (err) {
        // The restore is still staged, so the keeper's start puts it in place.
        deps.log("backups: the background service did not start again by itself", err);
        busy = false;
        reloadWhenBack = true;
        deps.keep();
        return;
      }
      await reload();
      busy = false;
    },
    restarting: () => busy,
    connected() {
      if (!reloadWhenBack || busy) return;
      reloadWhenBack = false;
      void reload();
    },
  };
}

/** Where a window's page starts after a restore: the dashboard on Home (setup is finished after one from W-28), where X-22 walks the streamer back on air. */
export function pageAfterRestart(kind: "dashboard" | "studio" | "extra", url: string): string {
  const next = new URL(url);
  if (kind === "dashboard") next.hash = "#dashboard";
  else if (/^#(import-export|general)\/restore-whole/.test(next.hash)) next.hash = "#import-export";
  return next.href;
}
