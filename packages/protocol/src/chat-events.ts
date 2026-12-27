/**
 * Chat additions to the event catalogue (task 2.3), kept apart until they are merged into
 * event-catalogue.ts:
 *
 * - `chat.message.deleted`: a moderator removed one message (EventSub channel.chat.message_delete).
 * - `chat.cleared`: a moderator cleared the whole chat (channel.chat.clear).
 * - `chat.user.cleared`: every message from one viewer was removed, after a timeout or ban
 *   (channel.chat.clear_user_messages; Twitch does not say which or for how long).
 * - `display` on `chat.message`: what the chat widget needs to draw a message (name colour,
 *   /me, emotes, mentions, cheermotes, the message replied to). Rules never need it.
 *
 * This file imports nothing at run time from event-catalogue.ts, so event-catalogue.ts can import
 * it without a cycle: the viewer schema is passed in.
 */
import { z } from "zod";
import type { viewerRefSchema } from "./event-catalogue.js";
import { CHAT_PICTURE_TOKEN, MAX_CHAT_BADGES } from "./chat-pictures.js";

const shortText = (max: number) => z.string().max(max);

/** Most fragments one message may carry: Twitch caps a message at 500 characters. */
export const MAX_CHAT_FRAGMENTS = 250;

/**
 * One piece of a chat message, in order. Joined, the `text` of every fragment is the message.
 * Emote images come from Twitch's CDN by `id` (https://static-cdn.jtvnw.net/emoticons/v2/{id}/...).
 */
export const chatFragmentSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: shortText(500) }),
  z.object({
    type: z.literal("emote"),
    text: shortText(500),
    /** Twitch's emote id. */
    id: z.string().min(1).max(128),
    /** True when Twitch offers an animated version. */
    animated: z.boolean(),
  }),
  /** "@name". Drawn highlighted; the id is not needed to draw it. */
  z.object({ type: z.literal("mention"), text: shortText(500) }),
  z.object({
    type: z.literal("cheermote"),
    text: shortText(500),
    /** "Cheer", "Kappa", ... in lower case. */
    prefix: shortText(64),
    bits: z.number().int().min(0).max(10_000_000),
    /** Twitch's cheermote tier (1, 100, 1000, ...), which picks the image. */
    tier: z.number().int().min(0).max(10_000_000),
  }),
]);
export type ChatFragment = z.output<typeof chatFragmentSchema>;

/** Drawing details of a chat message. Optional on `chat.message`; absent on messages ShowSteward makes up. */
export const chatMessageDisplaySchema = z.object({
  /** The viewer's name colour, "#RRGGBB", or "" when they never chose one. */
  color: z.string().regex(/^(#[0-9A-Fa-f]{6})?$/, 'color must be "#RRGGBB" or empty'),
  /** Sent with /me: Twitch shows it in the name colour. `text` has the /me wrapper removed. */
  isAction: z.boolean(),
  fragments: z.array(chatFragmentSchema).max(MAX_CHAT_FRAGMENTS),
  /** The message this one replies to, shortened; null when it is not a reply. */
  reply: z
    .object({
      parentMessageId: shortText(64),
      userDisplayName: shortText(64),
      text: shortText(100),
    })
    .nullable(),
  /**
   * A moderator's announcement (/announce; channel.chat.notification `announcement`), with the colour Twitch
   * highlights it in ("primary" when they chose none). Left out on every other message.
   */
  announcement: z.object({ colour: z.enum(["primary", "blue", "green", "orange", "purple"]) }).optional(),
  /** Sent with the channel points reward "Highlight my message" (message_type `channel_points_highlighted`). Left out otherwise. */
  pointsHighlight: z.literal(true).optional(),
  /**
   * The chatter's Twitch badges, in Twitch's order (channel.chat.message `badges`; for a line from another
   * channel in shared chat, `source_badges` when Twitch sends them). The chat panel draws Twitch's own
   * pictures for them (`chat.getPicture`). Left out when there are none, and on messages ShowSteward makes up.
   */
  badges: z
    .array(z.object({ setId: z.string().min(1).max(64).regex(CHAT_PICTURE_TOKEN), id: z.string().min(1).max(64).regex(CHAT_PICTURE_TOKEN) }))
    .max(MAX_CHAT_BADGES)
    .optional(),
  /** The channel whose badges and cheermotes the line uses: where it was sent, or the other channel's for `source_badges`. */
  channelId: z.string().min(1).max(64).regex(CHAT_PICTURE_TOKEN).optional(),
});
export type ChatMessageDisplay = z.output<typeof chatMessageDisplaySchema>;

export const chatClearedPayloadSchema = z.object({});

/**
 * The new event types, as event-catalogue.ts lists them: payload schema, label and example.
 * Call with the catalogue's `viewerRefSchema` and spread the result into `EVENT_CATALOGUE`.
 */
export function chatEventEntries(viewerRef: typeof viewerRefSchema) {
  const sample = { id: "1234", login: "sampleviewer", displayName: "SampleViewer" };
  const deleted = z.object({ messageId: z.string().min(1).max(64), user: viewerRef });
  const userCleared = z.object({ user: viewerRef });
  return {
    "chat.message.deleted": {
      schema: deleted,
      label: "Chat message removed",
      example: { messageId: "sample-message", user: sample } satisfies z.input<typeof deleted>,
    },
    "chat.cleared": { schema: chatClearedPayloadSchema, label: "Chat cleared", example: {} satisfies z.input<typeof chatClearedPayloadSchema> },
    "chat.user.cleared": { schema: userCleared, label: "Viewer's messages removed", example: { user: sample } satisfies z.input<typeof userCleared> },
  };
}
