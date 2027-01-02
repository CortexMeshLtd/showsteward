/** The charity campaign I follow on Tiltify, DonorDrive or Twitch, and how far it is. */
import { expect } from "vitest";
import { moneyWords } from "../../../../apps/desktop/src/renderer/donations/donations-format.js";
import { DONATION_PROVIDER_WORDS, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import type { Charity, Total } from "../../run/donations-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { barIs, isBar } from "./goals.js";

const SIGNS: Record<string, string> = { "£": "GBP", "€": "EUR", US$: "USD", CA$: "CAD" };
/** "£110 of £500", "£352.50 with no goal". */
function totalOf(words: string): Total {
  const [, sign = "", raised = "", goal] = /^(£|€|US\$|CA\$)([\d,.]+)(?: of (?:£|€|US\$|CA\$)([\d,.]+)| with no goal)$/.exec(words) ?? [];
  if (!sign) throw new Error(`"${words}" says no total: "£110 of £500", or "£110 with no goal"`);
  const value = (said: string): number => Number(said.replaceAll(",", ""));
  return { raised: { value: value(raised), currency: SIGNS[sign]! }, goal: goal === undefined ? null : value(goal) };
}
const charity = (service: DonationProviderId): Charity => {
  if (service === "tiltify" || service === "donordrive" || service === "twitch-charity") return service;
  throw new Error(`${DONATION_PROVIDER_WORDS[service]} has no campaign to follow`);
};

When("I follow {string} on {service}", (world: World, name: string, service: DonationProviderId) => world.donations.follow(charity(service), name));
Then("I follow {string} on {service}", async (world: World, name: string, service: DonationProviderId) =>
  world.time.sees(
    async () => {
      const { status, campaign } = await world.donations.state(charity(service));
      expect({ status, follows: campaign?.name }).toEqual({ status: "on", follows: name });
    },
    1_000,
    60_000,
  ),
);
for (const Is of [Given, Then])
  Is("I follow nothing on {service}", async (world: World, service: DonationProviderId) =>
    world.time.sees(async () => expect((await world.donations.state(charity(service))).campaign).toBeNull(), 1_000, 60_000),
  );
When("{string} is at {string}", (world: World, name: string, total: string) => world.donations.stands(name, totalOf(total)));
Then("{string} is at {string}", async (world: World, name: string, total: string) => {
  if (isBar(world, name)) return barIs(world, name, total);
  const { raised, goal } = totalOf(total);
  await world.time.sees(
    async () => {
      const { campaign } = await world.donations.state(world.donations.whereIs(name));
      if (campaign?.name !== name) throw new Error(`I follow ${campaign?.name ?? "nothing"} there`);
      expect({ raised: moneyWords(campaign.raised), goal: campaign.goal?.value ?? null }).toEqual({ raised: moneyWords(raised), goal });
    },
    1_000,
    60_000,
  );
});
When("{string} starts on Twitch charity", (world: World, name: string) => world.donations.charity.starts(name));
When("{string} ends on {service}", async (world: World, name: string, service: DonationProviderId) => {
  if (service === "twitch-charity") return world.donations.charity.ends();
  if (service !== "tiltify") throw new Error(`Say how a campaign ends on ${DONATION_PROVIDER_WORDS[service]}, in steps/donations/campaigns.ts`);
  (await world.donations.campaign(name)).status = "retired";
  await world.donations.asksAgain("tiltify");
});
When("{string} is removed from {service}", async (world: World, name: string, service: DonationProviderId) => {
  const { tiltify, donordrive } = await world.donations.fakes();
  if (service === "tiltify") tiltify.campaigns.splice(tiltify.campaigns.indexOf(await world.donations.campaign(name)), 1);
  else donordrive.pages.splice(donordrive.pages.indexOf(await world.donations.page(name)), 1);
  await world.donations.asksAgain(service);
});

/** What each is there, in the words the list has for it. */
const IS: Record<string, object> = { running: {}, ended: { status: "retired" }, "a team's": { team: true }, "not published": { status: "unpublished" } };
Given("my campaigns on Tiltify are, oldest first:", async (world: World, { rows }: Under) => {
  for (const { campaign = "", is = "", total = "", charity } of rows) {
    if (!IS[is]) throw new Error(`Say what a campaign that is "${is}" is, in steps/donations/campaigns.ts`);
    const { raised, goal } = totalOf(total);
    await world.donations.campaign(campaign, {
      ...IS[is],
      raisedBefore: raised.value,
      currency: raised.currency,
      goal: String(goal ?? 0),
      ...(charity ? { cause: charity } : {}),
    });
  }
});
Given("I have these campaigns on Tiltify:", async (world: World, { rows }: Under) => {
  for (const { campaign = "", total = "", milestone = "" } of rows) {
    const { raised, goal } = totalOf(total);
    const [, name = "", at = ""] = /^(.+) at [^\d]+([\d,.]+)$/.exec(milestone) ?? [];
    if (milestone !== "" && name === "") throw new Error(`"${milestone}" says no milestone: "Dye my hair at £400"`);
    const { currency } = raised;
    await world.donations.campaign(campaign, {
      raisedBefore: raised.value,
      currency,
      goal: String(goal ?? 0),
      milestones: name === "" ? [] : [{ name, active: true, amount: { currency, value: at.replaceAll(",", "") } }],
    });
  }
});
Given("I have no campaigns on Tiltify", async (world: World) => expect((await world.donations.fakes()).tiltify.campaigns).toEqual([]));

at("core").Then("I can choose these for {string}:", async (world: World, name: string, { rows }: Under) => {
  if (name !== "Which campaign?") throw new Error(`Say what I can choose for "${name}", in steps/donations/campaigns.ts`);
  await world.time.sees(async () => {
    const { campaigns } = await world.donations.state("tiltify");
    expect((campaigns ?? []).map((one) => (one.team ? `${one.name}, a team's` : one.name))).toEqual(rows.map(({ choice }) => choice));
  });
});

// ------------------------------------------------------------ DonorDrive's addresses

/** What I paste, and what is there. */
const ADDRESSES: Record<string, (world: World) => Promise<string>> = {
  "a charity website's front page": () => Promise.resolve("https://www.extra-life.org/"),
  "the page of the whole event": () => Promise.resolve("https://www.extra-life.org/events/801"),
  "an address on my home network": () => Promise.resolve("https://192.168.1.4/participants/1"),
  "an address that starts with ftp://": () => Promise.resolve("ftp://www.extra-life.org/participants/19265"),
  "an address with a port number": () => Promise.resolve("https://www.extra-life.org:8443/participants/19265"),
  "a page that isn't there on give.site.org": () => Promise.resolve("https://give.site.org/somebody"),
  "a site that isn't DonorDrive's, site.org": async (world) => {
    (await world.donations.fakes()).donordrive.answers = "web-page";
    return "https://site.org/somebody";
  },
  "my team's page": async (world) => {
    // Teams and people are numbered apart: somebody has the same number.
    await world.donations.page("Somebody else's page", { kind: "participant", id: 77 });
    return `https://www.extra-life.org/teams/${(await world.donations.page("Our team", { kind: "team", id: 77 })).id}`;
  },
  "my page by its short name": async (world) =>
    `https://www.extra-life.org/participant/${(await world.donations.page("Playing for kids", { alias: "kids" })).alias}`,
  "my page's address starting with http://": async (world) => `http://www.extra-life.org/participants/${(await world.donations.page("Playing for kids")).id}`,
};
When("I connect DonorDrive with {string}", async (world: World, words: string) => {
  const address = (await ADDRESSES[words]?.(world)) ?? words;
  await world.does((client) => client.request("donations.donorDriveConnect", { address }));
});
Then("DonorDrive was asked more than once, and never twice within {int} seconds", async (world: World, seconds: number) => {
  const { requests } = (await world.donations.fakes()).donordrive;
  expect(requests.length).toBeGreaterThan(1);
  const waits = requests.slice(1).map(({ at }, i) => at - requests[i]!.at);
  expect(Math.min(...waits)).toBeGreaterThanOrEqual(seconds * 1_000);
});
