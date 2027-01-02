/** My giveaways as a moderator makes and changes them on her page. Running one is only pressing what is there. */
import { expect } from "vitest";
import type { Page } from "../../run/mod-browser.js";
import type { Person } from "../../run/people.js";
import { Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { PACE_MS } from "../../run/mods-world.js";
import { closedPage } from "./saved.js";

/** The boxes of the editor there, by what mine has for the same. */
const BOXES: Record<string, string> = { Name: "Name (only you and the streamer see it)", Prize: "Prize, as chat sees it" };
async function giveaways(world: World, who: Person): Promise<Page> {
  // With ShowSteward closed she has her copy to go by.
  const page = world.wasClosed ? await closedPage(world, who) : await world.mods.isIn(who);
  page.app.go("giveaways");
  await world.time.advance(PACE_MS);
  return page;
}
async function fills(world: World, page: Page, rows: Under["rows"]): Promise<void> {
  await world.time.settle();
  for (const { what = "", is = "" } of rows) {
    const box = BOXES[what];
    if (!box) throw new Error(`Say which box "${what}" is, in steps/modview/giveaways.ts. There are: ${Object.keys(BOXES).join(" · ")}`);
    await page.types(box, is);
  }
  page.press(world.wasClosed ? "Save for later" : "Save");
  await world.time.settle();
}
When("{who} changes the giveaway {string} in my mod view to have:", async (world: World, who: Person, name: string, { rows }: Under) => {
  const page = await giveaways(world, who);
  const card = page.document
    .getElementById("app")!
    .querySelectorAll(".card")
    .find((one) => one.querySelectorAll("b")[0]?.textContent === name);
  if (!card) throw new Error(`Her page has no giveaway "${name}": ${page.words}`);
  page.press("Change", card);
  await fills(world, page, rows);
});
When("{who} makes the giveaway {string} in my mod view", async (world: World, who: Person, name: string) => {
  const page = await giveaways(world, who);
  page.press("New giveaway");
  await fills(world, page, [
    { what: "Name", is: name },
    { what: "Prize", is: name },
  ]);
});
When("{who} types {string} for the prize in my mod view", async (world: World, who: Person, prize: string) => {
  await world.mods.page(who).types("Prize", prize);
  await world.time.settle();
});
Then("{who} can't press {string}", async (world: World, who: Person, name: string) => {
  await world.time.advance(PACE_MS);
  expect(
    world.mods
      .pages(who)
      .filter((page) => page.canPress(name))
      .map((page) => page.words),
  ).toEqual([]);
});
