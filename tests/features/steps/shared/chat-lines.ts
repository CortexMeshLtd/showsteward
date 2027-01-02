/** The lines of the Chat panel, and the menu of one: for a story about something else that is done from there. */
import type { Locator } from "@playwright/test";
import type { Person } from "../../run/people.js";
import type { Screen } from "../../run/screen.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When } = at("screen");

const here = (world: World): Screen => world.windows.front();
export const linesOf = (screen: Screen): Locator => screen.page.locator(".chat-scroller .chat-line").filter({ visible: true });

/** The newest they said. */
export async function lineOf(world: World, who: Person): Promise<Locator> {
  const theirs = linesOf(here(world)).filter({ has: here(world).page.locator(".chat-who", { hasText: new RegExp(`^${who.name}$`) }) });
  if ((await theirs.count()) === 0) throw new Error(`The Chat panel has nothing from ${who.name}`);
  return theirs.last();
}
/** Where it came up. */
export const placeOfMenu = new WeakMap<World, unknown>();
export async function openMenu(world: World, who: Person): Promise<void> {
  // One that is open lies over the lines beneath it: it is closed first, as anybody would.
  if ((await here(world).page.getByRole("menu").filter({ visible: true }).count()) > 0) await here(world).key("Escape");
  await (await lineOf(world, who)).locator(".chat-text").click();
  await world.moment();
  placeOfMenu.set(world, await here(world).page.getByRole("menu").filter({ visible: true }).boundingBox());
}
When("I open the menu of {who}'s message", openMenu);
