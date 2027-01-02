/** The bars for ads (@real-overlay): how they come in, and that the page counts by itself. */
import { expect } from "vitest";
import type { SeenWords } from "../../run/overlay-in-page.mjs";
import { Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const lineOf = async (world: World, name: string): Promise<SeenWords | undefined> => {
  if (world.overlay.called(name).length === 0) return undefined;
  return (await world.realOverlay.wordsNow(name)).find(({ words, boxes }) => words.includes(name) && boxes.length > 0);
};
/** "Ad starting in 9 seconds" · "Ad playing · 9s left". */
const secondsIn = async (world: World, name: string): Promise<number> => {
  const words = (await lineOf(world, name))?.words ?? "";
  const [seconds] = /\d+/.exec(words) ?? [];
  if (seconds === undefined) throw new Error(`"${name}" says no seconds: "${words}"`);
  return Number(seconds);
};

const WATCHED_MS = 3_000;
const LOOK_MS = 50;
const watched = new WeakMap<World, SeenWords[][]>();
/** It is in its place in less than a second: whoever begins to look once the test is over has missed the most of it. */
When("I test the rule {string} and watch my stream", async (world: World, name: string) => {
  await world.overlay.ready();
  const { id } = await world.rules.now(name);
  const tested = (await world.client()).request("rules.test", { id });
  const looks: SeenWords[][] = [];
  for (let waited = 0; waited < WATCHED_MS; waited += LOOK_MS) {
    await world.time.advance(LOOK_MS);
    looks.push(await world.realOverlay.wordsNow());
  }
  await tested;
  watched.set(world, looks);
});
Then("on stream, {string} flies in from the right", (world: World, name: string) => {
  const looks = watched.get(world);
  if (!looks) throw new Error('Say "I test the rule … and watch my stream" before this');
  const places = looks.flatMap((all) => {
    const line = all.find(({ words, whole }) => words.includes(name) && whole.length > 0);
    return line ? [{ left: Math.round(line.whole[0]!.left), top: Math.round(line.whole[0]!.top) }] : [];
  });
  if (places.length < 2) throw new Error(`"${name}" didn't come. On stream now:\n  ${world.overlay.inWords()}`);
  const lefts = places.map(({ left }) => left);
  const [first, last] = [lefts[0]!, lefts.at(-1)!];
  expect(first - last, `how far it flew: ${lefts.join(", ")}`).toBeGreaterThan(200);
  expect(lefts.at(-2), "it has come to rest").toBe(last);
  expect(new Set(places.map(({ top }) => top)).size, "it goes straight across").toBe(1);
});
Then("on stream, {string} counts down each second", async (world: World, name: string) => {
  const from = await secondsIn(world, name);
  const counted = [];
  for (let second = 0; second < 3; second++) {
    await world.time.advance(1_000);
    counted.push(await secondsIn(world, name));
  }
  expect(counted).toEqual([from - 1, from - 2, from - 3]);
});
When("the countdown of {string} is over", async (world: World, name: string) => {
  await world.time.advance(((await secondsIn(world, name)) - 1) * 1_000);
  expect(await secondsIn(world, name), "just before the end").toBe(1);
  await world.time.advance(2_000);
});
