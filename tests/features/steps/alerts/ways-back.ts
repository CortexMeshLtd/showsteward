/** The button at the side of my mouse that goes back, and leaving with no time in between. */
import { expect } from "vitest";
import { place } from "../../run/by-name.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

place("my mouse", async (world, name) => {
  if (name !== "Back") throw new Error(`My mouse has no "${name}"`);
  const { page } = world.windows.front();
  const mouse = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const at = { x: width / 2, y: height / 2, button: "back", clickCount: 1 } as const;
  await mouse.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at });
  await mouse.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at });
  await mouse.detach();
  await world.moment();
});

/** A slider is saved a moment after it was last moved: here I am gone before that. */
at("screen").When("I move {string} to {string} and go to {string} at once", async (world: World, name: string, to: string, page: string) => {
  const screen = world.windows.front();
  const slider = screen.page.getByRole("slider", { name, exact: true });
  await slider.fill(String(parseFloat(to)));
  expect(await slider.getAttribute("aria-valuetext")).toBe(to);
  await screen.press(page, "the menu");
});
