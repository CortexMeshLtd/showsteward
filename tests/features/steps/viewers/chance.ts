/** What chance picks (run/chance.ts). */
import { Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("chance picks {string} for {string}", async (world: World, names: string, what: string) => {
  world.chance.picks(
    what,
    names.split(",").map((one) => one.trim()),
  );
  if (!world.isRunning) return;
  const { wheels } = await (await world.client()).request("wheels.get", {});
  world.chance.tries = wheels.find(({ wheel }) => wheel.name === what)?.wheel ?? null;
});
