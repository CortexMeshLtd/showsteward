/**
 * Twitch events added by decision record 38, kept in their own file and spread into
 * event-catalogue.ts (as chat-events.ts is):
 *
 * - Five more chat notices (EventSub channel.chat.notification, which ShowSteward already
 *   receives): `twitch.watch_streak` (watch_streak), `twitch.sub.upgraded` (gift_paid_upgrade and
 *   prime_paid_upgrade), `twitch.pay_it_forward` (pay_it_forward), `twitch.bits_badge`
 *   (bits_badge_tier) and `twitch.mod_anniversary` (modiversary). Each is a viewer choosing to share
 *   a moment in chat. The shared_chat_* twins are left out, as every other shared chat notice is.
 * - `twitch.shoutout.received` (channel.shoutout.receive): another channel shouted this one out.
 * - `twitch.channel.updated` (channel.update): the title or category changed, by anyone. Twitch
 *   sends only the new values; ShowSteward remembers the old ones to say what changed.
 * - `twitch.goal.begin`, `.progress` and `.end` (channel.goal.*): a creator goal set on Twitch.
 *
 * This file imports nothing at run time from event-catalogue.ts, so it can be imported there
 * without a cycle: the viewer and sub tier schemas are passed in.
 */
import { z } from "zod";
import type { subTierSchema, viewerRefSchema } from "./event-catalogue.js";

const shortText = (max: number) => z.string().max(max);

/**
 * Twitch's creator goal types. Helix's Get Creator Goals says "follower" where EventSub says
 * "follow"; ShowSteward reads both as "follow".
 */
export const TWITCH_GOAL_TYPES = [
  "follow",
  "subscription",
  "subscription_count",
  "new_subscription",
  "new_subscription_count",
  "new_bit",
  "new_cheerer",
] as const;
export const twitchGoalTypeSchema = z.enum(TWITCH_GOAL_TYPES);
export type TwitchGoalType = z.output<typeof twitchGoalTypeSchema>;

/** A goal type as Twitch writes it, or null for one ShowSteward does not know. "follower" reads as "follow". */
export function twitchGoalType(value: unknown): TwitchGoalType | null {
  if (value === "follower") return "follow";
  return typeof value === "string" && (TWITCH_GOAL_TYPES as readonly string[]).includes(value) ? (value as TwitchGoalType) : null;
}

/**
 * The words for each goal type ("Followers"), as S-17's "Goal" menu and S-O16's "Which goal" list
 * them. Sub goals counted in sub points and in subs read the same: the bar counts as Twitch does.
 */
export const TWITCH_GOAL_WORDS: Readonly<Record<TwitchGoalType, string>> = {
  follow: "Followers",
  subscription: "Subs",
  subscription_count: "Subs",
  new_subscription: "New subs",
  new_subscription_count: "New subs",
  new_bit: "Bits",
  new_cheerer: "New cheerers",
};

/** The choices a rule trigger or a goal bar offers for "which goal" (each one also matches its count twin). */
export const TWITCH_GOAL_CHOICES = ["follow", "subscription", "new_subscription", "new_bit", "new_cheerer"] as const;
export type TwitchGoalChoice = (typeof TWITCH_GOAL_CHOICES)[number];

/** Whether a goal of `type` is one `choice` means: "Subs" covers sub points and sub counts. */
export function goalMatches(choice: TwitchGoalChoice, type: TwitchGoalType): boolean {
  if (choice === "subscription") return type === "subscription" || type === "subscription_count";
  if (choice === "new_subscription") return type === "new_subscription" || type === "new_subscription_count";
  return type === choice;
}

/** The event types this file adds. */
export const MORE_TWITCH_EVENTS = {
  watchStreak: "twitch.watch_streak",
  subUpgraded: "twitch.sub.upgraded",
  payItForward: "twitch.pay_it_forward",
  bitsBadge: "twitch.bits_badge",
  modAnniversary: "twitch.mod_anniversary",
  shoutoutReceived: "twitch.shoutout.received",
  channelUpdated: "twitch.channel.updated",
  goalBegin: "twitch.goal.begin",
  goalProgress: "twitch.goal.progress",
  goalEnd: "twitch.goal.end",
} as const;

/** The goal events, in order. */
export const TWITCH_GOAL_EVENTS = [MORE_TWITCH_EVENTS.goalBegin, MORE_TWITCH_EVENTS.goalProgress, MORE_TWITCH_EVENTS.goalEnd] as const;

const count = (max: number) => z.number().int().min(0).max(max);

/** The entries for event-catalogue.ts: payload schema, label and example. */
export function moreTwitchEventEntries(viewerRef: typeof viewerRefSchema, subTier: typeof subTierSchema) {
  const sample = { id: "1234", login: "sampleviewer", displayName: "SampleViewer" };
  const sampleGifter = { id: "5678", login: "alexplays", displayName: "alexplays" };

  const watchStreak = z.object({
    user: viewerRef,
    /** Streams in a row the viewer has watched. */
    streak: count(100_000).min(1),
    /** Channel points Twitch gave them for sharing it, when it says. */
    pointsAwarded: count(1_000_000_000).nullable(),
    /** What the viewer wrote when they shared it; "" for nothing. */
    message: shortText(500),
  });
  const subUpgraded = z.object({
    user: viewerRef,
    /** "gift": a gifted sub became a paid one; "prime": a Prime Gaming sub did. */
    kind: z.enum(["gift", "prime"]),
    tier: subTier,
    /** Who gave the first gift; null for Prime, or when the gift was anonymous. */
    gifter: viewerRef.nullable(),
  });
  const payItForward = z.object({
    user: viewerRef,
    /** Who gave them the sub they are passing on; null when that was anonymous. */
    gifter: viewerRef.nullable(),
    /** Who receives the sub they gift on; null when it went to the community. */
    recipient: viewerRef.nullable(),
  });
  const bitsBadge = z.object({
    user: viewerRef,
    /** The bits badge they reached: 1000, 10000, ... */
    badge: count(100_000_000).min(1),
    message: shortText(500),
  });
  const modAnniversary = z.object({ user: viewerRef, months: count(10_000).min(1) });
  const shoutoutReceived = z.object({
    /** The channel that shouted this one out. */
    user: viewerRef,
    /** How many viewers saw the shout-out. */
    viewers: count(10_000_000),
  });
  const channelUpdated = z.object({
    title: shortText(140),
    category: z.object({ id: shortText(64), name: shortText(200) }),
    /** The title and category before, when ShowSteward knew them; null otherwise. */
    oldTitle: shortText(140).nullable(),
    oldCategory: shortText(200).nullable(),
    /** What changed. Both are true when ShowSteward did not know what was there before. */
    titleChanged: z.boolean(),
    categoryChanged: z.boolean(),
    /**
     * The rule whose action made this change, when one did a moment before (S-17: a rule that sets
     * the title and also listens for it is not started again by its own change). Null otherwise.
     */
    changedByRule: shortText(64).nullable().optional(),
  });
  const goal = z.object({
    goalId: shortText(64),
    goalType: twitchGoalTypeSchema,
    /** The goal's description on Twitch; "" when there is none. */
    description: shortText(200),
    current: count(1_000_000_000),
    target: count(1_000_000_000),
  });
  const goalEnd = goal.extend({ achieved: z.boolean() });
  const goalSample = { goalId: "sample-goal", goalType: "follow" as const, description: "Road to 500 followers", current: 412, target: 500 };

  return {
    [MORE_TWITCH_EVENTS.watchStreak]: {
      schema: watchStreak,
      label: "Watch streak shared",
      example: { user: sample, streak: 5, pointsAwarded: 350, message: "never missing the cosy builds" } satisfies z.input<typeof watchStreak>,
    },
    [MORE_TWITCH_EVENTS.subUpgraded]: {
      schema: subUpgraded,
      label: "Gifted or Prime sub upgraded",
      example: { user: sample, kind: "gift", tier: 1, gifter: sampleGifter } satisfies z.input<typeof subUpgraded>,
    },
    [MORE_TWITCH_EVENTS.payItForward]: {
      schema: payItForward,
      label: "Gifted sub paid forward",
      example: { user: sample, gifter: sampleGifter, recipient: null } satisfies z.input<typeof payItForward>,
    },
    [MORE_TWITCH_EVENTS.bitsBadge]: {
      schema: bitsBadge,
      label: "New bits badge shared",
      example: { user: sample, badge: 1000, message: "" } satisfies z.input<typeof bitsBadge>,
    },
    [MORE_TWITCH_EVENTS.modAnniversary]: {
      schema: modAnniversary,
      label: "Mod anniversary shared",
      example: { user: sample, months: 24 } satisfies z.input<typeof modAnniversary>,
    },
    [MORE_TWITCH_EVENTS.shoutoutReceived]: {
      schema: shoutoutReceived,
      label: "Another channel shouted you out",
      example: { user: { id: "9012", login: "blockbybea", displayName: "BlockByBlockBea" }, viewers: 42 } satisfies z.input<typeof shoutoutReceived>,
    },
    [MORE_TWITCH_EVENTS.channelUpdated]: {
      schema: channelUpdated,
      label: "Title or category changed",
      example: {
        title: "Nether tonight! Building the portal room",
        category: { id: "27471", name: "Minecraft" },
        oldTitle: "Cosy builds",
        oldCategory: "Just Chatting",
        titleChanged: true,
        categoryChanged: true,
        changedByRule: null,
      } satisfies z.input<typeof channelUpdated>,
    },
    [MORE_TWITCH_EVENTS.goalBegin]: { schema: goal, label: "Twitch goal started", example: goalSample satisfies z.input<typeof goal> },
    [MORE_TWITCH_EVENTS.goalProgress]: { schema: goal, label: "Twitch goal moved on", example: goalSample satisfies z.input<typeof goal> },
    [MORE_TWITCH_EVENTS.goalEnd]: {
      schema: goalEnd,
      label: "Twitch goal ended",
      example: { ...goalSample, current: 500, achieved: true } satisfies z.input<typeof goalEnd>,
    },
  };
}
