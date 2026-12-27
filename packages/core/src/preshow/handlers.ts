/** The pre-show check as windows see it: the `preshow.*` methods. The `preshow.state` and `preshow.level` topics are published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Preshow } from "./preshow.js";

export type PreshowMethod = Extract<keyof AppMethodHandlers, `preshow.${string}`>;

export function createPreshowHandlers(preshow: Preshow): Pick<AppMethodHandlers, PreshowMethod> {
  return {
    "preshow.get": () => preshow.state(),
    "preshow.check": () => preshow.check(),
    "preshow.stop": () => preshow.stop(),
    "preshow.fix": ({ line }) => preshow.fix(line),
    "preshow.tick": ({ id, on }) => preshow.tick(id, on),
    "preshow.saveSettings": ({ settings }) => preshow.saveSettings(settings),
    "preshow.listen": ({ on, listener }) => preshow.listen(on, listener ?? "window"),
  };
}
