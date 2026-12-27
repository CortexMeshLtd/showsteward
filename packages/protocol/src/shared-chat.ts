/**
 * Shared chat (mock-up D-35, decision record 40): while the streamer streams together with other
 * channels in Twitch's shared chat, messages from the other channels show in the chat panel with
 * that channel's name and picture, and one switch ("Show other channels") hides them from the
 * panel and from the overlay's chat box. They never start a command, a rule, an alert, points,
 * counters or viewer records: only the streamer's own chat does.
 *
 * Twitch's side (checked 2026-12-18): EventSub channel.shared_chat.begin, .update and .end;
 * channel.chat.message carries source_broadcaster_user_id, _login, _name and source_message_id when
 * a message came from another channel in the session. The other channel's picture comes from Get
 * Users (profile_image_url).
 */
import { z } from "zod";

/** Most other channels a session lists (Twitch's own limit is lower). */
export const MAX_SHARED_CHANNELS = 10;

/** Another channel in the shared chat, as Twitch names it. */
export const sharedChannelSchema = z.object({
  id: z.string().max(64),
  login: z.string().max(64),
  name: z.string().max(64),
});
export type SharedChannel = z.output<typeof sharedChannelSchema>;

/** The `chat.shared` topic and `chat.getShared`. */
export const chatSharedStateSchema = z.object({
  /** Twitch's shared chat is on for the channel now. */
  active: z.boolean(),
  /** The other channels in it now, in Twitch's order. */
  channels: z.array(sharedChannelSchema).max(MAX_SHARED_CHANNELS),
  /** "Show other channels": their messages show in the chat panel and the overlay's chat box. On to start with. */
  showOthers: z.boolean(),
});
export type ChatSharedState = z.output<typeof chatSharedStateSchema>;

/** `chat.setShowOthers`: the switch on the shared chat bar. */
export const chatSetShowOthersParamsSchema = z.object({ show: z.boolean() });

/** A channel's picture as a data: URL, so a window shows it without loading anything from the internet. */
export const MAX_PICTURE_URL_LENGTH = 700_000;
export const pictureDataUrlSchema = z
  .string()
  .max(MAX_PICTURE_URL_LENGTH)
  .regex(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/, "must be a picture as a data: URL");

/** `chat.getSharedPicture`: another channel's picture, by its Twitch user id. */
export const chatSharedPictureParamsSchema = z.object({ id: z.string().min(1).max(64) });
/** Null while it is not known, or when Twitch has none for it. */
export const chatSharedPictureResultSchema = z.object({ picture: pictureDataUrlSchema.nullable() });
export type ChatSharedPictureResult = z.output<typeof chatSharedPictureResultSchema>;
