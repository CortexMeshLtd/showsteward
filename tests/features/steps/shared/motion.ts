/** Windows' own "Show animations", as my computer has it. */
import { beforeWhen, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** The windows here are always told to show less of it, so that nothing on them waits for a menu to slide. A tile I point at, an animation file I look at first and a wheel I try only play without that. */
const still = new WeakSet<World>();
Given("my computer is set to show less motion", (world: World) => {
  still.add(world);
  world.realOverlay.lessMotion = true;
});
beforeWhen(/^I point at "|^I press "(Preview before adding|Try a spin)"/, async (world) => {
  if (!still.has(world) && world.windows.isOpen()) await world.windows.front().page.emulateMedia({ reducedMotion: "no-preference" });
});
