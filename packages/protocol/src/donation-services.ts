/**
 * The donation services, and what can come from them (decision records 51 and 65): names only,
 * importing nothing of ShowSteward's own, so the event catalogue, the rules and the catch-up can use
 * them too. donations.ts gives these out again with the rest of the donations contract.
 */
import { z } from "zod";

export const DONATION_PROVIDERS = ["kofi", "tiltify", "donordrive", "twitch-charity", "streamelements", "streamlabs", "patreon", "fourthwall"] as const;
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
};

/**
 * Decision 65, "Greyed until each one is finished": a donation or membership service still waiting on
 * steps outside ShowSteward (an app to register, an approval) ships greyed with "Coming soon", whatever
 * the relay says. Nothing offers to connect it, and its Connect does nothing; its triggers stay for later.
 * Turning one on is its line here. Services not named are ready. Tiltify was finished on
 * 2026-12-27. Streamlabs was switched on on 2026-12-30 (owner), before Streamlabs has approved ShowSteward, so that
 * its reviewer can try the sign-in in a released copy: until it does, Streamlabs refuses accounts that aren't on the
 * app's list, and the sign-in says so (NOT_APPROVED_WORDS, streamlabs-page.tsx). Patreon and Fourthwall are built,
 * and stay Coming soon until the owner's steps for each are done (11-whats-left.md, "Waiting on you").
 */
export const SERVICE_READY: Readonly<Record<string, boolean>> = { tiltify: true, streamlabs: true, patreon: false, fourthwall: false };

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
 * What came in. A charity donation is a "donation". "chat-gift": gifts a viewer bought for chat on
 * Fourthwall, which Fourthwall then gives away in a draw (decision record 65).
 */
export const DONATION_KINDS = ["donation", "membership", "shop-order", "commission", "chat-gift"] as const;
export const donationKindSchema = z.enum(DONATION_KINDS);
export type DonationKind = z.output<typeof donationKindSchema>;

/** The event each kind is published as (event-catalogue.ts), and so which alert it plays. */
export const DONATION_EVENTS = {
  donation: "donation.received",
  membership: "donation.membership",
  "shop-order": "donation.shop_order",
  commission: "donation.commission",
  "chat-gift": "donation.chat_gift",
} as const satisfies Record<DonationKind, string>;

/** The events a payment from a donor arrives as. */
export const DONOR_EVENTS: readonly string[] = Object.values(DONATION_EVENTS);
export const isDonorEvent = (type: string): boolean => DONOR_EVENTS.includes(type);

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
