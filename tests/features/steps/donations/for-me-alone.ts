/** What a supporter wrote for nobody but me: who can't read or hear it. */
import { expect } from "vitest";
import type { DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { shownAs, type Person } from "../../run/people.js";
import { Given, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { isAModThere } from "../shared/roles.js";

Given("{who} is looking at the Mod view", async (world: World, who: Person) => {
  await isAModThere(world, who, "Trusted");
  await world.mods.opens(who);
  await world.mods.isIn(who);
});
/** Her page has the donation, and not those words: in Activity, and in all that it has been sent. */
Then("{who} doesn't see {string}", async (world: World, who: Person, words: string) => {
  const { entries } = await world.mods.sees(who, "activity");
  const lines = entries.map((one) => one.words);
  expect(
    lines.filter((line) => /donated/.test(line)),
    "the donations her page lists",
  ).not.toEqual([]);
  const page = world.mods.page(who);
  expect(JSON.stringify(page.app.m.views) + page.words, `what ${shownAs(who)[0]} is shown`).not.toContain(words);
});
/** What each window and the card on Integrations have of a service: the newest of it, and no list. */
Then("the last that {service}'s card tells of doesn't say {string}", async (world: World, service: DonationProviderId, words: string) => {
  const { last } = await world.donations.state(service);
  expect(last?.donorName).toBeTruthy();
  expect(JSON.stringify(last)).not.toContain(words);
});
/** In the whole story: longer than the alert in front of it plays, and than a voice takes to be made and to reach the overlay. */
Then("nothing is read aloud", async (world: World) => {
  await world.time.advance(30_000);
  expect([...world.overlay.readings.values()]).toEqual([]);
});
