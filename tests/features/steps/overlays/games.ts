/** The viewer games as they are on stream: a heist from the first to join to its result, and a spin of the slots. */
import "../viewers/games.js";
import "../viewers/points.js";
import { expect } from "vitest";
import type { GamesSettings } from "../../../../packages/protocol/src/index.js";
import { personCalled, type Person } from "../../run/people.js";
import { aCheck } from "../../run/rules-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { currency } from "../shared/coins.js";

const GAMES = { Slots: "slots", Heist: "heist", Duel: "duel", Raffle: "raffle" } as const;
type Game = (typeof GAMES)[keyof typeof GAMES];
const gameCalled = (name: string): Game => {
  if (!(name in GAMES)) throw new Error(`No viewer game is called "${name}". There are: ${Object.keys(GAMES).join(" · ")}`);
  return GAMES[name as keyof typeof GAMES];
};
const settingsOf = async (world: World): Promise<GamesSettings> => (await (await world.client()).request("games.get", {})).settings;
async function isSo(world: World, game: Game, is: object): Promise<void> {
  // Viewers play for points only while there are any.
  await world.puts((client) => client.request("points.save", { on: true }));
  const settings = await settingsOf(world);
  await world.puts((client) => client.request("games.save", { settings: { ...settings, [game]: { ...settings[game], ...is } } }));
}
Given("the viewer game {string} is {switch}", (world: World, name: string, on: boolean) => isSo(world, gameCalled(name), { on }));
Given("the viewer game {string} is played in {string}", async (world: World, name: string, paidIn: string) =>
  isSo(world, gameCalled(name), { currency: await currency(world, paidIn) }),
);
const FIELDS: Record<string, string> = { "Minutes between heists": "waitMinutes", "Times what they put in": "pays", "Seconds to gather": "gatherSeconds" };
Given("the viewer game {string} has:", async (world: World, name: string, { rows }: Under) => {
  for (const { what = "", is = "" } of rows) {
    const field = FIELDS[what];
    if (!field) throw new Error(`Say what "${what}" of a viewer game is, in steps/overlays/games.ts`);
    await isSo(world, gameCalled(name), { [field]: Number(is) });
  }
});
Given("I have the currency {string}", (world: World, name: string) => currency(world, name));

// ------------------------------------------------------------ a heist

const heistNow = async (world: World) => (await (await world.client()).request("games.get", {})).heist;
interface Went {
  who: Person;
  /** What they take home, or null for whoever is caught. */
  won: number | null;
}
const read = (rows: Under["rows"]): Went[] =>
  rows.map(({ who = "", "takes home": won = "" }) => ({ who: personCalled(who), won: won === "caught" ? null : Number(won.replaceAll(",", "")) }));
/** Chance has it so, whenever they go in. */
const willEnd = (world: World, crew: readonly Went[]): void =>
  world.chance.picks(
    "Heist",
    crew.flatMap(({ who, won }) => (won === null ? [] : [who.name])),
  );
Given("the heist ends with:", (world: World, { rows }: Under) => willEnd(world, read(rows)));
/** One that runs already; or else these put in what it takes to win that, and go in when the time to join is over. */
When("the heist ends with:", async (world: World, { rows }: Under) => {
  const crew = read(rows);
  willEnd(world, crew);
  if (!(await heistNow(world))) {
    const { pays, bets } = (await settingsOf(world)).heist;
    for (const { who, won } of crew) {
      const amount = won === null ? bets.min : won / pays;
      const { id, login, name } = who;
      await world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name }, how: "set", amount }));
      await world.says(who, `!heist ${amount}`);
    }
  }
  const gathering = await heistNow(world);
  expect(gathering).toMatchObject({ phase: "gathering", crew: crew.length });
  await world.time.advance(gathering!.endsAt - world.time.now() + 2_000);
  // They hold their breath for 3 seconds, and what comes after that is what a story is about.
  world.nextThing();
  await world.time.advance(1_000);
  expect(await heistNow(world)).toMatchObject({ phase: "result" });
});

Given("a heist has {int} seconds left to join, with:", async (world: World, seconds: number, { rows }: Under) => {
  await world.goLive();
  // OBS and all that is in it is there already: starting it takes longer than the heist has.
  await world.overlay.ready();
  await isSo(world, "heist", { on: true, gatherSeconds: seconds + 15 });
  for (const { crew = "", "put in": bet = "" } of rows) {
    const { id, login, name } = personCalled(crew);
    await world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name }, how: "set", amount: Number(bet) }));
    await world.says(personCalled(crew), `!heist ${bet}`);
  }
  await world.time.advance((await heistNow(world))!.endsAt - seconds * 1_000 - world.time.now());
});
Then("on stream, the countdown of {string} ends when the heist does", async (world: World, name: string) => {
  const heist = await heistNow(world);
  if (heist?.phase !== "gathering") throw new Error("No crew is gathering for a heist");
  const says = (): Record<string, unknown> => {
    const texts = world.overlay.called(name)[0]?.now?.texts ?? {};
    return { heading: texts.heading, time: texts.time };
  };
  const left = Math.ceil((heist.endsAt - world.time.now()) / 1_000);
  expect(says()).toMatchObject({ time: `0:${String(left).padStart(2, "0")}` });
  await world.time.advance(heist.endsAt - world.time.now() - 1_000);
  expect(says()).toEqual({ heading: "Last call", time: "0:01" });
  // They hold their breath for 3 seconds.
  await world.time.sees(() => expect(says()).toEqual({ heading: expect.stringContaining("got away") as string, time: "" }), 100, 5_000);
});
When("{int} people join a heist", async (world: World, count: number) => {
  await isSo(world, "heist", { on: true });
  for (let i = 1; i <= count; i++) {
    const { id, login, name } = personCalled(`viewer_${i}`);
    await world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name }, how: "set", amount: 100 }));
    await world.says(personCalled(name), "!heist 100");
  }
  expect(await heistNow(world)).toMatchObject({ phase: "gathering", crew: count });
});
/** The newest first. */
Then("on stream, {string} shows the {int} who joined last", (world: World, name: string, most: number) =>
  world.time.sees(() => {
    const crew = (world.overlay.called(name)[0]?.lines ?? []).map(({ it }) => String(it.texts.name));
    expect(crew).toEqual(Array.from({ length: most }, (_, i) => `viewer_${20 - i}`));
  }),
);

/** The rudest name there is here. */
const RUDE = "Arsehole_Al";
Given("a viewer with a swear word in their name has the most Coins of all", async (world: World) => {
  const { id, login, name } = personCalled(RUDE);
  await world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name }, how: "set", amount: 9_000 }));
});
When("that viewer says {string} in chat", (world: World, words: string) => world.says(personCalled(RUDE), words));
Then("viewers don't see the swear word", async (world: World) => {
  await world.time.settle();
  const seen = world.overlay.inWords();
  if (/arse/i.test(seen)) throw new Error(`They see it:\n  ${seen}`);
});

aCheck(/^The number of (.+) won is ([\d,]+) or more$/, (_world, _name, won) =>
  Promise.resolve({ kind: "amount", field: "won", min: Number(won.replaceAll(",", "")), max: null, currency: null }),
);

// ------------------------------------------------------------ the slots

const SPINS: Record<string, string> = { nothing: "🍒 🍋 🔔", "three of a kind": "🍒 🍒 🍒", "three 7s": "7 7 7" };
When("{who} plays the slots for {int} Coins and gets {string}", async (world: World, who: Person, bet: number, gets: string) => {
  const spin = SPINS[gets];
  if (!spin) throw new Error(`The slots can't give "${gets}". They can give: ${Object.keys(SPINS).join(" · ")}`);
  world.chance.picks("Slots", [spin]);
  await world.says(who, `!slots ${bet}`);
});

// ------------------------------------------------------------ the points themselves

When("I give {who} {count} {currency} {int} times", async (world: World, who: Person, amount: number, name: string, times: number) => {
  const { id, login } = who;
  const change = { currency: await currency(world, name), who: { id, login, name: who.name }, how: "add" as const, amount };
  await world.does(async (client) => {
    for (let i = 0; i < times; i++) {
      await client.request("points.change", change);
      await world.time.advance(100);
    }
  });
});
/** On a command of mine that costs this much. */
When("{who} spends {count} {currency}", async (world: World, who: Person, amount: number, name: string) => {
  await world.commands.have("!buy", [{ what: "Costs points", is: `${amount} ${name}` }]);
  await world.says(who, "!buy");
});
