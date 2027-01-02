/** The page a rule is made on. */
import { expect } from "vitest";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");

Given("I have a new rule open", (world: World) => world.windows.show("studio", "#automation/rule/new"));
export async function addStep(world: World, name: string): Promise<void> {
  const page = world.windows.front();
  // A wait has a button of its own.
  if (name === "Wait") return page.press("Add a wait");
  // The list may be open already, to look at what is in it.
  if (!(await page.menuOffers(name))) await page.press("Add a step");
  await page.press(name);
}
When("I add the step {string}", addStep);
When("I add the trigger {string}", async (world: World, name: string) => {
  const page = world.windows.front();
  await page.press("Add a trigger");
  await page.press(name);
});
When("I add the check {string}", async (world: World, name: string) => {
  const page = world.windows.front();
  await page.press("Add a check");
  await page.press(name);
});
Then("the rule has the steps:", async (world: World, { rows }: Under) => {
  const steps = await world.windows.front().steps();
  expect(steps.map((step) => step.slice(0, 2))).toEqual(rows.map((row) => Object.values(row)));
});
