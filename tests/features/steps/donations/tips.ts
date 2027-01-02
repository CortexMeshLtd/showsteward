/** Tips on StreamElements that I approve there myself, and its server that hands ShowSteward on to another. */
import { expect } from "vitest";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("I approve tips myself on StreamElements", (world: World) => {
  world.donations.tips.isHeld = true;
});
When("{donor}'s tip waits for me on StreamElements", async (world: World, { name }: { name: string }) => {
  world.donations.tips.isHeld = true;
  await world.donations.pays("streamelements", { name, money: { value: 5, currency: "GBP" } });
});
const ANSWERS: Record<string, "allowed" | "rejected"> = { Allow: "allowed", Reject: "rejected" };
When("I press {string} on {donor}'s tip on StreamElements", (world: World, button: string, { name }: { name: string }) => {
  const answer = ANSWERS[button];
  if (!answer) throw new Error(`There is no "${button}" on a tip there. There are: ${Object.keys(ANSWERS).join(" · ")}`);
  return world.donations.answersTip(name, answer);
});
Then("{int} tip(s) is/are waiting for me on StreamElements", async (world: World, count: number) => {
  await world.time.settle();
  expect((await world.donations.state("streamelements")).held).toBe(count);
});
When("StreamElements moves ShowSteward to another server", async (world: World) => {
  const { streamelements } = await world.donations.fakes();
  const before = streamelements.connections;
  streamelements.reconnectAll();
  await world.time.sees(
    () => {
      expect(streamelements.connections).toBe(before + 1);
      expect(streamelements.open()).toBe(1);
    },
    100,
    60_000,
  );
});
