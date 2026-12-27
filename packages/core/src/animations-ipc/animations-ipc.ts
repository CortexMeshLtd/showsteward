/**
 * The animation library as windows see it (S-A01): the `animations.*` methods, and the streamer's
 * own alert sets (`animationSets.*`, S-A15, S-A16). The library and sets modules write their errors
 * as sentences a streamer can read, so they cross IPC as they are: a failed write as `internal`,
 * everything else as `bad_request`.
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { AnimationSetsError, type AnimationSets } from "../animation-sets/index.js";
import { AnimationLibraryError, type AnimationLibrary } from "../animations/index.js";
import { IpcMethodError } from "../ipc/index.js";

export type AnimationsMethod =
  | "animations.list"
  | "animations.get"
  | "animations.open"
  | "animations.save"
  | "animations.duplicate"
  | "animations.remove"
  | "animations.rename"
  | "animationSets.list"
  | "animationSets.get"
  | "animationSets.create"
  | "animationSets.update"
  | "animationSets.copyBuiltIn"
  | "animationSets.remove"
  | "animationSets.restore";

export function animationsIpcError(err: unknown): unknown {
  if (!(err instanceof AnimationLibraryError) && !(err instanceof AnimationSetsError)) return err;
  return new IpcMethodError(err.code === "write-failed" ? "internal" : "bad_request", err.message);
}

async function call<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw animationsIpcError(err);
  }
}

export function createAnimationsHandlers(library: AnimationLibrary, sets: AnimationSets): Pick<AppMethodHandlers, AnimationsMethod> {
  return {
    "animations.list": () => call(() => ({ ...library.list(), ownSets: sets.list().sets })),
    "animations.get": ({ id }) => call(() => library.get(id)),
    "animations.open": ({ id }) => call(() => library.openedAt(id)),
    "animations.save": ({ document, madeFrom }) => call(() => library.save(document, madeFrom)),
    "animations.duplicate": ({ id, source }) => call(() => library.duplicate(id, source)),
    "animations.remove": ({ id }) => call(() => sets.removeAnimation(id)),
    "animations.rename": ({ id, name }) => call(() => sets.renameAnimation(id, name)),
    "animationSets.list": () => call(() => sets.list()),
    "animationSets.get": ({ id }) => call(() => sets.get(id)),
    "animationSets.create": (params) => call(() => sets.create(params)),
    "animationSets.update": (params) => call(() => sets.update(params)),
    "animationSets.copyBuiltIn": ({ set, sources }) => call(() => sets.copyBuiltIn(set, sources)),
    "animationSets.remove": ({ id, withAnimations }) => call(() => sets.remove(id, withAnimations)),
    "animationSets.restore": ({ set }) => call(() => sets.restore(set)),
  };
}
