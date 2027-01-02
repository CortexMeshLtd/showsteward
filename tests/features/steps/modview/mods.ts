/** Who my moderators are, on Twitch and in my mod view, and what each may do there: what I choose, and take away. */
import { expect } from "vitest";
import {
  levelOfTicks,
  MOD_LEVEL_LABELS,
  MOD_TICK_INFO,
  MOD_TICKS,
  ticksOf,
  type ModEntry,
  type ModLevel,
  type ModTick,
} from "../../../../packages/protocol/src/modview.js";
import { aSwitch } from "../../run/by-name.js";
import { personCalled, PEOPLE, type Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { inMenu } from "../shared/setup.js";

const Core = at("core");

// ------------------------------------------------------------ what each may do

/** A tick, by its name in the table of the Mod view page, or in "Adjust". */
export function tickCalled(name: string): ModTick {
  const found = MOD_TICKS.find((tick) => MOD_TICK_INFO[tick].label === name || MOD_TICK_INFO[tick].short === name);
  if (!found) throw new Error(`The mod view has no tick "${name}". There are: ${MOD_TICKS.map((tick) => MOD_TICK_INFO[tick].label).join(" · ")}`);
  return found;
}
const mods = async (world: World): Promise<ModEntry[]> => (await (await world.client()).request("modView.get", {})).mods;
async function modCalled(world: World, who: Person): Promise<ModEntry> {
  const all = await mods(world);
  const mod = all.find(({ userId }) => userId === who.id);
  if (!mod) throw new Error(`${who.name} isn't among my mods. There are: ${all.map(({ name }) => name).join(" · ") || "none"}`);
  return mod;
}
const has = async (world: World, who: Person, name: string): Promise<boolean> => {
  await world.time.settle();
  return ticksOf(await modCalled(world, who)).has(tickCalled(name));
};
/** As "Adjust" does it: the ticks they have, with this one more or less; Helper or Trusted again when they are just those. */
async function tick(world: World, on: boolean, name: string, who: Person): Promise<void> {
  const [mod, one] = [await modCalled(world, who), tickCalled(name)];
  const now = ticksOf(mod);
  if (now.has(one) === on) throw new Error(`"${name}" is ${on ? "on" : "off"} for ${who.name} already`);
  const ticks = MOD_TICKS.filter((each) => (each === one ? on : now.has(each)));
  await world.does((client) =>
    client.request("modView.setMod", { userId: who.id, level: levelOfTicks(ticks), ticks, ...(on && one === "live.panic" ? { panicAllowed: true } : {}) }),
  );
}
Core.When("I turn/turned {switch} {string} for {who}", tick);
Given("{string} is {switch} for {who}", async (world: World, name: string, on: boolean, who: Person) => {
  if ((await has(world, who, name)) !== on) await tick(world, on, name, who);
});
Then("{string} is {switch} for {who}", async (world: World, name: string, on: boolean, who: Person) =>
  expect({ [name]: await has(world, who, name) }).toEqual({ [name]: on }),
);

const levelCalled = (name: string): ModLevel => {
  const found = (Object.keys(MOD_LEVEL_LABELS) as ModLevel[]).find((level) => MOD_LEVEL_LABELS[level] === name);
  if (!found) throw new Error(`The mod view has no level "${name}"`);
  return found;
};
Core.When("I make {who} {string} in my mod view", (world: World, who: Person, level: string) =>
  world.does((client) =>
    client.request("modView.setMod", { userId: who.id, level: levelCalled(level), ...(level === "Trusted" ? { panicAllowed: true } : {}) }),
  ),
);
Then("{who} is {string} in my mod view", async (world: World, who: Person, level: string) => {
  await world.time.settle();
  const mod = await modCalled(world, who);
  expect({ name: mod.name, is: mod.on ? MOD_LEVEL_LABELS[mod.level] : "Not chosen" }).toEqual({ name: who.name, is: level });
});
Then("{who} isn't switched on in my mod view", async (world: World, who: Person) => {
  await world.time.settle();
  // One who is no mod on Twitch any more is grey in the list, with no switch.
  expect((await mods(world)).filter(({ on, notAModSince }) => on && notAModSince === null).map(({ name }) => name)).not.toContain(who.name);
});

// ------------------------------------------------------------ the whole of it, on and off

aSwitch(
  "Mod view",
  async (client) => (await client.request("modView.get", {})).on,
  (client, on) => client.request("modView.setOn", { on }),
);
Core.When("I turn on the mod view for {who}", (world: World, who: Person) =>
  world.does((client) => client.request("modView.setMod", { userId: who.id, on: true })),
);
Core.When("I take the mod view away from {who}", (world: World, who: Person) => world.does((client) => client.request("modView.takeAway", { userId: who.id })));

// ------------------------------------------------------------ on Twitch

const setMod = (world: World, who: Person, is: boolean): void => void world.onTwitch.of(who).badges[is ? "add" : "delete"]("moderator");
Given("my moderators on Twitch are:", async (world: World, { rows }: Under) => {
  const names = rows.map(({ name = "" }) => personCalled(name).id);
  for (const who of Object.values(PEOPLE)) setMod(world, who, names.includes(who.id));
  await world.onTwitch.isSignedIn();
  await readAgain(world);
});
const readAgain = async (world: World): Promise<void> => {
  const { twitch } = await (await world.client()).request("modView.get", {});
  if (twitch !== "signed-out") await world.does((client) => client.request("modView.readMods", {}));
};
Given("I have no moderators on Twitch", async (world: World) => {
  for (const who of Object.values(PEOPLE)) setMod(world, who, false);
  await readAgain(world);
});
Core.When("I read the list of my moderators again", readAgain);
When("I make {who} a moderator on Twitch", async (world: World, who: Person) => {
  if (world.mods.isMod(who)) throw new Error(`${who.name} is one of my moderators already`);
  setMod(world, who, true);
  await world.time.settle();
});
/** Every way it can come to know: Twitch says so at once, or it is on the list no more. */
When("Twitch tells ShowSteward that {who} is no longer my moderator", async (world: World, who: Person) => {
  setMod(world, who, false);
  await world.happens("channel.moderator.remove", { user_id: who.id, user_login: who.login, user_name: who.name });
});
When("I remove {who} as a moderator on Twitch, and Twitch tells ShowSteward nothing", (world: World, who: Person) => setMod(world, who, false));
When("Twitch no longer lists {who} as my mod", async (world: World, who: Person) => {
  setMod(world, who, false);
  if (!world.wasClosed) await readAgain(world);
});

// ------------------------------------------------------------ what there is to do at all

/** On their pages, as ShowSteward has let them. */
Then("these moderators can do this:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const names = Object.keys(rows[0]!).filter((heading) => heading !== "what");
  const now = rows.map(({ what = "" }) => ({
    what,
    ...Object.fromEntries(names.map((name) => [name, world.mods.page(personCalled(name)).app.m.ticks.has(tickCalled(what)) ? "yes" : "no"])),
  }));
  expect(now).toEqual(rows);
  // And there is nothing else that either of them could do, but the panic button, which I am asked about.
  expect([...rows.map(({ what = "" }) => tickCalled(what)), "live.panic"].sort()).toEqual([...MOD_TICKS].sort());
});
Core.When('I turn {switch} {string} in "Add features"', async (world: World, on: boolean, name: string) => {
  const { FEATURES } = await import("../../../../packages/protocol/src/features.js");
  if (name !== "everything") return inMenu(world, name, on);
  await world.puts((client) => client.request("features.set", on ? { show: [...FEATURES], hide: [] } : { show: [], hide: [...FEATURES] }));
});
