/** My computer, and what of ShowSteward's is on it. */
import { expect } from "vitest";
import { filesWith } from "../../run/its-files.js";
import { secretsCalled } from "../../run/secrets.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { until } from "./stream.js";

// It starts with the sentence after this one that needs it, or with "I start ShowSteward".
Given("I have just installed ShowSteward", (world: World) => world.justInstalled());
When("my disk is full", (world: World) => world.diskIsFull(true));
When("my disk has room again", (world: World) => world.diskIsFull(false));
When("my PC sleeps for {time}", (world: World, ms: number) => world.time.sleeps(ms));
When("my PC goes to sleep", async (world: World) => {
  await world.core();
  world.asleep = { ms: 0 };
});
When("my PC wakes up", async (world: World) => {
  if (!world.asleep) throw new Error("My PC isn't asleep");
  const { ms } = world.asleep;
  world.asleep = null;
  // An hour, where the story doesn't say how long it was.
  await world.time.sleeps(ms || 60 * 60_000);
});
When("my computer sleeps until {string}", (world: World, when: string) => world.time.sleeps(until(world, when)));
When("the file {string} can't be read", async (world: World, name: string) => {
  // One of my own, or else one that ShowSteward keeps.
  if (world.folderNow === null || (await (await world.disk()).every(name).catch(() => [])).length === 0) return world.cannotRead(name);
  await (await world.disk()).spoil(name);
});
When("the file {string} can be read again", (world: World, name: string) => world.canReadAgain(name));
Then("the file {string} is as it was", async (world: World, name: string) => {
  await world.time.settle();
  expect(await world.isAsItWas(name)).toBe(true);
});
Then("{string} is in none of ShowSteward's files", async (world: World, words: string) => {
  await world.time.settle();
  for (const one of await secretsCalled(world, words)) expect(await filesWith(world, one)).toEqual([]);
});
const inStore = async (world: World, words: string): Promise<boolean> => {
  // A long one is kept in pieces, which come one after another.
  const kept = [...world.passwords.entries].sort(([one], [other]) => one.localeCompare(other, "en", { numeric: true })).map(([, value]) => value);
  const all = kept.join("");
  return (await secretsCalled(world, words)).some((one) => all.includes(one) || all.includes(JSON.stringify(one).slice(1, -1)));
};
Then("{string} is in my computer's secure store", async (world: World, words: string) => expect(await inStore(world, words)).toBe(true));
Then("{string} isn't in my computer's secure store", async (world: World, words: string) => expect(await inStore(world, words)).toBe(false));
