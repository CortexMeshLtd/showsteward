/** An alert whose words change while it is on stream (@real-overlay): it is the same one, and goes when it was going to. */
import { expect } from "vitest";
import { builtInAnimation } from "../../../../packages/protocol/src/index.js";
import type { Person } from "../../run/people.js";
import { Given, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const DONATED = "that was damn brilliant";
const alertsNow = async (world: World) => (await world.realOverlay.wordsNow()).filter(({ play }) => play !== null);
const ends = new WeakMap<World, { at: number; opacity: number[] }>();

Given("{who}'s donation alert is half way through", async (world: World, { name }: Person) => {
  await world.donations.pays("streamelements", { name, money: { value: 5, currency: "GBP" }, message: DONATED });
  const { time, overlay } = world;
  // It may have to wait for its turn.
  const theirs = () => overlay.shows().find(({ play, words }) => play !== null && words.includes(DONATED))?.play;
  await time.sees(() => expect(theirs()).toBeDefined(), 100, 60_000);
  const play = theirs()!;
  const { from, durationMs, document, animation } = overlay.plays.find(({ id }) => id === play.id)!;
  const long = durationMs ?? (document ?? builtInAnimation(animation))?.durationMs;
  if (!long) throw new Error("Nobody says how long this alert is");
  await time.advance(from + long / 2 - time.now());
  ends.set(world, { at: from + long, opacity: (await alertsNow(world)).map(({ opacity }) => opacity) });
});
Then("the alert carries on from where it was", async (world: World) => {
  const { time } = world;
  const { at, opacity } = ends.get(world)!;
  const now = await alertsNow(world);
  // None of it comes in again.
  expect(now.map((one) => (one.comes ? "comes in" : one.opacity))).toEqual(opacity);
  await time.advance(at - 1_500 - time.now());
  expect((await alertsNow(world)).length, "lines of it a moment before its end").toBe(opacity.length);
  await time.advance(3_000);
  expect((await alertsNow(world)).length, "lines of it a moment after its end").toBe(0);
});
