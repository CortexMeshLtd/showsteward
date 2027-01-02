/** The raids my moderators suggest to me, from their mod view. */
import { expect } from "vitest";
import { raidLine } from "../../../../apps/desktop/src/renderer/modview-dash/dash-format.js";
import type { Person } from "../../run/people.js";
import { Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("{who} is live, playing {string} with {int} watching", (world: World, who: Person, category: string, viewers: number) => {
  const one = world.raids.channel(who.name);
  Object.assign(one, { game: category, gameId: world.stats.categoryId(category) });
  one.stream = { viewers, title: "Live now", startedAt: new Date(world.time.now() - 3_600_000).toISOString() };
});
Then("the raids suggested to me are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { raidSuggestions } = await (await world.client()).request("modView.get", {});
  expect(raidSuggestions.map((suggestion) => ({ channel: suggestion.channel.name, says: raidLine(suggestion), from: suggestion.by.name }))).toEqual(rows);
});
Then("no raid has started", async (world: World) => {
  await world.time.settle();
  const { raid, history } = await (await world.client()).request("raids.get", {});
  expect({ raid, history }).toEqual({ raid: null, history: [] });
});
