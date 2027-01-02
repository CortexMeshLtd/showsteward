/** What an older ShowSteward left behind, by the words its pages had for it. */
import { Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const CHOSEN: Record<string, (is: string) => [area: string, schemaVersion: number, had: Record<string, unknown>]> = {
  "Lowering the music, in Taking turns": (is) => ["scheduler", 3, { duckMusicForAlerts: is === "on" }],
  "When the queue runs out": (is) => ["music", 1, { afterQueue: is }],
};
Given("in an older ShowSteward I chose:", (world: World, { rows }: Under) => {
  for (const { what = "", is = "" } of rows) {
    const chosen = CHOSEN[what];
    if (!chosen) throw new Error(`Say where an older ShowSteward kept "${what}", in steps/music/older.ts`);
    world.older(...chosen(is));
  }
});
