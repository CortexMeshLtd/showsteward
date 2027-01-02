/**
 * Settings and buttons by the words on them, with no page. What each is for the Core is in steps/<part> (run/by-name.ts). On a
 * page the same sentences are in pages.ts; a Given is put so through the Core all the same.
 */
import { expect } from "vitest";
import { button, listCalled, press, rowsOfList, settingCalled } from "../../run/by-name.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { Person } from "../../run/people.js";
import { isAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("core");

/** Puts it so, and sees that it is. */
async function put(world: World, name: string, to: string): Promise<void> {
  await settingCalled(name).set(world, to);
  await world.time.settle();
  expect({ setting: name, is: await settingCalled(name).get(world) }).toEqual({ setting: name, is: to });
}
const onOff = (on: boolean): string => (on ? "on" : "off");
/** What I do, and not what is so already. */
async function change(world: World, name: string, to: string): Promise<void> {
  if ((await settingCalled(name).get(world)) === to) throw new Error(`"${name}" is ${to} already`);
  await world.does(async () => settingCalled(name).set(world, to));
}

Given("{string} is {switch}", (world: World, name: string, on: boolean) => put(world, name, onOff(on)));
Given("{string} is chosen", (world: World, name: string) => press(world, name));
Given("{string} is set to {string}", (world: World, name: string, to: string) => put(world, name, to));
Given("I turn/turned {switch} {string}", (world: World, on: boolean, name: string) => put(world, name, onOff(on)));
Given("I set {string} to {string}", (world: World, name: string, to: string) => put(world, name, to));
Given("my settings are:", async (world: World, { rows }: Under) => {
  for (const { setting = "", is = "" } of rows) await put(world, setting, is);
});

When("I turn/turned {switch} {string}", (world: World, on: boolean, name: string) => change(world, name, onOff(on)));
When("I set {string} to {string}", (world: World, name: string, to: string) => change(world, name, to));
When("I choose/chose {string} for {string}", (world: World, to: string, name: string) => change(world, name, to));
When("I change my settings to:", async (world: World, { rows }: Under) => {
  for (const { setting = "", is = "" } of rows) await change(world, setting, is);
});
When("I press/pressed {string}", (world: World, name: string) => press(world, name));
When("I press {string} {int} times", async (world: World, name: string, times: number) => {
  for (let i = 0; i < times; i++) await press(world, name);
});
When("I press/pressed {string} on {string}", (world: World, name: string, on: string) => press(world, name, on));
When("I press {string} on {who}'s line", (world: World, name: string, who: Person) => press(world, name, who.name));
When("I add {string} to {string}", (world: World, words: string, name: string) => world.does(() => listCalled(name).add(world, words)));
When("I choose/chose {string}", (world: World, name: string) => press(world, name));
When("I choose/chose {string} in the menu of {string}", (world: World, name: string, on: string) => press(world, name, on));
When("I answer/answered {string}", async (world: World, answer: string) => {
  // Of what I am asked now (run/telling.ts), or a button that has a question of its own.
  const question = (await isAsked(world)).find(({ answers }) => answer in answers);
  world.question = null;
  if (question?.overAll) return question.answers[answer]!();
  return question ? world.does(() => question.answers[answer]!()) : press(world, answer);
});
button("Undo", async (world) => {
  const { undo } = world;
  if (!undo) throw new Error("Nothing I did can be undone");
  world.undo = null;
  return undo(await world.client());
});
button("Cancel", async (world) => {
  const { underWay } = world;
  if (!underWay) throw new Error("Nothing goes on that can be cancelled");
  world.underWay = null;
  return underWay();
});
When("I hold down {string}", (world: World, name: string) => press(world, `${name}, held`));
When("I let go of {string}", (world: World, name: string) => press(world, `${name}, let go of`));

/** A list of my own words has this in it. */
Given("{string} has {string}", async (world: World, name: string, words: string) => {
  if (!(await listCalled(name).has(world)).includes(words)) await listCalled(name).add(world, words);
  await world.time.settle();
  expect(await listCalled(name).has(world)).toContain(words);
});
Then("{string} has {string}", async (world: World, name: string, words: string) => expect(await listCalled(name).has(world)).toContain(words));
When("I take {string} off {string}", (world: World, words: string, name: string) => world.does(() => listCalled(name).takeOff(world, words)));

const is = async (world: World, name: string, to: string): Promise<void> =>
  expect({ setting: name, is: await settingCalled(name).get(world) }).toEqual({ setting: name, is: to });
Then("{string} is {switch}", (world: World, name: string, on: boolean) => is(world, name, onOff(on)));
Then("{string} is set to {string}", is);
Then("my settings are:", async (world: World, { rows }: Under) => {
  const now = [];
  for (const { setting = "" } of rows) now.push({ setting, is: await settingCalled(setting).get(world) });
  expect(now).toEqual(rows);
});

Then("the list {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const all = await rowsOfList(name)(world);
  // Only what the table has a heading for, and a heading nothing of the list has is a mistake in one of the two.
  const headings = Object.keys(rows[0] ?? {});
  const strange = headings.filter((heading) => all.some((row) => !(heading in row)));
  if (strange.length > 0) throw new Error(`The list "${name}" says nothing of: ${strange.join(" · ")}`);
  expect(all.map((row) => Object.fromEntries(headings.map((heading) => [heading, row[heading]])))).toEqual(rows);
});
Then("the list {string} has {int} rows", async (world: World, name: string, count: number) => {
  await world.time.settle();
  expect(await rowsOfList(name)(world)).toHaveLength(count);
});
