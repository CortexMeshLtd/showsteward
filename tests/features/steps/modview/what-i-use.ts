/** What of ShowSteward I use, as far as it decides what a moderator can do. */
import { expect } from "vitest";
import { FEATURES } from "../../../../packages/protocol/src/features.js";
import { REMOTE_ACTIONS } from "../../../../packages/protocol/src/remote-actions.js";
import { MOD_TICKS } from "../../../../packages/protocol/src/modview.js";
import { settingCalled } from "../../run/by-name.js";
import { at, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { mixerIs } from "../shared/mixer.js";
import { haveShow } from "../shared/my-show.js";
import { haveWheel } from "../shared/wheels.js";

const Screen = at("screen");

/** The button of my phone's deck that does this, put there when there is none. */
async function onMyDeck(world: World, name: string, forMods: boolean): Promise<void> {
  const client = await world.client();
  const { phone } = await client.request("deck.get", {});
  const action = REMOTE_ACTIONS.find(({ label }) => label === name);
  if (!action) throw new Error(`A deck has nothing called "${name}"`);
  let there = false;
  const pages = phone.pages.map((page) => ({
    ...page,
    buttons: page.buttons.map((button) => {
      if (button?.action !== action.id) return button;
      there = true;
      const { forMods: _, ...rest } = button;
      return { ...rest, ...(forMods ? { forMods: true } : {}) };
    }),
  }));
  if (!there)
    pages.push({
      ...{ id: "formods", name: "Mods", icon: "grid", kind: "buttons", tiles: false, scenes: false, sliders: false },
      buttons: [
        {
          action: action.id,
          input: {},
          label: action.label.slice(0, 24),
          icon: "skip",
          colour: "grey",
          askFirst: false,
          showState: false,
          ...(forMods ? { forMods: true } : {}),
        },
      ],
    } as never);
  await world.puts((asks) => asks.request("deck.set", { form: "phone", layout: { ...phone, pages } }));
}
Given('"Mods can press this" is {switch} for {string}', (world: World, on: boolean, name: string) => onMyDeck(world, name, on));
at("core").When('I turn {switch} "Mods can press this" for {string}', (world: World, on: boolean, name: string) => onMyDeck(world, name, on));

Given("I use everything a moderator can have a part in", async (world: World) => {
  await world.onTwitch.isSignedIn();
  await world.puts((client) => client.request("features.set", { show: [...FEATURES], hide: [] }));
  for (const name of ["Links", "Slots"]) await settingCalled(name).set(world, "on");
  await world.puts((client) => client.request("points.save", { on: true }));
  await haveWheel(world, "Forfeits");
  await world.puts((client) => client.request("counters.create", { name: "Deaths", chat: { enabled: false } }));
  await haveShow(world, "Friday");
  await mixerIs(world, true);
  await onMyDeck(world, "Skip this alert", true);
  await world.time.settle();
  expect(MOD_TICKS.length).toBeGreaterThan(0);
});

// ------------------------------------------------------------ the Mod view page of mine

Given("Twitch hasn't answered for an hour", async (world: World) => {
  await world.onTwitch.isSignedIn();
  await world.client();
  await world.time.settle();
  await world.onTwitch.isAway();
  await world.time.advance(3_600_000);
});
/** The relay is on this computer here: its address stands where showsteward.com is. */
const ofMine = async (world: World): Promise<string> => {
  const { link } = await (await world.client()).request("modView.get", {});
  if (!link) throw new Error("There is no link for my mods");
  return link;
};
Screen.Then("the page has my mods' link, {string}", async (world: World, shown: string) => {
  await world.time.settle();
  const { host } = new URL(await ofMine(world));
  await world.windows.front().says(shown.replace("showsteward.com", host));
});
Screen.Then("I have copied my mods' link", async (world: World) => expect(await world.windows.front().copied()).toBe(await ofMine(world)));
