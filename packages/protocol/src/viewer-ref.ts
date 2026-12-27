/**
 * Who an event is about (the event catalogue's `user`), in a file of its own so that a module the
 * catalogue imports can use it too without an import cycle (points-on-stream.ts: its schemas are
 * built when the module loads, and the catalogue lists its events). event-catalogue.ts exports all
 * of this again, so everything else imports it from there as before.
 */
import { z } from "zod";

/** A viewer's chat roles, from their badges. Following is separate (`isFollower`) because it is often unknown. */
export const VIEWER_ROLES = ["broadcaster", "moderator", "vip", "subscriber"] as const;
export const viewerRoleSchema = z.enum(VIEWER_ROLES);
export type ViewerRole = z.output<typeof viewerRoleSchema>;

export const subTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type SubTier = z.output<typeof subTierSchema>;

/** Twitch user ids are numeric strings; other services use their own ids, so only the length is checked. */
const userIdSchema = z.string().min(1).max(64);

/** Who an event is about. `roles` and `subTier` are filled in on chat events. */
export const viewerRefSchema = z.object({
  id: userIdSchema,
  login: z.string().max(64),
  displayName: z.string().max(64),
  roles: z.array(viewerRoleSchema).max(VIEWER_ROLES.length).optional(),
  /** The viewer's current sub tier, when they are a subscriber and it is known. */
  subTier: subTierSchema.optional(),
  /** Whether they follow the channel; absent when the Core does not know. */
  isFollower: z.boolean().optional(),
});
export type ViewerRef = z.output<typeof viewerRefSchema>;
