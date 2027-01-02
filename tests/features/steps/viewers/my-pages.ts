/** The Studio's pages of my giveaways, my wheels and my channel rewards, and what another window does to one that is open. */
import { expect } from "vitest";
import type { GiveawaySetup, Wheel } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import { changed } from "../../run/fields.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { giveawayCalled, giveawayParts, haveGiveaway, named } from "../shared/giveaways.js";
import { from } from "../shared/open-pages.js";
import { haveReward, rewardCalled } from "../shared/rewards.js";
import { haveWheel, WHEEL, wheelCalled } from "../shared/wheels.js";

const Page = at("screen");
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ one of them, on its own page

/** By the name it had when the story began: I may have given it another since, or have deleted it. */
const known = new WeakMap<World, Map<string, string>>();
const isKnown = (world: World, name: string, id: string): string => {
  const names = known.get(world) ?? new Map<string, string>();
  known.set(world, names.set(name, id));
  return id;
};
interface Kind {
  page: string;
  route: string;
  id: (world: World, name: string) => Promise<string>;
  have: (world: World, name: string) => Promise<unknown>;
}
const KINDS: Record<string, Kind> = {
  giveaway: { page: "Giveaways", route: "#giveaways/", id: async (world, name) => (await giveawayCalled(world, name)).id, have: haveGiveaway },
  wheel: { page: "Wheels", route: "#wheels/", id: async (world, name) => (await wheelCalled(world, name)).wheel.id, have: haveWheel },
  "channel reward": { page: "Channel rewards", route: "#rewards/", id: async (world, title) => (await rewardCalled(world, title)).id, have: haveReward },
};
for (const [words, { page, route, id, have }] of Object.entries(KINDS)) {
  const opens = async (world: World, name: string): Promise<void> => {
    // One that has gone is asked for by the link that led to it.
    const its = await id(world, name).catch((err: unknown) => known.get(world)?.get(`${words} ${name}`) ?? Promise.reject(err as Error));
    await from(world, page, route + encodeURIComponent(isKnown(world, `${words} ${name}`, its)));
  };
  Page.Given(`I have the ${words} {string} open`, async (world: World, name: string) => {
    await have(world, name);
    await opens(world, name);
  });
  Page.When(`I open the ${words} {string}`, opens);
}
/** What each setting on the page stands at: "on", "5 minutes", or "off, 60 seconds" where the number shows beside a switch that is off. */
Page.Then("the page has these settings:", async (world: World, { rows }: Under) => {
  const page = here(world);
  const now = [];
  for (const { setting = "", is = "" } of rows) {
    const box = await page.field(setting).then(
      (one) => one.inputValue(),
      () => null,
    );
    const stands = await page.setting(setting).catch(() => null);
    if (box === null && stands === null) throw new Error(`There is no setting "${setting}" on the page`);
    const [, number, unit] = /^(?:(?:on|off), )?([\d,]+) (\w+)$/.exec(is) ?? [];
    const typed = box !== null && number === box && (await page.words(await page.thing(setting))).includes(` ${unit}`) ? `${number} ${unit}` : box;
    const switched = stands === "on" || stands === "off";
    const all = !switched ? [typed, stands] : [stands === "on" ? typed : "off", ...(typed === null ? ["on"] : [`${stands}, ${typed}`])];
    now.push({ setting, is: all.find((one) => one === is) ?? all.filter(Boolean).join(" / ") });
  }
  expect(now).toEqual(rows);
});

// ------------------------------------------------------------ how many there are

const none = (words: string, count: (world: World) => Promise<number>): void =>
  Given(`I have no ${words}`, async (world: World) => expect(await count(world), `how many ${words} I have`).toBe(0));
none("giveaways", async (world) => (await (await world.client()).request("giveaways.get", {})).saved.length);
none("wheels", async (world) => (await (await world.client()).request("wheels.get", {})).wheels.length);
none("channel rewards", async (world) => (await (await world.client()).request("rewards.list", {})).rewards.length);
Then("there is no giveaway {string}", async (world: World, name: string) => {
  await world.time.settle();
  const { saved } = await (await world.client()).request("giveaways.get", {});
  expect(saved.map((one) => one.name)).not.toContain(name);
});
Given("I have {int} giveaways", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await haveGiveaway(world, `Giveaway ${i}`);
});
Given("I have {int} currencies", async (world: World, count: number) => {
  const { currencies } = await (await world.client()).request("points.get", {});
  for (let i = currencies.length + 1; i <= count; i++) await world.puts((client) => client.request("points.addCurrency", { name: `Currency ${i}` }));
});
const numbered = async (world: World, count: number, rows: Under["rows"] = []): Promise<void> => {
  // None of them the cheapest, or the dearest.
  for (let i = 1; i <= count; i++) await haveReward(world, `Reward ${i}`, [{ what: "Cost", is: String(200 + i) }, ...rows]);
};
Given("I have {int} more channel rewards", (world: World, count: number) => numbered(world, count));
for (const words of ["{int} more channel rewards were made on Twitch", "{int} channel rewards were made on Twitch"])
  Given(words, (world: World, count: number) => numbered(world, count, [{ what: "Made on", is: "Twitch" }]));

// ------------------------------------------------------------ in another window, while its page is open here

const idOf = (world: World, words: string): string => {
  const id = known.get(world)?.get(words);
  if (!id) throw new Error(`The ${words} was never open in this story`);
  return id;
};
Page.When("the giveaway {string} is changed in another window to have:", async (world: World, name: string, { rows }: Under) => {
  const { saved } = await (await world.client()).request("giveaways.get", {});
  const it: GiveawaySetup = saved.find(({ id }) => id === idOf(world, `giveaway ${name}`))!;
  const giveaway = changed(giveawayParts(await named(world)), it, rows);
  await world.puts((client) => client.request("giveaways.save", { giveaway, base: it.version }));
});
const theWheel = async (world: World, name: string) => {
  const { wheels } = await (await world.client()).request("wheels.get", {});
  const found = wheels.find(({ wheel }) => wheel.name === name || wheel.id === known.get(world)?.get(`wheel ${name}`));
  if (!found) throw new Error(`I have no wheel "${name}"`);
  isKnown(world, `wheel ${name}`, found.wheel.id);
  return found;
};
Page.When("the wheel {string} is changed in another window to have:", async (world: World, name: string, { rows }: Under) => {
  const { wheel, rev } = await theWheel(world, name);
  // "Choice 1": what the first of them says.
  const own = rows.filter(({ what = "" }) => !what.startsWith("Choice "));
  const choices = wheel.choices.map((choice, i) => ({ ...choice, label: rows.find(({ what }) => what === `Choice ${i + 1}`)?.is ?? choice.label }));
  const next: Wheel = changed(WHEEL, { ...wheel, choices }, own);
  await world.puts((client) => client.request("wheels.save", { rev, wheel: next }));
});
Page.When("the wheel {string} is deleted in another window", async (world: World, name: string) => {
  const { wheel } = await theWheel(world, name);
  await world.puts((client) => client.request("wheels.remove", { id: wheel.id }));
});

// ------------------------------------------------------------ a wheel's page

/** Into "Paste a list", which then says how many it will add. */
Page.When("I paste this list into the wheel:", async (world: World, { rows }: Under) => {
  await here(world).press("Paste a list");
  await here(world).type(rows.map(({ line = "" }) => line).join("\n"), "One choice a line");
});
/** The panic button holds them as well, and lets them go when I undo it. */
const HELD: Record<string, (world: World) => Promise<unknown>> = {
  "panic is on": (world) => world.puts((client) => client.request("panic.press", { from: "dashboard" })),
};
for (const [words, does] of Object.entries(HELD)) Page.Given(words, does);
Page.When("a spin of {string} is waiting", async (world: World, name: string) => {
  const { wheel } = await theWheel(world, name);
  await world.puts((client) => client.request("wheels.spin", { id: wheel.id, from: "dashboard" }));
  const { waiting } = await (await world.client()).request("wheels.get", {});
  expect(waiting.map((one) => one.wheel)).toEqual([wheel.id]);
});

// ------------------------------------------------------------ a channel reward's page

canBeAsked<{ reward: { cost: number } }>("Save the reward", "rewards.save", { with: ({ reward }) => ({ Cost: String(reward.cost) }) });
Page.Given("I am making the channel reward {string}", async (world: World, title: string) => {
  await from(world, "Channel rewards", "#rewards/new");
  await here(world).type(title, "Name");
});
Page.When("I take away {string} a letter at a time", async (world: World, name: string) => {
  const box = await here(world).field(name);
  await box.click();
  await box.press("End");
  for (const _ of await box.inputValue()) await box.press("Backspace");
  await world.moment();
});
Page.Then("the rewards under {string} are {string}", async (world: World, name: string, titles: string) => {
  await world.time.settle();
  const rows = (await here(world).listCalled(name)).getByRole("listitem");
  const names = await rows.locator(".t").allTextContents();
  expect(names.join(", ")).toBe(titles);
});
Page.Then("{int} rewards show under {string}", async (world: World, count: number, name: string) => {
  const list = await here(world).listCalled(name);
  // The last line under them has "Show all" and the way to Twitch, and is no reward.
  expect(
    await list
      .getByRole("listitem")
      .filter({ has: here(world).page.getByRole("button", { name: "Recreate in ShowSteward" }) })
      .count(),
  ).toBe(count);
});
/** What my moderators may do, in the table of the Mod view page. */
Page.Then("the ready-made levels have:", async (world: World, { rows }: Under) => {
  const all = (await here(world).lists(await here(world).listCalled("The ready-made levels"))).flat().map(([words]) => words);
  expect(all).toEqual(expect.arrayContaining(rows.map((row) => Object.values(row).join(" "))));
});
/** What I asked for opened in the one I was in. */
Page.Then("no other window opens", (world: World) => {
  const open = (["studio", "dashboard"] as const).filter((name) => world.windows.at(name) !== null);
  expect(open).toHaveLength(1);
});
