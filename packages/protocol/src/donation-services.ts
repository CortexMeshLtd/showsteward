/**
 * The donation services, and what can come from them (decision records 51 and 65): names only,
 * importing nothing of ShowSteward's own, so the event catalogue, the rules and the catch-up can use
 * them too. donations.ts gives these out again with the rest of the donations contract.
 */
import { z } from "zod";

export const DONATION_PROVIDERS = [
  "kofi",
  "tiltify",
  "donordrive",
  "twitch-charity",
  "streamelements",
  "streamlabs",
  "patreon",
  "fourthwall",
  "throne",
  "bmac",
] as const;
export const donationProviderSchema = z.enum(DONATION_PROVIDERS);
export type DonationProviderId = z.output<typeof donationProviderSchema>;
export const isDonationProvider = (provider: string): provider is DonationProviderId => (DONATION_PROVIDERS as readonly string[]).includes(provider);

/** The services' own names. */
export const DONATION_PROVIDER_WORDS: Readonly<Record<DonationProviderId, string>> = {
  kofi: "Ko-fi",
  tiltify: "Tiltify",
  donordrive: "DonorDrive",
  "twitch-charity": "Twitch charity",
  streamelements: "StreamElements",
  streamlabs: "Streamlabs",
  patreon: "Patreon",
  fourthwall: "Fourthwall",
  throne: "Throne",
  bmac: "Buy Me a Coffee",
};

/**
 * Decision 65, "Greyed until each one is finished": a donation or membership service still waiting on
 * steps outside ShowSteward (an app to register, an approval) ships greyed with "Coming soon", whatever
 * the relay says. Nothing offers to connect it, and its Connect does nothing; its triggers stay for later.
 * Turning one on is its line here. Services not named are ready. Tiltify was finished on
 * 2026-12-27. Streamlabs was switched on on 2026-12-30 (owner), before Streamlabs has approved ShowSteward, so that
 * its reviewer can try the sign-in in a released copy: until it does, Streamlabs refuses accounts that aren't on the
 * app's list, and the sign-in says so (NOT_APPROVED_WORDS, streamlabs-page.tsx). Patreon and Fourthwall are built,
 * and stay Coming soon until the owner's steps for each are done (11-whats-left.md, "Waiting on you"). Throne (decision 110)
 * and Buy Me a Coffee (decision 111) were switched on on 2027-01-01, once the owner had tried each with a real account.
 */
export const SERVICE_READY: Readonly<Record<string, boolean>> = {
  tiltify: true,
  streamlabs: true,
  patreon: false,
  fourthwall: false,
  throne: true,
  bmac: true,
};

/** Whether a service is ready (SERVICE_READY), with a test copy's own answers over it. */
export function serviceReady(provider: string, override: Readonly<Record<string, boolean>> = {}): boolean {
  return override[provider] ?? SERVICE_READY[provider] ?? true;
}

/**
 * The services of decision record 65 whose sign-in and webhooks both go through ShowSteward's relay:
 * the streamer signs in on the service's own page, ShowSteward makes the webhook itself, and members
 * can be linked to viewers.
 */
export const SUPPORTER_PROVIDERS = ["patreon", "fourthwall"] as const satisfies readonly DonationProviderId[];
export type SupporterProviderId = (typeof SUPPORTER_PROVIDERS)[number];
export const supporterProviderSchema = z.enum(SUPPORTER_PROVIDERS);
export const isSupporterProvider = (provider: string): provider is SupporterProviderId => (SUPPORTER_PROVIDERS as readonly string[]).includes(provider);
/** The role a viewer linked to a paying patron or member has, made by ShowSteward when it is first needed (D-09, decision record 65). */
export const SUPPORTER_ROLE_NAMES: Readonly<Record<SupporterProviderId, string>> = { patreon: "Patron", fourthwall: "Fourthwall member" };

/**
 * The payments: money that reaches the streamer. A charity donation is a "donation". "chat-gift": gifts a viewer bought
 * for chat on Fourthwall, which Fourthwall then gives away in a draw (decision record 65).
 */
export const PAYMENT_KINDS = ["donation", "membership", "shop-order", "commission", "chat-gift"] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

/**
 * What comes from a wishlist site (Throne, decision 110): a gift bought, somebody chipping in for a gift, and a gift that
 * viewers paid for together being fully paid for. Throne's money goes on the item, never to the streamer, so nothing that adds
 * up money counts it, and none of them is a payment (`isDonorEvent` is false). wishlist-gifts.ts reads their events.
 * Buy Me a Coffee's wishlist is paid to the streamer as money (decision 111): `wishlistPaysStreamer`.
 */
export const WISHLIST_KINDS = ["wishlist-gift", "wishlist-chip-in", "wishlist-funded"] as const;
export type WishlistKind = (typeof WISHLIST_KINDS)[number];

/**
 * Whether what somebody puts towards a wishlist item there is the streamer's money. Everything that counts, adds up or ranks
 * money asks this of a chip-in, so a service is one answer here: Buy Me a Coffee's is (decision 111), Throne's never (110).
 */
export const wishlistPaysStreamer = (provider: string): boolean => provider === "bmac";

/** Everything a service can send. */
export const DONATION_KINDS = [...PAYMENT_KINDS, ...WISHLIST_KINDS] as const;
export const donationKindSchema = z.enum(DONATION_KINDS);
export type DonationKind = z.output<typeof donationKindSchema>;
export const isWishlistKind = (kind: DonationKind): kind is WishlistKind => (WISHLIST_KINDS as readonly string[]).includes(kind);

/** The event each kind is published as (event-catalogue.ts), and so which alert it plays. */
export const DONATION_EVENTS = {
  donation: "donation.received",
  membership: "donation.membership",
  "shop-order": "donation.shop_order",
  commission: "donation.commission",
  "chat-gift": "donation.chat_gift",
  "wishlist-gift": "wishlist.gift",
  "wishlist-chip-in": "wishlist.chip_in",
  "wishlist-funded": "wishlist.funded",
} as const satisfies Record<DonationKind, string>;

/** The events a payment from a donor arrives as. A wishlist gift is none, whoever its money goes to: it has its own alert, and words. */
export const DONOR_EVENTS: readonly string[] = PAYMENT_KINDS.map((kind) => DONATION_EVENTS[kind]);
export const isDonorEvent = (type: string): boolean => DONOR_EVENTS.includes(type);
/** The events of a wishlist site. */
export const WISHLIST_EVENTS: readonly string[] = WISHLIST_KINDS.map((kind) => DONATION_EVENTS[kind]);
export const isWishlistEvent = (type: string): boolean => WISHLIST_EVENTS.includes(type);

/**
 * The four ways the Wishlist gift alert says it (decision 110). Each event says which it is, so the alert's rule and a
 * rule of the streamer's own can go by it. A surprise that is fully paid for is "funded", and names no item.
 */
export const WISHLIST_WORDINGS = ["gift", "surprise", "chip-in", "funded"] as const;
export type WishlistWording = (typeof WISHLIST_WORDINGS)[number];

/**
 * Whether what somebody wrote with a wishlist gift may leave the dashboard. Throne lets a viewer mark their message as
 * private, and doesn't say whether those are sent to apps too. Until that has been seen with a real gift no message is
 * given to an alert, a rule or the overlay (decision 110). This is the one line to change then; a look that shows the message by
 * itself also needs `message` among the Wishlist gift's values (alert-look-rules.ts).
 */
export const WISHLIST_MESSAGES_ON_STREAM: boolean = false;

/** The tier of somebody who pays Buy Me a Coffee each month without one of the streamer's levels (decision 111). */
export const MONTHLY_SUPPORTER = "Monthly supporter";
/** And of somebody who pays so each year. */
export const YEARLY_SUPPORTER = "Yearly supporter";
/** How often somebody without a level pays, by the tier they are told of with; null for a level of the streamer's. */
export const supportEvery = (tier: string): "monthly" | "yearly" | null =>
  tier === MONTHLY_SUPPORTER ? "monthly" : tier === YEARLY_SUPPORTER ? "yearly" : null;

/** How a donor who asked to stay private is named. */
export const PRIVATE_DONOR = "Someone";
/** How Patreon's patrons who hide who they are are named (decision record 65). */
export const HIDDEN_PATRON = "Anonymous";

/**
 * What supporters do that plays no alert (decision record 65): each is listed in Activity and is a rule
 * trigger. A renewal is not here: it is a membership payment with `first: false`, counted like Ko-fi's.
 */
export const SUPPORTER_EVENTS = {
  /** A member moved to another tier or amount: Patreon's upgrades and downgrades, Fourthwall's membership changes. */
  changed: "supporter.membership_changed",
  /** A membership ended: cancelled on Patreon, or expired on Fourthwall. */
  ended: "supporter.membership_ended",
  /** Fourthwall: a draw for gifts bought for chat started, and ended. Fourthwall runs the draw, not ShowSteward. */
  drawStarted: "supporter.gift_draw_started",
  drawEnded: "supporter.gift_draw_ended",
} as const;
export const SUPPORTER_EVENT_TYPES: readonly string[] = Object.values(SUPPORTER_EVENTS);
export const isSupporterEvent = (type: string): boolean => SUPPORTER_EVENT_TYPES.includes(type);
