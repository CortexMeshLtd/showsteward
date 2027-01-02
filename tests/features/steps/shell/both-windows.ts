/** What the dashboard has while the Studio is open beside it, or closed. */
import { expect } from "vitest";
import { panelCell } from "../../run/dashboard-page.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("journey");
Then("the Chat panel has {int} test lines", async (world: World, count: number) => {
  await world.moment();
  const lines = panelCell(await world.windows.show("dashboard"), "Chat").locator("[data-key].test");
  expect(await lines.count()).toBe(count);
});
