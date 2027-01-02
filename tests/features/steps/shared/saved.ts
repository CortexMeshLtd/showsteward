/** What is kept on this computer of what I did, whatever part it is of. */
import { expect } from "vitest";
import { Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Then("nothing is saved", async (world: World) => {
  // Longer than anything waits before it writes.
  await world.time.advance(2_000);
  expect(world.keptFiles.changed()).toEqual([]);
});
