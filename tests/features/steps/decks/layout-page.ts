/** The Deck layout page: actions put on places, and how it is laid out in windows of every size. */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import { deckButtonFor, deckDefaults, REMOTE_ACTIONS, type DeckButton, type DeckForm, type DeckLayout } from "../../../../packages/protocol/src/index.js";
import { place } from "../../run/by-name.js";
import type { Box } from "../../run/screen.js";
import { at, Given, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { layoutOf, namesOf, namesOn } from "./layout.js";

const Page = at("screen");

const page = (world: World) => world.windows.front().page;
const PREVIEW = ".dke-preview";
const SETTINGS = ".dke-inspector";
const ACTIONS = ".dke-action-list";
const grid = (world: World): Locator => page(world).locator(`${PREVIEW} [role=grid]`);
const boxOf = (world: World, what: string): Promise<Box> => world.windows.front().box(page(world).locator(what));

const tab = (world: World, name: string): Locator => page(world).locator(PREVIEW).getByRole("tab", { name, exact: true });

// ------------------------------------------------------------ changing it

/** What is about a page of the deck is under its tab. */
place("Mod", async (world, name) => {
  await tab(world, "Mod").click();
  await world.windows.front().press(name);
});

Page.When("I press a button in the preview", async (world: World) => {
  await grid(world).locator(".key-btn:not(.empty)").first().click();
  await world.moment();
});
/** With no time between this and what comes next: it isn't saved yet then. */
Page.When("I change the Label of {string} to {string} on the {string} layout", async (world: World, name: string, label: string, form: string) => {
  const it = page(world);
  await it.getByRole("radio", { name: form === "phone" ? "Phone" : "Tablet", exact: true }).click();
  const { pages } = await layoutOf(world, form);
  const there = pages.flatMap(({ name: on, buttons }) => buttons.flatMap((button, i) => (button && namesOf(button).includes(name) ? [{ on, i }] : [])))[0];
  if (!there) throw new Error(`The ${form}'s deck has no "${name}"`);
  await tab(world, there.on).click();
  await grid(world).locator(".key-btn").nth(there.i).click();
  await it.getByRole("textbox", { name: "Label", exact: true }).fill(label);
});

// ------------------------------------------------------------ what is on it

/** What I have changed there and isn't saved shows on the page alone. */
const shownOn = async (world: World, form: string): Promise<string[]> => {
  const shown = page(world).locator(`${PREVIEW} [data-form=${form}] .key-btn .key-label`);
  if ((await page(world).locator("[data-saving]:not([data-saving=saved])").count()) === 0) return [];
  const words = (await shown.allInnerTexts()).map((one) => one.replace(/\s+/g, " ").trim());
  // Its action's whole name too, as for one that is saved.
  return [...words, ...REMOTE_ACTIONS.filter(({ id }) => words.includes(deckButtonFor(id, {}).label)).map(({ label }) => label)];
};
const namesNow = async (world: World, form: string): Promise<string[]> => [...namesOn(await layoutOf(world, form)), ...(await shownOn(world, form))];
Page.Then("the {string} layout has {string}", async (world: World, form: string, name: string) => expect(await namesNow(world, form)).toContain(name));
Page.Then("the {string} layout has no {string}", async (world: World, form: string, name: string) => expect(await namesNow(world, form)).not.toContain(name));
Then("the {string} layout has {string}, with its buttons", async (world: World, form: string, name: string) => {
  const pageOf = ({ pages }: DeckLayout) => pages.find((one) => one.name === name);
  expect(pageOf(await layoutOf(world, form))).toEqual(pageOf(deckDefaults()[form as DeckForm]));
  expect(pageOf(deckDefaults()[form as DeckForm])?.buttons.length).toBeGreaterThan(0);
});

// ------------------------------------------------------------ where everything is

const isBeside = (left: Box, right: Box): boolean => left.x + left.width <= right.x + 1 && left.y < right.y + right.height && right.y < left.y + left.height;
Page.Then("its settings are beside the preview", async (world: World) => {
  const [preview, settings] = [await boxOf(world, PREVIEW), await boxOf(world, SETTINGS)];
  if (!isBeside(preview, settings)) throw new Error(`The preview is at ${JSON.stringify(preview)}, and the settings at ${JSON.stringify(settings)}`);
});
Page.Then("the preview is {int} buttons across", async (world: World, across: number) => {
  const tops = await grid(world)
    .locator(".key-btn")
    .evaluateAll((all) => all.map((el) => Math.round((el as unknown as { getBoundingClientRect(): { top: number } }).getBoundingClientRect().top)));
  expect(tops.filter((top) => top === tops[0])).toHaveLength(across);
});
Page.Then("its settings are straight under {string}", async (world: World, name: string) => {
  const [choices, settings] = [await boxOf(world, `.dke-columns:has-text("${name}")`), await boxOf(world, SETTINGS)];
  const gap = settings.y - (choices.y + choices.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  // No more than the usual room between two parts of a page.
  expect(gap).toBeLessThan(60);
  expect(settings.x).toBeLessThan(choices.x + choices.width);
  expect(settings.x + settings.width).toBeGreaterThan(choices.x);
});
Page.Then("its settings are in view", async (world: World) => {
  const { x, y, width, height } = await boxOf(world, SETTINGS);
  const window = page(world).viewportSize()!;
  expect({ from: Math.min(x, y) >= 0, to: x + width <= window.width && y + height <= window.height }).toEqual({ from: true, to: true });
});
Page.Then("the list of actions is on the left, and scrolls by itself", async (world: World) => {
  expect(isBeside(await boxOf(world, ACTIONS), await boxOf(world, PREVIEW))).toBe(true);
  const list = page(world).locator(ACTIONS);
  await list.hover();
  const before = await boxOf(world, PREVIEW);
  await page(world).mouse.wheel(0, 200);
  await world.moment();
  expect(await list.evaluate((el) => (el as unknown as { scrollTop: number }).scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(world, PREVIEW)).y).toBe(before.y);
});
Page.Then("nothing scrolls sideways", async (world: World) => expect(await world.windows.front().sticksOut()).toEqual([]));
Page.Then("the page tabs have arrows", async (world: World) =>
  expect(
    await page(world)
      .locator(PREVIEW)
      .getByRole("button", { name: /^(Earlier|Later) pages$/ })
      .count(),
  ).toBeGreaterThan(0),
);
Page.Then("the actions, the preview and the settings are three columns, the last at the right edge", async (world: World) => {
  const [actions, preview, settings] = [await boxOf(world, ACTIONS), await boxOf(world, PREVIEW), await boxOf(world, SETTINGS)];
  expect([isBeside(actions, preview), isBeside(preview, settings)]).toEqual([true, true]);
  // The page's own heading goes from one edge of the page to the other.
  const head = await boxOf(world, ".page-head");
  expect(Math.abs(settings.x + settings.width - (head.x + head.width))).toBeLessThanOrEqual(2);
});

// ------------------------------------------------------------ what the phone's deck is like before the story

const change = async (world: World, to: (layout: DeckLayout) => DeckLayout): Promise<void> => {
  const client = await world.client();
  const { phone } = await client.request("deck.get", {});
  await world.puts(() => client.request("deck.set", { form: "phone", layout: to(phone) }));
};
const FREE = 4;
/** The phone's Main page as it was before the story's button was added. */
const before = new WeakMap<World, (DeckButton | null)[]>();
Given("my phone's deck has a free place between two buttons", (world: World) =>
  change(world, (layout) => {
    const [main, ...others] = layout.pages;
    const buttons = main!.buttons.map((button, i) => (i === FREE ? null : button));
    before.set(world, buttons);
    return { ...layout, pages: [{ ...main!, buttons }, ...others] };
  }),
);
Then("{string} is in the free place, with every other button where it was", async (world: World, name: string) => {
  const [main] = (await layoutOf(world, "phone")).pages;
  const was = before.get(world)!;
  expect(main!.buttons.map((button) => button?.label ?? null)).toEqual(was.map((button, i) => (i === FREE ? name : (button?.label ?? null))));
});
/** As many as a page can have. */
const FULL = 48;
Given("my phone's deck has no free place", (world: World) =>
  change(world, (layout) => ({
    ...layout,
    pages: layout.pages.map((one) =>
      one.kind === "buttons" ? { ...one, buttons: Array.from({ length: FULL }, (_, i) => one.buttons[i] ?? deckButtonFor("alerts.skip")) } : one,
    ),
  })),
);
Given("my phone's deck has more pages than fit side by side", (world: World) =>
  change(world, (layout) => ({
    ...layout,
    pages: Array.from({ length: 8 }, (_, i) => layout.pages[i] ?? { ...layout.pages[0]!, id: `more${i}`, name: `Another page ${i}` }),
  })),
);
