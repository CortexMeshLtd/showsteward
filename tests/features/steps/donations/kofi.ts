/** The link I paste into Ko-fi, Throne or Buy Me a Coffee: asking for it, a new one, the one I had, its key in my password store, and other copies of ShowSteward. */
import { expect } from "vitest";
import { newPrivateKey, publicKeyOf } from "../../../../packages/core/src/donations/sealed.js";
import { DONATION_PROVIDER_WORDS, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { isPasted, type Pasted } from "../../run/donations-world.js";
import { at, shape, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const pastedInto = (service: DonationProviderId): Pasted => {
  if (!isPasted(service)) throw new Error(`No link of mine is pasted into ${DONATION_PROVIDER_WORDS[service]}`);
  return service;
};
/** The link I pasted there last, the one before it, and all there ever were. */
export const linked = (world: World, service: DonationProviderId): { link: string; had: string; all: Set<string> } => world.donations[pastedInto(service)];
When("I ask for my {service} link", (world: World, service: DonationProviderId) => world.donations.asksForLink(pastedInto(service)));
When("I make a new {service} link", (world: World, service: DonationProviderId) => world.donations.asksForLink(pastedInto(service), "a new one"));
Then("I have no {service} link", async (world: World, service: DonationProviderId) => {
  expect(linked(world, service).link).toBe("");
  expect(await world.donations.state(service)).toMatchObject({ status: "off" });
});
Then("ShowSteward is waiting for {service}", async (world: World, service: DonationProviderId) => {
  expect(linked(world, service).link).not.toBe("");
  await world.time.sees(
    async () => expect(await world.donations.state(service)).toMatchObject({ status: "connecting", heardFrom: false, problem: null }),
    1_000,
    60_000,
  );
});
Then("Ko-fi is connecting again", async (world: World) => {
  const { status, relay } = await world.donations.state("kofi");
  expect({ status, relay }).toEqual({ status: "trouble", relay: "offline" });
});
/** The one ShowSteward has now is what its page would show me, and not what I last copied. */
Then("my Ko-fi link is the one I had", async (world: World) => {
  const { kofi } = world.donations;
  const had = kofi.link;
  await world.donations.asksForLink("kofi");
  expect(kofi.link).toBe(had);
});
Then("my Ko-fi link isn't the one I had", (world: World) => {
  const { link, had } = world.donations.kofi;
  expect(link).not.toBe("");
  expect(link).not.toBe(had);
});
Then("my old {service} link no longer works", async (world: World, service: DonationProviderId) => {
  const old = [...linked(world, service).all].at(-1);
  if (!old) throw new Error(`I had no ${DONATION_PROVIDER_WORDS[service]} link`);
  await world.time.sees(async () => expect(await world.donations.takes(old, pastedInto(service))).toBe(false), 1_000, 5 * 60_000);
});

// ------------------------------------------------------------ the relay

Given("the relay doesn't answer", async (world: World) => {
  await world.core();
  // It is there for everything else on the internet.
  await world.donations.goesAway("relay");
});
const TROUBLE: Record<string, (world: World) => Promise<unknown>> = {
  "too many links from my internet connection": async (world) => ((await world.donations.fakes()).relay.busy = true),
  "too many links for my Twitch account today": async (world) => ((await world.donations.fakes()).relay.busy = "today"),
  "Twitch not answering the relay": async (world) => ((await world.donations.fakes()).relay.twitch = "away"),
  "the relay being down while my internet works": (world) => world.donations.goesAway("relay"),
  "no answer, and no sign of my internet either": (world) => world.internetGoesOff(),
};
Given("the relay makes no link, because of {string}", (world: World, trouble: string) => {
  const comes = TROUBLE[trouble];
  if (!comes) throw new Error(`Say what "${trouble}" is, in steps/donations/kofi.ts`);
  return comes(world);
});
When("the relay closes the connection", async (world: World) => (await world.donations.fakes()).relay.drop());
When("the relay goes silent", async (world: World) => {
  const { relay } = await world.donations.fakes();
  relay.deaf = true;
});
When("the relay needs a newer ShowSteward", async (world: World) => {
  const { relay } = await world.donations.fakes();
  relay.protocol = 99;
  relay.drop();
  await world.time.sees(async () => expect((await world.donations.state("kofi")).status).toBe("needs-you"), 1_000, 60_000);
});
const messages = async (world: World, count: number): Promise<void> => {
  const { relay } = await world.donations.fakes();
  await world.time.sees(() => expect(relay.held()).toBe(count), 1_000, 60_000);
};
Then("the relay holds {int} message(s)", messages);
const isNoneOf = async (world: World, { rows }: Under): Promise<void> => {
  const { relay } = await world.donations.fakes();
  const kept = relay.stored();
  expect(relay.installs(), "the links the relay knows").not.toEqual([]);
  for (const { words = "" } of rows) expect(kept).not.toContain(words);
};
Then("the relay has kept none of these:", async (world: World, under: Under) => {
  // What it seals can't be read there afterwards, so whatever it kept too much of is seen before that.
  const { toSeal } = world.donations;
  expect(toSeal, "what the relay has sealed").not.toEqual([]);
  for (const { words = "" } of under.rows) expect(toSeal.join("\n")).not.toContain(words);
  await isNoneOf(world, under);
});
Then("nobody can read these at the relay:", isNoneOf);

// ------------------------------------------------------------ my password store

const KEYS: Record<string, (world: World) => Promise<unknown>> = {
  nothing: (world) => world.secrets.delete("donations.kofi"),
  "another link's key": async (world) => {
    const kept = JSON.parse((await world.secrets.get("donations.kofi"))!) as { install: Record<string, unknown> };
    kept.install.privateKey = newPrivateKey();
    await world.secrets.set("donations.kofi", JSON.stringify(kept));
  },
};
Given("my password store has {string} for Ko-fi", (world: World, key: string) => {
  const puts = KEYS[key];
  if (!puts) throw new Error(`Say what "${key}" is, in steps/donations/kofi.ts`);
  return puts(world);
});
Given("my password store can't be read", (world: World) => {
  world.passwords.failWith = new Error("The password store is locked");
});
When("my password store can be read", (world: World) => {
  world.passwords.failWith = null;
});
When("I connect Ko-fi", (world: World) => world.does((client) => client.request("donations.retry", { provider: "kofi" })));

// ------------------------------------------------------------ other copies of ShowSteward

When("a second copy of ShowSteward opens/opened with my Ko-fi link", (world: World) => world.donations.secondOpens());
When("the second copy of ShowSteward closes", (world: World) => world.donations.secondCloses());

const COPIES = ["first", "second", "third", "fourth"];
shape("copy", new RegExp(COPIES.join("|")), (said) => COPIES.indexOf(said));
const links = new WeakMap<World, string[]>();
const works = async (world: World, link: string | undefined): Promise<boolean> => {
  if (!link) throw new Error("There are not so many copies");
  return world.donations.takes(link);
};
Given("{int} copies of ShowSteward have a Ko-fi link for my Twitch account", async (world: World, count: number) => {
  const all: string[] = [];
  for (let i = 0; i < count; i++) {
    all.push((await world.donations.linkFor(publicKeyOf(newPrivateKey()))).link);
    await world.time.advance(1_000);
  }
  links.set(world, all);
});
// This one is the ShowSteward here.
When("a {copy} copy asks for a Ko-fi link for my Twitch account", async (world: World, _which: number) => {
  const link = await world.donations.asksForLink("kofi");
  if (link === null) throw new Error(`It gets none: ${world.answered.join()}`);
  links.get(world)!.push(link);
});
Then("the links of these copies work:", async (world: World, { rows }: Under) => {
  for (const { copy = "" } of rows)
    expect(await works(world, links.get(world)![COPIES.indexOf(copy)]), `whether the link of the ${copy} copy works`).toBe(true);
});
Then("the link of the {copy} copy no longer works", async (world: World, which: number) => expect(await works(world, links.get(world)![which])).toBe(false));

// ------------------------------------------------------------ on its page

at("screen").Then("I have copied my {service} link", async (world: World, service: DonationProviderId) => {
  const copied = await world.windows.front().copied();
  const { relay } = await world.donations.fakes();
  expect(relay.installs(pastedInto(service))).toContain(/\/k\/([a-f0-9]{32})\..+/.exec(copied)?.[1]);
  // The one I paste there.
  linked(world, service).link = copied;
});
