/** Whether an animation moves, where it lies in its folder and where the one I chose plays. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { paints } from "../../run/look-previews.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");

const all = async (world: World): Promise<{ id: string; name: string; folder: string }[]> =>
  (await (await world.client()).request("animations.list", {})).animations;
const tile = (world: World, name: string): Locator => {
  const { page } = world.windows.front();
  return page.locator(".af-tile").filter({ visible: true, has: page.getByText(name, { exact: true }) });
};
/** The overlay's own page draws them, and is told of each whether it plays or stands at one moment. */
async function playing(world: World): Promise<string[]> {
  let told: { items: readonly { props: unknown }[] } = { items: [] };
  const stop = (await world.client()).subscribe("widgetLooks.preview", (now) => void (told = now));
  await world.time.settle();
  stop();
  const samples = told.items.map(({ props }) => (props as { cardSample?: { playing: boolean; play: { animation: string } } | null }).cardSample);
  const mine = await all(world);
  return samples.flatMap((one) => (one?.playing ? [mine.find(({ id }) => id === one.play.animation)?.name ?? one.play.animation] : []));
}

When("I open the folder of {string} on the Animations page", async (world: World, name: string) => {
  const { folder } = (await all(world)).find((one) => one.name === name)!;
  await world.windows.show("studio", `#overlay-themes/animations/${folder}`);
  await tile(world, name).scrollIntoViewIfNeeded();
  // The tiles take turns to be drawn.
  await world.time.sees(
    async () => {
      paints(world);
      expect(await tile(world, name).locator("canvas.af-still").count(), `the picture of "${name}"`).toBe(1);
    },
    100,
    10_000,
  );
});
/** For longer than a tile waits before it plays. */
Then("{string} stays still", async (world: World, name: string) => {
  await world.time.advance(2_000);
  expect(await tile(world, name).locator(".af-shown").count(), "what plays over its picture").toBe(0);
  expect(await playing(world)).toEqual([]);
});
Then("{string} moves", async (world: World, name: string) => {
  await world.time.advance(500);
  expect(await playing(world)).toEqual([name]);
});
