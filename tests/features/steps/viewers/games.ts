/** Games viewers play for their points, and the Coins raffle. */
import { expect } from "vitest";
import { GAMES_STARTING_SETTINGS, type GamesSettings, type GamesState } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button, setting } from "../../run/by-name.js";
import { changed, isOn, onOff, type Field, type Fields } from "../../run/fields.js";
import { PEOPLE, type Person } from "../../run/people.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { changesGame, hasInIt } from "../shared/games.js";

const gamesOf = async (world: World): Promise<GamesState> => {
  await world.time.settle();
  return (await world.client()).request("games.get", {});
};
const saves = (settings: GamesSettings) => (client: Client) => client.request("games.save", { settings });

// ------------------------------------------------------------ their settings, by the words of the Games page

type GameName = keyof GamesSettings;
const GAMES = { Slots: "slots", Heist: "heist", Duel: "duel", Raffle: "raffle" } as const satisfies Record<string, GameName>;
const gameCalled = (name: string): GameName => {
  const found = (GAMES as Record<string, GameName>)[name];
  if (!found) throw new Error(`No game is called "${name}". There are: ${Object.keys(GAMES).join(" · ")}`);
  return found;
};
const number = (get: (of: GamesSettings) => number, set: (of: GamesSettings, to: number) => GamesSettings): Field<GamesSettings> => ({
  get: (of) => String(get(of)),
  set: (of, to) => set(of, Number(to)),
});
const bets = (game: "slots" | "heist" | "duel", end: "min" | "max"): Field<GamesSettings> =>
  number(
    (of) => of[game].bets[end],
    (of, to) => ({ ...of, [game]: { ...of[game], bets: { ...of[game].bets, [end]: to } } }),
  );
/** What every game has. A currency's id is its name, small. */
const usual = (game: GameName): Fields<GamesSettings> => ({
  "Paid in": {
    get: (of) => `${of[game].currency[0]!.toUpperCase()}${of[game].currency.slice(1)}`,
    set: (of, to) => ({ ...of, [game]: { ...of[game], currency: to.toLowerCase() } }),
  },
  Switched: { get: (of) => onOff(of[game].on), set: (of, to) => ({ ...of, [game]: { ...of[game], on: isOn(to) } }) },
});
/** "1 in 4, at least 1, at most 10", or only its beginning. */
const winners: Field<GamesSettings> = {
  get: ({ raffle }) => `1 in ${raffle.winners.oneIn}, at least ${raffle.winners.min}, at most ${raffle.winners.max}`,
  set(of, to) {
    const [, oneIn, , min, max] = /^1 in (\d+)(, at least (\d+), at most (\d+))?$/.exec(to) ?? [];
    if (!oneIn) throw new Error(`How many win is "1 in 4" or "1 in 4, at least 1, at most 10", and never "${to}"`);
    const { raffle } = of;
    return { ...of, raffle: { ...raffle, winners: { oneIn: Number(oneIn), min: Number(min ?? raffle.winners.min), max: Number(max ?? raffle.winners.max) } } };
  },
};
const RAFFLE_WHO = { Mods: "mods", "Only you": "you" } as const;
const whoCalled = <T extends string>(all: Record<string, T>, to: string): T => {
  const found = all[to];
  if (!found) throw new Error(`Nobody is called "${to}" there. There are: ${Object.keys(all).join(" · ")}`);
  return found;
};
const nameOf = <T extends string>(all: Record<string, T>, is: string): string => Object.entries(all).find(([, one]) => one === is)?.[0] ?? is;
const FIELDS: Record<GameName, Fields<GamesSettings>> = {
  slots: { ...usual("slots"), "Smallest bet": bets("slots", "min"), "Largest bet": bets("slots", "max") },
  heist: { ...usual("heist"), "Smallest bet": bets("heist", "min"), "Largest bet": bets("heist", "max") },
  duel: {
    ...usual("duel"),
    "Smallest bet": bets("duel", "min"),
    "Largest bet": bets("duel", "max"),
    "Seconds between duels": number(
      ({ duel }) => duel.waitSeconds,
      (of, waitSeconds) => ({ ...of, duel: { ...of.duel, waitSeconds } }),
    ),
  },
  raffle: {
    ...usual("raffle"),
    Winners: winners,
    Pot: number(
      ({ raffle }) => raffle.pot,
      (of, pot) => ({ ...of, raffle: { ...of.raffle, pot } }),
    ),
    "Largest pot": number(
      ({ raffle }) => raffle.maxPot,
      (of, maxPot) => ({ ...of, raffle: { ...of.raffle, maxPot } }),
    ),
    "Who can start one from chat": {
      get: ({ raffle }) => nameOf(RAFFLE_WHO, raffle.who),
      set: (of, to) => ({ ...of, raffle: { ...of.raffle, who: whoCalled(RAFFLE_WHO, to) } }),
    },
  },
};
/** Changed on its page by me, or so before the story. */
const change = async (world: World, name: string, rows: Under["rows"]): Promise<GamesSettings> =>
  changed(FIELDS[gameCalled(name)], (await gamesOf(world)).settings, rows);
Given("I changed the game {string} to have:", async (world: World, name: string, { rows }: Under) => {
  // Viewers play for points only while there are any.
  await world.puts((client) => client.request("points.save", { on: true }));
  await world.puts(saves(await change(world, name, rows)));
});
When("I change/changed the game {string} to have:", async (world: World, name: string, under: Under) => {
  if (!(name in GAMES)) return changesGame(world, name, under);
  const { rows } = under;
  const settings = await change(world, name, rows);
  await world.does(saves(settings));
});
Then("the game {string} has:", async (world: World, name: string, under: Under) => {
  // A game with layouts of its own, and not one that viewers play.
  if (!(name in GAMES)) return hasInIt(world, name, under);
  const { rows } = under;
  const { settings } = await gamesOf(world);
  const fields = FIELDS[gameCalled(name)];
  expect(rows.map(({ what = "" }) => ({ what, is: fields[what]?.get(settings) }))).toEqual(rows);
});
for (const [name, game] of Object.entries(GAMES))
  aSwitch(
    name,
    async (client) => (await client.request("games.get", {})).settings[game].on,
    async (client, on) => {
      const { settings } = await client.request("games.get", {});
      return saves({ ...settings, [game]: { ...settings[game], on } })(client);
    },
  );
const HEIST_WHO = { Everyone: "everyone", Followers: "followers", Subs: "subscribers" } as const;
setting("Who can start one", {
  get: async (world) => nameOf(HEIST_WHO, (await gamesOf(world)).settings.heist.who),
  set: async (world, to) => {
    const { settings } = await gamesOf(world);
    return saves({ ...settings, heist: { ...settings.heist, who: whoCalled(HEIST_WHO, to) } })(await world.client());
  },
});

// ------------------------------------------------------------ playing

const everyGame = (): GamesSettings => {
  const of = structuredClone(GAMES_STARTING_SETTINGS);
  for (const game of Object.values(GAMES)) of[game].on = true;
  return of;
};
Given("I am live, with every game on", async (world: World) => {
  await world.puts((client) => client.request("points.save", { on: true }));
  await world.puts(saves(everyGame()));
  await world.goLive();
});
Then("no heist or duel is open", async (world: World) => {
  const { heist, duels } = await gamesOf(world);
  expect({ heist, duels }).toEqual({ heist: null, duels: 0 });
});

/** A crew, each with enough for a bet of their own. */
const crews = new WeakMap<World, Person[]>();
const crewOf = (count: number): Person[] =>
  Array.from({ length: count }, (_, i) => Object.values(PEOPLE)[i] ?? { id: String(7_001 + i), login: `viewer_${i + 1}`, name: `viewer_${i + 1}`, badges: [] });
async function gathers(world: World): Promise<void> {
  const crew = crews.get(world)!;
  for (const { id, login, name } of crew)
    await world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name }, how: "set", amount: 100 }));
  for (const who of crew) await world.says(who, "!heist 100");
  expect((await gamesOf(world)).heist).toMatchObject({ phase: "gathering", crew: crew.length });
}
async function goesIn(world: World): Promise<void> {
  const { heist } = await gamesOf(world);
  // Its time is up, and then 3 seconds of holding their breath.
  await world.time.advance(heist!.endsAt - world.time.now() + 3_000);
  expect((await gamesOf(world)).heist).toMatchObject({ phase: "result" });
}
/** Who has their 100 back twice over. */
async function gotAway(world: World): Promise<number> {
  const { rows } = await (await world.client()).request("points.list", { currency: "coins", find: "", order: "most" });
  return crews.get(world)!.filter(({ id }) => rows.find(({ userId }) => userId === id)?.balance === 200).length;
}
Given("{int} people are in a heist", async (world: World, count: number) => {
  crews.set(world, crewOf(count));
  await gathers(world);
});
When("the crew goes in", goesIn);
Then("each of them has a chance of {int} in 10 to get away", async (world: World, chance: number) => {
  const { length: crew } = crews.get(world)!;
  // Twice more: with luck that is only just good enough, and only just not.
  for (const [roll, away] of [
    [chance / 10 - 0.001, crew],
    [chance / 10 + 0.001, 0],
  ] as const) {
    world.chance.heistRolls = roll;
    // Once the bank is no longer on alert.
    await world.time.advance(11 * 60_000);
    await gathers(world);
    await goesIn(world);
    expect(await gotAway(world), `how many of ${crew} get away`).toBe(away);
  }
});

const heistShows = async (world: World): Promise<string[]> => {
  await world.time.settle();
  return world.overlay.called("Heist card").flatMap(({ now }) => [...(now?.classes ?? [])]);
};
/** Those who get away have only what they put in, so that any sum can be won. */
Given("a crew is about to win {int} Coins in a heist", async (world: World, won: number) => {
  const { settings } = await gamesOf(world);
  const { heist } = settings;
  await world.puts(saves({ ...settings, heist: { ...heist, on: true, pays: 1, bets: { ...heist.bets, max: won } } }));
  world.chance.heistRolls = 0;
  for (const [who, bet] of [
    [PEOPLE.Kettle_Kat!, won - 1_000],
    [PEOPLE.Rookwood!, 1_000],
  ] as const) {
    const { id, login, name } = who;
    await world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name }, how: "set", amount: bet }));
    await world.says(who, `!heist ${bet}`);
  }
  expect((await gamesOf(world)).heist).toMatchObject({ phase: "gathering", crew: 2 });
});
When("the crew's result shows on stream", async (world: World) => {
  await goesIn(world);
  expect(await heistShows(world), "what the heist card is doing").toContain("ended");
});
When("the crew's result has gone from the stream", async (world: World) => {
  const { heist } = await gamesOf(world);
  await world.time.advance(heist!.endsAt - world.time.now());
  // It goes as the theme has it, and that takes a moment.
  await world.time.sees(async () => expect(await heistShows(world), "what the heist card is doing").toEqual([]), 100, 2_000);
});

// ------------------------------------------------------------ the raffle

const joined = async (world: World): Promise<number> => (await gamesOf(world)).raffle?.joined ?? 0;
Then("pretend people have joined the raffle", async (world: World) => expect(await joined(world)).toBeGreaterThan(0));

button("Start a Coins raffle", async (world) => (await world.client()).request("games.raffle", { pot: null, seconds: null }));
Given("a Coins raffle is open", async (world: World) => {
  const { settings } = await gamesOf(world);
  await world.puts((client) => client.request("points.save", { on: true }));
  await world.puts(saves({ ...settings, raffle: { ...settings.raffle, on: true } }));
  if (!(await world.isLive())) await world.goLive();
  await world.puts((client) => client.request("games.raffle", { pot: null, seconds: null }));
});
Then("a Coins raffle is open", async (world: World) => expect((await gamesOf(world)).raffle).not.toBeNull());
Then("no Coins raffle is open", async (world: World) => expect((await gamesOf(world)).raffle).toBeNull());
