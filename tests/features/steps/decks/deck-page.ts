/** The web deck's own page, on my phone and my tablet (run/deck-page.ts): what it shows and what it asks, by itself and with my PC away. */
import { expect } from "vitest";
import type { WebDeck } from "../../run/decks.js";
import { canBeAsked } from "../../run/asked.js";
import { at, beforeWhen } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");

When("I drag {string} to {int} on my phone", async (world: World, name: string, value: number) => {
  const { screen } = world.deckPage;
  await screen.holdSlider(name, `${value}%`);
  await screen.page.mouse.up();
  await world.moment();
});
When("I swipe to {string}", (world: World, page: string) => world.deckPage.screen.swipeTo(page));

// ------------------------------------------------------------ what is on it

const firstPageOf = async (world: World, form: string): Promise<string[]> => {
  const { [form as WebDeck["form"]]: layout } = await (await world.client()).request("deck.get", {});
  return layout.pages[0]!.buttons.flatMap((button) => (button ? [button.label] : []));
};
Then("the page shows the buttons of the {string} layout", async (world: World, form: string) => {
  const both = { phone: await firstPageOf(world, "phone"), tablet: await firstPageOf(world, "tablet") };
  // Or the page could show either.
  expect(both.phone).not.toEqual(both.tablet);
  expect(await world.deckPage.screen.deckButtons()).toEqual(both[form as WebDeck["form"]]);
});
Then("the strip with chat and events is {string}", async (world: World, where: string) => expect(await world.deckPage.screen.chatStrip()).toBe(where));
Then("the page shows no deck buttons", async (world: World) => expect(await world.deckPage.screen.deckButtons()).toEqual([]));
Then("the page shows my deck buttons, with nothing pressed on the phone", async (world: World) =>
  expect(await world.deckPage.screen.deckButtons()).toEqual(await firstPageOf(world, "phone")),
);
Then("on my phone, {string} is {string}", async (world: World, name: string, look: string) =>
  expect((await world.deckPage.screen.deckButton(name)).look).toBe(look),
);
Then("the page says how far through it is", async (world: World) => {
  const { positionSec, durationSec, at: since } = await world.music.state();
  const said = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  await world.deckPage.screen.says(said(positionSec + (world.time.now() - since) / 1000));
  await world.deckPage.screen.says(said(durationSec));
});

// ------------------------------------------------------------ my PC is away, or slow

When("my phone hears nothing from my PC for {time}", (world: World, ms: number) => world.deckPage.hearsNothingFor(ms));
When("my phone hears from my PC again", (world: World) => world.deckPage.hearsAgain());
When("my PC revokes my phone", (world: World) =>
  world.does(async (client) => {
    const { clients } = await client.request("remote.get", {});
    return client.request("remote.revoke", { id: clients.find(({ name }) => name === world.decks.phone.name)!.id });
  }),
);
/** What I press just before this is said isn't answered. */
beforeWhen(/^ShowSteward doesn't answer the page$/, (world) => {
  if (world.deckPage.isShown && world.toCome[0] === "ShowSteward doesn't answer the page") world.windows.keepsAnswers();
  return Promise.resolve();
});
canBeAsked<{ value?: number }>("Run an ad", "a deck's twitch.ad", { with: ({ value }) => ({ Seconds: String(value) }) });

// ------------------------------------------------------------ pairing it

const PHONES: Record<string, string> = { iPhone: "iPhone · Safari", "Android phone": "Pixel 8 · Chrome" };
const asks = async (world: World, code = world.decks.code!): Promise<void> => {
  const { screen } = world.deckPage;
  await screen.type(code, "Pairing code");
  await screen.press("Continue");
  await screen.press("Pair this phone");
};
const pcSays = async (world: World, allow: boolean): Promise<void> => {
  const client = await world.client();
  const { asking } = (await client.request("remote.get", {})).pairing;
  expect(asking).toHaveLength(1);
  await world.does(() => client.request("remote.pairAnswer", { id: asking[0]!.id, allow }));
  // It asks my PC about once a second.
  await world.time.advance(1_500);
};
Given("a phone, {string}, is waiting for my PC to answer", async (world: World, phone: string) => {
  await world.decks.showsACode();
  await world.deckPage.open(world.decks.device(PHONES[phone]!));
  await asks(world);
});
/** With both in front of me: the code is read off the Decks page, and I am back at my PC afterwards. */
When("I type the page's code on my phone, and ask to be paired", async (world: World) => {
  const { digits } = await world.windows.front().pairingCode();
  await world.deckPage.open(world.decks.phone);
  await asks(world, digits.replace(" ", ""));
  await world.windows.show("studio");
});
Then("my phone's page says {string}", (world: World, words: string) => world.time.sees(() => world.deckPage.screen.says(words), 250, 2_000));
When("I press {string} on my phone's page", async (world: World, name: string) => {
  await world.deckPage.screen.press(name);
  await world.moment();
});
/** Without being opened again: it hears of a change by itself. */
Then("my phone's page has the button {string}", (world: World, name: string) =>
  world.time.sees(async () => expect(await world.deckPage.screen.deckButtons()).toContain(name), 250, 2_000),
);
When("my PC says no", (world: World) => pcSays(world, false));
When("it asks again, and my PC says yes", async (world: World) => {
  await world.decks.showsACode();
  await world.deckPage.screen.press("Start again");
  await asks(world);
  await pcSays(world, true);
});
