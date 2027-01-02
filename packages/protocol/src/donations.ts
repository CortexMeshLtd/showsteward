/**
 * Donations (milestone M10, decision record 51): what the Integrations screens ask the Core for.
 *
 * Ko-fi through the relay (S-08), Tiltify, DonorDrive and Twitch's own charity tool (S-07),
 * StreamElements tips through its websocket with the streamer's JWT (S-07-streamelements, decision 65),
 * Streamlabs (S-07-streamlabs, decision 65), whose sign-in goes through the relay and whose
 * donations come straight from its socket, Patreon and Fourthwall (S-08-patreon and
 * S-08-fourthwall, decision 65), which sign in and send their webhooks through the relay, Throne
 * (S-08-throne, decision 110), a wishlist site, and Buy Me a Coffee (S-08-bmac, decision 111), whose links are made and pasted
 * as Ko-fi's is.
 *
 * Nothing here ever carries a token, a relay key or a donor's email address. The StreamElements JWT
 * is only in the one request that connects it. The links for Ko-fi, Throne and Buy Me
 * a Coffee are secret too: each is only in the answer to `donations.kofiLink`, `donations.throneLink` or `donations.bmacLink`, never in the state.
 */
import { z } from "zod";
import { DONATION_PROVIDERS, donationKindSchema, donationProviderSchema, supporterProviderSchema, type DonationProviderId } from "./donation-services.js";
import { moneySchema } from "./event-catalogue.js";
import { regularWhoSchema } from "./regulars.js";

export * from "./donation-services.js";

const text = (max: number) => z.string().max(max);
const time = z.number().int().nonnegative();

export const DONATION_LIMITS = {
  /** "Recent events": kept this long, and never more than this many for one service. */
  keptDays: 30,
  keptEvents: 500,
  /** How many `donations.recent` gives at once. */
  shown: 50,
  /** Service ids already handled, so a repeat never plays twice. */
  seen: 2000,
  maxAmount: 1_000_000,
} as const;

/**
 * How a service stands:
 * - "off": not connected.
 * - "connecting": the streamer has something to finish (paste the link, sign in, pick a campaign).
 * - "on": connected and listening.
 * - "trouble": connected, but the service or the relay cannot be reached now. It keeps trying; `problem` says what it means.
 * - "needs-you": the streamer has to do something (sign in again, allow it on Twitch). Until then it has stopped, unless `arriving` says otherwise.
 */
export const donationStatusSchema = z.enum(["off", "connecting", "on", "trouble", "needs-you"]);
export type DonationStatus = z.output<typeof donationStatusSchema>;

/**
 * What puts "needs-you" right, so a page can offer it as a button:
 * - "sign-in": sign in to the service again. - "allow": allow it on Twitch again.
 * - "campaign": choose another campaign. - "page": paste another fundraising page's address.
 * - "new-link": make a new link for Ko-fi, Throne or Buy Me a Coffee. - "connect-again": `donations.retry`. - "update": update ShowSteward.
 * - "token": paste the StreamElements JWT again.
 * Patreon and Fourthwall use "sign-in" and "connect-again".
 */
export const donationNeedsSchema = z.enum(["sign-in", "allow", "campaign", "page", "new-link", "connect-again", "update", "token"]);
export type DonationNeeds = z.output<typeof donationNeedsSchema>;

/** The services that raise money for a charity: the ones with a campaign, whose total a goal bar can follow. */
export const CHARITY_PROVIDERS = ["tiltify", "donordrive", "twitch-charity"] as const satisfies readonly DonationProviderId[];
export type CharityProviderId = (typeof CHARITY_PROVIDERS)[number];

/** A campaign's total is often more than one donation can be (moneySchema), so it has a larger limit: what a goal bar can show. */
export const campaignMoneySchema = moneySchema.extend({ value: z.number().nonnegative().max(1_000_000_000) });

/** A charity campaign's total, from Tiltify, DonorDrive or Twitch. */
export const donationCampaignSchema = z.object({
  id: text(200),
  /** The campaign's or fundraiser's own name. */
  name: text(300),
  /** Who it is for; "" when the service does not say. */
  charity: text(300),
  raised: campaignMoneySchema,
  /** null when no goal is set. */
  goal: campaignMoneySchema.nullable(),
  /** Tiltify: smallest first. Empty for the others. */
  milestones: z.array(z.object({ name: text(300), amount: campaignMoneySchema })).max(50),
  /** The public page, https only; null when the service gives none. */
  url: z.string().url().startsWith("https://").max(1000).nullable(),
  /** When any of this last changed. `checkedAt` says when the service last answered. */
  updatedAt: time,
});
export type DonationCampaign = z.output<typeof donationCampaignSchema>;

/** One line of "Recent events" on a service's page. */
export const donationRecordSchema = z.object({
  id: text(64),
  provider: donationProviderSchema,
  kind: donationKindSchema,
  at: time,
  /** As it was published: "Someone" when the donor asked to stay private. */
  donorName: text(100),
  /** null only for a wishlist gift with no price to say: a surprise, or one that is fully paid for. */
  amount: moneySchema.nullable(),
  message: text(1000),
  /** Buy Me a Coffee: they wrote `message` for the streamer alone. It is in "Recent events" and nowhere else (decision 111). */
  messageHidden: z.boolean().optional(),
  /** Donations: how many coffees that is, on Buy Me a Coffee. */
  coffees: z.number().int().min(1).max(1_000_000).optional(),
  /**
   * What ShowSteward did with it: "played", its alert was on stream; "listed", it was not (under the
   * smallest amount, the alert switched off, no overlay page open, or it came while ShowSteward was
   * closed); "queued", its alert is waiting its turn; "waiting", it is kept until the next stream.
   */
  outcome: z.enum(["played", "listed", "queued", "waiting"]),
  /** Why it was only listed, in plain words: "Under your £1.00 minimum". null otherwise. */
  reason: text(200).nullable(),
  /** The service's own test button sent it. */
  test: z.boolean(),
  /** A membership's tier, and whether it is a new member's first payment. */
  tier: text(100).optional(),
  first: z.boolean().optional(),
  /** Shop orders: how many things. Gifts to chat: how many gifts. */
  items: z.number().int().min(1).max(100_000).optional(),
  /** Gifts to chat and wishlist gifts: what was bought. Missing for a surprise. */
  item: text(200).optional(),
  /** Wishlist gifts: nobody is told what it is. */
  surprise: z.boolean().optional(),
  /** Wishlist gifts: where the item's picture is, for fetching it again when its alert plays later. */
  picture: text(2000).optional(),
  /** Who it was for, when the service says. */
  charity: text(300).optional(),
  /** The donor asked to stay private, so `donorName` is "Someone". */
  anonymous: z.boolean().optional(),
  /** It came late and everything that lists and counts donations has heard of it: only its alert is left. */
  counted: z.boolean().optional(),
  /** Kept for a stream, and let into the alerts queue in one: until its alert has its turn it can go back to waiting (decision 105). */
  forStream: z.boolean().optional(),
  /** Its alert has had its turn: still "queued" when ShowSteward closed, it was on stream then, and counts as played. */
  onStream: z.boolean().optional(),
});

/**
 * Patreon and Fourthwall (decision record 65) and Buy Me a Coffee (111): what else a supporter did, which plays no alert, as a
 * line of "Recent events" (a membership that changed or ended, a gift draw, a refund). Payments are DonationRecords.
 */
export const supporterNoteSchema = z.object({
  id: text(64),
  at: time,
  /** "mossy_owl moved up to Silver", "A gift draw started for Hoodie × 5". */
  text: text(300),
  icon: z.enum(["up", "down", "x", "gift", "flag", "info"]),
});
export type SupporterNote = z.output<typeof supporterNoteSchema>;
export type DonationRecord = z.output<typeof donationRecordSchema>;

const service = {
  status: donationStatusSchema,
  /** Plain words for "trouble" and "needs-you", and for a sign-in that did not work ("off" or "connecting"); null otherwise. */
  problem: text(400).nullable(),
  /** Only with "needs-you", and only when something in ShowSteward can be done about it. */
  needs: donationNeedsSchema.optional(),
  /**
   * Only with "needs-you", when it hasn't simply stopped. "yes": what people give still arrives and plays. "not-known":
   * messages were ignored, and whether they were the real ones can't be told (Ko-fi's token was changed, or a stranger
   * sent them), so nothing says that donations arrive, or that they don't.
   */
  arriving: z.enum(["yes", "not-known"]).optional(),
  /** Who or what is connected: the Tiltify account, the fundraiser's name. "" when there is none. */
  account: text(200),
  connectedAt: time.nullable(),
  /** The last time the service or the relay answered. */
  checkedAt: time.nullable(),
  /** "Play the alert for donations". Off: they are listed in Activity only. */
  playAlerts: z.boolean(),
  /** "Hide supporters' names" (decision record 65): alerts, lists and rules say "Someone". Off by default. */
  hideNames: z.boolean(),
  /** Smallest amount that plays an alert, in the streamer's own currency; 0 plays every one. A donation in another currency always plays. */
  smallest: z.number().min(0).max(DONATION_LIMITS.maxAmount),
  /** The newest donation, for the card's "Last event received 9 minutes ago". */
  last: donationRecordSchema.nullable(),
  /** Goes up whenever a line of `donations.recent` is added or changes, so a window knows to ask again. */
  changes: z.number().int().nonnegative(),
  /** "23 events this month". */
  thisMonth: z.number().int().nonnegative(),
  /** S-08 "none missed": this month's donations that were lost before ShowSteward could collect them. Absent when none were. */
  missedThisMonth: z.number().int().positive().optional(),
};

/** What Patreon and Fourthwall add to the shared part (decision record 65). */
const supporterService = {
  ...service,
  /** The relay's last answer for this service's install; "idle" before it is asked. */
  relay: z.enum(["idle", "online", "offline"]),
  /** ShowSteward's relay is online for this copy (RELAY_ONLINE, or a test's own relay): only then is a sign-in offered. */
  relayReady: z.boolean(),
  /** The campaign's or the shop's name; "" before it is known. */
  page: text(300),
  /** A sign-in is open in the browser. */
  signingIn: z.boolean(),
  /** How many supporters are linked to viewers by hand (D-09). */
  linked: z.number().int().nonnegative(),
  /** The newest of what else supporters did: memberships changed or ended, gift draws. Newest first. */
  notes: z.array(supporterNoteSchema).max(20),
};

export const donationServiceSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("kofi"),
    ...service,
    /** The relay's last answer, apart from whether Ko-fi has sent anything. */
    relay: z.enum(["idle", "online", "offline"]),
    /** ShowSteward's relay is online for this copy (RELAY_ONLINE, or a test's own relay): only then can a link be made. */
    relayReady: z.boolean(),
    /** Ko-fi has sent something to this link, so step 2 is done. */
    heardFrom: z.boolean(),
  }),
  z.object({
    provider: z.literal("throne"),
    ...service,
    /** As Ko-fi's three. */
    relay: z.enum(["idle", "online", "offline"]),
    relayReady: z.boolean(),
    /** Throne has sent something to this link, so it belongs to that Throne account from then on. */
    heardFrom: z.boolean(),
  }),
  z.object({
    provider: z.literal("bmac"),
    ...service,
    /** As Ko-fi's three. */
    relay: z.enum(["idle", "online", "offline"]),
    relayReady: z.boolean(),
    heardFrom: z.boolean(),
    /** What else its supporters did: refunds, and memberships that changed, were paused or ended. Newest first. */
    notes: z.array(supporterNoteSchema).max(20),
  }),
  z.object({
    provider: z.literal("tiltify"),
    ...service,
    /** The sign-in goes through ShowSteward's relay: false until it is online (RELAY_ONLINE), when Sign in can't be started. */
    relayReady: z.boolean(),
    /** Signed in and choosing: their campaigns, newest first. null before sign-in and while they load. */
    campaigns: z
      .array(z.object({ id: text(200), name: text(300), raised: campaignMoneySchema, live: z.boolean(), team: z.boolean() }))
      .max(100)
      .nullable(),
    campaign: donationCampaignSchema.nullable(),
  }),
  z.object({ provider: z.literal("donordrive"), ...service, campaign: donationCampaignSchema.nullable() }),
  z.object({
    provider: z.literal("streamlabs"),
    ...service,
    /** The sign-in goes through ShowSteward's relay: false until it is online (RELAY_ONLINE), when Sign in can't be started. */
    relayReady: z.boolean(),
    /** Signed in, whether or not its socket is open now. `account` is the name Streamlabs gives, or "" when it gives none. */
    signedIn: z.boolean(),
    /** A sign-in is open in the streamer's browser. */
    signingIn: z.boolean(),
  }),
  z.object({
    provider: z.literal("twitch-charity"),
    ...service,
    /** Twitch has been asked and allows it. */
    allowed: z.boolean(),
    /** null when no charity campaign is running on Twitch. */
    campaign: donationCampaignSchema.nullable(),
  }),
  z.object({
    provider: z.literal("streamelements"),
    ...service,
    /** Tips StreamElements is holding for the streamer to approve (its tips moderation), heard of since ShowSteward started. */
    held: z.number().int().nonnegative(),
  }),
  z.object({
    provider: z.literal("patreon"),
    ...supporterService,
    /** Patreon paused the webhook after failed deliveries, and ShowSteward turned it back on at this time; null otherwise. */
    unpausedAt: time.nullable(),
  }),
  z.object({
    provider: z.literal("fourthwall"),
    ...supporterService,
    /** The one-time note about Fourthwall's own Streamlabs link was dismissed. */
    noteSeen: z.boolean(),
  }),
]);
export type DonationService = z.output<typeof donationServiceSchema>;

/**
 * Whether it belongs under "Connected". One that is only half set up (a link made, a campaign not
 * chosen yet) stays under "Available" with what is left to do; a sign-in made again for a campaign
 * that is followed does not move it.
 */
export function donationConnected(service: DonationService): boolean {
  switch (service.provider) {
    case "kofi":
    case "throne":
    case "bmac":
      return service.status !== "off" && service.status !== "connecting";
    case "twitch-charity":
      return service.status !== "off";
    case "streamelements":
      return service.status !== "off" && service.status !== "connecting";
    case "streamlabs":
      return service.signedIn;
    case "patreon":
    case "fourthwall":
      return service.status !== "off" && service.status !== "connecting";
    default:
      return service.status !== "off" && service.campaign !== null;
  }
}

/** `donations.get`, and the `donations.state` topic. */
export const donationsStateSchema = z.object({
  /** One for each of DONATION_PROVIDERS, in that order. */
  services: z.array(donationServiceSchema).length(DONATION_PROVIDERS.length),
  /** The currency amounts are typed in, and what is meant when a service does not name one (DonorDrive). */
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** Donations kept to play when the streamer next goes live (S-18). */
  waiting: z.number().int().nonnegative(),
  /**
   * Services that ship greyed with "Coming soon" (SERVICE_READY in donation-services.ts, decision 65):
   * nothing offers to connect them, and their Connect does nothing. A test copy can be told otherwise.
   */
  comingSoon: z.array(donationProviderSchema).max(DONATION_PROVIDERS.length),
});
export type DonationsState = z.output<typeof donationsStateSchema>;

/** What an action that can be refused answers: done, or why not in plain words. */
export const donationOutcomeSchema = z.discriminatedUnion("ok", [z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), message: text(400) })]);
export type DonationOutcome = z.output<typeof donationOutcomeSchema>;

/** `donations.tiltifySignIn` and `donations.signIn`: the window opens `url` in the streamer's browser, and the state says how it went. */
export const tiltifySignInSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), url: z.string().url().max(1000) }),
  z.object({ ok: z.literal(false), message: text(400) }),
]);
export type TiltifySignIn = z.output<typeof tiltifySignInSchema>;
/** `donations.streamlabsSignIn`: the same as Tiltify's. */
export const streamlabsSignInSchema = tiltifySignInSchema;
export type StreamlabsSignIn = TiltifySignIn;

const ofProvider = z.object({ provider: donationProviderSchema });
const ofSupporterService = z.object({ provider: supporterProviderSchema });
export const donationParams = {
  provider: ofProvider,
  recent: ofProvider.extend({ limit: z.number().int().min(1).max(DONATION_LIMITS.keptEvents).default(DONATION_LIMITS.shown) }),
  set: ofProvider.extend({
    playAlerts: z.boolean().optional(),
    smallest: z.number().min(0).max(DONATION_LIMITS.maxAmount).optional(),
    hideNames: z.boolean().optional(),
    /** Fourthwall: the one-time note about its Streamlabs link was dismissed. */
    noteSeen: z.literal(true).optional(),
  }),
  /** Patreon and Fourthwall: "Sign in with …" and Cancel. */
  signIn: ofSupporterService,
  /** D-09: the supporters that can be linked to a viewer. */
  supporters: z.object({}),
  /** D-09 "Link to a patron or member": `who` null unlinks. */
  link: ofSupporterService.extend({ id: text(200).min(1), who: regularWhoSchema.nullable() }),
  currency: z.object({ currency: z.string().regex(/^[A-Z]{3}$/) }),
  /** "Send a test": a made-up one through the same alert. Nothing is sent to the service. */
  test: ofProvider.extend({
    kind: donationKindSchema.default("donation"),
    amount: z.number().positive().max(DONATION_LIMITS.maxAmount).default(5),
    /** A wishlist gift, or one that is fully funded: as a surprise. */
    surprise: z.boolean().default(false),
  }),
  replay: z.object({ id: text(64).min(1) }),
  tiltifyCampaign: z.object({ id: text(200).min(1) }),
  /** The fundraising page's address as copied from the browser, a short address, or a team's page. */
  donorDrivePage: z.object({ address: text(1000).min(1) }),
  /** The JWT copied from the StreamElements dashboard. Kept by the Core in the secret store only, never sent back. */
  streamElementsToken: z.object({ token: z.string().min(1).max(4000) }),
} as const;

/** `donations.kofiLink`, `donations.throneLink` and `donations.bmacLink`: the address to paste into the service. Only ever given to ShowSteward's own window. */
export const serviceLinkSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), link: z.string().url().max(400) }),
  z.object({ ok: z.literal(false), message: text(400) }),
]);
export type ServiceLink = z.output<typeof serviceLinkSchema>;

/** One patron or member ShowSteward has heard of, for D-09's "Link to a patron or member". Kept only on this PC. */
export const supporterSchema = z.object({
  provider: supporterProviderSchema,
  /** The service's id for them. */
  id: text(200),
  /** Their name on the service, never hidden here: this list is only on the streamer's own screen. */
  name: text(100),
  tier: text(100),
  /** Paying now: a linked viewer has the automatic role while this is true. */
  paying: z.boolean(),
  lastAt: time,
  /** The viewer linked to them by hand; null when none is. */
  viewer: regularWhoSchema.nullable(),
});
export type Supporter = z.output<typeof supporterSchema>;
export const supportersResultSchema = z.object({ supporters: z.array(supporterSchema).max(1000) });
