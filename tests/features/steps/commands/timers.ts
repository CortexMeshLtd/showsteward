/** Timed messages: several at once, and one posted now. */
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("I have {int} timed messages", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await world.timers.have(`Message ${i}`);
});
When("I post the timed message {string} now", async (world: World, name: string) => {
  const { id } = await world.timers.now(name);
  await world.does((client) => client.request("timedMessages.postNow", { id }));
});
When("ShowSteward sends {int} messages of its own", async (world: World, count: number) => {
  // Of its own: a rule of mine says them, one after another.
  await world.rules.have("Its own", { steps: [{ type: "action", action: "chat.send", params: { text: "Something of its own" } }] });
  for (let i = 0; i < count; i++) await world.rules.run("Its own");
});
