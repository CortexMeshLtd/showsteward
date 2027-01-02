/** A message that was still there when a question opened. */
import { expect } from "vitest";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");

Then("the message is still there, in front of the question", async (world: World) => {
  const { page } = world.windows.front();
  const message = page.locator(".toast").filter({ visible: true });
  expect({ questions: await page.locator("dialog:modal").count(), messages: await message.count() }).toEqual({ questions: 1, messages: 1 });
  const inFront = await message.evaluate((el) => {
    type El = {
      style: { pointerEvents: string };
      getBoundingClientRect(): { x: number; y: number; width: number; height: number };
      contains(other: unknown): boolean;
    };
    const { document } = globalThis as unknown as { document: { elementFromPoint(x: number, y: number): unknown } };
    const it = el as unknown as El;
    const { x, y, width, height } = it.getBoundingClientRect();
    // One with nothing to press lets the mouse through, and what lies on top is asked for with a mouse.
    it.style.pointerEvents = "auto";
    const top = document.elementFromPoint(x + width / 2, y + height / 2);
    it.style.pointerEvents = "";
    return it.contains(top);
  });
  expect(inFront, "nothing lies over the message").toBe(true);
});
