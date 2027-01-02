/** What I let ShowSteward do on Twitch, one permission at a time, and what it isn't told. */
import { expect } from "vitest";
import type { Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** What a permission is by Twitch's own names, from its documentation and not from ShowSteward. */
const ON_TWITCH: Record<string, string[]> = { "VIPs and moderators": ["channel:manage:moderators", "channel:manage:vips"] };
When("I ask Twitch for {string}", (world: World, permission: string) => world.onTwitch.asksFor(permission));
Then("Twitch is asked for nothing new but {string}", (world: World, permission: string) => {
  const is = ON_TWITCH[permission];
  if (!is) throw new Error(`Say what Twitch calls "${permission}". There are: ${Object.keys(ON_TWITCH).join(" · ")}`);
  expect(world.onTwitch.newlyAsked()).toEqual(is);
});
Given("I allowed ShowSteward {string} on Twitch when it included VIPs and moderators", async (world: World, permission: string) => {
  await world.onTwitch.allowedAllBefore("VIPs and moderators");
  expect(await world.onTwitch.granted()).toContain(permission);
});
Then("these permissions are granted:", async (world: World, { rows }: Under) => {
  const granted = await world.onTwitch.granted();
  expect(rows.map(({ permission = "" }) => (granted.includes(permission) ? permission : `${permission}: missing`))).toEqual(
    rows.map(({ permission }) => permission),
  );
});

/** From its row on the Twitch page, which now waits for my yes. */
at("screen").Given("ShowSteward has asked Twitch for {string}", async (world: World, permission: string) => {
  await world.onTwitch.hasNotLet(permission);
  await world.windows.goTo("Twitch");
  const page = world.windows.front();
  if (!(await page.offers("Ask now"))) await page.press("permissions granted");
  await page.press("Ask now", permission);
});

Given("Twitch hasn't said yet whether I am live", (world: World) => world.onTwitch.leavesOpenWhetherLive());
/** Before ShowSteward has heard of any channel. */
Given("I have never signed in to a channel", async (world: World) => {
  if (world.isRunning) throw new Error("Say it first: ShowSteward has started, and signs in when it does");
  await world.onTwitch.isSignedOut();
});
Given("{who} has never chatted", (world: World, who: Person) => {
  if (world.onTwitch.of(who).here) throw new Error(`${who.name} has said something already`);
});
