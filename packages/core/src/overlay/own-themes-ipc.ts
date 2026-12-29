/**
 * `overlayThemes.*` in the app contract (decision 37): the streamer's own themes. Refusals the
 * streamer can act on (a name that is taken, a file that can't be used) go back as bad requests in
 * their own words. `overlayThemes.inspect` and `.import` take a path: the window process only lets a
 * page send one the streamer chose or dropped (file-grants.ts); `.export` and `.makePage` write a file,
 * so they are for the window process only (the page is not offered them).
 */
import type { AppMethodHandlers, OwnTheme, OwnThemeSaveResult } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { OwnThemeError, type OwnThemes } from "./own-themes.js";

export type OwnThemesMethod =
  | "overlayThemes.list"
  | "overlayThemes.create"
  | "overlayThemes.save"
  | "overlayThemes.discard"
  | "overlayThemes.remove"
  | "overlayThemes.inspect"
  | "overlayThemes.import"
  | "overlayThemes.undoImport"
  | "overlayThemes.exportCheck"
  | "overlayThemes.makePage"
  | "overlayThemes.export";

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof IpcMethodError) throw err;
    if (err instanceof OwnThemeError) throw new IpcMethodError("bad_request", err.message);
    throw new IpcMethodError("bad_request", err instanceof Error ? err.message : String(err));
  }
}

/** A Save that can't be made is an answer, not an error: it says which widget's HTML it is about. */
async function saved(run: () => Promise<{ theme: OwnTheme; used: boolean }>): Promise<OwnThemeSaveResult> {
  try {
    return { ok: true, ...(await run()) };
  } catch (err) {
    if (err instanceof OwnThemeError) return { ok: false, why: err.why, place: err.place, reason: err.message.slice(0, 600) };
    throw err;
  }
}

export function createOwnThemesHandlers(themes: OwnThemes): Pick<AppMethodHandlers, OwnThemesMethod> {
  return {
    "overlayThemes.list": () => themes.settings(),
    "overlayThemes.create": ({ name, from, useOnSave, look }) =>
      guarded(() => themes.create(name, from, { ...(useOnSave ? { useOnSave } : {}), ...(look ? { look } : {}) })),
    "overlayThemes.save": (params) => guarded(() => saved(() => themes.save(params))),
    "overlayThemes.discard": ({ id }) =>
      guarded(async () => {
        await themes.discard(id);
        return {};
      }),
    "overlayThemes.remove": ({ id, switchTo, animations }) => guarded(() => themes.remove(id, switchTo, animations)),
    "overlayThemes.inspect": ({ path }) => guarded(() => themes.inspect(path)),
    "overlayThemes.import": ({ path, clash, looks }) => guarded(() => themes.import(path, clash, looks)),
    "overlayThemes.undoImport": ({ id }) => guarded(() => themes.undoImport(id)),
    "overlayThemes.exportCheck": ({ id }) => guarded(() => themes.exportCheck(id)),
    "overlayThemes.makePage": (params) => guarded(() => themes.makePage(params)),
    "overlayThemes.export": ({ id, path, ...options }) => guarded(() => themes.export(id, path, options)),
  };
}
