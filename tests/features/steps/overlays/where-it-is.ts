/** Where a widget is on the canvas, in words: "top left", "middle", "bottom right". */
import { expect } from "vitest";
import { at, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { onPage, seenAt } from "./layout-page.js";

const ACROSS = ["left", "", "right"] as const;
const DOWN = ["top", "", "bottom"] as const;
/** This far from the edges. */
const EDGE = 40;
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Which third of the canvas the middle of it is in, each way. */
const third = (at: number, of: number): 0 | 1 | 2 => (at < of * 0.4 ? 0 : at > of * 0.6 ? 2 : 1);
const placeOf = ({ x, y, width, height }: Box, canvas: { width: number; height: number }): string =>
  [DOWN[third(y + height / 2, canvas.height)], ACROSS[third(x + width / 2, canvas.width)]].filter(Boolean).join(" ") || "middle";

Given("{string} is at the {string} of the layout {string}", async (world: World, name: string, place: string, called: string) => {
  const layout = await world.overlay.layoutCalled(called);
  await world.overlay.hasWidget("now-playing");
  const { layout: now } = await (await world.client()).request("overlayLayout.get", { layout });
  const { canvas } = now;
  const it = now.widgets.find(({ type }) => type === name.toLowerCase().replaceAll(" ", "-"))!;
  const along = (index: number, room: number, size: number): number => [EDGE, Math.round((room - size) / 2), room - size - EDGE][index]!;
  const words = place === "middle" ? [] : place.split(" ");
  const across = ACROSS.findIndex((one) => one && words.includes(one));
  const down = DOWN.findIndex((one) => one && words.includes(one));
  const at = { x: along(across < 0 ? 1 : across, canvas.width, it.width), y: along(down < 0 ? 1 : down, canvas.height, it.height) };
  await world.puts((client) => client.request("overlayLayout.place", { layout, widgets: [{ id: it.id, ...at }] }));
  expect(placeOf({ ...it, ...at }, canvas)).toBe(place);
});
Then("on stream, {string} is at the {string}", (world: World, name: string, place: string) => {
  const [it] = world.overlay.called(name);
  if (!it?.widget) throw new Error(`"${name}" isn't on stream. On stream now:\n  ${world.overlay.inWords()}`);
  expect(placeOf(it.widget, world.overlay.canvas)).toBe(place);
});
at("screen").Then("{string} is at the {word} {word} of the canvas", async (world: World, name: string, down: string, across: string) =>
  expect(placeOf(await seenAt(world, name), (await onPage(world)).canvas)).toBe(`${down} ${across}`),
);
When("I refresh the overlay in OBS", (world: World) => world.overlay.opens());
