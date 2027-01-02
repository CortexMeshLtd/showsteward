/** The list of my rules, and trying one out. */
import { expect } from "vitest";
import type { RuleSample } from "../../../../packages/protocol/src/index.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { stepOf } from "../../run/rules-world.js";
import type { World } from "../../run/world.js";

Given("I have the rules {string}", async (world: World, names: string) => {
  for (const name of names.split(", ")) await world.rules.have(name, {});
});
When("I move {string} above {string}", async (world: World, name: string, above: string) => {
  const { id } = await world.rules.now(name);
  const all = (await world.rules.all()).filter((rule) => rule.kind === "custom");
  const toIndex = (await world.rules.all()).findIndex((rule) => rule.id === all.find((one) => one.name === above)?.id);
  if (toIndex < 0) throw new Error(`I have no rule "${above}"`);
  await world.does((client) => client.request("rules.move", { id, toIndex }));
});
at("core").Then("my rules are in the order {string}", async (world: World, names: string) => {
  const said = names.split(", ");
  expect((await world.rules.all()).map(({ name }) => name).filter((name) => said.includes(name))).toEqual(said);
});
/** As ShowSteward has them: two of the same name are two. */
Then("I have only the rule {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect((await world.rules.all()).filter(({ kind }) => kind === "custom").map((rule) => rule.name)).toEqual([name]);
});
Then("I have only the command {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect((await world.commands.all()).map((command) => `!${command.name}`)).toEqual([name]);
});
Then("I have only the timed message {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect((await world.timers.all()).map((timer) => timer.name)).toEqual([name]);
});

/** The boxes of "Test this rule". */
const SAMPLE: Record<string, (is: string) => RuleSample> = {
  Message: (message) => ({ message }),
  Viewer: (user) => ({ user }),
  Name: (user) => ({ user }),
  Raider: (user) => ({ user }),
};
const sampleOf = (rows: Record<string, string>[]): RuleSample =>
  Object.assign(
    {},
    ...rows.map(({ what = "", is = "" }) => {
      const box = SAMPLE[what];
      if (!box) throw new Error(`Say what the box "${what}" of a rule's test is. There are: ${Object.keys(SAMPLE).join(" · ")}`);
      return box(is);
    }),
  ) as RuleSample;
When("I test the rule {string}, with:", (world: World, name: string, { rows }: Under) => world.rules.tries(name, sampleOf(rows)));
/** "Test" in an open step, which does it for real. */
When("I test the step {string} of the rule {string}", (world: World, step: string, rule: string) => world.rules.triesStep(rule, step));
When("I test the step {string} of the rule {string}, with:", (world: World, step: string, rule: string, { rows }: Under) =>
  world.rules.triesStep(rule, step, sampleOf(rows)),
);
at("core").Then("the test says {string}", (world: World, words: string) => {
  if (!world.answered.some((one) => one.includes(words))) throw new Error(`The test says: ${world.answered.join(" · ") || "nothing"}`);
});
/** All of it, in order, but for what is said of its time. */
at("core").Then("the test says:", (world: World, { rows }: Under) => {
  const lines = world.rules.tested;
  const said = rows.map(({ line = "" }) => line);
  // As one, so that a line that isn't so can be read where it fails.
  expect(lines.map((line, i) => (line.includes(said[i] ?? "\n") ? said[i] : line)).join("\n")).toBe(said.join("\n"));
});
When("I forget who has chatted", (world: World) => world.does((client) => client.request("rules.forgetChatters", {})));

/** It posts to Discord, which isn't connected. */
Given("a step of the rule {string} can't work any more", async (world: World, name: string) => {
  await world.rules.change(name, { steps: [await stepOf(world, 'Post to Discord: "Hello"')], running: {} });
  expect(await world.rules.problemsOf(name, "Post to Discord")).not.toEqual([]);
});
