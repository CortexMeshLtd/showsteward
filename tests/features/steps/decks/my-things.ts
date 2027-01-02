/** What of mine a key or a button is for, where a story says something of it that no other part does. */
import { expect } from "vitest";
import { ADDABLE_WIDGET_TYPES, widgetLabel } from "../../../../packages/protocol/src/index.js";
import { kindNames } from "../../run/overlay-page.js";
import { Given, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("I have the counter {string}, which can't go below {int}", (world: World, name: string, min: number) =>
  world.counters.have(name, [{ what: "Lowest it can go", is: String(min) }]),
);
Given("mods can use {string}", (world: World, words: string) => {
  const [, command = ""] = /^(!(\w+)) \+$/.exec(words) ?? [];
  const name = `${command.charAt(1).toUpperCase()}${command.slice(2)}`;
  return world.counters.have(name, [
    { what: "Command", is: command },
    { what: "Who can change it", is: "Mods" },
  ]);
});
/** One widget that is in both, as "Copy to another layout" makes it. */
Given("{string} is in the layouts {string} and {string}", async (world: World, name: string, one: string, other: string) => {
  const client = await world.client();
  const [from, to] = [await world.overlay.layoutCalled(one), await world.overlay.layoutCalled(other)];
  // What the layout on every scene hasn't, somebody who speaks of it has added.
  const type = ADDABLE_WIDGET_TYPES.find((it) => kindNames(it).includes(name));
  if (type) await world.overlay.hasWidget(type);
  const { layout } = await client.request("overlayLayout.get", { layout: from });
  const widget = layout.widgets.find((it) => widgetLabel(it) === name);
  if (!widget) throw new Error(`The layout "${one}" has no "${name}". It has: ${layout.widgets.map((it) => widgetLabel(it)).join(" · ")}`);
  await world.puts(() =>
    client.request("overlayLayouts.copyWidget", { from, widget: widget.id, to: [{ layout: to, widget: null }], settings: true, place: false }),
  );
});
Then("{string} {is} hidden in the layout {string}", async (world: World, name: string, is: boolean, called: string) => {
  const layout = await world.overlay.layoutCalled(called);
  const { widgets } = (await (await world.client()).request("overlayLayout.get", { layout })).layout;
  const shows = widgets.filter((it) => widgetLabel(it) === name).map(({ visible }) => visible);
  expect(shows, `"${name}" in the layout "${called}"`).toEqual([!is]);
});
