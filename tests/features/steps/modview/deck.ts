/** The buttons of my deck that my moderators may press, on the Deck layout page and on a moderator's own. */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import type { Person } from "../../run/people.js";
import { at, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { commandDoes } from "../shared/reaching-out.js";
import { deckButtonKey } from "./deck-keys.js";

const Screen = at("screen");

// ------------------------------------------------------------ on the Deck layout page

const TICK = "Mods can press this";
const onIt = async (world: World, name: string): Promise<Locator> => {
  const words = await world.decks.phone.wordsOn(name);
  const { page } = world.windows.front();
  const all = page.locator(".dke-preview .key-btn:not(.empty)");
  await all.first().waitFor();
  return all.filter({ has: page.locator(".key-label").getByText(words, { exact: true }) }).first();
};
const picks = async (world: World, name: string): Promise<void> => {
  const button = await onIt(world, name);
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await world.moment();
};
Screen.When(`I turn {switch} "${TICK}" for {string}`, async (world: World, on: boolean, name: string) => {
  await picks(world, name);
  await world.windows.front().page.locator(".dke-inspector").getByRole("checkbox", { name: TICK }).setChecked(on);
  await world.moment();
});
Screen.Then("{string} is marked in the preview", async (world: World, name: string) => {
  expect(await (await onIt(world, name)).locator(".dke-mod-mark").count(), `marks on "${name}"`).toBe(1);
});
Screen.Then(`I can't turn on "${TICK}" for these:`, async (world: World, { rows }: Under) => {
  const now: Record<string, string>[] = [];
  for (const { button = "" } of rows) {
    await picks(world, button);
    const row = world.windows.front().page.locator(".dke-inspector .dke-mods");
    const box = row.getByRole("checkbox");
    const can = (await box.isEnabled()) || (await box.isChecked());
    now.push({ button, why: can ? "I can" : (await row.innerText()).replace(TICK, "").trim() });
  }
  expect(now).toEqual(rows);
});

// ------------------------------------------------------------ behind her page

When("I add the step {string} to the command {string}", (world: World, step: string, name: string) => commandDoes(world, name, step));
/** What her page would send for a button that has been changed since she was last told. */
const before = new WeakMap<World, Map<string, string>>();
When("my phone's deck gets {string} in the place of {string}", async (world: World, button: string, other: string) => {
  before.set(world, new Map([[other, await deckButtonKey(world, other)]]));
  await world.decks.phone.takesThePlaceOf(button, other);
});
When("{who} presses {string} in my mod view before her page shows it", async (world: World, who: Person, name: string) => {
  // One that is as it was, and may not be pressed any more, goes by the same key.
  const key = before.get(world)?.get(name) ?? (await deckButtonKey(world, name));
  await world.time.during((await world.mods.isIn(who)).sends({ type: "deck.press", key }));
  await world.time.settle();
});
