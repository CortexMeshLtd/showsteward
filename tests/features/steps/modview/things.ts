/** What of mine a moderator changes: how it was before, and after what each of us did to it. */
import { expect } from "vitest";
import { type Person } from "../../run/people.js";
import { at, beforeWhen, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { giveawayCalled, haveGiveaway } from "../shared/giveaways.js";
import { haveReward, rewardCalled } from "../shared/rewards.js";
import { haveWheel, wheelCalled } from "../shared/wheels.js";
import { leavesWheel } from "../viewers/wheels.js";
import { doing } from "./does.js";

const Core = at("core");
const ask = async (world: World) => (await world.client()).request.bind(await world.client());

// ------------------------------------------------------------ each of them, by its name

interface Thing {
  is: (world: World) => Promise<unknown>;
  /** Something of it that I change. */
  change: (world: World) => Promise<unknown>;
  /** What a moderator would do to it: a row of "does this in my mod view". */
  hers: Record<string, string>;
}
const wheel = (name: string): Thing => ({
  is: async (world) => (await wheelCalled(world, name)).wheel,
  change: async (world) => {
    const { wheel: it, rev } = await wheelCalled(world, name);
    const mine = { id: "wc-choicemine", label: "Mine", shares: 1, off: false };
    await world.does((client) => client.request("wheels.save", { rev, wheel: { ...it, choices: [...it.choices, mine] } }));
  },
  hers: { what: "Add a choice", with: `${name}, "Dance"` },
});
const reward = (title: string): Thing => ({
  is: async (world) => {
    const { happens: _, ...its } = await rewardCalled(world, title);
    return its;
  },
  change: async (world) => {
    const {
      title: name,
      prompt,
      colour,
      userInput,
      enabled,
      paused,
      cooldownSeconds,
      maxPerStream,
      maxPerUserPerStream,
      skipQueue,
      id,
      cost,
    } = await rewardCalled(world, title);
    const its = { title: name, cost: cost + 50, prompt, colour, userInput, enabled, paused, cooldownSeconds, maxPerStream, maxPerUserPerStream, skipQueue };
    await world.does((client) => client.request("rewards.save", { id, reward: its, happens: { animation: null, chat: null } }));
  },
  hers: { what: "Change a reward's price", with: `${title}, 700` },
});
const quote = (number: number): Thing => {
  const its = async (world: World) => {
    const { quotes } = await (await ask(world))("quotes.list", { find: "", order: "number", limit: 20_000 });
    return quotes.find(({ id }) => id === number)!;
  };
  return {
    is: its,
    change: async (world) => {
      const { by, game, at: when } = await its(world);
      await world.does((client) => client.request("quotes.edit", { id: number, text: "As I put it", by, game, at: when }));
    },
    hers: { what: "Change a quote", with: `${number}, "As she put it"` },
  };
};
const THINGS: Record<string, Thing> = {
  "the games' settings": {
    is: async (world) => (await (await ask(world))("games.get", {})).settings,
    change: async (world) => {
      const { settings } = await (await ask(world))("games.get", {});
      const { slots } = settings;
      await world.does((client) =>
        client.request("games.save", { settings: { ...settings, slots: { ...slots, bets: { ...slots.bets, max: slots.bets.max - 1 } } } }),
      );
    },
    hers: { what: "Change the most for Slots", with: "100" },
  },
  "my title": {
    is: (world) => Promise.resolve(world.stats.state.title),
    change: (world) => world.changeChannel({ title: "As I put it" }),
    hers: { what: "Change the title", with: "As she put it" },
  },
};
export const myWheels = async (world: World): Promise<unknown> => (await (await ask(world))("wheels.get", {})).wheels.map(({ wheel: it }) => it);
const MANY: Record<string, (world: World) => Promise<unknown>> = {
  "my quotes": async (world) => (await (await ask(world))("quotes.list", { find: "", order: "number", limit: 20_000 })).quotes,
  "the games' settings": THINGS["the games' settings"]!.is,
  "the channel rewards": async (world) => (await (await ask(world))("rewards.list", {})).rewards.map(({ happens: _, ...its }) => its),
  "my wheels": myWheels,
};
const giveaway = (name: string): Thing => ({
  is: (world) => giveawayCalled(world, name),
  change: async (world) => {
    const its = await giveawayCalled(world, name);
    await world.does((client) => client.request("giveaways.save", { giveaway: { ...its, prize: "As I put it" }, base: its.version }));
  },
  hers: { what: "Change the prize of a giveaway", with: `"${name}", "As she put it"` },
});
function thing(name: string): Thing {
  const [, kind, called = ""] = /^(the wheel|the channel reward|the giveaway|quote) (.+)$/.exec(name) ?? [];
  if (kind === "the giveaway") return giveaway(called);
  if (kind === "the wheel") return wheel(called);
  if (kind === "the channel reward") return reward(called);
  if (kind === "quote") return quote(Number(called));
  const one = THINGS[name];
  if (!one) throw new Error(`Say what "${name}" is, in steps/modview/things.ts. There are: ${Object.keys(THINGS).join(" · ")}`);
  return one;
}

// ------------------------------------------------------------ as I left it

const left = new WeakMap<World, Map<string, unknown>>();
export const leaves = (world: World, name: string, is: unknown): void => {
  const all = left.get(world) ?? new Map<string, unknown>();
  left.set(world, all.set(name, structuredClone(is)));
};
const leftIt = (world: World, name: string): unknown => {
  const all = left.get(world);
  if (!all?.has(name)) throw new Error(`Nothing has looked at how "${name}" was`);
  return all.get(name);
};
beforeWhen(/^"(.*)" are as I left them$/, async (world, name) => {
  // As it was before all of it.
  if (!left.get(world)?.has(name) && world.isRunning) leaves(world, name, await many(name)(world));
});
const many = (name: string): ((world: World) => Promise<unknown>) => {
  const one = MANY[name];
  if (!one) throw new Error(`Say what "${name}" are, in steps/modview/things.ts. There are: ${Object.keys(MANY).join(" · ")}`);
  return one;
};
Then("{string} are as I left them", async (world: World, name: string) => {
  await world.time.settle();
  expect(await many(name)(world)).toEqual(leftIt(world, name));
});
Then("{string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  expect(await thing(name).is(world)).toEqual(leftIt(world, name));
});
const changes = async (world: World, name: string): Promise<void> => {
  const was = await thing(name).is(world);
  await thing(name).change(world);
  await world.time.settle();
  const is = await thing(name).is(world);
  expect(is, `${name} is as it was: ${world.answered.join(" ")}`).not.toEqual(was);
  leaves(world, name, is);
};
Core.When("I change {string}", changes);
Core.When("I change the wheel {string}", async (world: World, name: string) => {
  await changes(world, `the wheel ${name}`);
  leavesWheel(world, (await wheelCalled(world, name)).wheel);
});

// ------------------------------------------------------------ as she has it open

const open = new WeakMap<World, { who: Person; row: Record<string, string>; it: Awaited<ReturnType<typeof doing>> }>();
Given("{who} has {string} open to change", async (world: World, who: Person, name: string) => {
  const [, kind, called = ""] = /^(the channel reward|the giveaway|quote) (.+)$/.exec(name) ?? [];
  if (kind === "the channel reward") await haveReward(world, called);
  if (kind === "the giveaway") await haveGiveaway(world, called);
  if (name === "the games' settings") {
    const { settings } = await (await ask(world))("games.get", {});
    await world.puts((client) => client.request("games.save", { settings: { ...settings, slots: { ...settings.slots, on: true } } }));
  }
  if (kind === "quote") {
    const client = await world.client();
    for (let i = 1; i <= Number(called); i++) await client.request("quotes.add", { text: `Quote ${i}`, by: "", game: "", at: null });
  }
  await world.time.settle();
  const row = thing(name).hers;
  open.set(world, { who, row, it: await doing(world, who, row) });
});
When("{who} saves her change", async (world: World, who: Person) => {
  const has = open.get(world);
  if (has?.who.id !== who.id || "onTwitch" in has.it) throw new Error(`${who.name} has nothing open to change`);
  const page = await world.mods.isIn(who);
  await world.time.during(page.sends(has.it));
  await world.time.settle();
});

// ------------------------------------------------------------ my wheels and rewards

const isOn = async (world: World, name: string): Promise<void> => {
  await world.time.settle();
  expect({ name, on: (await wheelCalled(world, name)).wheel.on }).toEqual({ name, on: true });
};
Given("the wheel {string} is on", async (world: World, name: string) => {
  await haveWheel(world, name);
  await isOn(world, name);
});
Then("the wheel {string} is on", isOn);
Then("the wheel {string} is off", async (world: World, name: string) => {
  await world.time.settle();
  expect({ name, on: (await wheelCalled(world, name)).wheel.on }).toEqual({ name, on: false });
});
const wheelNames = async (world: World): Promise<string[]> => {
  await world.time.settle();
  return (await (await ask(world))("wheels.get", {})).wheels.map(({ wheel: it }) => it.name);
};
Then("there is no wheel {string}", async (world: World, name: string) => expect(await wheelNames(world)).not.toContain(name));
Then("I have the wheel {string}", async (world: World, name: string) => expect(await wheelNames(world)).toContain(name));
export const choicesOf = async (world: World, name: string): Promise<string[]> => (await wheelCalled(world, name)).wheel.choices.map(({ label }) => label);
Then("the wheel {string} doesn't have {string}", async (world: World, name: string, choice: string) => {
  await world.time.settle();
  expect(await choicesOf(world, name)).not.toContain(choice);
});
/** What a moderator last put in it, and so has of it after. */
const theirs = new WeakMap<World, Map<string, string[]>>();
export const puts = (world: World, who: Person, name: string, choices: string[]): void => {
  const all = theirs.get(world) ?? new Map<string, string[]>();
  theirs.set(world, all.set(`${who.id} ${name}`, choices));
};
Then("the wheel {string} is as {who} left it", async (world: World, name: string, who: Person) => {
  await world.time.settle();
  const has = theirs.get(world)?.get(`${who.id} ${name}`);
  if (!has) throw new Error(`${who.name} has done nothing to the wheel "${name}"`);
  expect(await choicesOf(world, name)).toEqual(has);
});
Given("I have the channel rewards {string} and {string}, for {int} points each", async (world: World, one: string, other: string, cost: number) => {
  for (const title of [one, other]) await haveReward(world, title, [{ what: "Cost", is: String(cost) }]);
});
Then("quote {int} is {string}", async (world: World, number: number, words: string) => {
  await world.time.settle();
  expect(await quote(number).is(world)).toMatchObject({ text: words });
});
Given("viewers may bet up to {int} Coins on {string}", async (world: World, most: number, game: string) => {
  expect(game).toBe("Slots");
  const { settings } = await (await ask(world))("games.get", {});
  const { slots } = settings;
  await world.puts((client) => client.request("games.save", { settings: { ...settings, slots: { ...slots, on: true, bets: { ...slots.bets, max: most } } } }));
});
Then("viewers may bet up to {int} Coins on {string}", async (world: World, most: number, game: string) => {
  expect(game).toBe("Slots");
  await world.time.settle();
  expect((await (await ask(world))("games.get", {})).settings.slots.bets.max).toBe(most);
});

// ------------------------------------------------------------ words my channel blocks

/** They were blocked before ShowSteward started, which is when it reads them. */
Given("my channel blocks {int} words and phrases, one of them {string}", async (world: World, count: number, one: string) => {
  for (let i = 1; i < count; i++) world.onTwitch.blocks(`word number ${i}`);
  world.onTwitch.blocks(one);
  if (world.isRunning) await world.keepInstead("mod-view", (kept) => kept);
});
Given("my channel blocks {int} words and phrases", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) world.onTwitch.blocks(`word number ${i}`);
  if (world.isRunning) await world.keepInstead("mod-view", (kept) => kept);
});
Then("my channel blocks {int} words and phrases", async (world: World, count: number) => {
  await world.time.settle();
  expect(world.onTwitch.blocked.size).toBe(count);
});
Given("my channel blocks {string}", (world: World, word: string) => void world.onTwitch.blocks(word));
Then("my channel blocks {string}", async (world: World, word: string) => {
  await world.time.settle();
  expect([...world.onTwitch.blocked.values()]).toContain(word);
});
