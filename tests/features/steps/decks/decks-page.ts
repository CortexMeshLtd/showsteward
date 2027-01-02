/** The Decks page: its code for a phone, a key for another app, and the rows of my Stream Deck and my Loupedeck. */
import { expect } from "vitest";
import { deviceModel } from "../../../../apps/streamdeck-plugin/src/hardware.js";
import { canBeAsked } from "../../run/asked.js";
import { settingCalled } from "../../run/by-name.js";
import { app } from "../../run/electron.js";
import { at, Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");

// ------------------------------------------------------------ the code

const seen = new WeakMap<World, { picture: string; address: string; digits: string }>();
Page.Then("the page shows a QR code, with an address and six digits below it", async (world: World) => {
  const code = await world.windows.front().pairingCode();
  seen.set(world, code);
  expect(code).toEqual({
    picture: expect.stringMatching(/^M/) as string,
    address: expect.stringMatching(/^[\d.]+:\d+$/) as string,
    digits: expect.stringMatching(/^\d{3} \d{3}$/) as string,
  });
});
Page.Then("the page shows a different code", async (world: World) => {
  const before = seen.get(world)!;
  const now = await world.windows.front().pairingCode();
  seen.set(world, now);
  expect({ picture: now.picture === before.picture, digits: now.digits === before.digits }).toEqual({ picture: false, digits: false });
});
Page.When("{string} types the code", async (world: World, name: string) => {
  const { digits } = await world.windows.front().pairingCode();
  await world.decks.device(name).types(digits.replace(" ", ""));
  await world.moment();
});
Page.When("{string} asks to be paired, with the check code {string}", async (world: World, name: string, check: string) => {
  world.decks.check = check;
  if ((await settingCalled("Web deck").get(world)) === "off") await world.windows.front().turn("Web deck", true);
  const { digits } = await world.windows.front().pairingCode();
  await world.decks.device(name).types(digits.replace(" ", ""));
  await world.moment();
});
canBeAsked<{ allow: boolean }>("Refuse the phone", "remote.pairAnswer", { is: ({ allow }) => !allow });

// ------------------------------------------------------------ a key for an app

const theKey = (world: World): Promise<string> => world.windows.front().readOnly("The app's key");
Page.Then("the page shows the key", async (world: World) => expect((await theKey(world)).length).toBeGreaterThan(20));
Page.Then("I have copied the key", async (world: World) => expect(await world.windows.front().copied()).toBe(await theKey(world)));

// ------------------------------------------------------------ the two rows

Given("my Stream Deck and my Loupedeck have never been connected", async (world: World) =>
  expect((await (await world.client()).request("remote.get", {})).localApps).toEqual([]),
);
Given("this ShowSteward is {string}", (world: World, copy: string) => {
  const installed = { "an installed copy": true, "run from its source": false }[copy];
  if (installed === undefined) throw new Error(`A ShowSteward is an installed copy or run from its source, and never "${copy}"`);
  app.isPackaged = installed;
  world.after(() => void (app.isPackaged = false));
});
const plugin = (ending: string): string[] => [`https://dl.showsteward.com/ShowSteward-${app.getVersion()}.${ending}`];
const GETS: Record<string, () => string[]> = {
  nothing: () => [],
  "this version's plugin for Elgato": () => plugin("streamDeckPlugin"),
  "this version's plugin for Loupedeck": () => plugin("lplug4"),
};
Page.Then("my browser gets {string}", (world: World, what: string) => expect(world.computer.opened).toEqual(GETS[what]!()));

/** Elgato's number for one of its models. */
const typeOf = (model: string): number => {
  const type = Array.from({ length: 14 }, (_, i) => i).find((i) => deviceModel(i) === model);
  if (type === undefined) throw new Error(`Elgato makes no "${model}"`);
  return type;
};
Given("the Stream Deck plugin {string} is connected, with {string}", async (world: World, version: string, pluggedIn: string) => {
  world.decks.streamDeck.version = version;
  await world.decks.streamDeck.isPluggedIn(
    pluggedIn.split(", and ").map((one, i) => {
      const [, model = "", keys = ""] = /^a (.+) showing (none|\d+)(?: ShowSteward buttons)?$/.exec(one) ?? [];
      return { id: String(i), type: typeOf(model), isConnected: true, keys: keys === "none" ? 0 : Number(keys) };
    }),
  );
});
When("I close the Stream Deck app", (world: World) => world.decks.streamDeck.closes());
