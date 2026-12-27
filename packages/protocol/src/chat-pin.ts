/**
 * Pin a chat message (mock-up D-30, decision record 38): "Pin message" in the message menu (D-06)
 * pins it at the top of the streamer's Twitch chat for everyone, until it is unpinned or the stream
 * ends. The chat panel shows it in a bar with Unpin.
 *
 * Twitch's side (checked 2026-12-18): Pin Chat Message, PUT /helix/chat/pins with broadcaster_id,
 * moderator_id and message_id; left without duration_seconds it stays until it is unpinned or the
 * stream ends. Unpin is DELETE on the same path. Scope moderator:manage:chat_messages (the
 * "moderation" feature). One mod-pinned message per channel; a 409 when it is already pinned.
 * Twitch sends no EventSub event when a message is pinned or unpinned, so ShowSteward knows only
 * about the pin it made itself.
 */
import { z } from "zod";
import { chatPanelEntrySchema } from "./chat.js";
import { twitchFeatureSchema } from "./twitch.js";

export const chatPinnedSchema = z.object({
  /** The pinned line as the chat panel draws it. */
  entry: chatPanelEntrySchema,
  /** Milliseconds since the Unix epoch. */
  pinnedAt: z.number().int().nonnegative(),
  /** Pinned from the message menu ("you"), or by a rule (`rule` names it). */
  by: z.enum(["you", "rule"]),
  rule: z.string().max(120).nullable(),
});
export type ChatPinned = z.output<typeof chatPinnedSchema>;

/** The `chat.pinned` topic and `chat.getPinned`: the message ShowSteward pinned, or none. */
export const chatPinStateSchema = z.object({ pinned: chatPinnedSchema.nullable() });
export type ChatPinState = z.output<typeof chatPinStateSchema>;

export const chatPinParamsSchema = z.object({ messageId: z.string().min(1).max(64) });

/** Never fails as a call: a refusal says why in plain words, with the feature when a permission is missing. */
export const chatPinResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), done: z.string().max(300) }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type ChatPinResult = z.output<typeof chatPinResultSchema>;
