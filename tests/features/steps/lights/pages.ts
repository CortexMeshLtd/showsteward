/** What only these pages have: the countdown by the button on my bridge, and a rule's steps with a secret, a long path or an action. */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import { HA_ACTION, haStepSchema } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import { actionStep } from "../../run/rules-world.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");
const here = (world: World) => world.windows.front();
canBeAsked("Look for my bridge", "hue.find");

Then("the page counts down {int} seconds", async (world: World, from: number) => {
  const left = here(world).page.getByRole("img", { name: /\d+ seconds? left$/ });
  const said = async (): Promise<string> => (await left.innerText()).trim();
  const asTime = (seconds: number): string => `0:${String(seconds).padStart(2, "0")}`;
  expect(await said()).toBe(asTime(from));
  // Down, and by the clock: it is drawn again every second, so it may be one behind.
  await world.time.advance(10_000);
  await world.moment();
  expect([asTime(from - 10), asTime(from - 11)]).toContain(await said());
});

/** The one trusted before has its own button; the first time, the address is typed. */
When("I look at the certificate of {string}", async (world: World, address: string) => {
  const { auth } = await (await world.client()).request("homeAssistant.get", {});
  if (auth) return here(world).press("Look at the certificate");
  await here(world).type(address, "Home Assistant's address");
  await here(world).press("Next");
});

// ------------------------------------------------------------ a web request's headers

/** The row of the header with that name, which is in a box of its own there. */
async function headerCalled(world: World, name: string): Promise<Locator> {
  const rows = here(world).page.locator(".wp-header").filter({ visible: true });
  const names = await rows.evaluateAll((all) =>
    (all as unknown as { querySelector(selector: string): { value: string } }[]).map((row) => row.querySelector("input").value),
  );
  const at = names.indexOf(name);
  if (at < 0) throw new Error(`The web request has no header "${name}". It has: ${names.join(" · ") || "none"}`);
  return rows.nth(at);
}
const valueOf = async (world: World, name: string): Promise<Locator> => (await headerCalled(world, name)).getByLabel(/^Header value \d+$/);
When("I press the eye of {string}", async (world: World, name: string) => {
  await (await headerCalled(world, name)).getByRole("button", { name: /^Keep the value of header \d+ secret$/ }).click();
  await world.moment();
});
Then("the eye of {string} is a lock", async (world: World, name: string) => {
  const row = await headerCalled(world, name);
  expect(await row.getByRole("button", { name: /kept secret, with your passwords$/ }).count()).toBe(1);
  expect(await row.getByRole("button", { name: /^Keep the value/ }).count()).toBe(0);
});
When("I add the header {string}", async (world: World, name: string) => {
  const page = here(world);
  await page.press("Add a header");
  await page.page
    .getByLabel(/^Header name \d+$/)
    .last()
    .fill(name);
  await world.moment();
});
When("I type {string} as the value of {string}", async (world: World, words: string, name: string) => {
  await (await valueOf(world, name)).pressSequentially(words);
  await world.moment();
});
Then("the value of {string} is {string}", async (world: World, name: string, words: string) =>
  expect(await (await valueOf(world, name)).inputValue()).toBe(words),
);
Then("the value of {string} shows dots", async (world: World, name: string) =>
  expect(await (await valueOf(world, name)).getAttribute("type")).toBe("password"),
);
When("I leave the box", (world: World) => here(world).key("Tab"));
/** What is typed is saved by itself, or with "Save": in no way may a secret be in it. */
Then("the rule {string} is saved without {string}", async (world: World, name: string, secret: string) => {
  const page = here(world);
  if (await page.offers("Save")) await page.press("Save");
  await world.time.settle();
  const saved = JSON.stringify(await world.rules.now(name));
  // It is this rule that was saved, with what I just added in it.
  expect(saved).toContain("X-Api-Key");
  expect(saved).not.toContain(secret);
});

// ------------------------------------------------------------ a program's path

Then("the end of {string} is in view: {string}", async (world: World, name: string, end: string) => {
  const path = here(world)
    .page.getByLabel(new RegExp(`^${name}: `))
    .filter({ visible: true });
  const seen = await path.evaluate((el) => {
    interface Box {
      left: number;
      right: number;
      width: number;
    }
    interface El {
      textContent: string;
      scrollWidth: number;
      clientWidth: number;
      firstElementChild: { firstChild: unknown };
      getBoundingClientRect(): Box;
    }
    const { document } = globalThis as unknown as {
      document: { createRange(): { setStart(at: unknown, i: number): void; setEnd(at: unknown, i: number): void; getBoundingClientRect(): Box } };
    };
    const it = el as unknown as El;
    const box = it.getBoundingClientRect();
    const words = it.textContent;
    const from = words.lastIndexOf("\\") + 1;
    const range = document.createRange();
    range.setStart(it.firstElementChild.firstChild, from);
    range.setEnd(it.firstElementChild.firstChild, words.length);
    const last = range.getBoundingClientRect();
    return {
      isCut: it.scrollWidth > it.clientWidth,
      end: words.slice(from),
      whole: last.width > 0 && last.left >= box.left - 1 && last.right <= box.right + 1,
    };
  });
  expect(seen).toEqual({ isCut: true, end, whole: true });
});

// ------------------------------------------------------------ an action of Home Assistant

Given("I have the rule {string} open, on the action {string}", async (world: World, name: string, action: string) => {
  const { actions } = await world.time.during((await world.client()).request("homeAssistant.actions", {}));
  const found = actions.find((one) => one.name === action);
  if (!found) throw new Error(`Home Assistant has no action "${action}". It has: ${actions.map((one) => one.name).join(" · ")}`);
  const step = haStepSchema.parse({ what: "action", action: { id: found.id, name: found.name } });
  await world.rules.have(name, { steps: [actionStep(HA_ACTION, step)] });
  await world.windows.goTo("Automation", name);
  await here(world).unfold("Home Assistant");
});
Then("{string} is first in the list", async (world: World, name: string) => expect((await here(world).underHeadings())[0]?.name).toBe(name));
