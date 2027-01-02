/** Firebot, open on this PC, and what I bring across from it. */
import { until } from "./stream.js";
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("Firebot is open", (world: World) => void (world.firebot.isOpen = true));
Given("Firebot isn't open", (world: World) => void (world.firebot.isOpen = false));
When("Firebot opens", async (world: World) => {
  world.firebot.isOpen = true;
  // Its page looks for it every few seconds.
  if (world.windows.at("studio") || world.windows.at("dashboard")) await world.time.advance(5_000);
});
When("I close Firebot", (world: World) => void (world.firebot.isOpen = false));

/** By their numbers there, on this day of the year it is. */
Given("I brought the quotes {string} from Firebot on {int} {word}", async (world: World, numbers: string, day: number, month: string) => {
  const { firebot, time } = world;
  firebot.quotes = numbers.split(", ").map((number) => ({
    _id: Number(number),
    text: `Quote ${number}`,
    originator: "Rookwood",
    creator: "ModMina",
    game: "Minecraft",
    createdAt: new Date(time.now()).toISOString(),
  }));
  firebot.isOpen = true;
  await time.leap(until(world, `${day} ${month} ${new Date(time.now()).getFullYear()}`));
  const client = await world.client();
  const { session, problems } = await time.during(
    client.request("settingsImport.read", { source: "firebot", setupFile: null, quotes: "firebot", quotesFile: null, points: false }),
  );
  if (problems.length > 0) throw new Error(`Firebot isn't read: ${problems.map(({ code }) => code).join(" · ")}`);
  await time.during(client.request("settingsImport.apply", { session, choices: [], alerts: [], from: "studio" }));
});
