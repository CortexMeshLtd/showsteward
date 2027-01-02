/** A clip and a replay from a deck: each is asked for at once, and done a while after. */
import { expect } from "vitest";
import { beforeWhen, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import "../obs/replay.js";

const ready = new WeakSet<World>();
const before = new WeakMap<World, number>();
beforeWhen(/^Twitch has the clip "https:\/\/clips\.twitch\.tv\/(\w+)" ready$/, (world, id) => {
  if (!ready.has(world)) world.onTwitch.clipAtWork = id!;
  return Promise.resolve();
});
When("Twitch has the clip {string} ready", async (world: World, address: string) => {
  expect(world.onTwitch.clips.map((id) => `https://clips.twitch.tv/${id}`)).toEqual([address]);
  ready.add(world);
  world.onTwitch.clipAtWork = null;
  // ShowSteward asks every three seconds whether it is done.
  await world.time.advance(3_000);
});
beforeWhen(/^no clip is made$/, (world) => {
  before.set(world, world.onTwitch.clips.length);
  return Promise.resolve();
});
Then("no clip is made", (world: World) => expect(world.onTwitch.clips).toHaveLength(before.get(world)!));
