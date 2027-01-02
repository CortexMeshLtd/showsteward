/** One thing's own page open: an alert, its sizes and its rule, a widget's settings, a layout, a theme and an animation. */
import { expect } from "vitest";
import { themeRoute } from "../../../../apps/desktop/src/renderer/overlays/look-routes.js";
import { layoutRoute } from "../../../../apps/desktop/src/renderer/overlays/layouts-format.js";
import { animationRoute } from "../../../../apps/desktop/src/renderer/animations/animation-routes.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { ALERT_TYPES, OVERLAY_THEMES } from "../../../../packages/protocol/src/index.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import type { Alert } from "./alerts.js";
import { haveTheme } from "./my-themes.js";
import { animationCalled } from "./rewards.js";
import { themeCalled } from "./themes.js";
import { haveWidget, onMyOverlay } from "./widgets.js";

const { Given, When, Then } = at("screen");
/** From the page that lists them, so that Back has somewhere to go. */
export const opens = (words: string, open: (world: World, ...said: never[]) => Promise<unknown>): void => {
  Given(`I have ${words} open`, open);
  When(`I open ${words}`, open);
};
export const from = async (world: World, page: string, route: string): Promise<void> => {
  await world.windows.goTo(page);
  await world.windows.show("studio", route);
};
const alertRoute = (alert: Alert): string => `#alerts/${encodeURIComponent(STARTER_ALERT_IDS[alert])}`;
const labelOf = (alert: Alert): string => ALERT_TYPES.find(({ key }) => key === alert)!.label;

export const alert = (world: World, alert: Alert): Promise<void> => world.windows.goTo("Alerts", labelOf(alert));
opens("the {alert} alert", alert);
opens("the sizes of the {alert} alert", (world: World, alert: Alert) => from(world, "Alerts", `${alertRoute(alert)}/variations`));
opens("the rule of the {alert} alert", (world: World, of: Alert) => from(world, "Alerts", `#automation/rule/${encodeURIComponent(STARTER_ALERT_IDS[of])}`));
const settingsOf = async (world: World, name: string): Promise<void> => {
  const { layout, id: widget } = await onMyOverlay(world, name);
  await from(world, "Overlay layouts", layoutRoute({ layout, widget }));
};
Given("I have the settings of the widget {string} open", async (world: World, name: string) => {
  await haveWidget(world, name);
  await settingsOf(world, name);
});
When("I open the settings of the widget {string}", settingsOf);
opens("the layout {string}", async (world: World, name: string) =>
  from(world, "Overlay layouts", layoutRoute({ layout: await world.overlay.layoutCalled(name) })),
);
opens("the theme {string}", async (world: World, name: string) => {
  // One of mine that the story says nothing more of is there all the same.
  if (!OVERLAY_THEMES.some((one) => one.name === name)) await haveTheme(world, name);
  await from(world, "Themes", themeRoute(await themeCalled(world, name)));
});
const animation = async (world: World, name: string): Promise<void> => {
  const { animations } = await (await world.client()).request("animations.list", {});
  const it = animations.find((one) => one.name === name);
  if (!it) throw new Error(`There is no animation "${name}". There are: ${animations.map((one) => one.name).join(" · ")}`);
  await from(world, "Animations", animationRoute(it));
};
Given("I have the animation {string} open", async (world: World, name: string) => {
  await animationCalled(world, name);
  await animation(world, name);
});
When("I open the animation {string}", animation);
/** Its own page: the HTML of it, or the settings of a video. */
Then("the animation {string} opens", async (world: World, name: string) => {
  const entry = (await (await world.client()).request("animations.list", {})).animations.find((one) => one.name === name);
  if (!entry) throw new Error(`There is no animation "${name}"`);
  expect(new URL(world.windows.front().page.url()).hash).toBe(animationRoute(entry));
  await world.windows.front().isAt(name);
});
