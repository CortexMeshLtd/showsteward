/** Philips Hue lights as windows see them: the `hue.*` methods. The `hue.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { HueRefusal, type Hue } from "./hue.js";

export type HueMethod = Extract<keyof AppMethodHandlers, `hue.${string}`>;

async function refusing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof HueRefusal) throw new IpcMethodError("bad_request", err.message);
    throw err;
  }
}

export function createHueHandlers(hue: Hue): Pick<AppMethodHandlers, HueMethod> {
  return {
    "hue.get": () => hue.state(),
    "hue.find": ({ address }) => hue.find(address),
    "hue.adult": () => hue.adult(),
    "hue.pair": ({ bridges }) => refusing(() => hue.pair(bridges)),
    "hue.cancelPair": () => hue.cancelPair(),
    "hue.disconnect": () => hue.disconnect(),
    "hue.refresh": () => hue.refresh(),
    "hue.noteSeen": () => hue.noteSeen(),
    "hue.try": ({ target }) => hue.tryTarget(target),
  };
}
