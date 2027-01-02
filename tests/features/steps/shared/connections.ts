/** Whether ShowSteward is connected to OBS and Twitch: lost for a while, switched off by me, or signed out by itself. */
import { expect } from "vitest";
import { at, Given, Then, When, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";

type Of = "OBS" | "Twitch";
word<Of>("connection", { OBS: "OBS", Twitch: "Twitch" });
/** One is lost once it has been away for longer than this (notifications.ts). */
export const SOON_LOST = 15_000;
/** What OBS does is told once a second: its time begins that much later. */
const OBS_IS_TOLD = 1_000;

const isGone = async (world: World, of: Of): Promise<void> => {
  if (of === "Twitch") return world.onTwitch.isAway();
  if (!world.obs.it.running) await world.obs.opens();
  await world.obs.losesTouch();
};
/** At this very moment, and not only when ShowSteward would have tried again by itself. */
const isBackNow = async (world: World, of: Of): Promise<void> => {
  const client = await world.client();
  if (of === "OBS") {
    world.obs.isThereAgain();
    await client.request("obs.retry", {});
    await world.obs.isBack();
    // What OBS does is told once a second.
    return world.time.advance(1_000);
  }
  world.twitch.offline = world.events.offline = false;
  await client.request("twitch.retry", {});
  await world.onTwitch.answersAgain();
};

Given("Twitch is connected", async (world: World) => expect(await world.onTwitch.signedInAs()).toBe(world.onTwitch.me.name));
Then("Twitch is connected", (world: World) =>
  world.time.sees(async () => expect((await (await world.client()).request("twitch.getConnection", {})).state).toBe("connected")),
);
When("the connection to {connection} is lost for {time}", async (world: World, of: Of, ms: number) => {
  await isGone(world, of);
  await world.time.advance(ms);
  await isBackNow(world, of);
});
/** It is gone, and for long enough that ShowSteward says so. */
export const isLost = async (world: World, ...these: Of[]): Promise<void> => {
  for (const of of these) await isGone(world, of);
  await world.time.advance(SOON_LOST + (these.includes("OBS") ? OBS_IS_TOLD : 0));
};
When("the connections to Twitch and OBS are lost", (world: World) => isLost(world, "OBS", "Twitch"));
/** Out of reach before, or refusing whatever it was asked. */
When("OBS answers again", async (world: World) => {
  world.obs.it.refuseNotReady(false);
  await isBackNow(world, "OBS");
});

/** "Connect when ShowSteward starts", on the OBS page. */
const wants = (world: World, enabled: boolean): Promise<void> => world.does((client) => client.request("obs.configure", { enabled }));
When("I connect OBS", (world: World) => wants(world, true));
When("I disconnect OBS", (world: World) => wants(world, false));
When("I connect Twitch", (world: World) => world.onTwitch.signIn(world.onTwitch.me.name));

const Page = at("screen");
Page.When("I refresh the page", (world: World) => world.windows.refreshes());
