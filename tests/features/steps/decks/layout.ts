/** What is on the phone's deck and on the tablet's, as the Deck layout page changes it. */
import { expect } from "vitest";
import { deckButtonFor, deckDefaults, remoteAction, type DeckButton, type DeckForm, type DeckLayout } from "../../../../packages/protocol/src/index.js";
import { at, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

export const layoutOf = async (world: World, form: string): Promise<DeckLayout> => (await (await world.client()).request("deck.get", {}))[form as DeckForm];
/** By what is on it, and by its action's whole name while nothing else has been written on it. */
export const namesOf = ({ action, input, label }: DeckButton): string[] => [
  label,
  ...(label === deckButtonFor(action, input).label ? [remoteAction(action)!.label] : []),
];
export const namesOn = ({ pages }: DeckLayout): string[] => pages.flatMap(({ buttons }) => buttons.flatMap((button) => (button ? namesOf(button) : [])));
async function change(world: World, form: DeckForm, name: string, to: Partial<DeckButton>): Promise<void> {
  const layout = await layoutOf(world, form);
  if (!namesOn(layout).includes(name)) throw new Error(`The ${form}'s deck has no "${name}". It has: ${namesOn(layout).join(" · ")}`);
  const pages = layout.pages.map((page) => ({
    ...page,
    buttons: page.buttons.map((button) => (button && namesOf(button).includes(name) ? { ...button, ...to } : button)),
  }));
  await world.does((client) => client.request("deck.set", { form, layout: { ...layout, pages } }));
}

Core.When("I change the Label of {string} to {string} on the {string} layout", (world: World, name: string, label: string, form: string) =>
  change(world, form as DeckForm, name, { label }),
);
Core.When("I put the {string} layout back to the starting set", (world: World, form: string) =>
  world.does((client) => client.request("deck.reset", { form: form as DeckForm })),
);
Then("the {string} layout has {string}", async (world: World, form: string, name: string) => expect(namesOn(await layoutOf(world, form))).toContain(name));
Then("the {string} layout has no {string}", async (world: World, form: string, name: string) =>
  expect(namesOn(await layoutOf(world, form))).not.toContain(name),
);
Then("the {string} layout is as it was when ShowSteward was new", async (world: World, form: string) =>
  expect(await layoutOf(world, form)).toEqual(deckDefaults()[form as DeckForm]),
);

/** "Ask before running" of a button on the phone's deck. */
export const asksFirst = (world: World, name: string, on: boolean): Promise<void> => change(world, "phone", name, { askFirst: on });
Core.Then("{string} is on for {string}", async (world: World, name: string, of: string) => {
  expect(name).toBe("Ask before running");
  const { pages } = await layoutOf(world, "phone");
  const buttons = pages.flatMap((page) => page.buttons.flatMap((button) => (button && namesOf(button).includes(of) ? [button] : [])));
  expect(buttons.map(({ askFirst }) => askFirst)).toEqual(buttons.map(() => true));
  expect(buttons).not.toEqual([]);
});
