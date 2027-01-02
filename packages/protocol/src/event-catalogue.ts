/**
 * The catalogue of event types (roadmap task 5.1): each type's payload schema, a plain label for
 * screens, and an example payload for test runs. The envelope (id, type, timestamp, source) is in
 * events.ts; this file only says what each type carries. Payloads hold what rules need and no more.
 *
 * Shared conventions, so conditions and text variables work across types:
 * - The person an event is about is `user` (a viewer reference). Anonymous cheers and gifts have
 *   `user: null`.
 * - A viewer's chat roles are only known on chat events; elsewhere `roles` is absent.
 * - Subscription tiers are 1, 2 or 3 (Twitch's "1000", "2000", "3000"; Prime counts as 1).
 * - Money is `{ value, currency }` with an upper-case ISO 4217 code. No conversion is done anywhere.
 *
 * New types (OBS scene changes, ...) are added here by the module that produces them.
 */
import { z } from "zod";
import { fail, ok, parseWith, type Result } from "./validate.js";
import { chatEventEntries, chatMessageDisplaySchema } from "./chat-events.js";
import { CATCH_UP_EVENT, CATCH_UP_SAMPLE, catchUpPayloadSchema } from "./catch-up.js";
import { AD_WARNING_SECONDS, SHOW_EVENTS } from "./rules.js";
import { SHOW_EVENT_SAMPLES, showEndedPayloadSchema, showPartStartedPayloadSchema, showStartedPayloadSchema } from "./shows.js";
import { builtinTwitchEventEntries } from "./twitch-builtin-events.js";
import { moreTwitchEventEntries } from "./twitch-more-events.js";
import { WHEEL_LANDED_EVENT, WHEEL_LANDED_SAMPLE, wheelLandedPayloadSchema } from "./wheels.js";
import { bigHeistPayloadSchema, POINTS_EVENTS, slotsJackpotPayloadSchema } from "./points-on-stream.js";
import { BIG_HEIST_EVENT_SAMPLE, SLOTS_JACKPOT_EVENT_SAMPLE } from "./points-overlay.js";
import {
  GIVEAWAY_EVENT_SAMPLES,
  GIVEAWAY_EVENTS,
  giveawayAcceptedPayloadSchema,
  giveawayCancelledPayloadSchema,
  giveawayClosedPayloadSchema,
  giveawayDrawnPayloadSchema,
  giveawayEnteredPayloadSchema,
  giveawayOpenedPayloadSchema,
} from "./giveaways.js";
import { subTierSchema, viewerRefSchema } from "./viewer-ref.js";

// Who an event is about lives in viewer-ref.ts (points-on-stream.ts builds on it); everything imports it from here.
export { VIEWER_ROLES, viewerRoleSchema, subTierSchema, viewerRefSchema, type ViewerRole, type SubTier, type ViewerRef } from "./viewer-ref.js";

const shortText = (max: number) => z.string().max(max);

export const moneySchema = z.object({
  /** In the currency's main unit, e.g. 3.5 for £3.50. */
  value: z.number().nonnegative().max(1_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/, "currency must be a three-letter code such as GBP"),
});
export type Money = z.output<typeof moneySchema>;

// ---- Twitch ----

export const followPayloadSchema = z.object({ user: viewerRefSchema });

export const subPayloadSchema = z.object({
  user: viewerRefSchema,
  tier: subTierSchema,
  /** True when this sub was gifted to `user` (Twitch also sends a gift event for the gifter). */
  isGift: z.boolean(),
});

export const resubPayloadSchema = z.object({
  user: viewerRefSchema,
  tier: subTierSchema,
  /** Total months subscribed. */
  months: z.number().int().min(1).max(1000),
  /** Months in a row, when the viewer chose to share it. */
  streakMonths: z.number().int().min(1).max(1000).nullable(),
  message: shortText(500),
});

/** One gifted sub to a named viewer. */
export const giftSinglePayloadSchema = z.object({
  /** The gifter; null when anonymous. */
  user: viewerRefSchema.nullable(),
  recipient: viewerRefSchema,
  tier: subTierSchema,
});

/** Several subs gifted at once ("mass gift"). The recipients arrive as separate `twitch.sub` events. */
export const giftBatchPayloadSchema = z.object({
  user: viewerRefSchema.nullable(),
  tier: subTierSchema,
  count: z.number().int().min(1).max(1000),
  /** The gifter's all-time total in this channel, when Twitch shares it. */
  cumulativeTotal: z.number().int().min(0).max(1_000_000).nullable(),
});

export const cheerPayloadSchema = z.object({
  user: viewerRefSchema.nullable(),
  bits: z.number().int().min(1).max(10_000_000),
  /** What the viewer wrote, without the cheermotes ("Cheer100 well played" becomes "well played"). What alerts show. */
  message: shortText(500),
  /** The message exactly as Twitch sent it, cheermotes included. Absent on events ShowSteward makes up. */
  rawMessage: shortText(500).optional(),
});

export const raidPayloadSchema = z.object({
  /** The channel that raided. */
  user: viewerRefSchema,
  viewers: z.number().int().min(0).max(10_000_000),
});

/** This channel raided another. Twitch sends it when the raid goes through, not when it is started or cancelled. */
export const raidOutgoingPayloadSchema = z.object({
  /** The channel raided. */
  user: viewerRefSchema,
  viewers: z.number().int().min(0).max(10_000_000),
});

export const rewardRedeemedPayloadSchema = z.object({
  user: viewerRefSchema,
  redemptionId: shortText(64),
  reward: z.object({ id: shortText(64), title: shortText(45), cost: z.number().int().min(0).max(1_000_000_000) }),
  /** What the viewer typed, for rewards that ask for text; "" otherwise. */
  input: shortText(500),
});

/** A channel point redemption was completed or refunded (on Twitch, or by the app that made the reward). */
export const rewardUpdatedPayloadSchema = rewardRedeemedPayloadSchema.extend({
  /** "fulfilled": marked done; "canceled": refunded. */
  status: z.enum(["fulfilled", "canceled"]),
});

/**
 * A Hype Train (Twitch's channel.hype_train.* version 2). `trainType` is Twitch's train type
 * ("regular", "treasure", "golden_kappa", "mythic"; Twitch may add more).
 */
const hypeTrainFields = {
  /** Twitch's id for the train; the same on its begin, progress and end. */
  trainId: shortText(64),
  level: z.number().int().min(1).max(1000),
  /** Points contributed in all. */
  total: z.number().int().min(0).max(1_000_000_000),
  trainType: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, "train type must be a lower-case word"),
  /** True when several channels share the train. */
  shared: z.boolean(),
};
/** Progress towards the next level. */
const hypeTrainGoalFields = {
  /** Points towards the next level so far. */
  progress: z.number().int().min(0).max(1_000_000_000),
  /** Points the next level needs. */
  goal: z.number().int().min(0).max(1_000_000_000),
};
/**
 * What the hype train bar and its alerts show (decision record 40, O-19, O-20). All optional: Twitch
 * may leave them out, and older samples have none.
 */
const hypeTrainShownFields = {
  /** Twitch's expires_at while it runs (milliseconds since the Unix epoch). */
  endsAt: z.number().int().nonnegative().optional(),
  /** The top cheerer and the top gifter in Twitch's top_contributions, as names shown on stream; anonymous gifts are never named. */
  topBits: z.string().min(1).max(64).optional(),
  topSubs: z.string().min(1).max(64).optional(),
  /** The other channels of a shared train (shared_train_participants without this channel). */
  sharedWith: z.array(z.string().min(1).max(64)).max(10).optional(),
};
export const hypeTrainBeginPayloadSchema = z.object({
  ...hypeTrainFields,
  ...hypeTrainGoalFields,
  ...hypeTrainShownFields,
  /** The channel's best level before this train (Twitch's all_time_high_level), so its end can say "New record". */
  allTimeHigh: z.number().int().min(0).max(1000).optional(),
});
export const hypeTrainProgressPayloadSchema = z.object({ ...hypeTrainFields, ...hypeTrainGoalFields, ...hypeTrainShownFields });
/** The train reached a higher level. ShowSteward raises it from Twitch's progress events: Twitch has no level-up event. */
export const hypeTrainLevelUpPayloadSchema = z.object({
  ...hypeTrainFields,
  ...hypeTrainGoalFields,
  ...hypeTrainShownFields,
  previousLevel: z.number().int().min(1).max(1000),
});
export const hypeTrainEndPayloadSchema = z.object({
  ...hypeTrainFields,
  topBits: hypeTrainShownFields.topBits,
  topSubs: hypeTrainShownFields.topSubs,
  sharedWith: hypeTrainShownFields.sharedWith,
  /** True when it beat the channel's best level, which Twitch gave when the train began. */
  record: z.boolean().optional(),
});

/** A viewer was banned or timed out (Twitch's channel.ban). */
export const banPayloadSchema = z.object({
  user: viewerRefSchema,
  /** Who did it; null when Twitch did not say. */
  moderator: viewerRefSchema.nullable(),
  /** "" when no reason was given. */
  reason: shortText(500),
  /** True for a ban, false for a timeout. */
  permanent: z.boolean(),
  /** A timeout's length (Twitch allows up to two weeks); null for a ban. */
  durationSeconds: z.number().int().min(0).max(1_209_600).nullable(),
});

export const adBreakStartedPayloadSchema = z.object({
  durationSeconds: z.number().int().min(0).max(600),
  /** True when Twitch scheduled it, false when it was started by hand. */
  automatic: z.boolean(),
});
/** Decision record 48: an ad Twitch has scheduled is due in `before` seconds. Sent once for each time a rule asks for. */
export const adBreakSoonPayloadSchema = z.object({
  before: z.number().int().min(AD_WARNING_SECONDS.min).max(AD_WARNING_SECONDS.max),
  durationSeconds: z.number().int().min(0).max(600),
  /** When it is due, ms since the Unix epoch. Left out: `before` seconds after the event. */
  startsAt: z.number().int().nonnegative().optional(),
});
/** Decision record 48: the ad break is over, or the stream ended during it. */
export const adBreakEndedPayloadSchema = z.object({ durationSeconds: z.number().int().min(0).max(600) });

// ---- Chat ----

export const chatMessagePayloadSchema = z.object({
  messageId: shortText(64),
  user: viewerRefSchema,
  text: shortText(500),
  /** True for messages ShowSteward itself sent (from either account). They never count as chat activity or run commands. */
  fromShowSteward: z.boolean(),
  /** How to draw the message (colour, emotes, reply), for the chat widget and chat panel. */
  display: chatMessageDisplaySchema.optional(),
});

/** A chat message that starts with the command prefix, e.g. "!party now". */
export const chatCommandPayloadSchema = z.object({
  messageId: shortText(64),
  user: viewerRefSchema,
  /** Lower case, without the prefix: "party". */
  command: z.string().min(1).max(50),
  /** The words after the command. */
  args: z.array(shortText(500)).max(50),
  /** Everything after the command, as typed (trimmed). */
  argsText: shortText(500),
});

// ---- Stream, donations, timers, manual ----

export const streamStartedPayloadSchema = z.object({
  /** When Twitch says the stream went live, milliseconds since the Unix epoch. */
  startedAt: z.number().int().nonnegative(),
  /** False when it is the last stream back after a drop of up to 10 minutes. What starts afresh with each stream goes by this. */
  newStream: z.boolean().default(true),
  /** ShowSteward found it already running (it was opened after going live), so nothing is done "as the stream starts". */
  late: z.boolean().default(false),
});

export const streamEndedPayloadSchema = z.object({});

/** What every payment from a donation service carries. */
const fromDonor = {
  /** Which service: "kofi", "tiltify", ... (DONATION_PROVIDERS in donations.ts). */
  provider: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, "provider must be a lower-case word"),
  /** The donor's name as they gave it; "Someone" when they asked to stay private. Not a Twitch account. */
  donorName: shortText(100),
  amount: moneySchema,
  message: shortText(1000),
};

export const donationReceivedPayloadSchema = z.object({
  ...fromDonor,
  /** The charity it went to; absent when it went to the streamer. */
  charity: shortText(300).optional(),
  /** Buy Me a Coffee's, and absent from any other service's: how many coffees that is (decision 111). */
  coffees: z.number().int().min(1).max(1_000_000).optional(),
});

/** Ko-fi memberships: the first payment, and each one after it. */
export const membershipPayloadSchema = z.object({
  ...fromDonor,
  /** The membership tier's name as the streamer named it; "" when Ko-fi gives none. */
  tier: shortText(100),
  /** true for the payment that started it. */
  first: z.boolean(),
});

/** A Ko-fi shop order. Ko-fi does not name what was bought, only how many of each thing. */
export const shopOrderPayloadSchema = z.object({ ...fromDonor, items: z.number().int().min(1).max(100_000) });

export const commissionPayloadSchema = z.object(fromDonor);

/** Fourthwall: gifts a viewer bought for chat (decision record 65). Fourthwall runs the draw for who gets them. */
export const chatGiftPayloadSchema = z.object({
  ...fromDonor,
  /** How many gifts. */
  count: z.number().int().min(1).max(100_000),
  /** What was bought, by the shop's name for it; "" when Fourthwall gives none. */
  item: shortText(200),
});

/** What every event of a wishlist site carries (Throne, decision 110). */
const fromWishlist = {
  provider: fromDonor.provider,
  /** What it is for; "" for a surprise, whose name ShowSteward is never given. */
  item: shortText(200),
  /** The path on the overlay's own address of the item's picture, once ShowSteward has it; "" without one. */
  picture: shortText(200),
};

/** Somebody bought a gift from the wishlist. Nobody is told what a surprise is, nor what it cost. */
export const wishlistGiftPayloadSchema = z.object({
  ...fromWishlist,
  wording: z.enum(["gift", "surprise"]),
  donorName: shortText(100),
  /** What it cost, for the streamer's own lists and rules. The alert never says it. null for a surprise. */
  amount: moneySchema.nullable(),
  message: shortText(1000),
});

/** Somebody chipped in for a gift that viewers pay for together. */
export const wishlistChipInPayloadSchema = z.object({
  ...fromWishlist,
  wording: z.literal("chip-in"),
  surprise: z.boolean(),
  donorName: shortText(100),
  amount: moneySchema,
  message: shortText(1000),
});

/** A gift that viewers paid for together is fully paid for. It is from nobody in particular. */
export const wishlistFundedPayloadSchema = z.object({ ...fromWishlist, wording: z.literal("funded"), surprise: z.boolean() });

/** Who did it, for decision record 65's supporter events: the service, and the name as shown (already "Someone" when hidden). */
const fromSupporter = {
  provider: fromDonor.provider,
  donorName: shortText(100),
};

/** A member moved to another tier or amount (Patreon's upgrades and downgrades, Fourthwall's changes). */
export const membershipChangedPayloadSchema = z.object({
  ...fromSupporter,
  /** The tier now; "" when the service gives none. */
  tier: shortText(100),
  /** What they pay now. */
  amount: moneySchema,
  /** "up" or "down" when the service or the amount says which; "other" when it can't be told. */
  change: z.enum(["up", "down", "other"]),
});

/** A membership ended: cancelled on Patreon, or expired on Fourthwall. */
export const membershipEndedPayloadSchema = z.object({
  ...fromSupporter,
  tier: shortText(100),
  why: z.enum(["cancelled", "expired"]),
});

/** Fourthwall: a draw for gifts bought for chat started. */
export const giftDrawStartedPayloadSchema = z.object({
  provider: fromDonor.provider,
  item: shortText(200),
  count: z.number().int().min(0).max(100_000),
  /** How long viewers have to enter; 0 when Fourthwall does not say. */
  durationSeconds: z
    .number()
    .int()
    .min(0)
    .max(7 * 24 * 60 * 60),
});

/** Fourthwall: a draw ended, with who won, by name. */
export const giftDrawEndedPayloadSchema = z.object({
  provider: fromDonor.provider,
  item: shortText(200),
  count: z.number().int().min(0).max(100_000),
  winners: z.array(shortText(100)).max(100),
  /** The winners' names in a sentence: "Ada, Bea and Cal"; "" when nobody won. */
  winnersText: shortText(1000),
});

/** A timer rule's interval came round. The engine runs the rule whose id is `timerId`. */
export const timerFiredPayloadSchema = z.object({
  timerId: shortText(64),
  /** True for the post made when the stream starts, rather than on the interval. */
  atStreamStart: z.boolean(),
});

/** The streamer pressed play on a rule (dashboard, deck, hotkey). Runs that rule, without its conditions. */
export const manualFiredPayloadSchema = z.object({
  ruleId: shortText(64),
  /** Where the press came from, for the activity list. */
  from: z.enum(["dashboard", "deck", "hotkey", "assistant", "rule"]),
  /** Which deck, when ShowSteward's own plugin pressed it: "Stream Deck", "Loupedeck". */
  app: shortText(60).optional(),
});

/** Every catalogued type: its payload schema, a label a streamer reads, and an example payload for test runs. */
const entry = <S extends z.ZodType>(schema: S, label: string, example: z.input<S>) => ({ schema, label, example });

const sampleViewer = { id: "1234", login: "sampleviewer", displayName: "SampleViewer" };

export const EVENT_CATALOGUE = {
  ...chatEventEntries(viewerRefSchema),
  "twitch.follow": entry(followPayloadSchema, "New follower", { user: sampleViewer }),
  "twitch.sub": entry(subPayloadSchema, "New subscriber", { user: sampleViewer, tier: 1, isGift: false }),
  "twitch.resub": entry(resubPayloadSchema, "Resubscription", {
    user: sampleViewer,
    tier: 1,
    months: 6,
    streakMonths: 3,
    message: "Six months already!",
  }),
  "twitch.gift.single": entry(giftSinglePayloadSchema, "Gifted sub", {
    user: sampleViewer,
    recipient: { id: "5678", login: "luckyviewer", displayName: "LuckyViewer" },
    tier: 1,
  }),
  "twitch.gift.batch": entry(giftBatchPayloadSchema, "Gifted subs (several at once)", {
    user: sampleViewer,
    tier: 1,
    count: 5,
    cumulativeTotal: 20,
  }),
  "twitch.cheer": entry(cheerPayloadSchema, "Cheer (bits)", { user: sampleViewer, bits: 100, message: "great stream", rawMessage: "Cheer100 great stream" }),
  "twitch.raid": entry(raidPayloadSchema, "Incoming raid", { user: sampleViewer, viewers: 25 }),
  "twitch.raid.outgoing": entry(raidOutgoingPayloadSchema, "Raid sent to another channel", { user: sampleViewer, viewers: 25 }),
  "twitch.reward.redeemed": entry(rewardRedeemedPayloadSchema, "Channel point reward", {
    user: sampleViewer,
    redemptionId: "sample-redemption",
    reward: { id: "sample-reward", title: "Hydrate!", cost: 500 },
    input: "",
  }),
  "twitch.reward.updated": entry(rewardUpdatedPayloadSchema, "Channel point redemption completed or refunded", {
    user: sampleViewer,
    redemptionId: "sample-redemption",
    reward: { id: "sample-reward", title: "Hydrate!", cost: 500 },
    input: "",
    status: "fulfilled",
  }),
  "twitch.hype_train.begin": entry(hypeTrainBeginPayloadSchema, "Hype Train started", {
    trainId: "sample-train",
    level: 1,
    total: 600,
    progress: 600,
    goal: 1800,
    trainType: "regular",
    shared: false,
  }),
  "twitch.hype_train.progress": entry(hypeTrainProgressPayloadSchema, "Hype Train progress", {
    trainId: "sample-train",
    level: 2,
    total: 2400,
    progress: 600,
    goal: 2000,
    trainType: "regular",
    shared: false,
  }),
  "twitch.hype_train.level_up": entry(hypeTrainLevelUpPayloadSchema, "Hype Train reached a new level", {
    trainId: "sample-train",
    level: 2,
    previousLevel: 1,
    total: 2400,
    progress: 600,
    goal: 2000,
    trainType: "regular",
    shared: false,
  }),
  "twitch.hype_train.end": entry(hypeTrainEndPayloadSchema, "Hype Train ended", {
    trainId: "sample-train",
    level: 3,
    total: 6000,
    trainType: "regular",
    shared: false,
  }),
  "twitch.ban": entry(banPayloadSchema, "Viewer banned or timed out", {
    user: sampleViewer,
    moderator: { id: "5678", login: "samplemod", displayName: "SampleMod" },
    reason: "",
    permanent: false,
    durationSeconds: 600,
  }),
  "twitch.ad_break.soon": entry(adBreakSoonPayloadSchema, "Ad break about to start", { before: AD_WARNING_SECONDS.start, durationSeconds: 90 }),
  "twitch.ad_break.started": entry(adBreakStartedPayloadSchema, "Ad break started", { durationSeconds: 90, automatic: true }),
  "twitch.ad_break.ended": entry(adBreakEndedPayloadSchema, "Ad break ended", { durationSeconds: 90 }),
  // Decision record 38: five more chat notices, shout-outs received, title or category changes, creator goals.
  ...moreTwitchEventEntries(viewerRefSchema, subTierSchema),
  // Twitch's own rewards and Power-ups (gap fixes 2026-12-22).
  ...builtinTwitchEventEntries(viewerRefSchema),
  "chat.message": entry(chatMessagePayloadSchema, "Chat message", {
    messageId: "sample-message",
    user: { ...sampleViewer, roles: [] },
    text: "Hello chat",
    fromShowSteward: false,
  }),
  "chat.command": entry(chatCommandPayloadSchema, "Chat command", {
    messageId: "sample-message",
    user: { ...sampleViewer, roles: [] },
    command: "hello",
    args: [],
    argsText: "",
  }),
  "stream.started": entry(streamStartedPayloadSchema, "Stream went live", { startedAt: 0 }),
  "stream.ended": entry(streamEndedPayloadSchema, "Stream ended", {}),
  "donation.received": entry(donationReceivedPayloadSchema, "Donation", {
    provider: "kofi",
    donorName: "SampleViewer",
    amount: { value: 5, currency: "GBP" },
    message: "Keep it up!",
  }),
  "donation.membership": entry(membershipPayloadSchema, "Membership", {
    provider: "kofi",
    donorName: "SampleViewer",
    amount: { value: 4, currency: "GBP" },
    message: "Happy to help",
    tier: "Gold",
    first: true,
  }),
  "donation.shop_order": entry(shopOrderPayloadSchema, "Shop order", {
    provider: "kofi",
    donorName: "SampleViewer",
    amount: { value: 12, currency: "GBP" },
    message: "",
    items: 2,
  }),
  "donation.commission": entry(commissionPayloadSchema, "Commission", {
    provider: "kofi",
    donorName: "SampleViewer",
    amount: { value: 30, currency: "GBP" },
    message: "A pixel portrait, please",
  }),
  // Decision record 65: Fourthwall's gifts for chat, and what supporters do that plays no alert.
  "donation.chat_gift": entry(chatGiftPayloadSchema, "Gift to chat", {
    provider: "fourthwall",
    donorName: "SampleViewer",
    amount: { value: 150, currency: "GBP" },
    message: "",
    count: 5,
    item: "Hoodie",
  }),
  // Decision 110: Throne's wishlist gifts.
  "wishlist.gift": entry(wishlistGiftPayloadSchema, "Wishlist gift", {
    provider: "throne",
    wording: "gift",
    donorName: "SampleViewer",
    item: "Microphone arm",
    amount: { value: 40, currency: "GBP" },
    message: "",
    picture: "",
  }),
  "wishlist.chip_in": entry(wishlistChipInPayloadSchema, "Chipped in for a wishlist gift", {
    provider: "throne",
    wording: "chip-in",
    surprise: false,
    donorName: "SampleViewer",
    item: "Camera",
    amount: { value: 5, currency: "GBP" },
    message: "",
    picture: "",
  }),
  "wishlist.funded": entry(wishlistFundedPayloadSchema, "Wishlist gift fully funded", {
    provider: "throne",
    wording: "funded",
    surprise: false,
    item: "Camera",
    picture: "",
  }),
  "supporter.membership_changed": entry(membershipChangedPayloadSchema, "Member changed tier", {
    provider: "patreon",
    donorName: "SampleViewer",
    tier: "Silver",
    amount: { value: 8, currency: "GBP" },
    change: "up",
  }),
  "supporter.membership_ended": entry(membershipEndedPayloadSchema, "Membership ended", {
    provider: "patreon",
    donorName: "SampleViewer",
    tier: "Gold",
    why: "cancelled",
  }),
  "supporter.gift_draw_started": entry(giftDrawStartedPayloadSchema, "Gift draw started", {
    provider: "fourthwall",
    item: "Hoodie",
    count: 5,
    durationSeconds: 120,
  }),
  "supporter.gift_draw_ended": entry(giftDrawEndedPayloadSchema, "Gift draw ended", {
    provider: "fourthwall",
    item: "Hoodie",
    count: 2,
    winners: ["SampleViewer", "LuckyViewer"],
    winnersText: "SampleViewer and LuckyViewer",
  }),
  "timer.fired": entry(timerFiredPayloadSchema, "Timer", { timerId: "sample-timer", atStreamStart: false }),
  "manual.fired": entry(manualFiredPayloadSchema, "Played by hand", { ruleId: "sample-rule", from: "dashboard" }),
  // D-28 "Catch up in one": the held alerts, as one alert (catch-up.ts).
  [CATCH_UP_EVENT]: entry(catchUpPayloadSchema, "Held alerts, caught up in one", CATCH_UP_SAMPLE),
  // S-44 (decision record 58): a wheel has landed, with the result (wheels.ts).
  [WHEEL_LANDED_EVENT]: entry(wheelLandedPayloadSchema(viewerRefSchema), "The wheel lands", WHEEL_LANDED_SAMPLE),
  // Viewer points (decision record 60, S-09, S-10): the two big wins, sent by the points engine.
  [POINTS_EVENTS.slotsJackpot]: entry(slotsJackpotPayloadSchema, "Slots jackpot", SLOTS_JACKPOT_EVENT_SAMPLE),
  [POINTS_EVENTS.bigHeist]: entry(bigHeistPayloadSchema, "Big heist", BIG_HEIST_EVENT_SAMPLE),
  // Decision 68: a giveaway's moments, for rules (S-17) and Activity (giveaways in packages/core).
  [GIVEAWAY_EVENTS.opened]: entry(giveawayOpenedPayloadSchema, "Giveaway opened", GIVEAWAY_EVENT_SAMPLES.opened),
  [GIVEAWAY_EVENTS.entered]: entry(giveawayEnteredPayloadSchema, "Someone entered a giveaway", GIVEAWAY_EVENT_SAMPLES.entered),
  [GIVEAWAY_EVENTS.closed]: entry(giveawayClosedPayloadSchema, "Giveaway entries closed", GIVEAWAY_EVENT_SAMPLES.closed),
  [GIVEAWAY_EVENTS.drawn]: entry(giveawayDrawnPayloadSchema, "Giveaway winner drawn", GIVEAWAY_EVENT_SAMPLES.drawn),
  [GIVEAWAY_EVENTS.accepted]: entry(giveawayAcceptedPayloadSchema, "Giveaway winner accepted", GIVEAWAY_EVENT_SAMPLES.accepted),
  [GIVEAWAY_EVENTS.cancelled]: entry(giveawayCancelledPayloadSchema, "Giveaway cancelled", GIVEAWAY_EVENT_SAMPLES.cancelled),
  // Decision record 55: the running order's moments, for rules (S-17). Sent by the running order (shows in packages/core).
  [SHOW_EVENTS.started]: entry(showStartedPayloadSchema, "Show started", SHOW_EVENT_SAMPLES.started),
  [SHOW_EVENTS.partStarted]: entry(showPartStartedPayloadSchema, "Show part started", SHOW_EVENT_SAMPLES.partStarted),
  [SHOW_EVENTS.ended]: entry(showEndedPayloadSchema, "Show ended", SHOW_EVENT_SAMPLES.ended),
};

export type CatalogueEventType = keyof typeof EVENT_CATALOGUE;
export const CATALOGUE_EVENT_TYPES = Object.keys(EVENT_CATALOGUE) as CatalogueEventType[];

/** Payload type of each catalogued event type, e.g. `EventPayloads["twitch.cheer"]`. */
export type EventPayloads = { [K in CatalogueEventType]: z.output<(typeof EVENT_CATALOGUE)[K]["schema"]> };

export function isCatalogueEventType(type: string): type is CatalogueEventType {
  return Object.hasOwn(EVENT_CATALOGUE, type);
}

/** Checks a payload against its type's schema. Unknown types are refused with a plain reason. */
export function checkEventPayload(type: string, payload: unknown): Result<unknown> {
  if (!isCatalogueEventType(type)) return fail(`"${type.slice(0, 64)}" is not a known event type`);
  const schema: z.ZodType = EVENT_CATALOGUE[type].schema;
  return parseWith(schema, payload, `payload of ${type}`);
}

/**
 * The catalogue as the Core's event bus takes it (`createEventBus({ catalogue: eventCatalogue })`).
 * Kept to two plain functions so the Core does not need zod.
 */
export const eventCatalogue = {
  types: (): readonly string[] => CATALOGUE_EVENT_TYPES,
  check: checkEventPayload,
  label: (type: string): string | null => (isCatalogueEventType(type) ? EVENT_CATALOGUE[type].label : null),
  example: (type: string): Result<unknown> =>
    isCatalogueEventType(type)
      ? ok(JSON.parse(JSON.stringify(EVENT_CATALOGUE[type].example)) as unknown)
      : fail(`"${type.slice(0, 64)}" is not a known event type`),
};
