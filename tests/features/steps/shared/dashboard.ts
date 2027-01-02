/** The panels of my dashboard, where "Add panel" puts them. */
import { DEFAULT_SIZES } from "../../../../apps/desktop/src/window/main-window.js";
import { expect } from "vitest";
import { addPanel, chooseLayout, shownLayout, withShown } from "../../../../apps/desktop/src/renderer/dashboard/layout-model.js";
import { layoutPanels, parseDashboardLayouts } from "../../../../packages/protocol/src/index.js";
import { foldOf } from "../../run/dashboard-page.js";
import { panelCalled } from "../../run/panels.js";
import { at, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

export { PANELS } from "../../run/panels.js";
const { When, Then } = at("screen");

const AREA = "dashboard-layout";
Given("the {panel} panel is on my dashboard", async (world: World, name: string) => {
  const id = panelCalled(name);
  const client = await world.client();
  const saved = parseDashboardLayouts((await client.request("settings.get", { area: AREA })).value);
  const layouts = saved.picked ? saved : chooseLayout(saved, "landscape");
  const layout = addPanel(shownLayout(layouts), id, { board: DEFAULT_SIZES.dashboard.width, last: 0 });
  if (!layoutPanels(layout.root).some((one) => one.id === id)) throw new Error(`There is no room for the "${name}" panel`);
  await client.request("settings.set", { area: AREA, value: withShown(layouts, layout) });
  if (world.windows.isOpen()) await world.moment();
});
Then("the {panel} panel is on my dashboard", async (world: World, name: string) => {
  const dashboard = await world.windows.show("dashboard");
  if ((await dashboard.page.getByRole("region", { name, exact: true }).filter({ visible: true }).count()) !== 1)
    throw new Error(`The dashboard has no "${name}" panel`);
});

/** Where an edge was before I dragged it last. */
const edgeWas = new WeakMap<World, number>();
const dragEdge = async (world: World, one: string, other: string, right: number): Promise<void> => {
  const dashboard = await world.windows.show("dashboard");
  edgeWas.set(world, await dashboard.edgeAt(one, other));
  await dashboard.dragEdge(one, other, right);
  await world.moment();
};
const edgeMoved = async (world: World, one: string, other: string, right: number): Promise<void> => {
  const now = await (await world.windows.show("dashboard")).edgeAt(one, other);
  // To the pixel the pointer is on.
  expect(Math.round(now - edgeWas.get(world)!)).toBe(right);
};
When("I drag the edge between {string} and {string} {int} pixels to the right", dragEdge);
When("I drag the edge between {string} and {string} {int} pixels to the left", (world: World, one: string, other: string, by: number) =>
  dragEdge(world, one, other, -by),
);
Then("the edge between {string} and {string} has moved {int} pixels to the right", edgeMoved);
Then("the edge between {string} and {string} has moved {int} pixels to the left", (world: World, one: string, other: string, by: number) =>
  edgeMoved(world, one, other, -by),
);
Then("{string} is a narrow strip with its name on it", async (world: World, name: string) => expect(await foldOf(world.windows.front(), name)).toBe("strip"));
