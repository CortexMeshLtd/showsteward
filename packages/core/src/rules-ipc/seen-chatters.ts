/**
 * S-17 "First time in your chat": how many viewers ShowSteward has seen in the streamer's chat, and
 * "Forget who has chatted" (engine/seen-chatters.ts keeps the list).
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { SeenChatters } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";

export function createSeenChattersHandlers(deps: {
  seen: Pick<SeenChatters, "count" | "forget">;
}): Pick<AppMethodHandlers, "rules.seenChatters" | "rules.forgetChatters"> {
  return {
    "rules.seenChatters": () => ({ count: deps.seen.count() }),
    "rules.forgetChatters": async () => {
      try {
        return { forgotten: await deps.seen.forget() };
      } catch {
        throw new IpcMethodError("internal", "The list is still on your disk, because another program is using it. ShowSteward keeps trying to delete it.");
      }
    },
  };
}
