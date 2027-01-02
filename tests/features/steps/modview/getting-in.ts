/** Who gets no further than the door, and what they can find out there. */
import { expect } from "vitest";
import { ME, personCalled, type Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { whereIs } from "./page.js";

When("{who}, who is {string}, signs in to my mod view", async (world: World, who: Person, level: string) => {
  const { mods } = await (await world.client()).request("modView.get", {});
  const mod = mods.find(({ userId }) => userId === who.id);
  expect({ name: mod?.name, on: mod?.on }).toEqual({ name: who.name, on: level !== "Not chosen" });
  await world.mods.opens(who);
});

// ------------------------------------------------------------ nobody finds out who uses it

Given("{who} is a moderator in my channel and in OtherStreamer's", (world: World, who: Person) => {
  world.mods.alsoMods.set(who.id, [personCalled("OtherStreamer")]);
  expect(world.mods.isMod(who)).toBe(true);
});
Given("{who} has never turned on the mod view", async (world: World, owner: Person) => {
  // Mine is there, so that only one of the two is not.
  await world.puts((client) => client.request("modView.setOn", { on: true }));
  expect((await world.mods.relay()).channels.keeps(owner.login)).toEqual({});
});
/** What the relay gave each, and what the page made of it, with the channel's own name taken out. */
const answers = new WeakMap<World, string[]>();
When("{who} signs in to my mod view and to OtherStreamer's", async (world: World, who: Person) => {
  const said: string[] = [];
  const { mods } = world;
  for (const channel of [ME, personCalled("OtherStreamer")]) {
    const heard = mods.answered.length;
    await mods.opens(who, { at: `/mods/${channel.login}`, newTab: true });
    const page = mods.page(who);
    const nameless = (text: string): string => text.replaceAll(channel.name, "[channel]").replaceAll(channel.login, "[channel]");
    said.push(nameless([whereIs(page), page.words, ...mods.answered.slice(heard)].join("\n")));
  }
  answers.set(world, said);
});
Then("{who} gets the same answer from both", (world: World, who: Person) => {
  const [mine, theirs] = answers.get(world)!;
  expect(mine, `${who.name} was let in`).toMatch(/^turned away/);
  expect(theirs).toBe(mine);
});

// ------------------------------------------------------------ a sign-in taken to another device

const SOMEBODY = "somebody_else";
When("somebody uses a copy of {who}'s sign-in on another device", async (world: World, who: Person) => {
  await world.mods.isIn(who);
  const hers = (await world.mods.browser(who, "phone")).tab;
  const other = await world.mods.browser(personCalled(SOMEBODY), "computer");
  // All that her tab keeps of it. The key of her device can't be copied out of it.
  for (const [key, value] of hers.kept) other.tab.kept.set(key, value);
  await other.tab.goes(`/mods/${ME.login}`);
  await world.time.settle();
});
Then("they are turned away", async (world: World) => {
  await world.time.settle();
  const page = (await world.mods.browser(personCalled(SOMEBODY), "computer")).tab.open;
  expect(whereIs(page), page.words).toBe("sign-in");
  expect(page.app.m.views).toEqual({});
});
