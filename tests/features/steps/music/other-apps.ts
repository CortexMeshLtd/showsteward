/** Another app on this computer that plays music, as Windows' media controls have it (run/sites-world.ts), and its sound in the mixer. */
import { expect } from "vitest";
import { Given, Then, When } from "../../run/steps.js";
import { alsoSays } from "../../run/telling.js";
import type { World } from "../../run/world.js";

Given("ShowSteward is running on {string}", async (world: World, computer: string) => {
  // What every story runs on.
  if (computer === "Windows, with its tray icon") return void (await world.core());
  if (computer === "Windows, without its tray icon") return world.tray.goesAway();
  const platform = ({ "a Mac": "darwin", Linux: "linux" } as const)[computer];
  if (!platform) throw new Error(`Say which computer "${computer}" is`);
  // It has always been on this one, so what I had there is there when it starts.
  const hadStarted = world.isRunning;
  world.options.platformForTests = platform;
  if (hadStarted) await world.closeShowSteward();
  await (hadStarted ? world.startShowSteward() : world.core());
});

Given("ShowSteward follows {string}", async (world: World, name: string) => {
  const client = await world.client();
  const { follow } = await client.request("otherApps.get", {});
  world.sites.otherApp(name);
  // It was playing when I added it, so ShowSteward knows its program too.
  const id = world.sites.idOf(name);
  await client.request("otherApps.set", { on: true, follow: [...follow, { id, name, exe: id.toLowerCase() }] });
  await world.time.settle();
});
When("{string} plays {string} by {string}", async (world: World, name: string, title: string, artist: string) => {
  world.sites.otherAppPlays(name, title, artist);
  await world.time.settle();
});
const ANOTHER = "Another app";
When("another app plays {string}", async (world: World, title: string) => {
  world.sites.otherAppPlays(ANOTHER, title, "Somebody else");
  await world.time.settle();
});
Then("the other app isn't told anything", async (world: World) => {
  await world.time.settle();
  expect(world.sites.otherApp(ANOTHER).told).toEqual([]);
});
alsoSays(async (world, name) => {
  if (name !== "Right now") return undefined;
  const { now } = await (await world.client()).request("otherApps.get", {});
  // As the Sources page puts it together (sources-format.ts).
  return [now?.playing ? `${now.title} by ${now.artist} · ${now.app}` : "nothing"];
});
