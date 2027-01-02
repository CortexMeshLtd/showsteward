/** The channel point rewards of my sounds, as Twitch has them. */
import { expect } from "vitest";
import { Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Then("the reward {string} {can} be redeemed on Twitch", async (world: World, title: string, can: boolean) => {
  await world.time.settle();
  const it = [...world.rewards.rewards.values()].find((one) => one.title === title);
  if (!it) throw new Error(`Twitch has no reward "${title}"`);
  expect(it.is_enabled && !it.is_paused).toBe(can);
});
