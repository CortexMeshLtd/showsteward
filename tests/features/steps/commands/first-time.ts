/** Who ShowSteward has seen in my chat, ever. */
import { expect } from "vitest";
import { personCalled } from "../../run/people.js";
import { Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("ShowSteward has seen {int} viewers in my chat", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await world.onTwitch.says(personCalled(`viewer_${i}`), "Hello");
  const client = await world.client();
  await world.time.sees(async () => expect(await client.request("rules.seenChatters", {})).toEqual({ count }));
});
