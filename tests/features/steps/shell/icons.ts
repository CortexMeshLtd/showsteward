/** The icons in the main window's bar, and the small panel each opens beside it. */
import { expect } from "vitest";
import { MAIN_ICONS, type MainIconId } from "../../../../packages/protocol/src/index.js";
import { setting } from "../../run/by-name.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");
const NAMES: Record<MainIconId, string> = {
  music: "Music",
  mixer: "Mixer",
  counters: "Counters",
  chatters: "Chatters",
  rewards: "Reward requests",
  "stream-info": "Stream info",
  "running-order": "Running order",
  giveaway: "Giveaway",
};
const AREA = "main-icons";
const put = async (world: World, icons: readonly MainIconId[]): Promise<unknown> =>
  (await world.client()).request("settings.set", { area: AREA, value: { icons: [...icons] } });
setting("Icons in the bar", {
  get: async (world) => {
    const { value } = await (await world.client()).request("settings.get", { area: AREA });
    return (value as { icons: MainIconId[] }).icons.map((id) => NAMES[id]).join(", ");
  },
  set: (world, to) => {
    const wanted = to.split(", ");
    const icons = MAIN_ICONS.filter((id) => wanted.includes(NAMES[id]));
    if (icons.length !== wanted.length) throw new Error(`The icons are ${Object.values(NAMES).join(", ")}, and "${to}" has another`);
    return put(world, icons);
  },
});

const dashboard = (world: World) => world.windows.show("dashboard");
Then("the bar has:", async (world: World, { rows }: Under) => {
  const bar = await (await dashboard(world)).bar();
  // Music's own says what is playing, after its name.
  const said = (icon: string, i: number): string => (bar[i]?.startsWith(icon) ? icon : (bar[i] ?? "nothing"));
  expect(bar).toHaveLength(rows.length);
  expect(rows.map(({ icon = "" }, i) => said(icon, i))).toEqual(rows.map(({ icon }) => icon));
});
Then("the {string} icon is in the bar", async (world: World, name: string) =>
  expect((await (await dashboard(world)).bar()).filter((one) => one.startsWith(name))).toHaveLength(1),
);
Then("the {string} icon isn't in the bar", async (world: World, name: string) =>
  expect((await (await dashboard(world)).bar()).filter((one) => one.startsWith(name))).toEqual([]),
);
When("I press the empty part of the dashboard", async (world: World) => (await dashboard(world)).pressNothing());
