/** Ad breaks: the ones Twitch has planned for my channel, and the ones that play. */
import { expect } from "vitest";
import { Given, Then, When, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";

word("fast", { fast: 1, slow: -1 });

/** What Twitch says a time is, by its own clock. */
const forTwitch = (world: World, at: number): number => at - world.events.pcAheadMs;
const forMe = (world: World, at: number): number => at + world.events.pcAheadMs;
/** ShowSteward asks once a minute: it is heard of a second before it is this far away. */
When("Twitch plans/planned an ad break of {int} seconds in {duration}", async (world: World, seconds: number, ms: number) => {
  await world.overlay.isThereForIt();
  const { ads } = world.stats.state;
  const { time } = world;
  let comes = 0;
  const set = (nextAdAt: PropertyDescriptor): unknown => Object.defineProperty(ads, "nextAdAt", { configurable: true, enumerable: true, ...nextAdAt });
  ads.duration = seconds;
  set({
    get() {
      // Twitch gives it in whole seconds.
      const nextAdAt = Math.ceil(forTwitch(world, time.now() + ms) / 1_000) + 1;
      comes = forMe(world, nextAdAt * 1_000);
      set({ value: nextAdAt, writable: true });
      return nextAdAt;
    },
  });
  await time.sees(
    () => {
      if (comes === 0) throw new Error("ShowSteward hasn't asked Twitch when the next ad is");
    },
    250,
    61_000,
  );
  await time.advance(comes - ms - time.now());
});
const ends = new WeakMap<World, number>();
When("an ad break of {int} seconds starts/started", (world: World, seconds: number) => {
  ends.set(world, world.time.now() + seconds * 1_000);
  return world.happens("channel.ad_break.begin", {
    duration_seconds: seconds,
    started_at: new Date(forTwitch(world, world.time.now())).toISOString(),
    is_automatic: true,
  });
});
Then("an ad break of {int} seconds starts", async (world: World, seconds: number) => {
  await world.time.settle();
  const { ads } = await (await world.client()).request("streamStats.get", {});
  expect({ seconds: Math.round(((ads?.breakEndsAt ?? 0) - world.time.now()) / 1_000) }).toEqual({ seconds });
});
/** Twitch says only that one starts, and for how long. */
When("the ad break ends", async (world: World) => {
  const left = ends.get(world)! - world.time.now();
  if (!(left > 0)) throw new Error("No ad break is on");
  await world.time.advance(left);
});
/** The button beside the next ad on the dashboard. */
When("I snooze the ad for 5 minutes", (world: World) => world.does((client) => client.request("ads.snooze", {})));
/** Twitch's own times are right, and what it sends has them. */
Given("my computer's clock is {int} minutes {fast}", (world: World, minutes: number, by: number) => void (world.events.pcAheadMs = minutes * 60_000 * by));
