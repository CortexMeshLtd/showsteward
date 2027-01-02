/** Pressing something on what isn't a page of ShowSteward's: my keyboard, my phone's deck, my Stream Deck, my Loupedeck (run/decks.ts). */
import { expect } from "vitest";
import { place } from "../../run/by-name.js";
import { keysOf, type Decks, type Face } from "../../run/decks.js";
import { at, Given, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { commandDoes } from "./reaching-out.js";

export type Pressed = (decks: Decks) => { press: (words: string) => Promise<void> };
const THINGS: Record<string, Pressed> = {
  "my keyboard, with another program in front": ({ keyboard }) => keyboard,
  "my keyboard": ({ keyboard }) => keyboard,
  "my phone's deck": ({ phone }) => phone,
  "my phone": ({ phone }) => phone,
  "my tablet": ({ tablet }) => tablet,
  // Where a story doesn't say which: the web deck, which everybody has.
  "my deck": ({ phone }) => phone,
  "my Stream Deck": ({ streamDeck }) => streamDeck,
  "my Loupedeck": ({ loupedeck }) => loupedeck,
};
word("deck", THINGS);
for (const [words, it] of Object.entries(THINGS)) place(words, (world, name) => it(world.decks).press(name));

When("I press my hotkey {string}", (world: World, name: string) => world.decks.keyboard.press(name));
When("I press/pressed {string} on {deck}", (world: World, name: string, it: Pressed) => it(world.decks).press(name));
When("I press {string} on {deck} {int} times", async (world: World, name: string, it: Pressed, times: number) => {
  for (let i = 0; i < times; i++) await it(world.decks).press(name);
});
/** One I have set for this, by its name on the Hotkeys page. */
When("I press the hotkey {string}", (world: World, name: string) => world.decks.keyboard.press(name));
/** "Ctrl + Shift + R": whatever has these keys. */
When("I use the hotkey {string}", (world: World, keys: string) => world.decks.keyboard.useWhatIsThere(keysOf(keys)));
When("I use the hotkey {string} {int} times", (world: World, keys: string, times: number) => world.decks.keyboard.taps(keysOf(keys), times));
When("I hold the hotkey {string} for {time}", (world: World, keys: string, ms: number) => world.decks.keyboard.holds(keysOf(keys), ms));

// ------------------------------------------------------------ which hotkeys there are

Given("these hotkeys are set:", async (world: World, { rows }: Under) => {
  const { keyboard } = world.decks;
  for (const { hotkey = "", keys = "" } of rows) await keyboard.set(hotkey, keys);
  expect(await keyboard.all()).toEqual(expect.arrayContaining(rows));
});
Then("these hotkeys are set:", async (world: World, { rows }: Under) => {
  const all = await world.decks.keyboard.all();
  expect(rows.map(({ hotkey }) => all.find((one) => one.hotkey === hotkey) ?? { hotkey, keys: "there is no such hotkey" })).toEqual(rows);
});
When("I set the hotkey {string} to {string}", (world: World, name: string, keys: string) => world.decks.keyboard.set(name, keys));
When("I clear the hotkey {string}", (world: World, name: string) => world.decks.keyboard.clear(name));
When("I reset every hotkey", (world: World) => world.does((client) => client.request("hotkeys.reset", {})));
Then("there is no hotkey {string}", async (world: World, name: string) =>
  expect((await world.decks.keyboard.all()).map(({ hotkey }) => hotkey)).not.toContain(name),
);

// ------------------------------------------------------------ held, and let go

type Held = (decks: Decks) => { hold: (words: string) => Promise<void>; letGo: (words: string) => Promise<void> };
word<Held>("holding", { "my phone": ({ phone }) => phone, "my Stream Deck": ({ streamDeck }) => streamDeck });
When("I hold down {string} on {holding}", (world: World, name: string, it: Held) => it(world.decks).hold(name));
When("I let go of {string} on {holding}", (world: World, name: string, it: Held) => it(world.decks).letGo(name));

// ------------------------------------------------------------ what is on them, and how it looks

/** On the Deck layout page. */
at("screen").When("I put {string} on an empty place", async (world: World, action: string) => {
  const { page } = world.windows.front();
  await page.locator(".dke-preview [role=grid] .key-btn.empty").first().click();
  await page.getByRole("button", { name: `Put "${action}" on a button`, exact: true }).click();
  await world.moment();
});

Given("my phone's deck has the buttons:", async (world: World, { rows }: Under) => {
  for (const { button = "", "its command's step": step = "" } of rows) if (step) await commandDoes(world, button, step);
  await world.decks.phone.hasButtons(rows.map(({ "its command's step": _, ...row }) => row));
});
Given("my Stream Deck has the keys:", (world: World, { rows }: Under) => world.decks.streamDeck.hasKeys(rows));
Then("my phone is told {string}", (world: World, words: string) => expect(world.decks.phone.told).toBe(words));
Given("my phone is paired", (world: World) => world.decks.phone.connected());
Given("my tablet is paired", (world: World) => world.decks.tablet.connected());

type Shows = (decks: Decks, name: string) => Face | Promise<Face>;
const SHOWS: Record<string, Shows> = {
  "my phone": ({ phone }, name) => phone.face(name),
  "my tablet": ({ tablet }, name) => tablet.face(name),
  "my Stream Deck": ({ streamDeck }, name) => streamDeck.face(name),
};
/** Long enough for the Stream Deck to have found ShowSteward again. */
const SOON = 5_000;
for (const [deck, shows] of Object.entries(SHOWS)) {
  Then(`on ${deck}, {string} is {string}`, (world: World, name: string, look: string) =>
    world.time.sees(async () => expect({ [name]: (await shows(world.decks, name)).look }).toEqual({ [name]: look }), 100, SOON),
  );
  Then(`on ${deck}, {string} says {string}`, (world: World, name: string, words: string) =>
    world.time.sees(async () => expect({ [name]: (await shows(world.decks, name)).says }).toEqual({ [name]: words }), 100, SOON),
  );
}
Then("on my Stream Deck, {string} has {string}", (world: World, name: string, what: string) =>
  world.time.sees(() => expect({ [name]: world.decks.streamDeck.face(name).has }).toEqual({ [name]: expect.arrayContaining([what]) as string[] }), 100, SOON),
);
