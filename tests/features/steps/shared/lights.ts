/** My lights: Philips Hue and Home Assistant, what a rule's step does to them, and what they are sent (run/lights-world.ts). */
import { expect } from "vitest";
import { HUE_ACTION, hueStepSchema, LIGHT_SWATCHES } from "../../../../packages/protocol/src/index.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("Philips Hue is connected", (world: World) => world.lights.pairs());
When("I connect Philips Hue", (world: World) => world.lights.pairs());
When("I pair/paired a new Hue Bridge with the rooms {string}", (world: World, rooms: string) => world.lights.pairs(rooms.split(", ")));
When("I connect Home Assistant", (world: World) => world.lights.signsIn());

/** `Lights: "Office", pink`: a room, and what it does; the rest as the page starts it. */
aStep(/^Lights: "(.+)", (.+)$/, async (world, room, does) => {
  const target = await world.lights.room(room);
  const colour = LIGHT_SWATCHES.find(({ name }) => name.toLowerCase() === does)?.colour;
  if (does !== "on" && does !== "off" && colour === undefined) throw new Error(`Say what lights do with "${does}", in steps/shared/lights.ts`);
  return actionStep(HUE_ACTION, hueStepSchema.parse({ target, ...(colour === undefined ? { do: does } : { do: "colour", colour }) }));
});

const asRows = (rows: Under["rows"]): Record<string, string> => Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
const one = async (world: World): Promise<Record<string, string>> => {
  const sent = await world.lights.sent();
  if (sent.length !== 1) throw new Error(`Philips Hue is sent ${sent.length} things: ${sent.map((it) => JSON.stringify(it)).join(" · ") || "nothing"}`);
  return sent[0]!;
};
Then("Philips Hue is sent:", async (world: World, { rows }: Under) => expect(await one(world)).toMatchObject(asRows(rows)));
Then("Philips Hue is sent only:", async (world: World, { rows }: Under) => expect(await one(world)).toEqual(asRows(rows)));
Then("nothing is sent to Philips Hue", async (world: World) => expect(await world.lights.sent()).toEqual([]));

// ------------------------------------------------------------ away and back

When("Philips Hue can't be reached", (world: World) => void (world.lights.bridge!.down = true));
/** And ShowSteward has seen it: it does when it next wants something of the bridge, such as its lists. */
When("Philips Hue doesn't answer", async (world: World) => {
  world.lights.bridge!.down = true;
  await world.time.during((await world.client()).request("hue.refresh", {}));
});
When("Philips Hue answers again", (world: World) => void (world.lights.bridge!.down = false));

const Page = at("screen");
const here = (world: World) => world.windows.front();
/** On Home: "Philips Hue lights", a line about it and one word for how it is. A card has the word first, and more after the line. */
Page.Then("each of them says the same as its card on Integrations", async (world: World) => {
  const names = ["Philips Hue lights", "Home Assistant"];
  const read = async (): Promise<string[]> => Promise.all(names.map(async (name) => here(world).words(await here(world).thing(name))));
  const onHome = await read();
  await world.windows.goTo("Integrations");
  const onIntegrations = await read();
  await world.windows.goTo("Home");
  names.forEach((name, i) => {
    const said = onHome[i]!.slice(name.length + 1)
      .replace(/ Open$/, "")
      .split(" ");
    const same = said.some((_, at) => at > 0 && onIntegrations[i]!.includes(`${said.slice(at).join(" ")} ${said.slice(0, at).join(" ")}`));
    if (!same) throw new Error(`Home says "${onHome[i]}", and Integrations "${onIntegrations[i]}"`);
  });
});
