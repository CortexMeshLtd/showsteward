/** Signing in to a service in my browser, the token StreamElements has instead, disconnecting, and what is left of it on both sides. */
import { expect } from "vitest";
import { DONATION_PROVIDER_WORDS, isSupporterProvider, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { isPasted } from "../../run/donations-world.js";
import { pasted } from "../../run/pasted.js";
import { at, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** Before it starts: run/donations-world.ts looks ahead for this one. */
Given("{service} can be connected in this version", (world: World, service: DonationProviderId) => {
  if (world.isRunning) throw new Error(`ShowSteward has started without ${DONATION_PROVIDER_WORDS[service]}`);
});
When("I start signing in to {service}", (world: World, service: DonationProviderId) => world.donations.startsSignIn(service));
const ANSWERS: Record<string, "yes" | "no"> = { Allow: "yes", Cancel: "no" };
When("I press {string} on {service}'s website", (world: World, button: string, service: DonationProviderId) => {
  const answer = ANSWERS[button];
  if (!answer) throw new Error(`Say what "${button}" is on that page, in steps/donations/signing-in.ts`);
  return world.donations.answersSignIn(service, answer);
});
const REFUSALS: Record<string, (world: World) => Promise<void>> = {
  "That code isn't right": async (world) => {
    (await world.donations.fakes()).tiltify.relaySays = { status: 400, body: { error: "invalid_grant" } };
    await world.donations.answersSignIn("tiltify");
  },
  "That account isn't on the list yet": (world) => world.donations.answersSignIn("streamlabs", "not-let-in"),
};
When("{service} refuses, as {string}", (world: World, _service: DonationProviderId, why: string) => {
  const refuses = REFUSALS[why];
  if (!refuses) throw new Error(`Say how a service refuses, as "${why}", in steps/donations/signing-in.ts`);
  return refuses(world);
});
Then("{service}'s sign-in opens in my browser", (world: World, service: DonationProviderId) => {
  expect(world.donations.browser.address, world.answered.join()).toContain(`/oauth/${service}/`);
});
Then("my browser says {string}", (world: World, words: string) => {
  // With its marks written out, as a browser shows them.
  const says = world.donations.browser.says
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replace(/<[^>]*>/g, " ");
  expect(says).toContain(words);
});
When("I sign in to {service}", (world: World, service: DonationProviderId) => world.donations.signsIn(service));
When("I sign in to {service} as {string}", (world: World, service: DonationProviderId, name: string) => world.donations.signsIn(service, name));
When("I sign in to {service} again", (world: World, service: DonationProviderId) => world.donations.signsIn(service));
When("{service} ends/ended ShowSteward's sign-in", (world: World, service: DonationProviderId) => world.donations.endsSignIn(service));

When("I disconnect {service}", async (world: World, service: DonationProviderId) => {
  await world.does((client) => client.request("donations.disconnect", { provider: service }));
  if (!isPasted(service) && service !== "twitch-charity") await marksSent(world, service);
});

// ------------------------------------------------------------ what I paste, and where it is kept

When("I connect StreamElements with {string}", async (world: World, words: string) => {
  const token = await pasted(world, words);
  await world.does((client) => client.request("donations.streamElementsConnect", { token }));
});

at("screen").Then("{string} shows dots in place of the words", async (world: World, box: string) => {
  const it = await world.windows.front().field(box);
  expect(await it.inputValue()).not.toBe("");
  expect(await it.getAttribute("type")).toBe("password");
});

// ------------------------------------------------------------ what is sent, and what is left there

/** How often it has been asked for anything. */
export const asked = async (world: World, service: DonationProviderId): Promise<number> => {
  const fakes = await world.donations.fakes();
  if (isPasted(service) || service === "twitch-charity")
    throw new Error(`Say what is sent to ${DONATION_PROVIDER_WORDS[service]}, in steps/donations/signing-in.ts`);
  if (service === "streamelements") return fakes.streamelements.connections;
  return fakes[service].requests.length;
};
Then("nothing is sent to {service}", async (world: World, service: DonationProviderId) => {
  await world.time.settle();
  // Since the last thing I did; before that, whatever a story did there counts.
  expect((await asked(world, service)) - (sentBefore.get(world)?.get(service) ?? 0)).toBe(0);
});
const sentBefore = new WeakMap<World, Map<DonationProviderId, number>>();
/** From here on: what a scenario says next is what must be followed by silence. */
export async function marksSent(world: World, service: DonationProviderId): Promise<void> {
  const all = sentBefore.get(world) ?? new Map<DonationProviderId, number>();
  sentBefore.set(world, all.set(service, await asked(world, service)));
}
Then("nothing of ShowSteward's is left on {service}", async (world: World, service: DonationProviderId) => {
  if (!isSupporterProvider(service)) throw new Error(`ShowSteward leaves nothing on ${DONATION_PROVIDER_WORDS[service]}`);
  const fakes = await world.donations.fakes();
  expect(fakes[service].webhooks).toEqual([]);
});
Then("the relay holds nothing for {service}", async (world: World, service: DonationProviderId) => {
  const { relay } = await world.donations.fakes();
  if (!isPasted(service) && !isSupporterProvider(service)) throw new Error(`The relay never holds anything for ${DONATION_PROVIDER_WORDS[service]}`);
  expect(relay.installs(service)).toEqual([]);
});
