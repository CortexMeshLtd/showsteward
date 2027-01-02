/** What people pay for besides one donation of a known name (steps/shared/donations.ts): memberships, shop orders, gifts, and many at once. */
import { DONATION_PROVIDER_WORDS, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { expect } from "vitest";
import type { Buys, Money } from "../../run/donations-world.js";
import { Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { moneyOf } from "../shared/donations.js";

import { allPlayed } from "../shared/alerts.js";
import { envelope, payment } from "../../run/bmac-site.js";
import { linked } from "./kofi.js";
import { heading } from "./recent-events.js";

type Donor = { name: string };

const BUYS: readonly (readonly [RegExp, (found: RegExpExecArray) => Buys])[] = [
  [/^a donation$/, () => ({ kind: "donation" })],
  [/^a new membership(?: in (.+))?$/, ([, tier]) => ({ kind: "membership", first: true, ...(tier ? { tier } : {}) })],
  [/^the next month$/, () => ({ kind: "membership", first: false })],
  [/^(\d+) things? from my shop$/, ([, count]) => ({ kind: "shop-order", count: Number(count) })],
  [/^a commission$/, () => ({ kind: "commission" })],
  [/^(\d+) gifts? to chat$/, ([, count]) => ({ kind: "chat-gift", count: Number(count) })],
  [/^(\d+) of the gift (.+)$/, ([, count, item]) => ({ kind: "chat-gift", count: Number(count), item: item! })],
];
export function bought(words: string): Buys {
  for (const [said, read] of BUYS) {
    const found = said.exec(words);
    if (found) return read(found);
  }
  throw new Error(`Say what "${words}" is to pay for, in steps/donations/paying.ts`);
}

When("{donor} pays/paid {money} on {service} for {string}", (world: World, { name }: Donor, money: Money, service: DonationProviderId, what: string) =>
  world.donations.pays(service, { name, money, buys: bought(what) }),
);
When("{donor} joins/joined {string} on {service} for {money}", (world: World, { name }: Donor, tier: string, service: DonationProviderId, money: Money) =>
  world.donations.pays(service, { name, money, buys: { kind: "membership", first: true, tier } }),
);
/** Buy Me a Coffee's, which has no level. */
When("{donor} starts/started monthly support of {money} on {service}", (world: World, { name }: Donor, money: Money, service: DonationProviderId) =>
  world.donations.pays(service, { name, money, buys: { kind: "membership", first: true } }),
);
When("{donor} starts/started yearly support of {money} on {service}", (world: World, { name }: Donor, money: Money, service: DonationProviderId) => {
  if (service !== "bmac") throw new Error(`${DONATION_PROVIDER_WORDS[service]} has no yearly support`);
  return world.donations.pays(service, { name, money, buys: { kind: "membership", first: true, yearly: true } });
});
When("{service} refunds/refunded {donor}'s {money}", (world: World, service: DonationProviderId, { name }: Donor, money: Money) => {
  if (service !== "bmac") throw new Error(`${DONATION_PROVIDER_WORDS[service]} tells ShowSteward of no refunds`);
  return world.donations.refundsOnBmac(name, money);
});
When("{int} people donate/donated {money} on {service}", (world: World, count: number, money: Money, service: DonationProviderId) =>
  world.donations.manyPay(service, count, money),
);
When("these people donate/donated on {service}:", async (world: World, service: DonationProviderId, { rows }: Under) => {
  for (const { who = "", amount = "", message } of rows)
    await world.donations.pays(service, { name: who, money: moneyOf(amount), ...(message ? { message } : {}) });
});

/** The newest first, as the list has them, each with what has become of its alert by now. */
Given("these came from {service}:", async (world: World, service: DonationProviderId, { rows }: Under) => {
  await world.donations.connect(service);
  for (const { who = "", amount = "", for: what = "", "its alert": its } of rows.toReversed()) {
    const money = moneyOf(amount);
    const waits = its === "waits for the next stream";
    if (waits) {
      await world.puts((client) => client.request("queues.saveSettings", { settings: { closedDonations: "play-when-live" } }));
      await world.closeShowSteward();
    }
    // A name the service keeps to itself, in ShowSteward's word for it or in Patreon's.
    const isPrivate = who === "Someone" || who === "Anonymous";
    if (isPrivate) world.donations.asksPrivacy(service, "Mossy Owl");
    if (who === "a test") await world.donations.sendsTest(money);
    else await world.donations.pays(service, { name: isPrivate ? "Mossy Owl" : who, money, buys: bought(what) });
    if (waits) await world.startShowSteward();
    await allPlayed(world);
  }
  const now = (await world.donations.recent(service)).map((one) => Object.fromEntries(Object.keys(rows[0]!).map((words) => [words, heading(words)(one)])));
  expect(now).toEqual(rows);
});

Given("{donor} asked {service} to keep them private", (world: World, { name }: Donor, service: DonationProviderId) =>
  world.donations.asksPrivacy(service, name),
);
Given("{service} sends these with every payment:", (world: World, service: DonationProviderId, { rows }: Under) =>
  world.donations.sendsBesides(
    service,
    rows.map(({ words = "" }) => words),
  ),
);
When("{service} sends the last donation again", (world: World, service: DonationProviderId) => world.donations.sendsAgain(service));
When("{service} sends a donation of {money} from {string}", (world: World, service: DonationProviderId, money: Money, name: string) =>
  world.donations.pays(service, { name, money }),
);

// ------------------------------------------------------------ by somebody who has seen my link

const PRETENDS: Partial<Record<DonationProviderId, (world: World, money: Money, link: string) => Promise<unknown>>> = {
  kofi: ({ donations }, { value, currency }, link) =>
    donations.fromKofi({ from_name: "Mossy Owl", amount: value.toFixed(2), currency, verification_token: "99999999-0000-0000-0000-000000000000" }, link),
  // All that Buy Me a Coffee says can be made up.
  bmac: ({ donations, time }, money, link) =>
    donations.toBmacsLink(envelope("donation.created", payment({ buys: { kind: "donation" }, name: "Mossy Owl", money }).data, time.now()), link),
};
const pretends = (world: World, money: Money, service: DonationProviderId, which: "link" | "had"): Promise<unknown> => {
  const sends = PRETENDS[service];
  if (!sends) throw new Error(`Say what a pretend donation on ${DONATION_PROVIDER_WORDS[service]} is, in steps/donations/paying.ts`);
  const link = linked(world, service)[which];
  if (link === "") throw new Error(`I have had no such ${DONATION_PROVIDER_WORDS[service]} link`);
  return sends(world, money, link);
};
When("somebody sends a pretend donation of {money} to my {service} link", (world: World, money: Money, service: DonationProviderId) =>
  pretends(world, money, service, "link"),
);
When("somebody sends a pretend donation of {money} to my old {service} link", (world: World, money: Money, service: DonationProviderId) =>
  pretends(world, money, service, "had"),
);

// ------------------------------------------------------------ Ko-fi's own

When("{donor} donates {money} through my old Ko-fi link", async (world: World, { name }: Donor, { value, currency }: Money) => {
  const { had } = world.donations.kofi;
  if (had === "") throw new Error("I had no other Ko-fi link before");
  await world.donations.fromKofi({ from_name: name, amount: value.toFixed(2), currency }, had);
});
Given("I changed the verification token on Ko-fi's website", (world: World) => {
  world.donations.kofi.token = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
});
