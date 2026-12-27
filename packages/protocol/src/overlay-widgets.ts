/**
 * Feed events for the overlay's chat widget (roadmap 4.3). The Core's
 * overlay module publishes them as overlay `event` messages (`{ kind: "event", event }`, see
 * overlay.ts); the player's widgets listen for them by type.
 *
 * Unauthenticated feed (decision record 24): only what is shown on stream. Chat lines carry the
 * public message and the few fields the chat widget draws, never a login, follower state, held
 * messages or anything private.
 *
 * Joining: export this file from index.ts (`export * from "./overlay-widgets.js";`). Until then
 * the player (packages/player/src/widgets/feed-events.ts) and the Core's overlay module
 * (packages/core/src/overlay/feed-events.ts) keep their own copies of these shapes.
 */
import { z } from "zod";
import { CHAT_PICTURE_TOKEN } from "./chat-pictures.js";
import { parseWith, type Result } from "./validate.js";

/** Event types on the feed. */
export const OVERLAY_WIDGET_EVENTS = {
  chatMessage: "overlay.chat.message",
  /** The same line, drawn differently from now on ("Cover swear words", O-23): it changes where it stands. One the page does not have is left out. */
  chatChange: "overlay.chat.change",
  chatDelete: "overlay.chat.delete",
  chatClearUser: "overlay.chat.clear_user",
  chatClear: "overlay.chat.clear",
} as const;

/** Source of every widget event. */
export const OVERLAY_WIDGET_SOURCE = "overlay";

export const CHAT_BADGES = ["broadcaster", "moderator", "vip", "subscriber"] as const;
export const chatBadgeSchema = z.enum(CHAT_BADGES);

export const CHAT_LIMITS = { text: 500, fragments: 200, name: 64 } as const;

/** Twitch emote ids: digits, or "emotesv2_" and hex. */
export const emoteIdSchema = z.string().regex(/^[A-Za-z0-9_]{1,64}$/, "not an emote id");

/** A Twitch id, badge set, badge version or cheermote prefix, as chat.getPicture takes them. */
const pictureToken = z.string().min(1).max(64).regex(CHAT_PICTURE_TOKEN, "holds a character Twitch never uses here");

export const overlayChatFragmentSchema = z.union([
  z.object({ emote: emoteIdSchema, text: z.string().max(CHAT_LIMITS.text) }),
  // Strict, so a fragment with a bad emote id is refused rather than read as plain text.
  z.strictObject({ text: z.string().max(CHAT_LIMITS.text) }),
  /**
   * A cheer ("Cheer100"): Twitch's picture for its prefix and tier, then the amount. `text` is what was typed,
   * which the page shows until the picture is in, or when there is none.
   */
  z.strictObject({
    text: z.string().max(CHAT_LIMITS.text),
    cheer: z.object({
      /** In lower case. */
      prefix: pictureToken,
      tier: z.number().int().min(0).max(10_000_000),
      bits: z.number().int().min(0).max(10_000_000),
    }),
  }),
]);

/** Twitch's own badge for a role in a line's `badges`: its set and version, for its picture (O-03). */
export const overlayBadgePictureSchema = z.object({ badge: chatBadgeSchema, setId: pictureToken, version: pictureToken });

/**
 * The badge each role's pretend chatters wear (previews, rehearsals and the test lines), so they get Twitch's
 * pictures as real chatters do. The first version of each of Twitch's sets; a channel with sub badges of its
 * own draws its own for "subscriber/0".
 */
export const PRETEND_TWITCH_BADGES: Readonly<Record<(typeof CHAT_BADGES)[number], { readonly setId: string; readonly version: string }>> = {
  broadcaster: { setId: "broadcaster", version: "1" },
  moderator: { setId: "moderator", version: "1" },
  vip: { setId: "vip", version: "1" },
  subscriber: { setId: "subscriber", version: "0" },
};

export const chatMessagePayloadForOverlaySchema = z.object({
  id: z.string().min(1).max(64),
  userId: z.string().min(1).max(64),
  name: z.string().max(CHAT_LIMITS.name),
  /** "#rrggbb" as the viewer chose it on Twitch; the widget picks one when absent. */
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  badges: z.array(chatBadgeSchema).max(CHAT_BADGES.length),
  /**
   * Twitch's badge for each role in `badges` that Twitch sent one for, so the page draws Twitch's picture
   * (from the Core's own server, OVERLAY_CHAT_PICTURES_MOUNT) with the role's word until it is in. Left out
   * when there are none.
   */
  badgePictures: z.array(overlayBadgePictureSchema).max(CHAT_BADGES.length).optional(),
  /** The channel whose badges and cheermotes the line's pictures are (the chat line's `display.channelId`); left out: the signed-in one. */
  pictureChannel: pictureToken.optional(),
  /** A "/me" message: drawn without the colon, in italics. */
  action: z.boolean(),
  fragments: z.array(overlayChatFragmentSchema).max(CHAT_LIMITS.fragments),
  /**
   * From another channel in Twitch's shared chat (D-35): its name, and its public Twitch picture
   * (only ever Twitch's own picture server). Left out for the streamer's own chat. Sent only while
   * "Show other channels" is on.
   */
  source: z
    .object({
      name: z.string().max(CHAT_LIMITS.name),
      picture: z
        .string()
        .max(500)
        .regex(/^https:\/\/static-cdn\.jtvnw\.net\/[A-Za-z0-9\-._~/%]+$/, "must be a picture on Twitch's picture server")
        .optional(),
    })
    .optional(),
});
export type ChatLinePayload = z.output<typeof chatMessagePayloadForOverlaySchema>;

export const chatDeletePayloadSchema = z.object({ id: z.string().min(1).max(64) });
export const chatClearUserPayloadSchema = z.object({ userId: z.string().min(1).max(64) });
export const chatClearPayloadSchema = z.object({});

const schemas = {
  [OVERLAY_WIDGET_EVENTS.chatMessage]: chatMessagePayloadForOverlaySchema,
  [OVERLAY_WIDGET_EVENTS.chatChange]: chatMessagePayloadForOverlaySchema,
  [OVERLAY_WIDGET_EVENTS.chatDelete]: chatDeletePayloadSchema,
  [OVERLAY_WIDGET_EVENTS.chatClearUser]: chatClearUserPayloadSchema,
  [OVERLAY_WIDGET_EVENTS.chatClear]: chatClearPayloadSchema,
} as const;

/** Checks a widget event's payload by its type. Never throws. */
export function parseOverlayWidgetPayload(type: string, payload: unknown): Result<unknown> {
  const schema = Object.hasOwn(schemas, type) ? schemas[type as keyof typeof schemas] : undefined;
  if (!schema) return { ok: false, error: `"${type.slice(0, 64)}" is not an overlay widget event` };
  return parseWith(schema, payload, type);
}
