/** A widget of mine that is shown or hidden: by me on the Overlay layouts page, for good, or by a rule. What each has in it: widgets.ts. */
import { expect } from "vitest";
import { EMOTE_WALL_WIDGET_TYPE } from "../../../../packages/core/src/overlay/emote-wall.js";
import { widgetDraws } from "../../../../packages/core/src/overlay/widget-show.js";
import { ADDABLE_WIDGET_TYPES, type PlayerWidget } from "../../../../packages/protocol/src/index.js";
import { kindNames, namesOf } from "../../run/overlay-page.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { Given, Then, When } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { msOf } from "./words.js";

interface Found {
  layout: string;
  layoutName: string;
  widget: PlayerWidget;
}
/** Everywhere I have it, the layout every scene has first. */
async function everyOne(world: World, name: string): Promise<Found[]> {
  const client = await world.client();
  const { layouts, defaultLayout } = await client.request("overlayLayouts.get", {});
  const all: Found[] = [];
  for (const { id, name: layoutName } of [...layouts].sort((a, b) => Number(b.id === defaultLayout) - Number(a.id === defaultLayout)))
    for (const widget of (await client.request("overlayLayout.get", { layout: id })).layout.widgets)
      if (namesOf(widget).includes(name)) all.push({ layout: id, layoutName, widget });
  return all;
}
/** A name that is no kind of widget is a text of mine that says it: "Socials". */
export async function orMyText(world: World, name: string): Promise<void> {
  const type = ADDABLE_WIDGET_TYPES.find((one) => kindNames(one).includes(name));
  if (type) return world.overlay.hasWidget(type);
  if ((await everyOne(world, name)).length > 0) return;
  const { defaultLayout: layout } = await (await world.client()).request("overlayLayouts.get", {});
  await world.puts((client) => client.request("overlayLayout.add", { layout, widget: { type: "text-label", props: { text: name, label: name } } }));
}
const theOne = async (world: World, name: string): Promise<Found> => {
  const [one] = await everyOne(world, name);
  if (!one) throw new Error(`"${name}" is in none of my layouts`);
  return one;
};
/** Its eye on the page. An emote wall has a switch of its own. */
const turns = (client: Client, { layout, widget }: Found, on: boolean): Promise<unknown> =>
  widget.type === EMOTE_WALL_WIDGET_TYPE
    ? client.request("overlayWidgets.setProps", { layout, id: widget.id, props: { on }, merge: true })
    : client.request("overlayLayout.place", { layout, widgets: [{ id: widget.id, visible: on }] });

Given("the widget {string} is {switch}", async (world: World, name: string, on: boolean) => {
  await orMyText(world, name);
  const one = await theOne(world, name);
  await world.puts((client) => turns(client, one, on));
});
Then("the widget {string} is {switch}", async (world: World, name: string, on: boolean) => {
  await world.time.settle();
  expect({ [name]: widgetDraws((await theOne(world, name)).widget) }).toEqual({ [name]: on });
});
When("I turn/turned {switch} the widget {string}", async (world: World, on: boolean, name: string) => {
  const one = await theOne(world, name);
  await world.does((client) => turns(client, one, on));
});
/** From every layout that has it. */
const goes = async (world: World, name: string): Promise<void> => {
  const all = await everyOne(world, name);
  if (all.length === 0) throw new Error(`"${name}" is in none of my layouts to delete`);
  for (const { layout, widget } of all) await world.does((client) => client.request("overlayLayout.remove", { layout, id: widget.id }));
};
When("I delete/deleted the widget {string}", goes);
/** The page that is open hears of it as it would there. */
When("the widget {string} is deleted in another window", goes);

// ------------------------------------------------------------ a rule's step

const TURNS = { Show: "on", Hide: "off", Switch: "toggle" } as const;
const seconds = (time: string | undefined): number | null => (time === undefined ? null : msOf(time));
aStep(/^(Show|Hide|Switch) the whole overlay(?: for (\d+ \w+))?(?:, then put it back)?$/, (_world, how, time) =>
  actionStep("overlay.widget.show", { widget: "*", layout: null, to: TURNS[how as keyof typeof TURNS], forMs: seconds(time) }),
);
/** "Text: Socials", as the rule page has it: what sort it is, and its name. */
aStep(
  /^(Show|Hide|Switch) (?:Text|Goal|Counter): (.+?)(?: for (\d+ \w+))?(?:, then put it back)?(?: on: (?:Only (.+)|Every layout that has it))?$/,
  async (world, how, name, time, only) => {
    const all = await everyOne(world, name);
    const one = only === undefined ? all[0] : all.find(({ layoutName }) => layoutName === only);
    if (!one) throw new Error(`"${name}" isn't in ${only === undefined ? "any layout" : `the layout "${only}"`}`);
    return actionStep("overlay.widget.show", {
      ...{ widget: one.widget.id, layout: only === undefined ? null : one.layout },
      ...{ to: TURNS[how as keyof typeof TURNS], forMs: seconds(time) },
    });
  },
);
const WALL = { On: "on", Off: "off", "Switch it": "toggle" } as const;
aStep(/^Emote wall on or off: (On|Off|Switch it)$/, (_world, to) => actionStep("overlay.emote-wall", { to: WALL[to as keyof typeof WALL] }));
