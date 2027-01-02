/** A viewer's card in the Chat panel: what I can do stands straight under their name. */
import { expect } from "vitest";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");

Then("under the name I can press:", async (world: World, { rows }: Under) => {
  const { page } = world.windows.front();
  const card = page.locator(".drawer").filter({ visible: true });
  const under = card.locator(".chat-user-head + *");
  const there = under.getByRole("button").filter({ visible: true });
  expect((await there.allInnerTexts()).map((words) => words.trim())).toEqual(rows.map(({ button }) => button));
  for (const one of await there.all()) expect(await one.isEnabled()).toBe(true);
});
