/** Rules of mine: made, changed, run and tested, and what a run says it did. What is in one: rule-parts.ts. */
import { expect } from "vitest";
import { inARule } from "../../run/rules-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

inARule("Rule name", (_world, name) => ({ running: { name } }));
inARule("runs when somebody redeems", (world, title) => world.rules.part("Trigger", `A channel point reward is redeemed: ${title}`));

Given("I have these rules:", async (world: World, { rows }: Under) => {
  // One without a name goes by what starts it.
  for (const { name, ...row } of rows) await world.rules.have(name ?? Object.values(row)[0]!, await world.rules.read([row]));
});
Given("I have the rule {string}, with:", async (world: World, name: string, { rows }: Under) => world.rules.have(name, await world.rules.read(rows)));
/** Of one the scenario says nothing more about: only I run it, and it says something in chat. */
const A_RULE = [{ what: "Step", is: "Send a chat message" }];
const any = async (world: World, name: string): Promise<void> => world.rules.have(name, await world.rules.read(A_RULE));
Given("I have the rule {string}", any);
Given("I have no rules", async (world: World) => {
  const client = await world.client();
  for (const { id, kind } of await world.rules.all()) if (kind === "custom") await client.request("rules.remove", { id });
});
When("I change/changed the rule {string} to have:", async (world: World, name: string, { rows }: Under) =>
  world.rules.change(name, await world.rules.read(rows)),
);
When("I turn/turned {switch} the rule {string}", (world: World, on: boolean, name: string) => world.rules.turn(name, on));
When("I delete/deleted the rule {string}", async (world: World, name: string) => {
  const { id } = await world.rules.now(name);
  await world.does((client) => client.request("rules.remove", { id }));
});
When("the rule {string} is changed in another window", (world: World, name: string) => world.rules.changedElsewhere(name));

Then("the rule {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  await world.rules.has(name, await world.rules.read(rows));
});
Given("the rule {string} is {switch}", async (world: World, name: string, enabled: boolean) => {
  const { id } = await world.rules.now(name);
  await (await world.client()).request("rules.setEnabled", { id, enabled });
});
Then("the rule {string} is {switch}", async (world: World, name: string, on: boolean) => {
  await world.time.settle();
  expect((await world.rules.now(name)).enabled).toBe(on);
});
/** A step of it can't do what it says until I have seen to it. */
Then("the rule {string} needs a look", async (world: World, name: string) => {
  await world.time.settle();
  const { id } = await world.rules.now(name);
  const { rules } = await (await world.client()).request("rules.list", {});
  if (rules.find(({ rule }) => rule.id === id)!.problems.length === 0) throw new Error(`Every step of the rule "${name}" can work`);
});
Then("the rule {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  await world.rules.isAsILeftIt(name);
});
Then("there is no rule {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect((await world.rules.all()).map((one) => one.name)).not.toContain(name);
});
Then("the rule {string} is as the other window left it", (world: World, name: string) => world.rules.isAsTheOtherLeftIt(name));

// ------------------------------------------------------------ running

const timesRun = async (world: World, name: string) => {
  await world.time.settle();
  return world.rules.timesRun((await world.rules.now(name)).id);
};
When("the rule {string} runs", (world: World, name: string) => world.rules.run(name));
/** By what I did last. How often in all is "runs 2 times". */
Then("the rule {string} runs", async (world: World, name: string) => {
  if ((await timesRun(world, name)).now === 0) throw new Error(`The rule "${name}" hasn't run`);
});
Then("the rule {string} doesn't run", async (world: World, name: string) => {
  const { now } = await timesRun(world, name);
  if (now > 0) throw new Error(`The rule "${name}" has run, ${now} times`);
});
Then("the rule {string} runs {int} time(s)", async (world: World, name: string, times: number) => {
  const { inAll } = await timesRun(world, name);
  if (inAll !== times) throw new Error(`The rule "${name}" has run ${inAll} times`);
});

When("I test/tested the rule {string}", (world: World, name: string) => world.rules.tries(name));
/** What somebody says, for one that starts with a message. */
When("I test/tested the rule {string}, with {string}", (world: World, name: string, message: string) =>
  // A command's words have a box of their own.
  world.rules.tries(name, { message, input: message }),
);
When("I stop the rule {string}", async (world: World, name: string) => {
  expect(world.rules.isRunning(name)).toBe(true);
  // What stops a rule in the middle is the panic button. Here with nothing on but its first step, the rest being another story.
  const client = await world.client();
  const { settings } = await client.request("panic.get", {});
  await client.request("panic.saveSettings", {
    settings: { ...settings, steps: settings.steps.map((step) => ({ ...step, on: step.kind === "stop-alerts" })) },
  });
  await world.does(() => client.request("panic.press", { from: "dashboard" }));
  await world.time.sees(() => expect(world.rules.isRunning(name)).toBe(false));
});

/** Its own last run, whatever has run since. */
Then("the rule {string} says {string}", async (world: World, name: string, words: string) => {
  const says = await world.rules.saidBy(name);
  if (!says.some((one) => one.includes(words))) throw new Error(`The rule "${name}" says: ${says.join("\n  ") || "nothing"}`);
});
Then("the rule's run says {string}", async (world: World, words: string) => expect(await world.rules.said()).toContain(words));
Then("the rule's run says:", async (world: World, { rows }: Under) => {
  expect((await world.rules.said()).map((words) => ({ words }))).toEqual(rows);
});
Core.Then("the step of the rule {string} says {string}", async (world: World, name: string, words: string) => {
  const { problems } = await (await world.client()).request("rules.get", { id: world.rules.id(name) });
  expect(problems.map(({ reason }) => reason)).toEqual([words]);
});

const Page = at("screen");
Page.Given("I have the rule {string} open", async (world: World, name: string) => {
  if (!(await world.rules.named(name))) await any(world, name);
  await world.windows.goTo("Automation", name);
});
Page.When("I open the rule {string}", (world: World, name: string) => world.windows.goTo("Automation", name));
