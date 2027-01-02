/** What comes of rules running: steps that didn't work, scenes they went through, and many at once. */
import { expect } from "vitest";
import { Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** Why the step of that name didn't work in the rule's last run, or null when it did. */
async function failed(world: World, step: string, rule: string): Promise<string | null> {
  const failures = await world.rules.failuresOf(rule);
  const { actions } = await (await world.client()).request("rules.catalogue", {});
  const names = actions.filter(({ label }) => label === step || label.includes(step.toLowerCase())).map(({ name }) => name);
  if (names.length === 0) throw new Error(`There is no step "${step}". There are: ${actions.map(({ label }) => label).join(" · ")}`);
  return failures.find(({ action }) => names.includes(action))?.reason ?? null;
}
Then("the step {string} of the rule {string} failed", async (world: World, step: string, rule: string) => {
  if ((await failed(world, step, rule)) === null) throw new Error(`"${step}" worked in the last run of the rule "${rule}"`);
});
Then("the step {string} of the rule {string} failed, as {string}", async (world: World, step: string, rule: string, why: string) =>
  expect(await failed(world, step, rule)).toBe(why),
);

Then("OBS goes through the scenes {string}", async (world: World, names: string) => {
  // Each round is over in less than a second: a third one would show.
  await world.time.advance(2_000);
  expect(world.obs.aired.join(", ")).toBe(names);
});
When("I switch to another scene {int} times within {int} seconds", async (world: World, times: number, seconds: number) => {
  const { it } = world.obs;
  for (let i = 0; i < times; i++) {
    const other = it.scenes.find(({ uuid }) => uuid !== it.programSceneUuid)!;
    await world.obs.does((obs) => obs.switchScene(other.name));
    if (i < times - 1) await world.time.advance(Math.floor((seconds * 1_000) / times));
  }
});
Then("the step {string} of the rule {string} needs a look", async (world: World, step: string, rule: string) => {
  if ((await world.rules.problemsOf(rule, step)).length === 0) throw new Error(`"${step}" of the rule "${rule}" can work`);
});
