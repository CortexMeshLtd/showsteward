/** How viewers earn points, and what I change on the Points page. What somebody has is in steps/shared/coins.ts. */
import { expect } from "vitest";
import type { PointsCommand, PointsCommandWho, PointsCurrency, PointsLine } from "../../../../packages/protocol/src/index.js";
import { setting } from "../../run/by-name.js";
import { isOn, listed } from "../../run/fields.js";
import { newPersonCalled, personCalled, type Person } from "../../run/people.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { currency as haveCurrency, earn } from "../shared/coins.js";

Given("watching earns nothing", (world: World) => earn(world, (now) => ({ ...now, amount: 0 })));

const theFirst = async (world: World): Promise<PointsCurrency> => (await (await world.client()).request("points.get", {})).currencies[0]!;
setting("Watching", {
  get: async (world) => {
    const { amount, everyMinutes } = (await theFirst(world)).earn;
    return `${amount} every ${everyMinutes} minutes`;
  },
  set: async (world, to) => {
    const [, amount, minutes] = /^(\d+) every (\d+) minutes$/.exec(to) ?? [];
    if (!amount) throw new Error(`Watching earns such as "15 every 10 minutes", and not "${to}"`);
    const first = await theFirst(world);
    const currency = { ...first, earn: { ...first.earn, amount: Number(amount), everyMinutes: Number(minutes) } };
    return (await world.client()).request("points.saveCurrency", { currency });
  },
});

// ------------------------------------------------------------ the chat commands

/** By the words of the Points page, with what each answers when it has worked. */
const COMMANDS: Record<string, [PointsCommand, PointsLine]> = { "How many": ["points", "points"], Give: ["give", "gave"], Set: ["set", "set"] };
/** Mods, and me, are the only ones who ever can use the rest. */
const WHO: Record<string, PointsCommandWho> = { Everyone: "everyone", Followers: "followers", Mods: "everyone" };
Given("I changed how the points commands work to:", async (world: World, { rows }: Under) => {
  await world.puts((client) => client.request("points.save", { on: true }));
  const first = await theFirst(world);
  const { commands } = first;
  const { lines } = await (await world.client()).request("points.get", {});
  for (const { command = "", name = "", "who can use it": who = "", switched = "", says = "" } of rows) {
    const [which, line] = COMMANDS[command] ?? [];
    if (!which || !line || !WHO[who]) throw new Error(`Say what "${command}" for "${who}" is, in steps/viewers/points.ts`);
    commands[which] = { word: name.slice(1), who: WHO[who], on: isOn(switched) };
    lines[line] = says;
  }
  await world.puts((client) => client.request("points.saveCurrency", { currency: { ...first, commands } }));
  await world.puts((client) => client.request("points.save", { lines }));
});

// ------------------------------------------------------------ the currencies

Given("I have the currencies {string}", async (world: World, names: string) => {
  for (const name of listed(names)) await haveCurrency(world, name);
});
When("I delete the currency {string}", async (world: World, name: string) => {
  const id = await currencyId(world, name);
  await world.does((client) => client.request("points.removeCurrency", { currency: id }));
});
Then("my currencies are {string}", async (world: World, names: string) => {
  const { currencies } = await (await world.client()).request("points.get", {});
  expect(currencies.map(({ name }) => name)).toEqual(listed(names));
});

// ------------------------------------------------------------ people who change their names

When("{who} changes their name to {string}", (world: World, who: Person, name: string) => world.onTwitch.isCalled(who, name));
When("somebody new takes the name {string}", (world: World, name: string) => world.after(newPersonCalled(name)));
/** Under the name they have since. */
for (const name of ["the new Kettle_Kat", "KettleKat2"])
  When(`${name} says {string} in chat`, (world: World, text: string) => world.says(personCalled(name), text));

// ------------------------------------------------------------ what I change of what they have

const currencyId = async (world: World, name: string): Promise<string> => {
  const { currencies } = await (await world.client()).request("points.get", {});
  const found = currencies.find((one) => one.name === name);
  if (!found) throw new Error(`I have no "${name}". There are: ${currencies.map((one) => one.name).join(" · ")}`);
  return found.id;
};
const changes = (how: "remove" | "set") => async (world: World, who: Person, amount: number, name: string) => {
  const currency = await currencyId(world, name);
  await world.does((client) => client.request("points.change", { currency, who: { id: who.id, login: who.login, name: who.name }, how, amount }));
};
When("I take {count} {currency} from {who}", (world: World, amount: number, name: string, who: Person) => changes("remove")(world, who, amount, name));
When("I set {who}'s {currency} to {count}", (world: World, who: Person, name: string, amount: number) => changes("set")(world, who, amount, name));
When("I reset everyone's {currency}", async (world: World, name: string) => {
  const currency = await currencyId(world, name);
  await world.does((client) => client.request("points.reset", { currency }));
});
When("I undo the reset {int} times at once", (world: World, times: number) =>
  world.does((client) => Promise.allSettled(Array.from({ length: times }, () => client.request("points.undoReset", {})))),
);
Then("there is no reset to undo", async (world: World) => expect((await (await world.client()).request("points.get", {})).lastReset).toBeNull());
