/** My keyboard's hotkeys and media buttons: held down, while I set one, and what came of them. */
import { expect } from "vitest";
import { aSwitch } from "../../run/by-name.js";
import { beforeWhen, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

aSwitch(
  "Use the media buttons on my headphones and keyboard",
  async (client) => (await client.request("hotkeys.get", {})).mediaKeys,
  (client, on) => client.request("hotkeys.setMediaKeys", { on }),
);
When("I press the media button {string}", (world: World, name: string) => world.decks.keyboard.pressMedia(name));
When("I start setting the keys for {string}", (world: World, name: string) => world.decks.keyboard.startsSetting(name));
When("{time} pass/passes, with no key pressed", (world: World, ms: number) => world.time.advance(ms + 500));

/** Whether alerts were paused each time that changed, since before the first hotkey. */
const paused = new WeakMap<World, boolean[]>();
beforeWhen(/^alerts were paused \d+ times$/, async (world) => {
  if (paused.has(world)) return;
  const seen = [false];
  paused.set(world, seen);
  (await world.client()).subscribe("queues.state", ({ lanes }) => {
    const now = lanes.find(({ id }) => id === "alerts")!.paused;
    if (now !== seen.at(-1)) seen.push(now);
  });
});
Then("alerts were paused {int} times", async (world: World, times: number) => {
  await world.time.settle();
  expect(paused.get(world)!.filter(Boolean)).toHaveLength(times);
});
/** One press moves it by five. */
const ONE_PRESS = 5;
Then("the music has gone {string} more than once", async (world: World, way: string) => {
  await world.time.advance(1_000);
  const by = world.music.viewersHear().loud * 100 - world.decks.keyboard.loudBefore;
  expect(way === "up" ? by : -by, `how far ${way} the music has gone`).toBeGreaterThan(ONE_PRESS + 1);
});
