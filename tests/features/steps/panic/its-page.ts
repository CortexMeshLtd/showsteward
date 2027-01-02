/** The Panic button page in the Studio: its steps in their order, adding and removing them, its hotkeys, and trying it. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { ADD_STEP, stepWords } from "../../../../apps/desktop/src/renderer/panic/panic-format.js";
import type { PanicAddedKind } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { settingsOf } from "../shared/panic.js";

const { When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

const rows = (world: World): Locator => here(world).page.locator(".pb-steps > li");
/** What each is called, and the number beside it, from the top. */
const inOrder = (world: World): Promise<{ number: number; name: string }[]> =>
  rows(world).evaluateAll((all) =>
    (all as unknown as { querySelector(what: string): { innerText: string } }[]).map((row) => ({
      number: Number(row.querySelector(".n").innerText),
      name: row.querySelector("b").innerText,
    })),
  );

Then("the page has the parts:", async (world: World, { rows: parts }: Under) => {
  const headings = await here(world).page.getByRole("heading", { level: 2 }).filter({ visible: true }).allInnerTexts();
  expect(headings.map((words) => words.trim())).toEqual(parts.map(({ part }) => part));
});
When("I turn off every step", async (world: World) => {
  const on = rows(world).getByRole("switch", { checked: true });
  for (let left = await on.count(); left > 0; left--) {
    await on.first().click();
    await world.moment();
  }
});

// ------------------------------------------------------------ their order

/** Its grip is called after it, and says which step it is. */
const grip = (name: string): string => `Move ${name}`;
/** With Tab alone: an arrow on a grip moves its step. */
When("I go to the grip of {string} with the keyboard", async (world: World, name: string) => {
  const screen = here(world);
  for (let stops = 0; !(await screen.isKeyboardOn(grip(name))); stops++) {
    if (stops > 100) throw new Error(`Tab never came to it. The keyboard is on: ${await screen.focus()}`);
    await screen.page.keyboard.press("Tab");
    await world.time.settle();
  }
});
Then("the keyboard is on the grip of {string}", async (world: World, name: string) => {
  if (!(await here(world).isKeyboardOn(grip(name)))) throw new Error(`The keyboard is on: ${await here(world).focus()}`);
});
Then("{string} is step {int} of {int}", async (world: World, name: string, step: number, all: number) => {
  const now = await inOrder(world);
  expect({ step: now.findIndex((one) => one.name === name) + 1, all: now.length }).toEqual({ step, all });
  expect(
    await here(world)
      .page.getByRole("button", { name: `${grip(name)}, step ${step} of ${all}`, exact: true })
      .count(),
  ).toBe(1);
});
Then("a screen reader says {string}", async (world: World, words: string) => {
  const said = await here(world).page.locator("[role=status], [role=alert], [aria-live]").allInnerTexts();
  expect(said.map((one) => one.trim())).toContain(words);
});
When("I drag {string} to place {int}", async (world: World, name: string, to: number) => {
  const there = (await inOrder(world))[to - 1]!.name;
  await here(world).hold(name, true);
  await here(world).letGoAbove(there);
});
Then("the steps are numbered in their new order", async (world: World) => {
  const { steps } = await settingsOf(await world.client());
  expect(await inOrder(world)).toEqual(steps.map((step, i) => ({ number: i + 1, name: stepWords(step).title })));
});

// ------------------------------------------------------------ steps of my own

Then("only these have {string}:", async (world: World, button: string, { rows: wanted }: Under) => {
  const have = await rows(world)
    .filter({ has: here(world).page.getByRole("button", { name: new RegExp(`^${button} `) }) })
    .evaluateAll((all) => (all as unknown as { dataset: { step: string } }[]).map((row) => row.dataset.step));
  expect(have.map((kind) => ADD_STEP[kind as PanicAddedKind]?.label ?? kind)).toEqual(wanted.map(({ step }) => step));
});
When("I change {string} to {string} in {string}", async (world: World, before: string, to: string, name: string) => {
  const box = rows(world).filter({ hasText: name }).getByRole("textbox");
  expect(await box.inputValue()).toBe(before);
  await box.fill(to);
  // Saved as I go on with something else.
  await here(world).key("Tab");
});
When("I undo removing {string}", async (world: World, name: string) => {
  const told = here(world).page.locator(".toast").filter({ hasText: "Step removed" }).filter({ hasText: name });
  await told.getByRole("button", { name: "Undo" }).click();
  await world.moment();
});
canBeAsked("Save panic's steps", "panic.saveSettings");

// ------------------------------------------------------------ from elsewhere, and trying it

When("I open the Panic button page from {string}", async (world: World, button: string) => {
  const dashboard = await world.windows.show("dashboard");
  await dashboard.press(button, "the panic bar");
});
When("I change the hotkey for {string} to {string}", async (world: World, name: string, keys: string) => {
  await here(world).press(`Change the hotkey for ${name}`);
  await here(world).key(keys);
});
/** Of the hotkeys, or of what a deck's button can do. */
Then("the first group is {string}", async (world: World, name: string) => {
  const first = here(world).page.locator(".hk-table, .dke-group-h").first();
  // Its capitals are only drawn.
  expect((await first.getAttribute("aria-label")) ?? (await first.textContent())).toBe(name);
});
Then("the new key says {string}", (world: World, words: string) => here(world).says(words, here(world).page.locator(".dke-inspector")));
Then("the page says what viewers will see until I press Undo", (world: World) =>
  here(world).asked('Your viewers will see "Be right back", and chat goes followers-only with shield mode on, until you press Undo on the dashboard.'),
);
