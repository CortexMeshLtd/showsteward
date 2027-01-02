/** Members on Patreon and Fourthwall: what changes about one, the viewers they are linked to, gift draws, and what was never sent. */
import { expect } from "vitest";
import {
  DONATION_PROVIDER_WORDS,
  isSupporterProvider,
  type DonationProviderId,
  type Supporter,
  type SupporterProviderId,
} from "../../../../packages/protocol/src/index.js";
import { filesWith } from "../../run/its-files.js";
import type { Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

type Donor = { name: string };
const withMembers = (service: DonationProviderId): SupporterProviderId => {
  if (isSupporterProvider(service)) return service;
  throw new Error(`${DONATION_PROVIDER_WORDS[service]} has no members that ShowSteward knows of`);
};

/** Buy Me a Coffee tells what becomes of a membership, and ShowSteward links nobody to one. */
const tellsOfMembers = (service: DonationProviderId): SupporterProviderId | "bmac" => (service === "bmac" ? service : withMembers(service));

// What changes, there: ShowSteward hears it from the service.
When("{donor} moves to {string} on {service}", (world: World, { name }: Donor, tier: string, service: DonationProviderId) =>
  world.donations.memberChanges(tellsOfMembers(service), name, "moves", tier),
);
When("{donor} cancels/cancelled on {service}", (world: World, { name }: Donor, service: DonationProviderId) =>
  world.donations.memberChanges(tellsOfMembers(service), name, "cancels"),
);
When("{donor} pauses on {service}", (world: World, { name }: Donor, service: DonationProviderId) =>
  world.donations.memberChanges(tellsOfMembers(service), name, "pauses"),
);
When("{donor}'s time on {service} runs out", (world: World, { name }: Donor, service: DonationProviderId) =>
  world.donations.memberChanges(withMembers(service), name, "runs out"),
);
When("{donor}'s payment fails on {service}", (world: World, { name }: Donor, service: DonationProviderId) =>
  world.donations.memberChanges(withMembers(service), name, "payment fails"),
);

// ------------------------------------------------------------ linked to a viewer

const members = async (world: World, service: DonationProviderId): Promise<Supporter[]> => {
  const { supporters } = await (await world.client()).request("donations.supporters", {});
  return supporters.filter(({ provider }) => provider === service);
};
When("I link {who} to {donor} on {service}", async (world: World, who: Person, { name }: Donor, service: DonationProviderId) => {
  const all = await members(world, service);
  const member = all.find((one) => one.name === name);
  if (!member)
    throw new Error(`${name} isn't among my members on ${DONATION_PROVIDER_WORDS[service]}. There are: ${all.map((one) => one.name).join(" · ") || "none"}`);
  await world.does((client) =>
    client.request("donations.link", { provider: withMembers(service), id: member.id, who: { id: who.id, login: who.login, name: who.name } }),
  );
});
const linkedTo = async (world: World, who: Person, service: DonationProviderId): Promise<string[]> => {
  await world.time.settle();
  return (await members(world, service)).filter(({ viewer }) => viewer?.id === who.id).map(({ name }) => name);
};
Then("{who} is linked only to {donor} on {service}", async (world: World, who: Person, { name }: Donor, service: DonationProviderId) =>
  expect(await linkedTo(world, who, service)).toEqual([name]),
);
Then("{who} is linked to nobody on {service}", async (world: World, who: Person, service: DonationProviderId) =>
  expect(await linkedTo(world, who, service)).toEqual([]),
);

Then("ShowSteward has forgotten who my members are on {service}", async (world: World, service: DonationProviderId) => {
  await world.time.settle();
  expect(await members(world, service)).toEqual([]);
  const names = world.donations.membersOf(withMembers(service));
  expect(names.length).toBeGreaterThan(0);
  // What they paid is with my other donations still.
  for (const name of names) {
    const its = (await filesWith(world, name)).filter((file) => /supporters\.json$/.test(file));
    expect({ name, in: its }).toEqual({ name, in: [] });
  }
});

// ------------------------------------------------------------ Fourthwall's gift draws

When("a draw for {int} {string} starts on Fourthwall", (world: World, count: number, item: string) => world.donations.draws(item, { count }));
When("{donor} and {donor} win the draw for {string} on Fourthwall", (world: World, one: Donor, other: Donor, item: string) =>
  world.donations.draws(item, { winners: [one.name, other.name] }),
);
When("nobody wins the draw for {string} on Fourthwall", (world: World, item: string) => world.donations.draws(item, { winners: [] }));

// ------------------------------------------------------------ what was never sent

Given("Patreon stopped sending, because the relay couldn't be reached", async (world: World) => (await world.donations.fakes()).patreon.pause());
When("Patreon had stopped sending, and was told to send again", async (world: World) => {
  await world.closeShowSteward();
  (await world.donations.fakes()).patreon.pause();
  await world.startShowSteward();
  await world.time.sees(async () => expect((await world.donations.fakes()).patreon.webhooks.some(({ paused }) => paused)).toBe(false), 1_000, 5 * 60_000);
});
Given("Fourthwall didn't send it", (world: World) => world.donations.neverArrived());
