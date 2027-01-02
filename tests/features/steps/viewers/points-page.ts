/** The Viewer points and Games pages as they stand in the Studio. What they change is in points.ts and games.ts. */
import { expect } from "vitest";
import type { PointsCurrency } from "../../../../packages/protocol/src/index.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { Screen } from "../../run/screen.js";
import type { World } from "../../run/world.js";
import { until } from "../shared/stream.js";

const { When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

/** What ShowSteward keeps now of what stands in these boxes. A box may still have what couldn't be saved. */
const first = (get: (one: PointsCurrency) => unknown) => async (world: World) => get((await (await world.client()).request("points.get", {})).currencies[0]!);
const SAVED: Record<string, (world: World) => Promise<unknown>> = {
  "Coins for watching": first(({ earn }) => earn.amount),
  "Minutes between watching": first(({ earn }) => earn.everyMinutes),
  "Name of the points command": first(({ commands }) => `!${commands.points.word}`),
  Pot: async (world) => (await (await world.client()).request("games.get", {})).settings.raffle.pot,
};
Then("{string} is saved as {string}", async (world: World, box: string, as: string) => {
  const kept = SAVED[box];
  if (!kept) throw new Error(`Say what is kept of "${box}", in steps/viewers/points-page.ts`);
  await world.moment();
  expect({ [box]: String(await kept(world)) }).toEqual({ [box]: as });
});
Then("the smallest bet of {string} is saved as {string}", async (world: World, game: string, as: string) => {
  await world.moment();
  const { settings } = await (await world.client()).request("games.get", {});
  const { bets } = settings[game.toLowerCase() as "slots" | "heist" | "duel"];
  expect(String(bets.min)).toBe(as);
});

When("I add the currency {string}", async (world: World, name: string) => {
  await here(world).press("Add a currency");
  await here(world).type(name, "Called");
  await here(world).answer("Add");
});
When("I take every name off {string}", async (world: World, on: string) => {
  await here(world).press("Change", on);
  if ((await here(world).setting("You")) === "on") await here(world).turn("You", false);
  await here(world).type("", "And these accounts");
  await here(world).answer("Save");
});
When("I scroll to the last row", (world: World) => here(world).scroll(100_000));

/** The cards of the four games, by where each stands. */
Then("the cards sit {string}", async (world: World, how: string) => {
  const boxes = await Promise.all(["Slots", "Heist", "Duel", "Raffle"].map((game) => here(world).place(`${game} settings`)));
  const rows = [...new Set(boxes.map(({ y }) => Math.round(y)))].map((top) => boxes.filter(({ y }) => Math.round(y) === top).length);
  expect(rows).toEqual({ "four in a row": [4], "two by two": [2, 2], "one under another": [1, 1, 1, 1] }[how]);
});

/** Read from a Firebot that is open, on that day, as the page that brings settings across does. */
Given("I brought Coins from Firebot on {string}, with:", async (world: World, day: string, { rows }: Under) => {
  const is = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  const [, amount, minutes] = /^(\d+) every (\d+) minutes$/.exec(is.Watching ?? "") ?? [];
  const { firebot, time } = world;
  firebot.isOpen = true;
  firebot.currencies = { coins: { id: "coins", name: "Coins", payout: Number(amount), interval: Number(minutes) } };
  firebot.viewers = Array.from({ length: Number(is.Viewers) }, (_, i) => ({
    ...{ _id: String(700_001 + i), username: `someone_${i + 1}`, displayName: `someone_${i + 1}` },
    ...{ currency: { coins: { id: "coins", name: "Coins", amount: 10 } } },
  }));
  await time.leap(until(world, `${day} ${new Date(time.now()).getFullYear() + 1}`));
  const client = await world.client();
  const { session, problems } = await time.during(
    client.request("settingsImport.read", { source: "firebot", setupFile: null, quotes: "none", quotesFile: null, points: true }),
  );
  if (problems.length > 0) throw new Error(`Firebot isn't read: ${problems.map(({ code }) => code).join(" · ")}`);
  await time.during(client.request("settingsImport.apply", { session, choices: [], alerts: [], from: "studio" }));
});
