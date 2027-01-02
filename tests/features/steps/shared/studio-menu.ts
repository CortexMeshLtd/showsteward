/** The Studio's own menu, down its side: its pages, each in a group that may be folded. */
import { expect } from "vitest";
import { FEATURES } from "../../../../packages/protocol/src/index.js";
import { SIDEBAR_GROUPS_KEY } from "../../../../apps/desktop/src/renderer/studio/sidebar-groups.js";
import { STUDIO_SIDEBAR } from "../../../../apps/desktop/src/renderer/studio/studio-routes.js";
import { DEFAULT_SIZES, minimumSize } from "../../../../apps/desktop/src/window/main-window.js";
import { PAGE_ROUTES } from "../../run/routes.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");
const menu = (world: World) => world.windows.front().studioPages();
const placeOf = async (world: World, name: string): Promise<number> => {
  const at = (await menu(world)).findIndex((one) => one.name === name);
  if (at < 0) throw new Error(`The Studio's menu has no "${name}"`);
  return at;
};

const isUnder = async (world: World, name: string, group: string): Promise<void> =>
  expect((await menu(world)).filter((one) => one.under === group).map((one) => one.name)).toContain(name);
Then("in the Studio's menu, {string} is under {string}", isUnder);
Then("{string} is under {string} in the Studio's menu", isUnder);
Then("in the Studio's menu, {string} is under {string} and after {string}", async (world: World, name: string, group: string, before: string) => {
  await isUnder(world, name, group);
  expect((await menu(world))[(await placeOf(world, name)) - 1]?.name).toBe(before);
});
Then("in the Studio's menu, {string} is between {string} and {string}", async (world: World, name: string, before: string, after: string) => {
  const all = (await menu(world)).map((one) => one.name);
  const at = await placeOf(world, name);
  expect(all.slice(Math.max(0, at - 1), at + 2).join(" · ")).toBe([before, name, after].join(" · "));
});

// ------------------------------------------------------------ its groups, open or folded

const REMEMBERED = SIDEBAR_GROUPS_KEY;
const GROUPS = STUDIO_SIDEBAR.map(({ group }) => group).filter((group) => group !== "Home");
const groupsIn = (words: string): string[] => {
  if (words === "all" || words === "none") return words === "all" ? GROUPS : [];
  const all = words.split(", ");
  const strange = all.filter((one) => !(GROUPS as string[]).includes(one));
  if (strange.length > 0) throw new Error(`The menu has no group ${strange.join(", ")}. It has: ${GROUPS.join(" · ")}`);
  return all;
};
Given("the groups open in the menu are {string}", async (world: World, words: string) => {
  const open = groupsIn(words);
  // As I left it the last time I had the Studio open.
  if (!world.windows.at("studio")) {
    world.windows.remembered.set(REMEMBERED, JSON.stringify(Object.fromEntries(GROUPS.map((group) => [group, open.includes(group)]))));
    return void (await world.windows.show("studio"));
  }
  const now = await world.windows.at("studio")!.menuGroups();
  for (const group of GROUPS) if (now.includes(group) !== open.includes(group)) await world.windows.at("studio")!.foldMenu(group);
});
Then("the groups open in the menu are {string}", async (world: World, words: string) =>
  expect(await world.windows.at("studio")!.menuGroups()).toEqual(words === "all" ? await world.windows.at("studio")!.menuGroups("all") : groupsIn(words)),
);
Given("I have never opened a group in the menu", (world: World) => {
  expect([world.windows.at("studio"), world.windows.remembered.has(REMEMBERED)]).toEqual([null, false]);
});
Given("every feature of ShowSteward is in my menu", async (world: World) => {
  const client = await world.client();
  await client.request("features.set", { show: [...FEATURES], hide: [] });
});
When("I fold/folded {string}", async (world: World, group: string) => {
  const studio = world.windows.front();
  if (!(await studio.menuGroups()).includes(group)) throw new Error(`"${group}" isn't open in the menu`);
  await studio.foldMenu(group);
});
Then("{string} is lit in the menu", async (world: World, name: string) => {
  await world.time.settle();
  expect(await world.windows.at("studio")!.litInMenu()).toEqual([name]);
});

Then("the menu says {string} beside {string}", async (world: World, count: string, name: string) =>
  expect(await world.windows.at("studio")!.needsInMenu(name)).toBe(count),
);
Then("the menu says nothing beside {string}", async (world: World, name: string) => expect(await world.windows.at("studio")!.needsInMenu(name)).toBe(""));

// ------------------------------------------------------------ how it looks

Then("each of them opens its page, and none is dimmed", async (world: World) => {
  const studio = world.windows.front();
  const pages = await menu(world);
  const wrong: string[] = [];
  for (const { name } of pages) {
    await studio.chooseInStudioMenu(name);
    const { hash } = new URL(studio.page.url());
    if (hash !== PAGE_ROUTES[name] || (await studio.litInMenu()).join() !== name) wrong.push(`${name} opens ${hash}`);
  }
  expect(wrong).toEqual([]);
});
Then("{string} stays in view as I scroll the menu", async (world: World, name: string) => {
  const studio = world.windows.front();
  await studio.size(DEFAULT_SIZES.studio.width, minimumSize("studio").height);
  const { isIn, scrolls } = await studio.staysInMenu(name);
  expect({ scrolls, isIn }).toEqual({ scrolls: true, isIn: true });
});
Then("the menu is as wide as it was at first", async (world: World) => {
  const studio = world.windows.front();
  expect(await studio.menuIsWide()).toBe(studio.menuWidth);
});
Then("the whole menu is in view without scrolling", async (world: World) =>
  expect((await world.windows.front().staysInMenu("Add features")).scrolls).toBe(false),
);
Then("each entry of the menu is {int} pixels tall", async (world: World, height: number) => {
  const all = await world.windows.front().menuEntryHeights();
  expect(all.length).toBeGreaterThan(20);
  expect([...new Set(all)]).toEqual([height]);
});
