/**
 * A payment from a donor, whatever it was for (decision record 51): a donation, a membership, a shop
 * order or a commission, read from its event in one place, with the words every list and notice
 * says about it. Anything that shows, counts or thanks "donations" asks here, so a new kind
 * reaches all of them at once.
 *
 * "Latest donation", "Top of the stream" and {top_donation} are about donations alone, so they ask
 * `donatedMoney` (wishlist-gifts.ts). A wishlist gift is no payment: that file reads those.
 */
import { DONATION_EVENTS, DONATION_PROVIDER_WORDS, PAYMENT_KINDS, PRIVATE_DONOR, supportEvery, type PaymentKind } from "./donation-services.js";
import {
  chatGiftPayloadSchema,
  commissionPayloadSchema,
  donationReceivedPayloadSchema,
  membershipPayloadSchema,
  shopOrderPayloadSchema,
  type Money,
} from "./event-catalogue.js";

/** Where a service's id is not one of DONATION_PROVIDERS (yet): its name all the same. */
const OTHER_SERVICES: Readonly<Record<string, string>> = {};

/** A service's own name for its id: "Ko-fi" for "kofi". An id ShowSteward does not know is given back as it is. */
export function donationServiceName(provider: string): string {
  const names: Readonly<Record<string, string>> = { ...DONATION_PROVIDER_WORDS, ...OTHER_SERVICES };
  return Object.hasOwn(names, provider) ? (names[provider] ?? provider) : provider;
}

export interface DonorPayment {
  readonly kind: PaymentKind;
  readonly provider: string;
  /** The service's own name: "Ko-fi". */
  readonly service: string;
  /** Never empty: "Someone" when they gave no name or asked to stay private. */
  readonly donorName: string;
  readonly amount: Money;
  readonly message: string;
  /** Donations: the charity it went to; "" when it went to the streamer. */
  readonly charity: string;
  /** Donations: how many coffees that is, on Buy Me a Coffee; null on any other service. */
  readonly coffees: number | null;
  /** Memberships: the tier's name; "" when the service gives none. */
  readonly tier: string;
  /** Memberships: the payment that started it. */
  readonly first: boolean;
  /** Shop orders: how many things. Gifts to chat: how many gifts. */
  readonly items: number;
  /** Gifts to chat: what was bought; "" otherwise. */
  readonly item: string;
}

/** The payment in an event, or null when it is not one (or not a good one). */
export function donorPayment(event: { readonly type: string; readonly payload: unknown }): DonorPayment | null {
  const kind = PAYMENT_KINDS.find((k) => DONATION_EVENTS[k] === event.type);
  if (!kind) return null;
  const of = (
    p: { provider: string; donorName: string; amount: Money; message: string },
    more: Partial<Pick<DonorPayment, "charity" | "coffees" | "tier" | "first" | "items" | "item">> = {},
  ): DonorPayment => ({
    kind,
    provider: p.provider,
    service: donationServiceName(p.provider),
    donorName: p.donorName.trim() || PRIVATE_DONOR,
    amount: p.amount,
    message: p.message,
    charity: "",
    coffees: null,
    tier: "",
    first: false,
    items: 1,
    item: "",
    ...more,
  });
  switch (kind) {
    case "donation": {
      const p = donationReceivedPayloadSchema.safeParse(event.payload);
      return p.success ? of(p.data, { charity: p.data.charity?.trim() ?? "", coffees: p.data.coffees ?? null }) : null;
    }
    case "membership": {
      const p = membershipPayloadSchema.safeParse(event.payload);
      return p.success ? of(p.data, { tier: p.data.tier.trim(), first: p.data.first }) : null;
    }
    case "shop-order": {
      const p = shopOrderPayloadSchema.safeParse(event.payload);
      return p.success ? of(p.data, { items: p.data.items }) : null;
    }
    case "commission": {
      const p = commissionPayloadSchema.safeParse(event.payload);
      return p.success ? of(p.data) : null;
    }
    case "chat-gift": {
      const p = chatGiftPayloadSchema.safeParse(event.payload);
      return p.success ? of(p.data, { items: p.data.count, item: p.data.item.trim() }) : null;
    }
  }
}

/** Memberships' {joined}: what the donor just did, after their name. */
export const membershipJoined = (first: boolean): string => (first ? "became a member" : "renewed");
/** Memberships' {tier} when the service gives no tier. */
export const PLAIN_MEMBER = "Member";

/** The longest donor name and tier an alert, a chat line or a spoken line says. Services allow 100 characters, which no card can show at a size viewers can read. */
export const DONOR_WORDS_MAX = 40;

/** Text cut to a length with "…", never through the middle of an emoji. */
export function cutWords(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text
    .slice(0, max - 1)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd()}…`;
}

/** "Gold" for "Gold", "Gold member" and "Gold membership", so the words after it are not said twice. */
const tierWord = (tier: string): string => cutWords(tier.replace(/\s(member(ship)?|tier)$/i, "").trimEnd(), 60);

/**
 * What the donor did, after their name: "donated £5.00 on Ko-fi", "became a Gold member on Ko-fi ·
 * £4.00", "bought 2 things from your Ko-fi shop · £12.00", "gave $10.00 to SpecialEffect through
 * Tiltify". `money` is the amount as it is written.
 */
export function donorDid(payment: DonorPayment, money: string): string {
  const { service } = payment;
  switch (payment.kind) {
    case "donation":
      return payment.charity ? `gave ${money} to ${cutWords(payment.charity, 80)} through ${service}` : `donated ${money} on ${service}`;
    case "membership": {
      const tier = tierWord(payment.tier);
      if (!payment.first) return `renewed their ${tier ? `${tier} ` : ""}membership on ${service} · ${money}`;
      const every = supportEvery(payment.tier);
      if (every) return `became a ${every} supporter on ${service} · ${money}`;
      const a = /^[aeiou]/i.test(tier) ? "an" : "a";
      return `became ${tier ? `${a} ${tier}` : "a"} member on ${service} · ${money}`;
    }
    case "shop-order":
      return `bought ${payment.items === 1 ? "something" : `${payment.items.toLocaleString("en-GB")} things`} from your ${service} shop · ${money}`;
    case "commission":
      return `commissioned you on ${service} · ${money}`;
    case "chat-gift": {
      const what = payment.items === 1 ? "a gift" : `${payment.items.toLocaleString("en-GB")} gifts`;
      return `gave ${what} to chat on ${service}${payment.item ? ` (${cutWords(payment.item, 60)})` : ""} · ${money}`;
    }
  }
}
