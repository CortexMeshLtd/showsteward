/** Viewer points: how many people have, whatever the streamer calls them. */
import { expect } from "vitest";
import type { PointsEarn } from "../../../../packages/protocol/src/index.js";
import { aSwitch } from "../../run/by-name.js";
import { PEOPLE, personCalled, type Person } from "../../run/people.js";
import { beforeWhen, Given, shape, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

aSwitch(
  "Viewer points",
  async (client) => (await client.request("points.get", {})).on,
  (client, on) => client.request("points.save", { on }),
);
/** How the first of them is earned. */
export async function earn(world: World, change: (earn: PointsEarn) => PointsEarn): Promise<void> {
  await world.puts((client) => client.request("points.save", { on: true }));
  const { currencies } = await (await world.client()).request("points.get", {});
  const [first] = currencies;
  await world.puts((client) => client.request("points.saveCurrency", { currency: { ...first!, earn: change(first!.earn) } }));
}
Given("chatting earns nothing", (world: World) => earn(world, (now) => ({ ...now, chat: { ...now.chat, amount: 0 } })));

word("currency", { Coins: "Coins", Gems: "Gems" });
/** "1000", and "1,000". */
shape("count", /\d[\d,]*/, (said) => Number(said.replaceAll(",", "")));

/** A currency by its name; one there isn't yet is added, as a second one is on its page. */
export async function currency(world: World, name: string): Promise<string> {
  const client = await world.client();
  const has = async (): Promise<string | undefined> => (await client.request("points.get", {})).currencies.find((one) => one.name === name)?.id;
  const there = await has();
  if (there) return there;
  await world.puts((core) => core.request("points.addCurrency", { name }));
  return (await has())!;
}
/** Everybody's balance, by who they are for Twitch. */
async function balances(world: World, name: string, find = ""): Promise<Map<string, { name: string; has: number }>> {
  const client = await world.client();
  await world.time.settle();
  const { rows, of } = await client.request("points.list", { currency: await currency(world, name), find, order: "most" });
  if (find === "" && of > rows.length) throw new Error(`The Core lists ${rows.length} of ${of} people: too many to look at them all`);
  return new Map(rows.map((row) => [row.userId, { name: row.name, has: row.balance }]));
}

export async function gives(world: World, who: Person, amount: number, name: string): Promise<void> {
  const { id, login } = who;
  const change = { currency: await currency(world, name), who: { id, login, name: who.name }, how: "set" as const, amount };
  await world.puts((client) => client.request("points.change", change));
}
for (const Has of [Given, When]) Has("{who} has {count} {currency}", gives);
When("I give {who} {count} {currency}", async (world: World, { id, login, name }: Person, amount: number, coins: string) => {
  const to = await currency(world, coins);
  await world.does((client) => client.request("points.change", { currency: to, who: { id, login, name }, how: "add", amount }));
});
/** They have had them since before ShowSteward started, and were last here then. */
export async function kept(world: World, name: string, people: { who: Person; has: number; lastHere: number }[]): Promise<void> {
  const id = await currency(world, name);
  const one = { stream: null, change: 0, mod: false, sub: false };
  const balances = people.map(({ who: { id: userId, login, name: called }, has, lastHere }) => ({
    ...one,
    userId,
    login,
    name: called,
    points: has,
    lastHere,
  }));
  await world.keepInstead("viewer-points", (kept) => ({
    ...kept,
    channel: world.onTwitch.me.id,
    currencies: (kept.currencies as { id: string }[]).map((one) => (one.id === id ? { ...one, balances } : one)),
  }));
}
const DAY = 24 * 3_600_000;
const daysAgo = (said: string): number => {
  const days = { today: 0, yesterday: 1 }[said] ?? Number(/^(\d+) days ago$/.exec(said)?.[1]);
  if (Number.isNaN(days)) throw new Error(`"${said}" is no day that somebody was last here`);
  return days;
};
Given("these people have {currency}:", async (world: World, name: string, { rows }: Under) => {
  if (rows[0] && "last here" in rows[0]) {
    const people = rows.map(({ who = "", has = "", "last here": here = "" }) => ({
      ...{ who: personCalled(who), has: Number(has), lastHere: world.time.now() - daysAgo(here) * DAY - 60_000 },
    }));
    return kept(world, name, people);
  }
  for (const { who = "", has = "" } of rows) await gives(world, personCalled(who), Number(has), name);
});
/** So many made-up people beside them. */
const others = (world: World, count: number, has: (i: number) => number): Parameters<typeof kept>[2] =>
  Array.from({ length: count }, (_, i) => ({
    ...{ who: { ...personCalled("Kettle_Kat"), id: String(600_001 + i), login: `someone_${i + 1}`, name: `someone_${i + 1}` } },
    ...{ has: has(i), lastHere: world.time.now() - DAY },
  }));
Given("{int} viewers have {currency}, {who} among them", (world: World, count: number, name: string, who: Person) =>
  kept(world, name, [...others(world, count - 1, (i) => 1_000 - i), { who, has: 10, lastHere: world.time.now() - DAY }]),
);
Given(
  "{who} is {int}th of {int} with {count} {currency}, {count} of them from this stream",
  async (...[world, who, place, of, has, name, now]: [World, Person, number, number, number, string, number]) => {
    const before = { who, has: has - now, lastHere: world.time.now() - DAY };
    await kept(world, name, [...others(world, of - 1, (i) => (i < place - 1 ? has + 1 : 1)), before]);
    await world.goLive();
    const { id, login, name: called } = who;
    const change = { currency: await currency(world, name), who: { id, login, name: called }, how: "add" as const, amount: now };
    await world.puts((client) => client.request("points.change", change));
  },
);

/** Somebody had some, or there would be nothing to bring back. */
Given("I have reset everyone's {currency}", async (world: World, name: string) => {
  await gives(world, PEOPLE.Kettle_Kat!, 100, name);
  const id = await currency(world, name);
  await world.puts((client) => client.request("points.reset", { currency: id }));
});

Then("{who} has {count} {currency}", async (world: World, who: Person, amount: number, name: string) => {
  const has = (await balances(world, name, who.login)).get(who.id)?.has ?? 0;
  expect({ who: who.name, has }).toEqual({ who: who.name, has: amount });
});
Then("these people have {currency}:", async (world: World, name: string, { rows }: Under) => {
  const all = await balances(world, name);
  expect(rows.map(({ who = "" }) => ({ who, has: String(all.get(personCalled(who).id)?.has ?? 0) }))).toEqual(rows);
});

/** What everybody had before I did what the scenario is about, by the currency's name. */
const before = new WeakMap<World, Map<string, Awaited<ReturnType<typeof balances>>>>();
beforeWhen(/^nobody's (Coins|Gems) change$/, async (world, name) => {
  const all = before.get(world) ?? new Map<string, Awaited<ReturnType<typeof balances>>>();
  before.set(world, all.set(name, await balances(world, name)));
});
Then("nobody's {currency} change", async (world: World, name: string) => {
  // Longer than an answer from Twitch takes.
  await world.time.advance(1_000);
  const was = before.get(world)?.get(name);
  if (!was) throw new Error("Nothing has been done yet that could change them");
  const now = await balances(world, name);
  const has = (all: typeof now): Record<string, number> => Object.fromEntries([...all.values()].map((one) => [one.name, one.has]));
  expect(has(now)).toEqual(has(was));
});

Given("my viewer points are called {string}", async (world: World, name: string) => {
  const { currencies } = await (await world.client()).request("points.get", {});
  await world.puts((client) => client.request("points.saveCurrency", { currency: { ...currencies[0]!, name } }));
  await world.puts((client) => client.request("points.save", { on: true }));
});
