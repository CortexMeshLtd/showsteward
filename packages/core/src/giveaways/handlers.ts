/** Giveaways as windows see them: the `giveaways.*` methods (decision 68). The `giveaways.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { YOU, type Giveaways } from "./types.js";

export type GiveawaysMethod = Extract<keyof AppMethodHandlers, `giveaways.${string}`>;

/** Every call here is the streamer's own, in a ShowSteward window ("You" in Activity and History). */
export function createGiveawaysHandlers(giveaways: Giveaways): Pick<AppMethodHandlers, GiveawaysMethod> {
  return {
    "giveaways.get": () => giveaways.state(),
    "giveaways.save": (params) => giveaways.save(params, YOU),
    "giveaways.remove": ({ id }) => giveaways.remove(id, YOU),
    "giveaways.duplicate": ({ id }) => giveaways.duplicate(id, YOU),
    "giveaways.saveSettings": ({ settings }) => giveaways.saveSettings(settings),
    "giveaways.run": ({ id }) => giveaways.run(id, YOU),
    "giveaways.try": ({ id }) => giveaways.tryIt(id),
    "giveaways.pick": (params) => giveaways.pick(params, YOU),
    "giveaways.close": () => giveaways.close(YOU),
    "giveaways.reopen": () => giveaways.reopen(YOU),
    "giveaways.remind": () => giveaways.remind(YOU),
    "giveaways.addTime": () => giveaways.addTime(YOU),
    "giveaways.cancel": () => giveaways.cancel(YOU),
    "giveaways.draw": (params) => giveaways.draw(params, YOU),
    "giveaways.accept": (params) => giveaways.accept(params, YOU),
    "giveaways.redraw": (params) => giveaways.redraw(params, YOU),
    "giveaways.end": () => giveaways.end(YOU),
    "giveaways.dismiss": () => giveaways.dismiss(),
    "giveaways.find": ({ find }) => giveaways.find(find),
    "giveaways.history": () => giveaways.history(),
    "giveaways.entrants": ({ run }) => giveaways.entrants(run),
    "giveaways.clearHistory": () => giveaways.clearHistory(),
    "giveaways.saveCsv": ({ path }) => giveaways.saveCsv(path),
    "giveaways.viewer": ({ userId }) => giveaways.viewer(userId),
  };
}
