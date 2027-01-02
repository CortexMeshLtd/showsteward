/** "Try a message": which filter would catch it, without anything being sent. */
import { expect } from "vitest";
import { FILTERS } from "../../../../apps/desktop/src/renderer/chat-filters/chat-filters-format.js";
import { at } from "../../run/steps.js";
import { asSaid } from "../../run/not-written.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const TRY = "Try a message";
const tried = new WeakMap<World, string>();
Core.When(`I type {string} in "${TRY}"`, async (world: World, text: string) => {
  await world.core();
  tried.set(world, asSaid(text));
});
Core.Then("the answer is {string}, because of {string}", async (world: World, answer: string, part: string) => {
  const { filter, because, off } = await (await world.client()).request("chatFilters.try", { text: tried.get(world) ?? "" });
  const said = filter === null ? "No filter" : `${FILTERS[filter].name}${off ? ", which is switched off" : ""}`;
  expect({ answer: said, "because of": because ?? "" }).toEqual({ answer, "because of": part });
});
