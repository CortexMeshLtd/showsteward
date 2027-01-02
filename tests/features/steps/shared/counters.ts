/** Counters of mine: what each is set to, and what it is at. */
import { expect } from "vitest";
import { lastText, POSITION_LABELS, ROLE_CHOICES } from "../../../../apps/desktop/src/renderer/counters/counters-format.js";
import type { CounterView } from "../../../../packages/protocol/src/index.js";
import { inACounter } from "../../run/commands-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { widgetsOf } from "./widgets.js";

type Chat = CounterView["chat"];
type Position = NonNullable<CounterView["onStream"]>["position"];
const labelled = <T extends string>(choices: readonly { value: T; label: string }[], is: string): T => {
  const found = choices.find(({ label }) => label === is);
  if (!found) throw new Error(`It is one of "${choices.map(({ label }) => label).join('", "')}", and never "${is}"`);
  return found.value;
};
const onOff = (is: string): boolean => labelled([{ value: "on", label: "on" } as const, { value: "off", label: "off" } as const], is) === "on";
const PLACES = (Object.entries(POSITION_LABELS) as [Position, string][]).map(([value, label]) => ({ value, label }));
const ALIGNS = [
  { value: "left", label: "Left" },
  { value: "center", label: "Centre" },
  { value: "right", label: "Right" },
] as const;

for (const heading of ["Count", "Now", "At", "value", "is at"]) inACounter(heading, (_world, is) => ({ form: { value: Number(is.replaceAll(",", "")) } }));
inACounter("Changes by", (_world, is) => ({ form: { step: Number(is) } }));
for (const heading of ["Lowest it can go", "lowest"]) inACounter(heading, (_world, is) => ({ form: { min: Number(is) } }));
inACounter("Start each stream at", (_world, is) => ({ form: { startAt: is === "" ? null : Number(is) } }));
const chat =
  (what: (is: string) => Partial<Chat>) =>
  (_world: World, is: string): { form: { chat: Partial<Chat> } } => ({ form: { chat: what(is) } });
inACounter(
  "Change it from chat",
  chat((is) => ({ enabled: onOff(is) })),
);
inACounter(
  "Command",
  chat((is) => ({ command: is.replace(/^!/, "") })),
);
inACounter(
  "Who can change it",
  chat((is) => ({ changeBy: labelled(ROLE_CHOICES, is) })),
);
inACounter(
  "Who can ask for the count",
  chat((is) => ({ askBy: labelled(ROLE_CHOICES, is) })),
);
inACounter(
  "Reply",
  chat((reply) => ({ reply })),
);
inACounter("Hotkey", (_world, is) => ({ hotkey: is === "" ? null : is }));
inACounter("Deck button", (_world, deck) => ({ deck }));
inACounter("Show on stream", (_world, is) => ({ show: onOff(is) }));
inACounter("Where", (_world, is) => ({ place: { position: labelled(PLACES, is) } }));
inACounter("Line up", (_world, is) => ({ place: { align: labelled(ALIGNS, is) } }));
inACounter("Number size", (_world, is) => ({ place: { fontSize: Number.parseInt(is) } }));
/** "Last: +1 by you, 20:05", without the time. */
inACounter("Last change", () => ({ shown: ({ last }) => (last ? lastText(last).replace(/^Last: |, \d\d:\d\d$/g, "") : "") }));

Given("I have the counter {string}", (world: World, name: string) => world.counters.have(name));
Given("I have these counters:", async (world: World, { rows }: Under) => {
  for (const { name = "", layout, ...rest } of rows) {
    await world.counters.have(
      name,
      Object.entries(rest).map(([what, is]) => ({ what, is })),
    );
    if (layout !== undefined) await isInLayout(world, name, layout);
  }
});
/** Its widget is in the layout of this name and no other, though a new counter goes on stream by itself. "": in none. */
async function isInLayout(world: World, name: string, called: string): Promise<void> {
  const { id } = await world.counters.now(name);
  for (const { id: from } of (await (await world.client()).request("overlayLayouts.get", {})).layouts)
    for (const { id: widget, props } of await widgetsOf(world, from))
      if (props.counter === id) await world.puts((client) => client.request("overlayLayout.remove", { layout: from, id: widget }));
  if (called === "") return;
  const layout = await world.overlay.layoutCalled(called);
  await world.puts((client) => client.request("overlayLayout.add", { layout, widget: { type: "counter", props: { counter: id } } }));
}
Given("I have the counter {string}, with:", (world: World, name: string, { rows }: Under) => world.counters.have(name, rows));
Given("the counter {string} is/was at {int}", (world: World, name: string, value: number) => world.counters.have(name, [{ what: "Count", is: String(value) }]));
/** "Counter 1" and on. */
Given("I have {int} counters", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await world.counters.have(`Counter ${i}`);
});
Given("I have no counters", async (world: World) => {
  const client = await world.client();
  for (const { id } of await world.counters.all()) await client.request("counters.remove", { id });
});
When("I make/made the counter {string}", (world: World, name: string) => world.counters.make(name));
When("I make/made the counter {string}, with:", (world: World, name: string, { rows }: Under) => world.counters.make(name, rows));
When("I change/changed the counter {string} to have:", (world: World, name: string, { rows }: Under) => world.counters.change(name, rows));
const adds = async (world: World, amount: number, name: string): Promise<void> => {
  const { id } = await world.counters.now(name);
  await world.does((client) => client.request("counters.change", { id, op: "add", amount }));
};
When("I add {int} to the counter {string}", adds);
When("the counter {string} goes up by {int}", (world: World, name: string, by: number) => adds(world, by, name));
When("I set the counter {string} to {int}", async (world: World, name: string, value: number) => {
  const { id } = await world.counters.now(name);
  await world.does((client) => client.request("counters.change", { id, op: "set", value }));
});
When("I delete/deleted the counter {string}", (world: World, name: string) => world.counters.remove(name));

Then("the counter {string} is at {int}", async (world: World, name: string, value: number) => {
  await world.time.settle();
  expect((await world.counters.now(name)).value).toBe(value);
});
Then("the counter {string} has:", (world: World, name: string, { rows }: Under) => world.counters.has(name, rows));
Then("there is no counter {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(await world.counters.named(name)).toBeNull();
});

const Page = at("screen");
Page.Given("I have the counter {string} open", async (world: World, name: string) => {
  if (!(await world.counters.named(name))) await world.counters.have(name);
  await world.windows.goTo("Counters", name);
});
Page.When("I open the counter {string}", (world: World, name: string) => world.windows.goTo("Counters", name));
