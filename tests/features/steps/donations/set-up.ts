/** How things are before I connect anything: which services there are, whether the relay is there, and where my computer says it is. */
import { expect } from "vitest";
import { DONATION_PROVIDERS, DONATION_PROVIDER_WORDS, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const REGIONS: Record<string, string> = { "the United Kingdom": "GB", "the United States": "US", Canada: "CA", Australia: "AU", Ireland: "IE", Japan: "JP" };
const beforeItStarts = (world: World, what: string): void => {
  if (world.isRunning) throw new Error(`ShowSteward runs already, and reads ${what} when it starts`);
};
Given("my computer's region is {string}", (world: World, region: string) => {
  const country = REGIONS[region];
  if (!country) throw new Error(`Say which country "${region}" is, in steps/donations/set-up.ts`);
  beforeItStarts(world, "my region");
  world.options.country = country;
});
Given("the relay isn't online yet", (world: World) => {
  beforeItStarts(world, "whether the relay is online");
  // Tiltify's sign-in goes through it as well.
  Object.assign(world.options, { relay: "off", tiltify: "off" });
});

const disconnectAll = async (world: World, but: DonationProviderId | null): Promise<void> => {
  const client = await world.client();
  for (const id of DONATION_PROVIDERS)
    if (id !== but && (await world.donations.state(id)).status !== "off") await world.time.during(client.request("donations.disconnect", { provider: id }), 50);
  await world.time.settle();
  const on = (await client.request("donations.get", {})).services
    .filter(({ status }) => status !== "off")
    .map(({ provider }) => DONATION_PROVIDER_WORDS[provider]);
  expect(on).toEqual(but ? [DONATION_PROVIDER_WORDS[but]] : []);
};
Given("nothing on the Integrations page is connected", (world: World) => disconnectAll(world, null));
Given("only {service} is connected on the Integrations page", async (world: World, service: DonationProviderId) => {
  await world.donations.connect(service);
  await disconnectAll(world, service);
});

When("the relay no longer accepts my {service} link", async (world: World, service: DonationProviderId) => {
  if (service !== "kofi") throw new Error(`Nobody pastes a link of ${DONATION_PROVIDER_WORDS[service]}'s`);
  const { relay } = await world.donations.fakes();
  // It answers, or it couldn't refuse anything.
  await world.donations.comesBack("relay");
  relay.forgetReadKey(/\/k\/([a-f0-9]+)\./.exec(world.donations.kofi.link)![1]!);
  relay.drop();
  await world.time.sees(async () => expect((await world.donations.state("kofi")).status).toBe("needs-you"), 1_000, 5 * 60_000);
});
