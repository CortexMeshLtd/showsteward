/** The music in the built app: the window that plays it to me, which nobody sees. */
import { expect } from "vitest";
import type { AppWorld } from "../../run/app/app-world.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** The sound itself is the @core scenarios' business (run/music-world.ts). This is whether there is one player, and what it has. */
at("journey").Then("I can hear {string} once, not twice", async (world: World, title: string) => {
  const app = world as AppWorld;
  await world.moment();
  expect(await app.appWindows.players(), "players").toBe(1);
  expect(await world.music.state()).toMatchObject({ status: "playing", track: { title } });
});
