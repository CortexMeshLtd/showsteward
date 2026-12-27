/**
 * Animation packages as windows see them (S-A13 Export, S-A14 Import): the `animationPackages.*`
 * methods. The modules write their errors as sentences a streamer can read, so they cross IPC as
 * they are: an animation or opened file that is not there as `bad_request`, a failed library write
 * as `internal`. A refused file is a result, not an error.
 *
 * `export` and `inspect` take a path. Only the window's main process calls them, with the path its
 * own save or open dialog returned; pages are not offered them (bridge/api.ts), so a page cannot
 * name a file to read or write.
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { AnimationPackagesError, type AnimationPackages } from "../animation-packages/index.js";
import { animationsIpcError } from "../animations-ipc/index.js";
import { IpcMethodError } from "../ipc/index.js";

export type AnimationPackagesMethod =
  | "animationPackages.plan"
  | "animationPackages.export"
  | "animationPackages.inspect"
  | "animationPackages.document"
  | "animationPackages.apply"
  | "animationPackages.cancel";

export function animationPackagesIpcError(err: unknown): unknown {
  if (err instanceof AnimationPackagesError) return new IpcMethodError("bad_request", err.message);
  return animationsIpcError(err);
}

async function call<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw animationPackagesIpcError(err);
  }
}

export function createAnimationPackagesHandlers(packages: AnimationPackages): Pick<AppMethodHandlers, AnimationPackagesMethod> {
  return {
    "animationPackages.plan": ({ id }) => call(() => packages.plan(id)),
    "animationPackages.export": (params) => call(() => packages.export(params)),
    "animationPackages.inspect": ({ path }) => call(() => packages.inspect(path)),
    "animationPackages.document": ({ importId, index }) => call(() => packages.document(importId, index)),
    "animationPackages.apply": (params) => call(() => packages.apply(params)),
    "animationPackages.cancel": ({ importId }) => call(() => packages.cancel(importId)).then(() => null),
  };
}
