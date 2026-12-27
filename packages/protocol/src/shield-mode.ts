/**
 * Shield mode (mock-up D-34, decision record 40): a Shield button in the chat panel's header turns
 * Twitch's shield mode on or off for the channel at once, with no check first, because it is for
 * emergencies. What shield mode does (who can chat, the bans it applies) is set on Twitch;
 * ShowSteward only turns it on and off, and follows it when a mod turns it on or off elsewhere.
 *
 * Twitch's side (checked 2026-12-18):
 * - Get Shield Mode Status, GET /helix/moderation/shield_mode?broadcaster_id&moderator_id, and
 *   Update Shield Mode Status, PUT on the same path with {is_active}. Both answer data[0] =
 *   {is_active, moderator_id, moderator_login, moderator_name, last_activated_at}. Scope
 *   moderator:manage:shield_mode (the "shield-mode" feature); the broadcaster's own token works
 *   with moderator_id = the broadcaster.
 * - EventSub channel.shield_mode.begin and channel.shield_mode.end (version 1), condition
 *   broadcaster_user_id and moderator_user_id, scope moderator:read:shield_mode or
 *   moderator:manage:shield_mode.
 */
import { z } from "zod";
import { twitchFeatureSchema } from "./twitch.js";

/** The rule and deck action "Shield mode on or off" (S-17, S-22): params `{ to: "on" | "off" | "toggle" }`. */
export const SHIELD_MODE_ACTION = "twitch.shield-mode";
export const SHIELD_MODE_TO = ["on", "off", "toggle"] as const;
export type ShieldModeTo = (typeof SHIELD_MODE_TO)[number];

const onOff = z.enum(["on", "off"]);

/** The `shield.state` topic and `shield.get`. */
export const shieldModeStateSchema = z.object({
  /** Whether shield mode is on; null while it is not known (not signed in, no permission yet, Twitch not asked). */
  active: z.boolean().nullable(),
  /** Who turned it on (or off) last: the moderator's display name; null when not known. */
  by: z.string().max(64).nullable(),
  /** The streamer did (here, on Twitch, or from another app signed in as them). */
  byYou: z.boolean(),
  /** When it was turned on (while on) or off (while off), milliseconds since the Unix epoch; null when not known. */
  at: z.number().int().nonnegative().nullable(),
  /** A change on its way to Twitch. */
  changing: onOff.nullable(),
  /** The last change that did not work, and why in plain words; cleared by the next change. */
  failure: z
    .object({
      to: onOff,
      reason: z.string().max(500),
      /** Set when Twitch's permission is missing (X-03). */
      feature: twitchFeatureSchema.nullable(),
    })
    .nullable(),
});
export type ShieldModeState = z.output<typeof shieldModeStateSchema>;

export const SHIELD_MODE_UNKNOWN: ShieldModeState = { active: null, by: null, byYou: false, at: null, changing: null, failure: null };

/** `shield.set`: turn shield mode on or off. */
export const shieldModeSetParamsSchema = z.object({ on: z.boolean() });
export type ShieldModeSetParams = z.output<typeof shieldModeSetParamsSchema>;

/** Never fails as a call: a refusal says why in plain words, with the feature when a permission is missing. */
export const shieldModeSetResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), done: z.string().max(300) }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type ShieldModeSetResult = z.output<typeof shieldModeSetResultSchema>;
