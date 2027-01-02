/** Intermission V1, the app before this one, where more than setup's own stories have it: its pages in OBS, and what came across from it. */
import { expect } from "vitest";
import { bringingOf } from "../../run/bringing-across.js";
import { at, Given } from "../../run/steps.js";
import { v1Of } from "../../run/v1-world.js";
import type { World } from "../../run/world.js";

Given("V1's pages are in {int} scenes in OBS", async (world: World, count: number) => {
  await v1Of(world).isIn();
  expect(v1Of(world).places.size).toBe(count);
});
at("screen").Given("I brought everything across from Intermission V1", (world: World) => bringingOf(world).brings("v1"));
