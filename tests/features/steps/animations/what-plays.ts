/** What plays an animation, where only a story about animations says it: a profile that isn't in use, a reward that isn't ShowSteward's. */
import { expect } from "vitest";
import { theAnimation } from "../../run/my-animations.js";
import { Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { animationCalled, haveReward } from "../shared/rewards.js";

/** A new profile is a copy of the one in use, and is in use from then on: back in mine, I take it off there. */
Given("my profile {string}, which isn't in use, plays the animation {string}", async (world: World, profile: string, animation: string) => {
  await world.core();
  await animationCalled(world, animation);
  await world.commands.have("!party", [{ what: "Animation", is: animation }]);
  const client = await world.client();
  const { inUse } = await client.request("profiles.get", {});
  await world.puts(() => client.request("profiles.create", { name: profile }));
  await world.puts(() => client.request("profiles.use", { id: inUse, allow: [] }));
  await world.commands.remove("!party");
});
Given("nothing plays the animation {string}", async (world: World, name: string) => {
  await animationCalled(world, name);
  expect((await theAnimation(world, name)).usedBy).toEqual([]);
});
Given("I made the channel reward {string} on Twitch itself", (world: World, title: string) => haveReward(world, title, [{ what: "Made on", is: "Twitch" }]));
