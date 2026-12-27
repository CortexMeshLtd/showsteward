/** The mod view as windows see it: the `modView.*` methods (decision record 64). The `modView.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { ModViewLinkApi } from "./types.js";

export type ModViewMethod = Extract<keyof AppMethodHandlers, `modView.${string}`>;

export function createModViewHandlers(link: ModViewLinkApi): Pick<AppMethodHandlers, ModViewMethod> {
  return {
    "modView.get": () => link.state(),
    "modView.setOn": ({ on }) => link.setOn(on),
    "modView.setMod": (params) => link.setMod(params),
    "modView.takeAway": ({ userId }) => link.takeAway(userId),
    "modView.readMods": () => link.readMods(),
    "modView.retry": () => link.retry(),
    "modView.undo": ({ undoId }) => link.undo(undoId),
    "modView.answerClash": (params) => link.answerClash(params),
    "modView.answerRaid": (params) => link.answerRaid(params),
    "modView.answerUnmute": (params) => link.answerUnmute(params),
    "modView.channels": () => link.channels(),
    "modView.removeNote": (params) => link.removeNote(params),
    "modView.restoreNote": (params) => link.restoreNote(params),
    "modView.windowSession": ({ channel, publicKey }) => link.windowSession(channel, publicKey),
    "modView.windowCall": (params) => link.windowCall(params),
    "modView.reportWindows": ({ open }) => {
      link.reportWindows(open);
      return null;
    },
  };
}
