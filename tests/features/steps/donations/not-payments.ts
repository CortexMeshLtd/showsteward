/** What a service sends that nobody paid me: each as its website sends it, and always from somebody the scenario doesn't name. */
import { expect } from "vitest";
import { fourthwallData } from "../../../../packages/core/src/donations/testing.js";
import { DONATION_PROVIDER_WORDS, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { envelope, membership, payment, type Becomes } from "../../run/bmac-site.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const WHO = "Mossy Owl";
/** A payment on Buy Me a Coffee, as it is but for one thing. */
const onBmac =
  (kind: "donation" | "shop-order", type: string, change: Record<string, unknown> = {}) =>
  (world: World) => {
    const { data } = payment({ buys: { kind }, name: WHO, money: { value: 5, currency: "GBP" } });
    return world.donations.toBmacsLink(envelope(type, { ...data, ...change }, world.time.now()));
  };
/** A membership there that this story told nothing of. */
const memberOnBmac =
  (becomes: Becomes, live = true) =>
  (world: World) => {
    const { type, data } = membership({ id: 9, name: WHO, level: "Gold", money: { value: 5, currency: "GBP" } }, becomes);
    return world.donations.toBmacsLink(envelope(type, data, world.time.now(), { live }));
  };
const order = (change: Record<string, unknown>) => (world: World) =>
  world.donations.fromFourthwall("ORDER_PLACED", { ...fourthwallData.order(WHO, 25, 1), ...change });
const NOT_PAID: Partial<Record<DonationProviderId, Record<string, (world: World) => Promise<unknown>>>> = {
  donordrive: {
    "an event's registration fee": async (world) =>
      (await world.donations.fakes()).donordrive.donate(await world.donations.page(), { name: WHO, amount: 15, isRegFee: true }),
    "a donation with its amount hidden": async (world) =>
      (await world.donations.fakes()).donordrive.donate(await world.donations.page(), { name: WHO, amount: null }),
  },
  streamelements: {
    "a tip that failed to go through": async (world) =>
      (await world.donations.fakes()).streamelements.tip(await world.donations.mine(), { name: WHO, status: "failed" }),
    "a tip that is still being paid": async (world) =>
      (await world.donations.fakes()).streamelements.tip(await world.donations.mine(), { name: WHO, status: "pending" }),
  },
  streamlabs: {
    "a YouTube Super Chat": async (world) =>
      (await world.donations.fakes()).streamlabs.send({
        type: "superchat",
        for: "youtube_account",
        message: [{ name: WHO, amount: "5000000", currency: "USD", id: "3", _id: "c" }],
      }),
  },
  fourthwall: {
    "a donation somebody never paid": (world) => world.donations.fromFourthwall("DONATION", { ...fourthwallData.donation(WHO, 5), status: "OPEN" }),
    "an order that was cancelled": order({ status: "CANCELLED" }),
    "an order for a free sample": order({ source: { type: "SAMPLES_ORDER" } }),
    "a winner claiming a gift": order({ source: { type: "GIVEAWAY_LINKS" } }),
    "a thank-you I sent to a supporter": (world) => world.donations.fromFourthwall("THANK_YOU_SENT", { id: "ty_1", username: WHO }),
  },
  bmac: {
    "a shop purchase that was edited": onBmac("shop-order", "extra_purchase.updated"),
    "a kind of event that is new": onBmac("donation", "gift_card.created"),
    "a donation with no amount": onBmac("donation", "donation.created", { amount: undefined }),
    "an update of a member from before I connected": memberOnBmac("updated"),
    "a test of a member's new level": memberOnBmac("updated", false),
    "a test of a cancelled membership": memberOnBmac("cancelled", false),
    "a message that isn't Buy Me a Coffee's": (world) => world.donations.toBmacsLink("hello=there"),
  },
  patreon: {
    "a free member who joined": (world) =>
      world.donations.asPatron("members:create", WHO, {}, { cents: 0, tierId: null, status: null, chargeDate: null, chargeStatus: null }),
    "a member with a free trial who joined": (world) => world.donations.asPatron("members:pledge:create", WHO, { tier: "Gold" }, { freeTrial: true }),
    "a member with a gifted membership who joined": (world) => world.donations.asPatron("members:pledge:create", WHO, { tier: "Gold" }, { gifted: true }),
  },
};
When("{service} sends {string}", async (world: World, service: DonationProviderId, what: string) => {
  const sends = NOT_PAID[service]?.[what];
  if (!sends) throw new Error(`Say what "${what}" is on ${DONATION_PROVIDER_WORDS[service]}, in steps/donations/not-payments.ts`);
  await sends(world);
  await world.time.settle();
  // Those that are asked now and then have been: it is there, and was read.
  if (service === "tiltify" || service === "donordrive") await world.donations.asksAgain(service);
});

/** A service tries again what isn't answered with a thank-you, and after enough of those stops sending at all. */
Then("{service} doesn't try it again", (world: World, service: DonationProviderId) => {
  if (service !== "bmac") throw new Error(`Say what ${DONATION_PROVIDER_WORDS[service]} was told, in run/donations-world.ts`);
  expect(world.donations.bmacWasTold).toBe(200);
});

// ------------------------------------------------------------ what happened on Twitch, a second time

/** Twitch's event, and the same as Streamlabs sends it to whoever listens there. */
const STREAMLABS: Record<string, (event: Record<string, unknown>) => { type: string; row: Record<string, unknown> }> = {
  "channel.follow": ({ user_name }) => ({ type: "follow", row: { name: user_name } }),
  "channel.subscribe": ({ user_name, tier }) => ({ type: "subscription", row: { name: user_name, months: 1, sub_plan: tier } }),
  "channel.bits.use": ({ user_name, bits }) => ({ type: "bits", row: { name: user_name, amount: String(bits) } }),
  "channel.raid": ({ from_broadcaster_user_name, viewers }) => ({ type: "raid", row: { name: from_broadcaster_user_name, raiders: viewers } }),
};
Given("{service} passes on what happens on Twitch", async (world: World, service: DonationProviderId) => {
  if (service !== "streamelements" && service !== "streamlabs") throw new Error(`${DONATION_PROVIDER_WORDS[service]} passes nothing on`);
  const { streamelements, streamlabs } = await world.donations.fakes();
  const mine = await world.donations.mine();
  const { events } = world;
  const notify = events.notify.bind(events);
  let made = 0;
  events.notify = (type, event, options) => {
    const id = notify(type, event, options);
    const passed = STREAMLABS[type]?.(event);
    if (!passed) return id;
    if (service === "streamlabs")
      streamlabs.send({ type: passed.type, for: "twitch_account", message: [{ ...passed.row, id: String(++made), _id: `twitch${made}` }] });
    else if (type === "channel.follow") streamelements.forwardFollow(mine, String(event.user_name));
    else throw new Error(`Say how StreamElements passes on ${type}, in run/donations-world.ts`);
    return id;
  };
});
