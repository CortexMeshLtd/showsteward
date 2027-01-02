/** The panels of my dashboard, put there and made wider with its own buttons. */
import { expect } from "vitest";
import { panelCell } from "../../run/dashboard-page.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");

Given("the Reward requests icon is in the bar", (world: World) =>
  world.puts((client) => client.request("settings.set", { area: "main-icons", value: { icons: ["rewards"] } })),
);

When("I add the panel(s) {string}", async (world: World, names: string) => {
  const dashboard = await world.windows.show("dashboard");
  await dashboard.press("Edit layout");
  // "Poll and prediction" is one of them.
  for (const name of names.split(/, | and (?=[A-Z])/)) {
    await dashboard.press("Add panel");
    await dashboard.press(name);
  }
  await dashboard.press("Done");
});
/** In pixels. */
const WIDTHS = { wide: 760, narrow: 300 } as const;
for (const how of ["wide", "narrow"] as const)
  When(`the {panel} panel is ${how}`, async (world: World, name: string) => (await world.windows.show("dashboard")).widenPanel(name, WIDTHS[how]));
Then("nothing is cut off in the {panel} panel", async (world: World, name: string) => {
  const dashboard = world.windows.front();
  const cut = await dashboard.cutOff(await dashboard.thing(name));
  if (cut.length > 0) throw new Error(`These are cut off: ${cut.join(" · ")}`);
});
Then("the {panel} panel has no {string}", (world: World, name: string, what: string) => {
  const dashboard = world.windows.front();
  return dashboard.hasNo(what, panelCell(dashboard, name));
});
Then("the details of the OBS panel are open", async (world: World) => {
  const its = panelCell(await world.windows.show("dashboard"), "OBS");
  expect(await its.getByRole("group", { name: "OBS details" }).filter({ visible: true }).count()).toBe(1);
});
When("I make the {panel} panel {int} pixels wide", async (world: World, name: string, width: number) =>
  (await world.windows.show("dashboard")).widenPanel(name, width),
);
