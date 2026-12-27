/**
 * The `backups.*` methods (decision 67). The topics (`backups.state`, `backups.afterRestore`,
 * `backups.restartAsked`) are published by app/core.ts from the service.
 *
 * Window process only: `backups.setFolder` and `backups.inspectPath` take a path, which comes from the window
 * process's own folder or file dialog (as `quotes.saveCsv` and `settings.importProfile` do). The page's bridge
 * (apps/desktop/src/bridge/api.ts) does not offer them (BACKUPS_WINDOW_ONLY, which its test holds it to), and neither do the AI assistants' tools, the Remote API or
 * the mod view, which each call only the methods they list. The folder and the password change only here, never
 * through settings.set (`backup-schedule` is not in WINDOW_WRITABLE_AREAS; lessons 110 and 212).
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { BackupsRefused, type Backups } from "./service.js";

export type BackupsMethod = Extract<keyof AppMethodHandlers, `backups.${string}`>;

/** A refusal in plain words reaches the window as it is. */
async function plain<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof BackupsRefused) throw new IpcMethodError("bad_request", err.message);
    throw err;
  }
}

export function createBackupsHandlers(backups: Backups): Pick<AppMethodHandlers, BackupsMethod> {
  return {
    "backups.get": () => backups.state(),
    "backups.setSchedule": (change) => plain(() => backups.setSchedule(change)),
    "backups.setFolder": ({ path }) => plain(() => backups.setFolder(path)),
    "backups.setPassword": ({ password }) => plain(() => backups.setPassword(password)),
    "backups.clearPassword": () => plain(() => backups.clearPassword()),
    "backups.runNow": () => backups.runNow(),
    "backups.stop": () => backups.stopRun(),
    "backups.list": () => backups.list(),
    "backups.inspect": ({ name }) => plain(() => backups.inspect(name)),
    "backups.inspectPath": ({ path }) => plain(() => backups.inspectPath(path)),
    "backups.unlock": ({ token, password }) => plain(() => backups.unlock(token, password)),
    "backups.preview": ({ token }) => plain(() => backups.preview(token)),
    "backups.restore": ({ token, fromSetup }) => plain(() => backups.restore(token, fromSetup)),
    "backups.undoRestore": () => plain(() => backups.undoRestore()),
    "backups.getAfterRestore": () => backups.afterRestore(),
    "backups.markAfterRestore": ({ step, as }) => plain(() => backups.markAfterRestore(step, as)),
    "backups.closeAfterRestore": () => plain(() => backups.closeAfterRestore()),
  };
}
