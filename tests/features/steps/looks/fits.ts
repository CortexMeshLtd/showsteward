/** The pages and questions about a theme that "these pages fit in every size of window" goes to, and what of each has to be seen there. */
import { expect } from "vitest";
import { layoutRoute } from "../../../../apps/desktop/src/renderer/overlays/layouts-format.js";
import { LOOK_KIND_WORDS, themeRoute, themeTabRoute, type EditorTab } from "../../../../apps/desktop/src/renderer/overlays/look-routes.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { opens } from "../../run/by-name.js";
import { placeCalled } from "../../run/own-html.js";
import { at } from "../../run/steps.js";
import { middleScrolls } from "../../run/theme-screen.js";
import type { World } from "../../run/world.js";
import { alert, from } from "../shared/open-pages.js";
import { onMyOverlay } from "../shared/widgets.js";
import { fitted } from "../shared/pages.js";
import { themeCalled } from "../shared/themes.js";
import { importsTheme } from "./theme-page.js";

const { Then } = at("screen");
const MINE = "My Marquee";
const FILE = "my-marquee.showsteward.html";

const html = async (world: World, name: string, tab: EditorTab): Promise<void> =>
  from(world, "Themes", themeRoute(await themeCalled(world, MINE), await placeCalled(world, name), tab));
opens("Import a theme", (world) => importsTheme(world, FILE));
opens(`Import a theme, with ${MINE} in it`, (world) => importsTheme(world, FILE));
opens(`Export ${MINE}`, async (world) => {
  await from(world, "Themes", themeRoute(await themeCalled(world, MINE)));
  await world.windows.front().press("Export");
});
opens(`${MINE}, Look`, async (world) => from(world, "Themes", themeRoute(await themeCalled(world, MINE))));
opens(`${MINE}, Alerts`, async (world) => from(world, "Themes", themeTabRoute(await themeCalled(world, MINE), "alerts")));
for (const { one: name } of Object.values(LOOK_KIND_WORDS)) {
  opens(`The HTML of ${name}`, (world) => html(world, name, "html"));
  opens(`The versions of ${name}`, (world) => html(world, name, "versions"));
}
opens("Look closer at Goal bar", async (world) => {
  await world.overlay.hasWidget("goal");
  const { layout, id: widget } = await onMyOverlay(world, "Goal bar");
  await from(world, "Overlay layouts", layoutRoute({ layout, widget }));
  await world.windows.front().press("Look closer");
});
opens("Sounds' Settings", async (world) => {
  await world.windows.goTo("Sounds");
  await world.windows.front().choose("Settings");
});
opens("The versions of that HTML", (world) => html(world, "Alert card", "versions"));
opens("Start from something else", async (world) => {
  await html(world, "Goal bar", "html");
  await world.windows.front().openMenuOf("More");
  await world.windows.front().choose("Start from something else…");
});
opens("Cheer", (world) => alert(world, "cheer"));
opens("The sizes of Cheer", (world) => from(world, "Alerts", `#alerts/${encodeURIComponent(STARTER_ALERT_IDS.cheer)}/variations`));

/** With nothing scrolled: where the page is opened, that is what tells me where I am and what I can do. */
Then("the title and the main button of each are in view", (world: World) => {
  const all = fitted.get(world);
  if (!all) throw new Error("No pages were looked at before this");
  expect(all.filter(({ out }) => out.length > 0)).toEqual([]);
});
Then("the middle of {string} scrolls with the mouse wheel and with the keyboard", async (world: World, _name: string) =>
  middleScrolls(world, world.windows.front()),
);
