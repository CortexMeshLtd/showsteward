/** The readAloud.* methods (app-contract.ts), over the Read aloud service. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { Logger } from "../ports/index.js";
import { OwnVoiceError } from "./own-voices.js";
import type { ReadAloud } from "./read-aloud.js";
import { TakeNotFoundError } from "./takes.js";

type ReadAloudMethod =
  | "readAloud.get"
  | "readAloud.saveSettings"
  | "readAloud.lookAgain"
  | "readAloud.cleanUp"
  | "readAloud.say"
  | "readAloud.skip"
  | "readAloud.pause"
  | "readAloud.keepUsualFor"
  | "readAloud.dismiss"
  | "readAloud.takeBegin"
  | "readAloud.takeAppend"
  | "readAloud.takeCheck"
  | "readAloud.takeDiscard"
  | "readAloud.voiceMake"
  | "readAloud.voiceSave"
  | "readAloud.voiceRename"
  | "readAloud.voiceDelete";

export function createReadAloudHandlers(readAloud: ReadAloud, logger: Logger): Pick<AppMethodHandlers, ReadAloudMethod> {
  /** The streamer's own mistakes come back as bad_request with the reason; anything else is logged. */
  async function guard<T>(doing: string, work: () => T | Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof OwnVoiceError || err instanceof TakeNotFoundError) throw new IpcMethodError("bad_request", err.message);
      if (err instanceof IpcMethodError) throw err;
      logger.error(`Read aloud could not ${doing}`, { error: err });
      throw new IpcMethodError("internal", `ShowSteward couldn't ${doing}. Try again.`);
    }
  }

  return {
    "readAloud.get": () => readAloud.state(),
    "readAloud.saveSettings": ({ settings }) => guard("save the Read aloud settings", () => readAloud.saveSettings(settings)),
    "readAloud.lookAgain": () => readAloud.lookAgain(),
    "readAloud.cleanUp": ({ text, cheer }) => ({ said: readAloud.cleanUp(text, cheer) }),
    "readAloud.say": (params) => readAloud.say(params),
    "readAloud.skip": () => ({ skipped: readAloud.skip() }),
    "readAloud.pause": ({ paused }) => ({ paused: readAloud.pause(paused) }),
    "readAloud.keepUsualFor": ({ voice }) => guard("change the steps that used that voice", () => readAloud.keepUsualFor(voice)),
    "readAloud.dismiss": (params) => readAloud.dismiss(params),
    "readAloud.takeBegin": ({ sampleRate }) => ({ take: readAloud.takeBegin(sampleRate) }),
    "readAloud.takeAppend": ({ take, pcm }) => guard("keep the recording", () => ({ seconds: readAloud.takeAppend(take, pcm) })),
    "readAloud.takeCheck": ({ take }) => guard("check the recording", () => readAloud.takeCheck(take)),
    "readAloud.takeDiscard": ({ take }) => {
      readAloud.takeDiscard(take);
      return null;
    },
    "readAloud.voiceMake": ({ take }) => guard("make the voice", () => readAloud.voiceMake(take)),
    "readAloud.voiceSave": ({ voice, name }) => guard("save the voice", () => readAloud.voiceSave(voice, name)),
    "readAloud.voiceRename": ({ voice, name }) => guard("rename the voice", () => readAloud.voiceRename(voice, name)),
    "readAloud.voiceDelete": ({ voice }) =>
      guard("delete the voice", async () => {
        await readAloud.voiceDelete(voice);
        return null;
      }),
  };
}
