/**
 * Twitch's pictures in the chat panel (D-05, D-35; gap fixes 2026-12-22): emotes, chat badges and cheermotes.
 * A window loads nothing from the internet (its CSP allows only `img-src 'self' data:`), so it asks the Core
 * with `chat.getPicture`, and the Core fetches the picture from Twitch and hands it back as a data: URL.
 *
 * Twitch's side (checked 2026-12-22):
 * - Emotes: https://static-cdn.jtvnw.net/emoticons/v2/{id}/{static|animated}/{dark|light}/{1.0|2.0|3.0}.
 *   A chat fragment carries the emote's id and whether Twitch has an animated version.
 * - Badges: Get Global Chat Badges (GET helix/chat/badges/global) and Get Channel Chat Badges
 *   (GET helix/chat/badges?broadcaster_id=): each set's versions with image_url_1x/2x/4x and a title.
 *   channel.chat.message carries the chatter's badges as `[{ set_id, id, info }]`.
 * - Cheermotes: Get Cheermotes (GET helix/bits/cheermotes?broadcaster_id=): each prefix's tiers, with a
 *   colour and pictures by theme, animated or static, and scale. A cheermote fragment carries its prefix
 *   (lower case) and tier.
 */
import { z } from "zod";
import { pictureDataUrlSchema } from "./shared-chat.js";
import type { ViewerRole } from "./viewer-ref.js";

/**
 * The role a Twitch badge set stands for, as V1's badgeList read it: broadcaster, moderator (also lead
 * moderator), VIP, and subscriber (also founder). Null for every other set (bits, sub gifter, prime...).
 */
export function badgeSetRole(setId: string): ViewerRole | null {
  switch (setId) {
    case "broadcaster":
      return "broadcaster";
    case "moderator":
    case "lead_moderator":
      return "moderator";
    case "vip":
      return "vip";
    case "subscriber":
    case "founder":
      return "subscriber";
    default:
      return null;
  }
}

/** What a Twitch id, badge set, badge version or cheermote prefix may hold to be asked about. */
export const CHAT_PICTURE_TOKEN = /^[A-Za-z0-9_-]+$/;
/** Most badges one chat line keeps (Twitch shows a few). */
export const MAX_CHAT_BADGES = 10;

const token = (max: number) => z.string().min(1).max(max).regex(CHAT_PICTURE_TOKEN, "holds a character Twitch never uses here");
/** The app's look: Twitch draws emotes and cheermotes for a dark or a light chat. */
export const chatPictureThemeSchema = z.enum(["dark", "light"]);
export type ChatPictureTheme = z.output<typeof chatPictureThemeSchema>;

/** `chat.getPicture`: one picture, by what Twitch calls it. */
export const chatPictureRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("emote"),
    /** Twitch's emote id, from the chat fragment. */
    id: token(128),
    /** The moving version. Ask only when the fragment says Twitch has one, and Reduce motion is off. */
    animated: z.boolean(),
    theme: chatPictureThemeSchema,
  }),
  z.object({
    kind: z.literal("badge"),
    /** Twitch's badge set ("moderator", "subscriber", "bits"...). */
    setId: token(64),
    /** The version within the set ("1", "3012"...). */
    version: token(64),
    /** The channel whose badges these are (the chat line's `display.channelId`); left out: the signed-in channel. */
    channel: token(64).optional(),
  }),
  z.object({
    kind: z.literal("cheermote"),
    /** The fragment's prefix, in lower case. */
    prefix: token(64),
    /** The fragment's tier (1, 100, 1000...). */
    tier: z.number().int().min(0).max(10_000_000),
    animated: z.boolean(),
    theme: chatPictureThemeSchema,
    /** The channel the cheer was in (its own cheermotes are Twitch's for that channel); left out: the signed-in channel. */
    channel: token(64).optional(),
  }),
]);
export type ChatPictureRequest = z.output<typeof chatPictureRequestSchema>;

/** A colour as "#RRGGBB". */
const hexColour = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

const chatPictureResultObject = z.object({
  /** Null while Twitch's picture can't be had (signed out, Twitch unreachable, not one of Twitch's): draw the words instead. */
  picture: pictureDataUrlSchema.nullable(),
  /** A badge's name as Twitch gives it ("Moderator", "6-Month Subscriber"), with its picture. */
  title: z.string().max(100).optional(),
  /** A cheermote tier's colour, for the amount after it; given even when the picture is not. */
  colour: hexColour.optional(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface ChatPictureResult extends z.output<typeof chatPictureResultObject> {}
export const chatPictureResultSchema: z.ZodType<ChatPictureResult, ChatPictureResult> = chatPictureResultObject;

// ---------- the overlay page's chat (O-03, O-11) ----------

/**
 * Where the overlay page asks the Core's own server for one of Twitch's badge or cheermote pictures:
 * `/chat-pictures/<key>`. The Core answers with the picture it fetched for the chat panel (`chat.getPicture`),
 * kept in memory, so OBS loads nothing from Twitch for them; no picture is "not found", and the page keeps the
 * words. The built-in chat loads emotes from Twitch's picture server itself, as it always has; only a chat look's
 * emotes come from here (overlayEmotePath), as its closed frame is handed their bytes by the page.
 */
export const OVERLAY_CHAT_PICTURES_MOUNT = "chat-pictures";

/** The pictures the overlay page may ask the Core for. */
export type OverlayChatPictureRequest = Extract<ChatPictureRequest, { kind: "badge" | "cheermote" }>;

/**
 * The address of one picture on the overlay server: "/chat-pictures/b.{channel}.{set}.{version}" for a badge,
 * "/chat-pictures/c.{channel}.{prefix}.{tier}.{a|s}.{dark|light}" for a cheermote (no channel: the signed-in
 * one). Every part is a CHAT_PICTURE_TOKEN, which has no ".", so the key reads back one way only. Null for a
 * request that would not be asked.
 */
export function overlayChatPicturePath(request: OverlayChatPictureRequest): string | null {
  const parsed = chatPictureRequestSchema.safeParse(request);
  if (!parsed.success) return null;
  const r = parsed.data;
  switch (r.kind) {
    case "badge":
      return `/${OVERLAY_CHAT_PICTURES_MOUNT}/b.${r.channel ?? ""}.${r.setId}.${r.version}`;
    case "cheermote":
      return `/${OVERLAY_CHAT_PICTURES_MOUNT}/c.${r.channel ?? ""}.${r.prefix.toLowerCase()}.${r.tier}.${r.animated ? "a" : "s"}.${r.theme}`;
    case "emote":
      return null;
    default: {
      const never: never = r;
      return never;
    }
  }
}

/** The address of an emote on the overlay server: "/chat-pictures/e.{id}", moving where Twitch has it moving. Null for no id of Twitch's. */
export const overlayEmotePath = (id: string): string | null =>
  id.length <= 128 && CHAT_PICTURE_TOKEN.test(id) ? `/${OVERLAY_CHAT_PICTURES_MOUNT}/e.${id}` : null;

/** The emote a key of overlayEmotePath stands for; null for anything else. */
export function overlayEmoteOf(key: string): string | null {
  const id = key.startsWith("e.") ? key.slice(2) : "";
  return overlayEmotePath(id) === null ? null : id;
}

/** The request a key of overlayChatPicturePath stands for (the part after "/chat-pictures/"); null for anything else. */
export function overlayChatPictureRequest(key: string): OverlayChatPictureRequest | null {
  if (key.length > 400) return null;
  const parts = key.split(".");
  const channel = parts[1] ? { channel: parts[1] } : {};
  let candidate: unknown = null;
  if (parts[0] === "b" && parts.length === 4) candidate = { kind: "badge", setId: parts[2], version: parts[3], ...channel };
  else if (parts[0] === "c" && parts.length === 6 && /^(0|[1-9][0-9]{0,7})$/.test(parts[3] ?? "") && (parts[4] === "a" || parts[4] === "s"))
    candidate = { kind: "cheermote", prefix: parts[2], tier: Number(parts[3]), animated: parts[4] === "a", theme: parts[5], ...channel };
  const parsed = chatPictureRequestSchema.safeParse(candidate);
  if (!parsed.success) return null;
  const request = parsed.data;
  if (request.kind === "emote") return null;
  // Only the one spelling of each picture: a key that reads back to another address is not ours.
  return overlayChatPicturePath(request) === `/${OVERLAY_CHAT_PICTURES_MOUNT}/${key}` ? request : null;
}
