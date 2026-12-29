/**
 * The animation library and what each theme's alerts play, as windows see them (S-O84 to S-O86, S-A01): the `animations.*`
 * and `themeAlerts.*` methods. Both modules write their errors as sentences a streamer can read, so they cross IPC as they
 * are: a failed write as `internal`, everything else as `bad_request`.
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { AnimationLibraryError, type AnimationLibrary } from "../animations/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { ThemeAlertsError, type ThemeAlerts } from "../theme-alerts/index.js";

export type AnimationsMethod = `animations.${"list" | "get" | "open" | "save" | "duplicate" | "remove" | "rename" | "move"}` | `themeAlerts.${"list" | "pick"}`;

export function animationsIpcError(err: unknown): unknown {
  if (!(err instanceof AnimationLibraryError) && !(err instanceof ThemeAlertsError)) return err;
  return new IpcMethodError(err.code === "write-failed" ? "internal" : "bad_request", err.message);
}

async function call<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw animationsIpcError(err);
  }
}

export function createAnimationsHandlers(library: AnimationLibrary, themes: ThemeAlerts): Pick<AppMethodHandlers, AnimationsMethod> {
  return {
    "animations.list": () => call(() => library.list()),
    "animations.get": ({ id }) => call(() => library.get(id)),
    "animations.open": ({ id }) => call(() => library.openedAt(id)),
    "animations.save": ({ document, madeFrom, folder }) => call(() => library.save(document, madeFrom, themes.folder(folder))),
    "animations.duplicate": ({ id, source, folder }) => call(() => library.duplicate(id, source, themes.folder(folder))),
    "animations.remove": ({ id }) => call(() => themes.removeAnimation(id)),
    "animations.rename": ({ id, name }) => call(() => themes.renameAnimation(id, name)),
    "animations.move": ({ id, folder }) => call(() => themes.moveAnimation(id, folder)),
    "themeAlerts.list": ({ theme }) => call(() => themes.list(theme)),
    "themeAlerts.pick": ({ theme, key, animation }) => call(() => themes.pick(theme, key, animation)),
  };
}
