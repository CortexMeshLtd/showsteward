/** A rehearsal as it is drawn: its question, its bar, and the pretend audience in my chat. */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import { panelCell } from "../../run/dashboard-page.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { linesOf } from "../shared/chat-lines.js";
import { changeShow, haveShow, next, partOf, pickShow, runs, withPart } from "../shared/my-show.js";
import { says } from "../shared/pre-show.js";
import { startRehearsal, theirLines } from "../shared/rehearsal.js";

const { When, Then } = at("screen");
const MINUTE = 60_000;
const here = (world: World): Screen => world.windows.front();

When("I press the name {string} in the Chat panel", async (world: World, name: string) => {
  await linesOf(here(world)).locator(".chat-who").filter({ hasText: name }).last().click();
  await world.moment();
});

// ------------------------------------------------------------ where it begins, and its question

When("I press {string} beside {string}", async (world: World, name: string, other: string) => {
  const page = here(world);
  expect(await page.isBeside(name, other)).toBe(true);
  await page.press(name);
});
Then("{string} says for each:", async (world: World, name: string, { rows }: Under) => {
  const page = here(world);
  const question = page.page.locator("dialog:modal").last();
  const said: Record<string, string>[] = [];
  for (const { choice = "" } of rows) {
    await page.set(name, choice);
    // What stands under the choices.
    said.push({ choice, says: (await question.locator("#reh-busy-words").innerText()).trim() });
  }
  expect(said).toEqual(rows);
});

const testMenu = (on: Screen): Locator => on.page.locator(".test-menu").filter({ visible: true });
When("I open the Test menu", async (world: World) => {
  const page = here(world);
  // It is still open from before.
  if ((await testMenu(page).count()) > 0) await page.key("Escape");
  await page.press("Test", "Activity");
  expect(await testMenu(page).count()).toBe(1);
});
Then("the Test menu has no {string}", async (world: World, name: string) => {
  const menu = testMenu(here(world));
  expect(await menu.getByRole("button").count()).toBeGreaterThan(5);
  await here(world).hasNo(name, menu);
});

// ------------------------------------------------------------ its bar

const bar = (on: Screen): Locator => on.page.locator("#rehearsal-stripe");
interface Button {
  words: string;
  name: string;
  top: number;
  bottom: number;
}
const buttonsOf = (where: Locator): Promise<Button[]> =>
  where
    .locator("button, [role=radio], [role=tab]")
    .filter({ visible: true })
    .evaluateAll((them) =>
      (them as unknown as { innerText: string; getAttribute(name: string): string | null; getBoundingClientRect(): { top: number; bottom: number } }[]).map(
        (el) => {
          const { top, bottom } = el.getBoundingClientRect();
          return { words: el.innerText.trim(), name: el.getAttribute("aria-label") ?? el.innerText.trim(), top, bottom };
        },
      ),
    );
Then("the Rehearsal bar is striped", async (world: World) => {
  const drawn = await bar(here(world)).evaluate(
    (el) => (globalThis as unknown as { getComputedStyle: (el: unknown) => { backgroundImage: string } }).getComputedStyle(el).backgroundImage,
  );
  expect(drawn).toContain("repeating-linear-gradient");
});
Then("the Rehearsal bar says {string}", async (world: World, words: string) => {
  const said = await bar(here(world)).getByRole("status").innerText();
  expect(said.replace(/\s+/g, " ").trim()).toBe(words);
});
Then("no window has the Rehearsal bar", async (world: World) => {
  await world.moment();
  for (const { page } of world.windows.all()) expect(await page.locator("#rehearsal-stripe").count()).toBe(0);
});
const title = (on: Screen): Locator => on.page.locator("header.titlebar .title");
Then("the title of the window ends in {string}", async (world: World, words: string) =>
  expect((await title(here(world)).innerText()).endsWith(words)).toBe(true),
);
Then("the window has no title", async (world: World) => {
  expect(await here(world).page.locator("header.titlebar").count()).toBe(1);
  expect(await title(here(world)).count()).toBe(0);
});
const controls = (on: Screen): Locator => bar(on).locator("#rehearsal-controls");
Then("the Rehearsal bar has, in one row:", async (world: World, { rows }: Under) => {
  const all = await buttonsOf(controls(here(world)));
  expect(all.map(({ words }) => words).join(", ")).toBe(rows[0]!.buttons);
  // Each begins above where any of the others ends.
  expect(Math.max(...all.map(({ top }) => top))).toBeLessThan(Math.min(...all.map(({ bottom }) => bottom)));
});
const icons = (on: Screen): Locator => controls(on).locator("[role=group] button").filter({ visible: true });
Then("the buttons of the Rehearsal bar are icons", async (world: World) => {
  const all = await buttonsOf(controls(here(world)).locator("[role=group]"));
  const makes = all.filter(({ name }) => !["Quiet", "Normal", "Busy", "Stop"].includes(name));
  expect(makes.length).toBeGreaterThan(5);
  expect(makes.filter(({ words, name }) => words !== "" || name === "")).toEqual([]);
});
Then("each icon says its name when I point at it", async (world: World) => {
  const page = here(world);
  for (const icon of await icons(page).all()) {
    await icon.hover();
    await world.time.advance(1_000);
    const tips = await page.page.getByRole("tooltip").filter({ visible: true }).allInnerTexts();
    expect(tips.map((tip) => tip.trim())).toEqual([await icon.getAttribute("aria-label")]);
  }
});
Then("the Rehearsal bar in the Studio has only {string}", async (world: World, name: string) =>
  expect((await buttonsOf(bar(world.windows.at("studio")!))).map(({ words }) => words)).toEqual([name]),
);
Then("ShowSteward is asked for 1 pretend follow", (world: World) =>
  expect(world.windows.asks.filter(({ method }) => method === "rehearsal.make").map(({ params }) => params)).toEqual([{ what: "follow" }]),
);

Then("its line in Activity says {string}", async (world: World, words: string) => {
  const page = here(world);
  const newest = panelCell(page, "Activity").locator(".activity-list > li").first();
  await page.says("followed", newest);
  await page.says(words, newest);
});

// ------------------------------------------------------------ its audience in my chat

const spoke = new WeakMap<World, string[]>();
When("I send {string} from the Chat panel", async (world: World, words: string) => {
  const box = panelCell(here(world), "Chat").getByRole("combobox", { name: "Message", exact: true });
  await box.fill(words);
  await box.press("Enter");
  await world.moment();
});
When("{string} and {string} chat", async (world: World, one: string, other: string) => {
  const client = await world.client();
  for (let times = 0; times < 10; times++) {
    const names = new Set((await theirLines(world)).map(({ user }) => user?.displayName));
    if (names.has(one) && names.has(other)) break;
    await client.request("rehearsal.make", { what: "busy-chat" });
    await world.time.advance(20_000);
  }
  // And nobody else for now.
  await client.request("rehearsal.busy", { busy: "stop" });
  await world.moment();
  const said = (await theirLines(world)).map(({ user }) => user?.displayName);
  expect(said).toEqual(expect.arrayContaining([one, other]));
  spoke.set(world, [one, other]);
});
Then("each of the two has a colour of their own", async (world: World) => {
  const page = here(world);
  const colourOf = (it: Locator): Promise<string> =>
    it.evaluate((el) => (globalThis as unknown as { getComputedStyle(el: unknown): { color: string } }).getComputedStyle(el).color);
  const colours: string[] = [];
  for (const name of spoke.get(world)!) colours.push(await colourOf(page.page.locator(".chat-scroller .chat-who", { hasText: name }).first()));
  colours.push(await colourOf(linesOf(page).locator(".chat-text").first()));
  expect(new Set(colours).size).toBe(3);
});

// ------------------------------------------------------------ one that is over

Given("I rehearsed the show {string}, and {string} ran {duration} over", async (world: World, show: string, name: string, over: number) => {
  const planned = 2;
  const parts = await Promise.all([name, "Ending"].map((part) => partOf(world, { part })));
  await haveShow(world, show);
  await changeShow(world, (it) => ({ ...it, parts }), show);
  await pickShow(world, show);
  await changeShow(world, (it) => withPart(it, name, (part) => ({ ...part, minutes: planned })), show);
  await startRehearsal(world);
  const { asking } = await (await world.client()).request("shows.get", {});
  if (asking) throw new Error(`It asks me first. The pre-show check says:\n  ${(await says(world)).join("\n  ")}`);
  for (let left = 10; (await runs(world)).part.name !== name; left--) {
    if (left === 0) throw new Error(`The rehearsal never came to "${name}"`);
    await world.time.advance(MINUTE);
    await next(world);
  }
  await world.time.advance(planned * MINUTE + over);
  await next(world);
});
