/** What my own HTML for alerts looks like where somebody sees it (@real-overlay). */
import { expect } from "vitest";
import { cardIn } from "../../run/my-cards.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");

/** By the colours of the card of my HTML that is really drawn there, and not by there being a picture. */
Then("my card is {string} with {string} edges in:", async (world: World, colour: string, edges: string, { rows }: Under) => {
  for (const { where = "" } of rows)
    await world.time.sees(
      async () => expect(await cardIn(world, where, [colour, edges]), `the card in ${where}`).toBe(`${colour}, edges ${edges}`),
      100,
      5_000,
    );
});
