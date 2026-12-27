/** Sounds as windows see them: the `sounds.*` methods. The `sounds.state` and `sounds.marks` topics are published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Sounds } from "./sounds.js";

export type SoundsMethod = Extract<keyof AppMethodHandlers, `sounds.${string}`>;

export function createSoundsHandlers(sounds: Sounds): Pick<AppMethodHandlers, SoundsMethod> {
  return {
    "sounds.get": () => sounds.state(),
    "sounds.save": (params) => sounds.save(params),
    "sounds.setOn": ({ id, on }) => sounds.setOn(id, on),
    "sounds.remove": ({ id }) => sounds.remove(id),
    "sounds.duplicate": ({ id }) => sounds.duplicate(id),
    "sounds.sendReward": ({ id }) => sounds.sendReward(id),
    "sounds.saveSettings": ({ settings }) => sounds.saveSettings(settings),
    "sounds.setPage": ({ on }) => sounds.setPage(on),
    "sounds.sendPage": () => sounds.sendPage(),
    "sounds.dismissMoved": () => sounds.dismissMoved(),
    "sounds.checkName": (params) => sounds.checkName(params),
    "sounds.fileFacts": ({ asset }) => sounds.fileFacts(asset),
    "sounds.starters": () => sounds.starters(),
    "sounds.addStarters": ({ names }) => sounds.addStarters(names),
    "sounds.test": ({ id }) => sounds.test(id),
  };
}
