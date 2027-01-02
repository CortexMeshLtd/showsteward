/** The goal bars and counters that a game's file or the demo may touch, and mustn't change. */
import { expect } from "vitest";
import type { PlayerWidget } from "../../../../packages/protocol/src/index.js";
import { Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const defaultLayout = async (world: World): Promise<string> => (await (await world.client()).request("overlayLayouts.get", {})).defaultLayout;
/** The goal bars of the layouts I have, whichever they are in: one name is one goal, as they share its number. */
async function goals(world: World): Promise<{ layout: string; widget: PlayerWidget }[]> {
  const client = await world.client();
  const { layouts } = await client.request("overlayLayouts.get", {});
  const all = await Promise.all(
    layouts.map(async ({ id: layout }) => (await client.request("overlayWidgets.list", { layout })).widgets.map((widget) => ({ layout, widget }))),
  );
  return all.flat().filter(({ widget }) => widget.type === "goal");
}
async function goalCalled(world: World, name: string): Promise<{ layout: string; widget: PlayerWidget }> {
  const all = await goals(world);
  const found = all.find(({ widget }) => widget.props.label === name);
  if (!found) throw new Error(`I have no goal "${name}". I have: ${all.map(({ widget }) => String(widget.props.label)).join(" · ") || "none"}`);
  return found;
}
const PARTS: Record<string, string> = { At: "current", Target: "target" };
const has = async (world: World, name: string, parts: Record<string, number>): Promise<void> => {
  const layout = await defaultLayout(world);
  await world.puts(async (client) => {
    const { widget } = await client.request("overlayLayout.add", { layout, widget: { type: "goal" } });
    await client.request("overlayWidgets.setProps", { layout, id: widget.id, props: { label: name, ...parts }, merge: true });
  });
};
Given("I have the goal {string}, with:", (world: World, name: string, { rows }: Under) =>
  has(
    world,
    name,
    Object.fromEntries(
      rows.map(({ what = "", is }) => {
        const part = PARTS[what];
        if (!part) throw new Error(`Say what "${what}" of a goal is, in steps/overlays/goals-and-counters.ts`);
        return [part, Number(is)];
      }),
    ),
  ),
);
Given("the goal {string} is at {int}", (world: World, name: string, value: number) => has(world, name, { current: value }));
Then("the goal {string} is at {int}", async (world: World, name: string, value: number) => {
  await world.time.settle();
  expect((await goalCalled(world, name)).widget.props.current).toBe(value);
});
Then("my goals are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const mine = (await goals(world)).filter(({ widget }) => widget.props.label !== undefined);
  expect(mine.map(({ widget: { props } }) => ({ name: props.label, at: String(props.current), target: String(props.target) }))).toEqual(rows);
});

Then("my counters are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const all = await world.counters.all();
  expect(all.map(({ name, value, chat }) => ({ name, at: String(value), command: `!${chat.command}` }))).toEqual(rows);
});
