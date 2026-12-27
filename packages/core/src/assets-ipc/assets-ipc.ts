/**
 * The media library as windows see it (S-A03 Asset browser, S-A04 importer, S-A09 sound picker):
 * the `assets.*` methods. The asset store (../assets) writes its errors as sentences a streamer
 * can read, so they cross IPC as they are:
 *
 * - not-found, invalid and read-only (a built-in file): `bad_request`;
 * - write-failed: `internal`, with the store's words.
 *
 * A file that cannot be added and a file still in use are results, not errors: S-A04 shows each
 * file's outcome, and S-A03 says what still uses a file.
 *
 * `assets.import` takes a path. Only the window's main process should send one, from a file dialog
 * the streamer used; the store checks the file's content whatever the path.
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { AssetsError, type AssetStore } from "../assets/index.js";
import { IpcMethodError } from "../ipc/index.js";

export type AssetsMethod = "assets.list" | "assets.get" | "assets.import" | "assets.rename" | "assets.setStreamSafety" | "assets.remove" | "assets.usage";

/** AssetsError messages are plain words with no secrets in them, so they cross IPC as they are. */
export function assetsIpcError(err: unknown): unknown {
  if (!(err instanceof AssetsError)) return err;
  return new IpcMethodError(err.code === "write-failed" ? "internal" : "bad_request", err.message);
}

async function call<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw assetsIpcError(err);
  }
}

export function createAssetsHandlers(assets: AssetStore): Pick<AppMethodHandlers, AssetsMethod> {
  return {
    "assets.list": ({ kind, origin }) => call(() => assets.list({ ...(kind ? { kind } : {}), ...(origin ? { origin } : {}) })),
    "assets.get": ({ id }) => call(() => assets.get(id)),
    "assets.import": ({ path, name, streamSafety, forTheme }) =>
      call(() =>
        assets.import({ path, ...(name !== undefined ? { name } : {}), ...(streamSafety ? { streamSafety } : {}), ...(forTheme ? { forTheme } : {}) }),
      ),
    "assets.rename": ({ id, name }) => call(() => assets.rename(id, name)),
    "assets.setStreamSafety": ({ id, streamSafety }) => call(() => assets.setStreamSafety(id, streamSafety)),
    "assets.remove": ({ id }) => call(() => assets.remove(id)),
    "assets.usage": ({ id }) => call(() => ({ usedBy: assets.usage(id).slice(0, 1000) })),
  };
}
