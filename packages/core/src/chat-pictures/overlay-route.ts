/**
 * O-03 and O-11 (Stage 2): Twitch's badge and cheermote pictures for the overlay page's chat, served by the
 * Core's own overlay server at `/chat-pictures/<key>` (protocol's overlayChatPicturePath). The picture is the
 * one the chat panel gets (`chat.getPicture`): fetched from Twitch by chat-pictures.ts and kept in memory there,
 * bounded by count and size. OBS loads nothing from Twitch for them, and nothing is written to disk.
 *
 * - Only the keys overlayChatPictureRequest and overlayEmoteOf read, so only a badge, a cheermote or an emote by what
 *   Twitch calls it: an address is never taken from the page. Emotes are for chat looks (decision 72), whose closed frame
 *   is handed the bytes by the page; the built-in chat loads its own from Twitch.
 * - Only for the signed-in channel or a channel in the shared chat now (`channelAllowed`), so a page can't
 *   make the Core read the badge lists of any channel it names. The server itself refuses another site's
 *   page (Sec-Fetch-Site, as for music).
 * - No picture (signed out, Twitch unreachable, not one of Twitch's, a fake Twitch) is "not found": the
 *   page keeps the badge's word or the cheer's text.
 * - The keys can be guessed, which is no harm: what they name is shown beside every chat message on Twitch.
 */
import { Readable } from "node:stream";
import { overlayChatPictureRequest, overlayEmoteOf } from "@showsteward/protocol";
import type { StreamSource } from "../overlay-server/index.js";
import type { Logger } from "../ports/index.js";
import type { ChatPictures } from "./chat-pictures.js";

const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/;
/** How long the page may keep a picture it was given; "not found" is never kept, so a picture that comes later shows. */
export const KEPT_SECONDS = 600;

export interface OverlayChatPictureDeps {
  pictures: Pick<ChatPictures, "get" | "emote">;
  /** The signed-in channel's Twitch id; null when signed out. */
  channel: () => string | null;
  /** Whether a channel other than the signed-in one is one whose lines the overlay may show now (shared chat). */
  sharedChannel: (id: string) => boolean;
  logger: Logger;
}

/** A data: URL's picture as bytes and type; null for anything else. */
export function pictureBytes(dataUrl: string): { type: string; bytes: Buffer } | null {
  const match = DATA_URL.exec(dataUrl);
  if (!match) return null;
  const bytes = Buffer.from(match[2]!, "base64");
  return bytes.length > 0 ? { type: match[1]!, bytes } : null;
}

/** The answer to `/chat-pictures/<key>`; null: not found. */
export function overlayChatPictureSource(deps: OverlayChatPictureDeps): StreamSource {
  const log = deps.logger.child("chat-pictures");
  const ask = async (key: string): Promise<string | null> => {
    const emote = overlayEmoteOf(key);
    if (emote !== null) return deps.pictures.emote(emote);
    const request = overlayChatPictureRequest(key);
    if (!request) return null;
    const own = deps.channel();
    if (request.channel !== undefined && request.channel !== own && !deps.sharedChannel(request.channel)) return null;
    return (await deps.pictures.get(request)).picture;
  };
  return async (key) => {
    // Neither ever throws; caught all the same, as a page must never see a fault here.
    const got = await ask(key).catch((err: unknown) => {
      log.info("a chat picture for the overlay could not be had", { error: err });
      return null;
    });
    const picture = got === null ? null : pictureBytes(got);
    if (!picture) return null;
    return {
      status: 200,
      // The page keeps it for ten minutes, so each new line draws it at once rather than its words first.
      headers: { "Content-Type": picture.type, "Content-Length": String(picture.bytes.length), "Cache-Control": `private, max-age=${KEPT_SECONDS}` },
      body: Readable.from([picture.bytes]),
    };
  };
}
