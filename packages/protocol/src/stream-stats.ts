/**
 * The dashboard's top bar figures (mock-ups D-01, D-03, D-14, D-18): viewers, followers, subs, the
 * category, and Twitch's ad schedule. The Core keeps them current (packages/core/src/stream-stats)
 * from Twitch's Helix API and EventSub only. Each figure is null when ShowSteward does not know it,
 * and a "why" says whether that is for good (not an Affiliate), for now (offline, not read yet) or
 * because Twitch's permission is missing, so a screen never shows a made-up number.
 *
 * Twitch's reference (https://dev.twitch.tv/docs/api/reference/, read December 2026):
 * - Get Streams (streams#get-streams): viewer_count and game_name while live. No permission.
 * - Get Channel Information (channels#get-channel-information): game_name. No permission.
 * - Get Channel Followers (channels#get-channel-followers): total. "Only the total follower count"
 *   without moderator:read:followers, so the count needs no permission.
 * - Get Broadcaster Subscriptions (subscriptions#get-broadcaster-subscriptions): total and points,
 *   channel:read:subscriptions. Subs exist for Affiliates and Partners only.
 * - Get Ad Schedule (ads#get-ad-schedule, channel:read:ads): next_ad_at, last_ad_at and
 *   snooze_refresh_at (Unix seconds, 0 for none), duration and preroll_free_time (seconds),
 *   snooze_count. Zeros while the channel is not live.
 * - Snooze Next Ad (ads#snooze-next-ad, channel:manage:ads): pushes the next mid-roll back 5
 *   minutes; 400 when not live or no ad is scheduled, 429 when no snoozes are left.
 * - Start Commercial (ads#start-commercial, channel:edit:commercial): twitch-manage.ts.
 */
import { z } from "zod";

/** Snooze Next Ad "pushes back the timestamp of the upcoming automatic mid-roll ad by 5 minutes". */
export const AD_SNOOZE_MINUTES = 5;
/** D-14's "Run an ad now" lengths, in seconds (Twitch takes any length up to the channel's longest). */
export const AD_RUN_LENGTHS = [30, 60, 90, 120, 180] as const;

/** Milliseconds since the Unix epoch. */
const at = z.number().int().nonnegative();
const count = z.number().int().nonnegative();

/** Twitch's ad schedule, as last read, with what ShowSteward has learned since (an ad break running, an ad it started). */
export const adScheduleSchema = z.object({
  /** When Twitch runs the next ad; null when none is scheduled. */
  nextAdAt: at.nullable(),
  /** How long that ad break is, in seconds. */
  durationSeconds: count,
  /** When the last ad break ran; null when none has this stream. */
  lastAdAt: at.nullable(),
  /** Until when new viewers see no pre-roll ads; null when the channel is not pre-roll free now. */
  prerollFreeUntil: at.nullable(),
  /** Snoozes left. Twitch does not say the most there can be, so it is not shown. */
  snoozeCount: count,
  /** When another snooze is added; null when the channel has the most it can have. */
  snoozeRefreshAt: at.nullable(),
  /** While an ad break runs (EventSub channel.ad_break.begin): when it ends. Null otherwise. */
  breakEndsAt: at.nullable(),
  /** After an ad started from ShowSteward: when Twitch allows the next one (Start Commercial's retry_after). */
  runAgainAt: at.nullable(),
});
export type AdSchedule = z.output<typeof adScheduleSchema>;

/** Why subs are not shown: not an Affiliate or Partner (no subs on Twitch), Twitch's permission is missing, or not read yet. */
export const subsWhySchema = z.enum(["not-affiliate", "permission", "not-read"]);
/** Why the ad schedule is not shown: no ads on the channel, Twitch's permission is missing, the stream is offline, or not read yet. */
export const adsWhySchema = z.enum(["not-affiliate", "permission", "offline", "not-read"]);

export const streamStatsSchema = z.object({
  /** A channel account is signed in. Everything below is null without one. */
  signedIn: z.boolean(),
  /** Twitch's viewer count while live (it changes about once a minute); null offline. */
  viewers: count.nullable(),
  followers: count.nullable(),
  /** Subscribers and sub points (Tier 1 counts 1, Tier 2 counts 2, Tier 3 counts 6). */
  subs: z.object({ total: count, points: count }).nullable(),
  subsWhy: subsWhySchema.nullable(),
  /** The stream's category ("Minecraft"); null when there is none or it is not known. */
  category: z.string().max(200).nullable(),
  ads: adScheduleSchema.nullable(),
  adsWhy: adsWhySchema.nullable(),
});
export type StreamStats = z.output<typeof streamStatsSchema>;

/** D-14 "Snooze the next ad": what Twitch says afterwards. */
export const adSnoozeResultSchema = z.object({
  nextAdAt: at.nullable(),
  snoozeCount: count,
  snoozeRefreshAt: at.nullable(),
});
export type AdSnoozeResult = z.output<typeof adSnoozeResultSchema>;
