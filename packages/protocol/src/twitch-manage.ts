/**
 * Ads and raids on Twitch, for the AI-assistant tools (moderation and channel point rewards have
 * their own schemas: moderation.ts and rewards.ts). These schemas check shape and size; the Core
 * gives the plain-words reasons when Twitch refuses.
 *
 * The limits are Twitch's own, from the Helix reference (https://dev.twitch.tv/docs/api/reference/):
 * Start Commercial (ads#start-commercial) and Start a raid (raids#start-a-raid).
 */
import { z } from "zod";

export const TWITCH_MANAGE_LIMITS = {
  /**
   * Start Commercial: Twitch lists no set lengths and no minimum. A longer request than the
   * channel's longest ad break is cut to it; "for most channels, the maximum is 180 seconds".
   */
  adMinSeconds: 1,
  adMaxSeconds: 180,
  /** Start a raid and Cancel a raid: 10 requests in a 10-minute window. */
  raidRequestsPerWindow: 10,
  raidWindowMinutes: 10,
} as const;

const L = TWITCH_MANAGE_LIMITS;

/** A Twitch channel name, with or without "@". The Core takes the "@" off. */
export const twitchLoginSchema = z
  .string()
  .regex(/^@?[A-Za-z0-9_]{1,25}$/, "must be a Twitch channel name: letters, digits and underscores, with or without @");

/** A Twitch account the Core looked up. */
export const twitchUserRefSchema = z.object({
  id: z.string().max(64),
  login: z.string().max(64),
  /** The display name. */
  name: z.string().max(64),
});
export type TwitchUserRef = z.output<typeof twitchUserRefSchema>;

// --- Ads ---

export const adStartParamsSchema = z.object({
  seconds: z
    .number()
    .int("must be whole seconds")
    .min(L.adMinSeconds, "must be at least 1 second")
    .max(L.adMaxSeconds, `must be at most ${L.adMaxSeconds} seconds`),
});
export type AdStartParams = z.output<typeof adStartParamsSchema>;

export const adStartResultSchema = z.object({
  /** How long Twitch says the ad break is (it may be cut to the channel's longest). */
  lengthSeconds: z.number().int().nonnegative(),
  /** Seconds before another ad can start. */
  retryAfterSeconds: z.number().int().nonnegative(),
  /** Twitch's own note on whether it could serve an ad. */
  message: z.string().max(500),
});
export type AdStartResult = z.output<typeof adStartResultSchema>;

// --- Raids ---

export const raidStartParamsSchema = z.object({ channel: twitchLoginSchema });
export type RaidStartParams = z.output<typeof raidStartParamsSchema>;

/** Twitch's is_mature is left out: Twitch says it is deprecated and always false. */
export const raidStartResultSchema = z.object({
  to: twitchUserRefSchema,
  /** When Twitch took the raid request, milliseconds since the Unix epoch. The raid starts after the countdown. */
  createdAt: z.number().int().nonnegative(),
});
export type RaidStartResult = z.output<typeof raidStartResultSchema>;
