/**
 * Stream info, the built-in commands and Twitch's creator goals as windows see them (decision
 * record 38): the `streamInfo.*`, `builtinCommands.*` and `twitchGoals.get` methods. The
 * `builtinCommands.state` and `twitchGoals.state` topics are published by app/core.ts.
 *
 * Messages from here are plain words with no secrets in them, so they cross IPC as they are.
 */
import type { AppMethodHandlers, StreamInfo } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { BuiltinCommandsError, type BuiltinCommands } from "./builtin-commands.js";
import type { TwitchGoals } from "./goals.js";
import { StreamInfoError, type StreamInfoService } from "./stream-info.js";

export type StreamInfoMethod =
  | "streamInfo.get"
  | "streamInfo.save"
  | "streamInfo.searchCategories"
  | "builtinCommands.list"
  | "builtinCommands.save"
  | "builtinCommands.resolveClash"
  | "twitchGoals.get";

function ipcError(err: unknown): IpcMethodError {
  if (err instanceof IpcMethodError) return err;
  if (err instanceof StreamInfoError) return new IpcMethodError(err.code === "invalid" ? "bad_request" : "unavailable", err.message);
  if (err instanceof BuiltinCommandsError) return new IpcMethodError("bad_request", err.message);
  return new IpcMethodError("internal", err instanceof Error && err.message ? err.message : "That did not work. Try again.");
}

async function call<T>(run: () => Promise<T> | T): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw ipcError(err);
  }
}

export function createStreamInfoHandlers(deps: {
  info: StreamInfoService;
  builtins: BuiltinCommands;
  goals: TwitchGoals;
}): Pick<AppMethodHandlers, StreamInfoMethod> {
  /** What Twitch is being asked now: the same panel in two windows (D-61) asks at the same moment, and once is enough. */
  let asking: Promise<StreamInfo> | null = null;
  return {
    "streamInfo.get": () => {
      if (asking) return asking;
      const mine = call(() => deps.info.get());
      asking = mine;
      const done = (): void => {
        if (asking === mine) asking = null;
      };
      mine.then(done, done);
      return mine;
    },
    "streamInfo.save": (params) => {
      // What was asked before it may not have it.
      asking = null;
      return call(() => deps.info.save(params)).finally(() => (asking = null));
    },
    "streamInfo.searchCategories": async ({ query }) => ({ categories: await call(() => deps.info.searchCategories(query)) }),
    "builtinCommands.list": () => deps.builtins.list(),
    "builtinCommands.save": (params) => call(() => deps.builtins.save(params)),
    "builtinCommands.resolveClash": ({ id, word, keep }) => call(() => deps.builtins.resolveClash(id, word, keep)),
    "twitchGoals.get": async () => {
      await deps.goals.refresh();
      return deps.goals.state();
    },
  };
}
