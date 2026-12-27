/** Viewer points and games as windows see them: the `points.*` and `games.*` methods. Their topics are published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { YOU } from "../giveaways/index.js";
import type { Games } from "./games.js";
import type { Points } from "./points.js";

export type PointsMethod = Extract<keyof AppMethodHandlers, `points.${string}` | `games.${string}`>;

export function createPointsHandlers(points: Points, games: Games): Pick<AppMethodHandlers, PointsMethod> {
  return {
    "points.get": () => points.state(),
    "points.list": (params) => points.list(params),
    "points.viewer": ({ userId }) => points.viewer(userId),
    "points.change": (params) => points.change(params),
    "points.save": (params) => points.save(params),
    "points.saveCurrency": ({ currency }) => points.saveCurrency(currency),
    "points.addCurrency": ({ name }) => points.addCurrency(name),
    "points.removeCurrency": ({ currency }) => points.removeCurrency(currency),
    "points.reset": ({ currency }) => points.reset(currency),
    "points.undoReset": () => points.undoReset(),
    "games.get": () => games.state(),
    "games.save": ({ settings }) => games.save(settings),
    // The streamer's own, from S-51 or the dashboard's Run menu.
    "games.raffle": (params) => games.raffle(params, YOU),
  };
}
