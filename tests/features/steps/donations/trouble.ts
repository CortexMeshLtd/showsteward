/** A service that asks to be left alone, or that says nothing more on a line that is still open. */
import { expect } from "vitest";
import type { DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { asked, marksSent } from "./signing-in.js";

When("{service} asks ShowSteward to wait {time}", async (world: World, service: DonationProviderId, ms: number) => {
  const before = await asked(world, service);
  const { tiltify, donordrive, streamelements } = await world.donations.fakes();
  if (service === "tiltify") tiltify.slowDown = ms / 1_000;
  else if (service === "donordrive") donordrive.slowDown = ms / 1_000;
  else {
    Object.assign(streamelements, { busy: true, busySeconds: ms / 1_000 });
    streamelements.dropAll();
  }
  // It is asked to when it next comes by, and from then on.
  await world.time.sees(async () => expect(await asked(world, service)).toBeGreaterThan(before), 100, 60_000);
  await marksSent(world, service);
});
When("StreamElements goes silent", async (world: World) => {
  const { streamelements } = await world.donations.fakes();
  expect(streamelements.open()).toBe(1);
  streamelements.goDead();
});
