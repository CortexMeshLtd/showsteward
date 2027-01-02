/** The page a rule is made on, read more closely: its steps in their order, its test, and the menus that add to it. */
import { expect } from "vitest";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");
const here = (world: World) => world.windows.front();

Then("the steps are:", async (world: World, { rows }: Under) => {
  expect(await here(world).stepsInOrder()).toEqual(rows.map(({ number = "", step = "" }) => ({ number, step })));
});
Then("the test says:", async (world: World, { rows }: Under) => {
  const said = rows.map(({ line = "" }) => line);
  const lines = await here(world).testSays();
  expect(lines.map((line, i) => (line.includes(said[i] ?? "\n") ? said[i] : line))).toEqual(said);
});
Then("the rule can use {string}", async (world: World, words: string) => expect((await here(world).gives()).join(", ")).toBe(words));

Then("every step in the list is under {string}", async (world: World, heading: string) => {
  const all = await here(world).underHeadings();
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((one) => one.heading !== heading)).toEqual([]);
});
Then("{string} is first in the list", async (world: World, name: string) => expect((await here(world).underHeadings())[0]?.name).toBe(name));
Then("each of its groups has one {string}", async (world: World, button: string) => {
  const page = here(world);
  for (const group of ["Together 1", "Together 2"]) expect(await page.canPress(button, await page.thingWith(group, button)), group).toBe(true);
});
Then("the page says {string} only in the box of {string}", async (world: World, words: string, step: string) => {
  const page = here(world);
  expect(await page.has(words, "Chat message")).toBeUndefined();
  expect(await page.isUnfolded(step)).toBe(true);
  expect(await page.timesSaid(words)).toBe(0);
});
When("I add the check {string} to the group", async (world: World, name: string) => {
  const page = here(world);
  await page.press("Add a check", "The group passes when");
  await page.press(name);
});

// ------------------------------------------------------------ the list of my rules

Then("my rules are in the order {string}", async (world: World, names: string) => {
  const rows = (await here(world).lists(await here(world).listCalled("Your rules"))).flat();
  const said = names.split(", ");
  // The longest of the names in it: "Water 2" is no "Water".
  expect(rows.map((row) => said.filter((name) => row.includes(name)).sort((a, b) => b.length - a.length)[0] ?? row.join(" · "))).toEqual(said);
});
Then("{string} says which step needs a look", async (world: World, name: string) => {
  expect(await here(world).words(await here(world).thing(name))).toMatch(/\bStep \d+ (needs a look|is missing)\b/);
});
Then("my quotes are in the order {string}", async (world: World, numbers: string) => {
  const rows = (await here(world).lists()).find((list) => list.some((row) => row.some((words) => /^“?["“]/.test(words)))) ?? [];
  expect(rows.map((row) => row.find((words) => /^\d+$/.test(words)) ?? row.join(" · "))).toEqual(numbers.split(", "));
});
Then("the test says {string}", async (world: World, words: string) => {
  const said = await here(world).testSays();
  if (!said.some((line) => line.includes(words))) throw new Error(`The test says: ${said.join(" · ")}`);
});

// ------------------------------------------------------------ lists, and what is read with the keyboard

Then("every row of the list is one line high", async (world: World) => {
  const rows = await here(world).linesOfRows();
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.flatMap(({ row, lines }) => (lines > 1 ? [`${lines} lines: ${row}`] : [])).join("\n")).toBe("");
});
Then("words in the list that don't fit end with {string}", async (world: World, mark: string) => {
  const cut = await here(world).cutInList();
  if (cut.length === 0) throw new Error("Every word in the list fits: there is nothing to see here");
  expect(cut.flatMap(({ words, ends }) => (ends === mark ? [] : [`${ends}: ${words.slice(0, 40)}`])).join("\n")).toBe("");
});

/** A webhook's address lets anybody post who has it. */
Then("the page shows only the end of the webhook's address", async (world: World) => {
  const { address } = world.discord.mine!;
  const secret = address.split("/").at(-1)!;
  const words = await here(world).words();
  expect(words).toContain(`…${secret.slice(-4)}`);
  expect({ shows: secret.slice(-8), is: words.includes(secret.slice(-8)) }).toEqual({ shows: secret.slice(-8), is: false });
});
