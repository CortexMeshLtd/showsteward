/**
 * What ShowSteward and its relay say to each other (decision records 8 and 51). The relay is a
 * Cloudflare Worker (apps/relay) that gives Ko-fi an address on the internet to send to, and holds
 * the secret Tiltify's sign-in needs. It also serves the read-only list page of a streamer's sounds
 * (decision record 66, SP-01), on showsteward.com/sounds/ through a zone route as well as on its own address.
 *
 * Two keys, made by the relay and never shown together:
 * - the write key is in the link pasted into Ko-fi. Whoever has it can send pretend donations. Until
 *   the app has said which sender is the real one, they share the room here with the real ones; after
 *   that they are refused.
 * - the read key stays in the app's secret store. It collects donations, changes the link and
 *   removes the install.
 * The relay keeps only hashes of both.
 *
 * Sealed messages. The app also makes a key pair (ECDH, P-256) and gives the relay the public half. A
 * message is cleaned (KOFI_KEPT) and sealed before it is stored, so what is stored, and any copy
 * Cloudflare has of it, can be read only by that app. Each is sealed with a key pair of its own:
 *   secret = ECDH(the message's private key, the app's public key)
 *   key    = HKDF-SHA-256(secret, salt = the message's public key + the app's, info = RELAY_SEAL.info + install)
 *   sealed = base64url(the message's public key (65 bytes) + iv (12) + AES-256-GCM(key, iv, JSON) with its 16-byte tag)
 *
 * Senders. `sender` is base64url(SHA-256("<install>.<Ko-fi's verification token>")): enough to tell
 * one sender from another without keeping the token. The app says which one is right ("sender" below), once for each
 * link: the relay takes it only while it knows none, then refuses any other, counts them and says so ("turned-away").
 *
 * Addresses:
 *   POST   /v1/installs                    RelayRegister → RelayInstall. Twitch. Limited per address and per account.
 *   POST   /v1/links                       → RelayLink: a new write key; the old one stops at once, and the sender is asked for afresh. Read key.
 *   DELETE /v1/installs                    → 204: everything held for it is gone. Read key.
 *   GET    /v1/events                      → a WebSocket with the messages below. Read key.
 *   POST   /k/<install>.<write key>        → what the streamer pastes into Ko-fi.
 *   GET    /oauth/tiltify/start            ?port=&state= → Tiltify's own sign-in page
 *   GET    /oauth/tiltify/return           → http://127.0.0.1:<port>/donations/tiltify?code=&state=
 *   POST   /oauth/tiltify/token            → Tiltify's own answer, unchanged
 *   GET    /oauth/streamlabs/start         ?port=&state= → Streamlabs' own sign-in page (decision record 65)
 *   GET    /oauth/streamlabs/return        → http://127.0.0.1:<port>/donations/streamlabs?code=&state=
 *   POST   /oauth/streamlabs/token         → Streamlabs' own answer, unchanged
 *   PUT    /v1/sounds                      SoundsPageList → 204, or 201 { key } when the page was claimed. Page key, or Twitch.
 *   DELETE /v1/sounds                      → 204: the channel's page is gone. Page key, or Twitch.
 *   GET    /sounds/<channel>               → the list page (SP-01), or SP-02's "This list isn't available right now".
 * "Read key" means `Authorization: Bearer <install>.<read key>`. "Page key" means `Authorization: Bearer <channel>.<key>`, the
 * key the relay gave when the page was claimed, which puts lists up for RELAY_LIMITS.pageKeyMs and then answers 401 until the
 * page is claimed again (taking the page down always works); "Twitch" means `Authorization: Twitch <access token>`, checked with
 * Twitch and never kept. Reading a list, and sending or removing one, each have a limit of their own for an address (429).
 *
 * Patreon and Fourthwall (decision record 65). Each connection has an install of its own, made with
 * `service` "patreon" or "fourthwall", whose link ends in that service's name. ShowSteward makes the
 * webhook itself, on the service, under the streamer's own sign-in, and points it at that link. The
 * service signs every message; the relay refuses any whose signature it can't check, keeps only what
 * PATREON_KEPT or FOURTHWALL_KEPT says (no email, postal address, telephone number or tracking data),
 * and seals it as it does Ko-fi's. There is no "sender" to learn: the signature says who sent it.
 *   POST   /k/<install>.<write key>/patreon     → what Patreon's webhook sends. X-Patreon-Signature: hex HMAC-MD5 of the body.
 *   POST   /k/<install>.<write key>/fourthwall  → what Fourthwall's webhook sends. X-Fourthwall-Hmac-Apps-SHA256: base64 HMAC-SHA-256 of the body.
 *   PUT    /v1/webhook-key                       RelayWebhookKey → 204: the key the service signs with, as the service gave it when
 *                                                the webhook was made. Replaces the one before. Read key. Patreon and Fourthwall installs only.
 *   GET    /oauth/<patreon|fourthwall>/start    ?port=&state= → the service's own sign-in page
 *   GET    /oauth/<patreon|fourthwall>/return   → http://127.0.0.1:<port>/donations/<service>?code=&state=
 *   POST   /oauth/<patreon|fourthwall>/token    SignInTokenRequest → the service's own answer, unchanged
 *
 * Throne (decision 110). The streamer pastes the link into Throne, as into Ko-fi, and Throne signs every message with one
 * key of its own, whose public half it publishes: there is no webhook key to give the relay.
 *   POST   /k/<install>.<write key>/throne       → what Throne's webhook sends. X-Signature-Timestamp: Unix seconds.
 *                                                X-Signature-Ed25519: hex, over "<timestamp>.<the body>".
 * The signature says that Throne sent it, not for whom: anybody with a Throne account of their own can have real messages
 * sent to a link they have seen. So `sender` is SHA-256("<install>.throne.<creator_id>"), which the relay learns itself from
 * the first message it accepts, and forgets when the link is changed. One for another account is refused, counted and told
 * ("turned-away"). One that isn't signed by Throne, or is more than RELAY_LIMITS.signedForMs old, is refused and not
 * counted: it says nothing about the streamer's account.
 *
 * Buy Me a Coffee (decision 111). The streamer pastes the link into Buy Me a Coffee, as into Ko-fi. It could sign its messages,
 * with a secret the streamer would have to paste here too: the owner decided not to ask for one, so nothing is checked but the link.
 *   POST   /k/<install>.<write key>/bmac         → what Buy Me a Coffee's webhook sends.
 * There is no token to tell senders apart by either: `sender` is the same for every message of an install, and a link somebody
 * has seen is stopped by making a new one. Everything sent to the right link is answered 200, what ShowSteward has no use for too:
 * Buy Me a Coffee tries again what isn't, and stops sending to a link that keeps saying no.
 */
import { z } from "zod";

export const RELAY_URL = "https://relay.showsteward.com";
export const RELAY_PROTOCOL = 1;

/**
 * What the relay at RELAY_URL is ready for. It has been online since 2026-12-26. Each use is turned on by itself
 * (owner: the sounds page and the mod view on 2026-12-26, donations on 2026-12-27). While a use is off, nothing is sent to
 * the relay for it, and its screens say so in RELAY_WAITING_WORDS rather than offering buttons that can't finish.
 * A test copy given a relay of its own (SHOWSTEWARD_RELAY, or a fake Tiltify) counts as online, so the tests run with it on.
 */
export const RELAY_ONLINE: Readonly<Record<"donations" | "soundsPage" | "modView", boolean>> = {
  /** Ko-fi's messages, and those and the sign-ins of the services that are ready (SERVICE_READY in donation-services.ts). */
  donations: true,
  /** The page listing the channel's sounds. */
  soundsPage: true,
  /** The mod view, and the hourly look for channels that gave it to this account. */
  modView: true,
};
/** What a use says while it is off. */
export const RELAY_WAITING_WORDS = "Works once ShowSteward's relay is online.";

/** While the relay can't be reached. Throne doesn't say that it sends a gift again, as Ko-fi does, so nobody is told that every one arrives. */
export const THRONE_WHILE_RELAY_AWAY =
  "Gifts the relay already has will arrive when it reconnects. One bought while the relay itself can't be reached may be lost: check Throne.";

/** Buy Me a Coffee does send a payment again, but gives up in the end. */
export const BMAC_WHILE_RELAY_AWAY =
  "Payments the relay already has will arrive when it reconnects. While the relay itself can't be reached, Buy Me a Coffee tries a payment again for about two and a half hours. One it gave up on may be lost: check Buy Me a Coffee. After many failures in a row it switches the webhook off and emails you: switch it on again on the webhook's page there.";

/** What an install collects for. Ko-fi's are the first kind, and are what an install is when it does not say. */
export const RELAY_SERVICES = ["kofi", "patreon", "fourthwall", "throne", "bmac"] as const;
export type RelayService = (typeof RELAY_SERVICES)[number];
export const relayServiceSchema = z.enum(RELAY_SERVICES);

export const RELAY_LIMITS = {
  /** A webhook larger than this is refused. */
  maxBodyBytes: 64 * 1024,
  /** Held for an app that is closed: this many, for this long. When it is full, the oldest of the sender with the most goes. */
  heldEvents: 200,
  /** Messages from at most this many different senders are held while the right one is not known. */
  heldSenders: 5,
  heldMs: 72 * 60 * 60 * 1000,
  /** Throne's signature says when it was made: one further than this from the relay's clock, either way, is refused. */
  signedForMs: 24 * 60 * 60 * 1000,
  /** Messages all the installs of one Twitch account store in one day (UTC), between them; the service that sends is asked to try again after that. */
  storedEachDay: 2000,
  /** Installs one Twitch account has for each service: a new one more, and the oldest is removed. */
  installsOfAKind: 3,
  /** Installs one Twitch account makes in one day (UTC). */
  installsEachDay: 10,
  /** New links, webhook keys and notes of messages turned away one install writes down in one day (UTC). */
  changesEachDay: 50,
  /** An install nobody has collected from for this long is removed. */
  unusedMs: 90 * 24 * 60 * 60 * 1000,
  /** The key of a list page of sounds works this long after Twitch last vouched for whose channel it is; then ShowSteward claims it again. */
  pageKeyMs: 30 * 24 * 60 * 60 * 1000,
  /** Lists one channel's page takes in one day (UTC). */
  listsEachDay: 1000,
  /**
   * The app sends "ping" this often; the relay answers "pong" without waking up. A line that has gone dead is said within a
   * minute: this, 15 seconds without an answer, and a new try that is given 10 (core donations/relay-client.ts).
   */
  pingMs: 30 * 1000,
} as const;

const key = /^[A-Za-z0-9_-]{43}$/;
export const relayInstallIdSchema = z.string().regex(/^[a-f0-9]{32}$/);

/** See "Sealed messages" above. */
export const RELAY_SEAL = { info: "showsteward-relay 1 ", publicKeyBytes: 65, ivBytes: 12 } as const;
/** `publicKey`: the point uncompressed (65 bytes), as base64url. `service`: what the install collects for; Ko-fi when absent. */
export const relayRegisterSchema = z.object({
  publicKey: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
  service: relayServiceSchema.default("kofi"),
});
export type RelayRegister = z.input<typeof relayRegisterSchema>;

/** PUT /v1/webhook-key: the key Patreon or Fourthwall gave for the webhook ShowSteward made. */
export const relayWebhookKeySchema = z.object({ secret: z.string().min(1).max(500) }).strict();
export type RelayWebhookKey = z.output<typeof relayWebhookKeySchema>;
export const relayInstallSchema = z.object({
  install: relayInstallIdSchema,
  readKey: z.string().regex(key),
  /** The whole address for Ko-fi, write key included. */
  link: z.string().url().max(400),
});
export type RelayInstall = z.output<typeof relayInstallSchema>;
export const relayLinkSchema = z.object({
  link: z.string().url().max(400),
  /** The number of the last message that came by an older link; 0 when none did. */
  lastSeq: z.number().int().nonnegative(),
});
export type RelayLink = z.output<typeof relayLinkSchema>;

/**
 * The only parts of Ko-fi's message the relay keeps and passes on. Everything else (the email and
 * postal addresses, telephone number, Discord account) is dropped before it is stored. Fields read
 * from real messages: docs/v2/archive/research/15-spike-kofi.md.
 */
export const KOFI_KEPT = [
  "verification_token",
  "message_id",
  "timestamp",
  "type",
  "is_public",
  "from_name",
  "message",
  "amount",
  "currency",
  "is_subscription_payment",
  "is_first_subscription_payment",
  "kofi_transaction_id",
  "tier_name",
  "shop_items",
] as const;

/** Of each shop item, only how many. */
export const kofiMessageSchema = z.object({
  verification_token: z.string().max(200),
  message_id: z.string().max(200),
  timestamp: z.string().max(64).optional(),
  type: z.string().max(64),
  is_public: z.boolean().optional(),
  from_name: z.string().max(400).nullish(),
  message: z.string().max(8000).nullish(),
  amount: z.union([z.string().max(32), z.number()]),
  currency: z.string().max(8).nullish(),
  is_subscription_payment: z.boolean().optional(),
  is_first_subscription_payment: z.boolean().optional(),
  kofi_transaction_id: z.string().max(200).optional(),
  tier_name: z.string().max(400).nullish(),
  shop_items: z
    .array(z.object({ quantity: z.number().int().nonnegative().max(100_000).default(1) }))
    .max(200)
    .nullish(),
});
export type KofiMessage = z.output<typeof kofiMessageSchema>;

const cents = z.number().int().nonnegative().max(1_000_000_000).nullable();
const kept = (max: number) => z.string().max(max).nullable();

/**
 * The only parts of Patreon's webhook the relay keeps and passes on (decision record 65). Patreon sends a member
 * resource with only what the sign-in's scopes allow; ShowSteward never asks for email or address scopes, and
 * anything else that comes (an email, an address, the creator's note, pictures, other accounts) is dropped
 * before it is stored. Fields: docs/v2/archive/research/20-patreon-fourthwall-streamlabs.md, Patreon section 3.
 */
export const patreonMessageSchema = z.object({
  service: z.literal("patreon"),
  /** The X-Patreon-Event header: "members:pledge:create" and the rest. */
  event: z.string().max(64),
  /** The member's id on Patreon. */
  memberId: z.string().min(1).max(100),
  campaignId: kept(100),
  /** `full_name`; null when the patron hides who they are. */
  name: kept(400),
  /** `patron_status`: active_patron, declined_patron, former_patron; null when none. */
  status: kept(40),
  entitledCents: cents,
  willPayCents: cents,
  /** `pledge_cadence`: months between payments. */
  cadence: z.number().int().nonnegative().max(1200).nullable(),
  lastChargeDate: kept(64),
  /** `last_charge_status`: Paid, Declined, Pending and so on. */
  lastChargeStatus: kept(40),
  nextChargeDate: kept(64),
  freeTrial: z.boolean().nullable(),
  gifted: z.boolean().nullable(),
  /** The tiers the member has now, by id, with the name and amount when Patreon sent the tier too. */
  tiers: z.array(z.object({ id: z.string().max(100), title: kept(400), amountCents: cents })).max(50),
  /** The campaign's currency, when Patreon sent the campaign. */
  currency: kept(8),
});
export type PatreonMessage = z.output<typeof patreonMessageSchema>;

/** The kinds of message from Fourthwall the relay passes on. Thank-yous and order updates are not taken (decision record 65). */
export const FOURTHWALL_TYPES = [
  "DONATION",
  "ORDER_PLACED",
  "GIFT_PURCHASE",
  "SUBSCRIPTION_PURCHASED",
  "SUBSCRIPTION_CHANGED",
  "SUBSCRIPTION_EXPIRED",
  "GIFT_DRAW_STARTED",
  "GIFT_DRAW_ENDED",
  "PLATFORM_APP_DISCONNECTED",
] as const;
export type FourthwallType = (typeof FOURTHWALL_TYPES)[number];

/**
 * The only parts of a Fourthwall webhook the relay keeps and passes on (decision record 65), flattened. Fourthwall
 * always sends emails, and orders carry postal addresses, telephone numbers and tracking data: all of that, the
 * winners' emails and their links to claim a gift are dropped before it is stored. Fields:
 * docs/v2/archive/research/20-patreon-fourthwall-streamlabs.md, Fourthwall section 3. null: not in the message.
 */
export const fourthwallMessageSchema = z.object({
  service: z.literal("fourthwall"),
  /** The envelope's id: the same one again is a repeat. */
  id: z.string().min(1).max(200),
  type: z.enum(FOURTHWALL_TYPES),
  /** The donation's, order's or gift's own id (`data.id`): the same one read back from Fourthwall's list is not new. */
  ref: kept(200),
  createdAt: kept(64),
  /** Fourthwall's own test data. */
  testMode: z.boolean(),
  /** A donation's, order's or gift's `username`, or a member's `nickname`. */
  name: kept(400),
  message: kept(8000),
  /** The total paid, or a membership's price. */
  amount: z.object({ value: z.number().nonnegative().max(10_000_000), currency: z.string().max(8) }).nullable(),
  /** A donation's or order's `status`. */
  status: kept(40),
  /** Orders: how many things; gifts and draws: how many gifts. */
  count: z.number().int().nonnegative().max(100_000).nullable(),
  /** Gifts and draws: the offer's name. */
  item: kept(400),
  /** Orders: `source.type` (ORDER, SAMPLES_ORDER, TWITCH_GIFT_REDEMPTION, GIVEAWAY_LINKS). */
  source: kept(64),
  /** Memberships: the member's id when Fourthwall gives one, the subscription's state, the tier and how often it is paid. */
  memberId: kept(200),
  subscription: kept(40),
  tierId: kept(200),
  interval: kept(40),
  /** Draws: how long it runs, and who won, by name only. */
  durationSeconds: z
    .number()
    .int()
    .nonnegative()
    .max(7 * 24 * 60 * 60)
    .nullable(),
  winners: z.array(z.string().max(400)).max(1000).nullable(),
});
export type FourthwallMessage = z.output<typeof fourthwallMessageSchema>;

/** What Throne sends: a gift bought, somebody chipping in for one, and one that viewers paid for together being fully paid for. */
export const THRONE_TYPES = ["gift_purchased", "contribution_purchased", "gift_crowdfunded"] as const;

/**
 * The only parts of Throne's webhook the relay keeps and passes on (decision 110). A surprise stays one: its name, picture
 * and price are dropped before it is stored, so not even the streamer's own PC has them. Whose wishlist it is goes into the
 * sender's hash and no further. Throne sends no address and no email, and anything else that comes is dropped.
 */
export const throneMessageSchema = z.object({
  service: z.literal("throne"),
  /** `event_id`: the same one again is a repeat. */
  id: z.string().min(1).max(200),
  type: z.enum(THRONE_TYPES),
  /** `gifter_username`: THRONE_HIDDEN when they hid it; null when there is none, as for a gift that is fully paid for. */
  name: kept(400),
  message: kept(8000),
  surprise: z.boolean(),
  /** null for a surprise. */
  item: kept(400),
  /** The address of the item's picture; null for a surprise, and when it isn't an https one. */
  picture: kept(2000),
  /** What was paid, in hundredths; null for a surprise, and for one that is fully paid for. */
  cents,
  currency: kept(8),
});
export type ThroneMessage = z.output<typeof throneMessageSchema>;
/** How Throne names somebody who hid who they are. */
export const THRONE_HIDDEN = "Anonymous";

/** What somebody pays for on Buy Me a Coffee (coffees, things from the shop, a commission, the wishlist), and getting it back. */
const BMAC_PAYMENT_TYPES = [
  "donation.created",
  "donation.refunded",
  "extra_purchase.created",
  "extra_purchase.refunded",
  "commission_order.created",
  "commission_order.refunded",
  "wishlist_payment.created",
  "wishlist_payment.refunded",
] as const;
/** Memberships, and monthly or yearly support, which has no level. An edited shop order and edited support are not taken: neither has anything to say. */
const BMAC_MEMBER_TYPES = [
  "membership.started",
  "membership.updated",
  "membership.paused",
  "membership.cancelled",
  "recurring_donation.started",
  "recurring_donation.cancelled",
] as const;
/** What Buy Me a Coffee sends that the relay passes on (decision 111). */
export const BMAC_TYPES = [...BMAC_PAYMENT_TYPES, ...BMAC_MEMBER_TYPES] as const;
export type BmacType = (typeof BMAC_TYPES)[number];
export const isBmacPayment = (type: string): boolean => (BMAC_PAYMENT_TYPES as readonly string[]).includes(type);

/**
 * The only parts of Buy Me a Coffee's webhook the relay keeps and passes on (decision 111), flattened. It always sends an email,
 * and with some orders a postal address, answers to questions and files: all of that, and its own ids of the supporter and the
 * payment, is dropped before it is stored. Its fields: cdn.buymeacoffee.com/assets/integrations/bmc-webhooks-openapi.json,
 * read on 2027-01-01. null: not in the message.
 */
export const bmacMessageSchema = z.object({
  service: z.literal("bmac"),
  /** `data.id`: the payment's or the membership's, the same each time it is sent (bmacRepeat). */
  id: z.string().min(1).max(200),
  type: z.enum(BMAC_TYPES),
  /** When it happened, in Unix seconds. */
  created: z.number().int().nonnegative(),
  /** `live_mode` false: the test button on its own page. */
  test: z.boolean(),
  /** `supporter_name`. */
  name: kept(400),
  /** `support_note`: what they wrote. Its "message" is a summary of its own making, and is dropped. */
  note: kept(8000),
  /** `note_hidden`: they wrote it for the streamer alone. */
  noteHidden: z.boolean(),
  /** What was paid, in the currency's own units: 15 for $15.00. Not its fee, which comes out of this. */
  amount: z.number().nonnegative().max(10_000_000).nullable(),
  currency: kept(8),
  coffees: z.number().int().nonnegative().max(1_000_000).nullable(),
  /** Shop orders: how many things. */
  items: z.number().int().nonnegative().max(100_000).nullable(),
  /** The wishlist: what it is, and whether this pays for all that was left. */
  item: kept(400),
  funded: z.boolean(),
  /** Memberships: the level's name. */
  level: kept(400),
  /** `duration_type`: how often a membership or support without a level is paid. */
  every: z.enum(["month", "year"]).nullable(),
});
export type BmacMessage = z.output<typeof bmacMessageSchema>;
/**
 * What tells one message from another tried again, at the relay and in the app: a payment is made once and given back once, and a
 * membership can change any number of times. null: a test, which is never a repeat, as each test has the same number.
 */
export const bmacRepeat = ({ type, id, created, test }: Pick<BmacMessage, "type" | "id" | "created" | "test">): string | null =>
  test ? null : isBmacPayment(type) ? `${type}:${id}` : `${type}:${id}:${created}`;

/** What the relay seals: Ko-fi's message as it always was, or another service's, which says whose it is. */
export type SealedMessage = KofiMessage | PatreonMessage | FourthwallMessage | ThroneMessage | BmacMessage;

/** Messages refused since the app last heard, because they were not from its sender, and when the last one came. */
const turnedAway = { count: z.number().int().positive(), at: z.number().int().nonnegative() };

/** From the relay. `seq` only ever goes up for one install. */
export const relayMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("hello"),
    protocol: z.number().int(),
    held: z.number().int().nonnegative(),
    /** Dropped unread since the app last collected, because there were too many or they were too old. */
    missed: z.number().int().nonnegative(),
    turnedAway: z.object(turnedAway).optional(),
    /** The relay's clock now, so the app can tell how long ago each held donation came without trusting the PC's clock. */
    at: z.number().int().nonnegative().optional(),
  }),
  z.object({
    type: z.literal("event"),
    seq: z.number().int().positive(),
    /** The install's service: every event of one install is of the same one. */
    provider: relayServiceSchema,
    receivedAt: z.number().int().nonnegative(),
    sealed: z.string(),
  }),
  z.object({ type: z.literal("turned-away"), ...turnedAway }),
]);
export type RelayMessage = z.output<typeof relayMessageSchema>;

/** To the relay: handled everything up to and including `seq`, so it can be deleted. "ping" is sent as bare text. */
export const relayAckSchema = z.object({ type: z.literal("ack"), seq: z.number().int().positive() });
/** To the relay: the real sender's hash. Any other is refused from then on, until the link is changed. */
export const relaySenderSchema = z.object({ type: z.literal("sender"), sender: z.string().regex(key) });

/** Why the relay closed the connection, where it matters to the app. */
export const RELAY_CLOSE = { wrongKey: 4001, replaced: 4002, removed: 4003, tooMany: 4008 } as const;

/** POST /oauth/<service>/token. */
export const signInTokenRequestSchema = z.union([
  z.object({ code: z.string().min(1).max(2000) }).strict(),
  z.object({ refreshToken: z.string().min(1).max(2000) }).strict(),
]);
export type SignInTokenRequest = z.output<typeof signInTokenRequestSchema>;

// ---------------------------------------------------------------- the list page of sounds (decision record 66, SP-01)

/** A channel's Twitch login, as the list page's address has it ("showsteward.com/sounds/comedymonkey"). */
export const TWITCH_LOGIN = /^[a-z0-9_]{1,25}$/;
/** A sound's name as typed after #: letters, numbers and dashes, up to 25, stored in small letters. */
export const SOUND_NAME = /^[a-z0-9-]{1,25}$/;
/** What the list page may hold: Sounds' own limits (SOUNDS_LIMITS in sounds.ts takes these). */
export const SOUNDS_PAGE_LIMITS = {
  /** The most sounds of the streamer's own (S-56 "Up to 500 sounds"). */
  sounds: 500,
  /** The longest wait between plays: a day. */
  waitSeconds: 24 * 60 * 60,
  /** The channel's name as Twitch shows it. */
  title: 25,
} as const;

/**
 * A channel's picture on Twitch's own picture server, as Twitch's Get Users gives it: the only picture the list page
 * shows, and the only place it may load one from. Anything else is refused.
 */
export const SOUNDS_PAGE_PICTURE = /^https:\/\/static-cdn\.jtvnw\.net\/(jtv_user_pictures|user-default-pictures-uv)\/[A-Za-z0-9._/-]{1,240}$/;

/**
 * PUT /v1/sounds: what ShowSteward sends the relay for the read-only list page, whenever a sound is added, renamed,
 * switched, priced or deleted: the names, whether each is a video, and its wait; and the channel's picture address on
 * Twitch. Nothing else: never who played what. Anything else in the body is dropped.
 */
export const soundsPageListSchema = z.object({
  /** The channel's Twitch login, for the page's address and heading. */
  channel: z.string().regex(TWITCH_LOGIN),
  /** The channel's name as Twitch shows it. */
  title: z.string().max(SOUNDS_PAGE_LIMITS.title),
  /**
   * The channel's picture address on Twitch (SOUNDS_PAGE_PICTURE), from Twitch's Get Users; null or left out, the page shows
   * the name's first letter. Left out by copies of ShowSteward from before it was sent.
   */
  picture: z.string().max(300).regex(SOUNDS_PAGE_PICTURE).nullable().optional(),
  /** Sounds' own switch (S-58): off, the page says sounds are off for now (SP-02). */
  on: z.boolean(),
  /** Each sound's name, whether it is a video, and its wait between plays (SP-01 "waits 30 s"). */
  sounds: z
    .array(
      z.object({
        name: z.string().regex(SOUND_NAME),
        video: z.boolean(),
        waitSeconds: z.number().int().min(0).max(SOUNDS_PAGE_LIMITS.waitSeconds),
      }),
    )
    .max(SOUNDS_PAGE_LIMITS.sounds),
  /** When ShowSteward made it, ms since the Unix epoch, by the PC's clock. Kept, never shown: the relay's own time is shown. */
  at: z.number().int().nonnegative(),
});
export type SoundsPageList = z.output<typeof soundsPageListSchema>;

/** The services whose sign-in goes through these routes, and the path on this computer the browser comes back to. */
export const RELAY_SIGN_INS = {
  tiltify: "/donations/tiltify",
  streamlabs: "/donations/streamlabs",
  patreon: "/donations/patreon",
  fourthwall: "/donations/fourthwall",
} as const;

/**
 * What ShowSteward asks Patreon for: who signed in, the campaign's name and currency, its members (for the
 * webhook's member data) and making the webhook. Never `campaigns.members[email]`, `campaigns.members.address`
 * or `identity[email]` (research 20).
 */
export const PATREON_SCOPES = "identity campaigns campaigns.members w:campaigns.webhook";
/** The webhook triggers ShowSteward makes on Patreon. */
export const PATREON_TRIGGERS = [
  "members:create",
  "members:update",
  "members:delete",
  "members:pledge:create",
  "members:pledge:update",
  "members:pledge:delete",
] as const;
