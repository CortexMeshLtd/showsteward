/** Goal bars by the words on their page: what one counts, how far it is, and which campaign it follows. What viewers see of one is the overlay's. */
import { expect } from "vitest";
import { GOAL_SERVICE_CHOICES } from "../../../../apps/desktop/src/renderer/overlays/charity-goal-format.js";
import {
  GOAL_COUNTS,
  GOAL_COUNTS_WORDS,
  GOAL_WHEN_REACHED,
  GOAL_WHEN_REACHED_WORDS,
  goalCountsOf,
  type PlayerWidget,
} from "../../../../packages/protocol/src/index.js";
import { SINGLE_GIFT_WAIT_MS } from "../../../../packages/core/src/twitch-events/gifts.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

type Row = Record<string, unknown>;
const SIGNS: Record<string, string> = { "£": "GBP", "€": "EUR", US$: "USD", CA$: "CAD" };
/** "£352.50" is money, "90" is a number. */
function amountOf(words: string): { value: number; currency?: string } {
  const [, sign, value = ""] = /^(£|€|US\$|CA\$)?([\d,.]+)$/.exec(words) ?? [];
  if (value === "") throw new Error(`"${words}" is no amount`);
  return { value: Number(value.replaceAll(",", "")), ...(sign ? { currency: SIGNS[sign]! } : {}) };
}
const chosen = <T extends string>(ids: readonly T[], labels: Readonly<Record<T, string>>, words: string): T | undefined =>
  ids.find((id) => labels[id] === words);
const oneOf = (all: Record<string, string>, words: string): string => {
  const found = all[words];
  if (found === undefined) throw new Error(`There is no "${words}". There are: ${Object.keys(all).join(" · ")}`);
  return found;
};

/** What each setting saves, by its name on the page. */
const SETTINGS: Record<string, (world: World, to: string) => Row | Promise<Row>> = {
  Counts: async (world, to) => {
    const counts = chosen(GOAL_COUNTS, GOAL_COUNTS_WORDS, to);
    if (counts) return { counts, ...(counts === "donations" ? { currency: "GBP" } : {}) };
    const { counters } = await (await world.client()).request("counters.list", {});
    const counter = counters.find(({ name }) => name === to);
    if (!counter)
      throw new Error(
        `A goal bar can't count "${to}". It can count: ${[...Object.values(GOAL_COUNTS_WORDS), ...counters.map(({ name }) => name)].join(" · ")}`,
      );
    return { counts: "counter", counter: counter.id };
  },
  Money: (_world, currency) => ({ currency }),
  "So far": (_world, to) => {
    const { value, currency } = amountOf(to);
    return { current: value, ...(currency ? { currency } : {}) };
  },
  Target: (_world, to) => {
    const { value, currency } = amountOf(to);
    return { target: value, ...(currency ? { currency } : {}) };
  },
  "When it's reached": (_world, to) => {
    const when = chosen(GOAL_WHEN_REACHED, GOAL_WHEN_REACHED_WORDS, to);
    if (!when) throw new Error(`There is no "${to}". There are: ${Object.values(GOAL_WHEN_REACHED_WORDS).join(" · ")}`);
    return { whenReached: when };
  },
  "Which campaign": (_world, to) => {
    const choice = GOAL_SERVICE_CHOICES.find(({ label }) => label === to);
    if (!choice) throw new Error(`There is no "${to}". There are: ${GOAL_SERVICE_CHOICES.map(({ label }) => label).join(" · ")}`);
    return { follows: "charity", service: choice.value };
  },
  "No campaign running": (_world, to) => ({ whenNone: oneOf({ "Hide the bar": "hide", "Keep the last one": "keep" }, to) }),
  // On a bar that follows a campaign, a name of my own is a choice first.
  Name: (_world, to) => ({ nameFrom: "own", label: to }),
};

/** The layout every scene has. */
const mainLayout = async (world: World): Promise<string> => (await (await world.client()).request("overlayLayouts.get", {})).defaultLayout;
/** Its name for the story, which isn't always the one on stream: that may be the campaign's. */
const bars = new WeakMap<World, Map<string, string>>();
async function bar(world: World, name: string): Promise<PlayerWidget> {
  const id = bars.get(world)?.get(name);
  const { layout } = await (await world.client()).request("overlayLayout.get", { layout: await mainLayout(world) });
  const found = layout.widgets.find((widget) => widget.id === id);
  if (!found) throw new Error(`I have no goal bar "${name}"`);
  return found;
}
async function change(world: World, name: string, { rows }: Under): Promise<void> {
  const { id } = await bar(world, name);
  const layout = await mainLayout(world);
  for (const { what = "", is = "" } of rows) {
    const setting = SETTINGS[what];
    if (!setting) throw new Error(`A goal bar has no "${what}". It has: ${Object.keys(SETTINGS).join(" · ")}`);
    const saved = await setting(world, is);
    // "Whichever is connected" is no service at all.
    const remove = Object.keys(saved).filter((key) => saved[key] === "");
    const props = Object.fromEntries(Object.entries(saved).filter(([key]) => !remove.includes(key)));
    await world.does((client) => client.request("overlayWidgets.setProps", { layout, id, props, merge: true, remove }));
  }
}
async function make(world: World, name: string, under: Under): Promise<void> {
  const client = await world.client();
  const layout = await mainLayout(world);
  const { widget } = await client.request("overlayLayout.add", { layout, widget: { type: "goal" } });
  bars.set(world, (bars.get(world) ?? new Map<string, string>()).set(name, widget.id));
  await client.request("overlayWidgets.setProps", { layout, id: widget.id, props: { label: name }, merge: true });
  await change(world, name, under);
}
Given("I have the goal {string}, with:", make);
/** For a sentence that says all of one at once. */
export const hasBar = (world: World, name: string, rows: Under["rows"]): Promise<void> => make(world, name, { rows } as Under);
export const isBar = (world: World, name: string): boolean => bars.get(world)?.has(name) ?? false;
/** "£0 of £100": what it counts up to now, and its target. Whatever still moves it has had the time. */
export async function barIs(world: World, name: string, total: string): Promise<void> {
  await world.time.advance(SINGLE_GIFT_WAIT_MS);
  const { props } = await bar(world, name);
  const [current, target] = total.split(" of ").map((said) => amountOf(said).value);
  expect({ current: props.current, target: props.target }).toEqual({ current, target });
}
When("I make the goal {string}, with:", make);
When("I change the goal {string} to have:", change);

Then("the goal {string} is at {int}", async (world: World, name: string, value: number) => {
  // Twitch says a gift twice, and ShowSteward waits for the second before it counts either.
  await world.time.advance(SINGLE_GIFT_WAIT_MS);
  const { props } = await bar(world, name);
  if (goalCountsOf(props) !== "counter") return expect(props.current).toBe(value);
  // One that follows a counter has no number of its own.
  const { counters } = await (await world.client()).request("counters.list", {});
  expect(counters.find(({ id }) => id === props.counter)?.value).toBe(value);
});
/** On the page of its layout, as I would: its settings are open once it is there. */
at("screen").When("I make a new goal bar in the layout {string}", async (world: World, layout: string) => {
  await world.windows.goTo("Overlay layouts");
  const screen = world.windows.front();
  await screen.choose(layout);
  await screen.press("Add widget");
  await screen.press("Goal bar");
});
