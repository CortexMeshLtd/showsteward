/** How large the picture is that my layouts are made for. */
import { expect } from "vitest";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { layoutNamed } from "../shared/layouts.js";

const fits = async (world: World, name: string, width: number, height: number): Promise<void> => {
  const layout = await world.overlay.layoutCalled(name);
  await world.puts((client) => client.request("overlayLayout.fitCanvas", { layout, width, height }));
};
const sizeOf = async (world: World, name: string): Promise<string> => {
  const { id: layout } = await layoutNamed(world, name);
  const { width, height } = (await (await world.client()).request("overlayLayout.get", { layout })).layout.canvas;
  return `${width} by ${height}`;
};
Given("the layout {string} is {int} by {int}", async (world: World, name: string, width: number, height: number) => {
  await world.overlay.layoutCalled(name);
  if ((await sizeOf(world, name)) !== `${width} by ${height}`) await fits(world, name, width, height);
});
Then("the layout {string} is {int} by {int}", async (world: World, name: string, width: number, height: number) =>
  expect({ [name]: await sizeOf(world, name) }).toEqual({ [name]: `${width} by ${height}` }),
);
/** From the page of one: all of them change. */
When("I fit my layouts to {int} by {int}", (world: World, width: number, height: number) => fits(world, "Main", width, height));
/** One source in OBS for all of them, as it was before decision 61. */
Given("I have the layouts {string} and {string} from before each had its own source", async (world: World, one: string, other: string) => {
  // I had signed in with it already.
  await world.core();
  await world.closeShowSteward();
  const layout = (id: string, name: string, number: number) => ({ id, name, number, widgets: [] });
  world.older("overlay-layout", 3, {
    canvas: { width: 1920, height: 1080 },
    layouts: [layout("main", one, 1), layout("older-2", other, 2)],
    defaultLayout: "main",
    scenes: [],
  });
});
/** Its own setting, "Base (Canvas) Resolution": OBS tells nobody of it, so ShowSteward asks when I come back from there. */
When("OBS's canvas is {int} by {int}", async (world: World, width: number, height: number) => {
  if (!world.obs.it.running) await world.obs.opens();
  await world.obs.does((obs) => (obs.canvas = { width, height }));
  // The page hears that OBS is there within a second.
  await world.time.advance(1_000);
  if (world.windows.isOpen()) await world.windows.front().page.evaluate("window.dispatchEvent(new Event('focus'))");
  await world.time.settle();
});
