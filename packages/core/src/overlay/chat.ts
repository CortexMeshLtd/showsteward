/**
 * From the event bus's chat events to what the chat widget draws. Pure.
 *
 * Decision record 24: the overlay feed has no key, so a chat line carries only the public message
 * and what the widget needs to draw it: message id, user id (to remove a viewer's lines), display
 * name, colour, role badges, whether it is a "/me" message, and the text split into text and
 * emotes. Never the login, sub tier, follower state, or anything else in the bus payload.
 *
 * The bus's `chat.message` payload (protocol event-catalogue.ts) has no colour or emote positions
 * yet; when the chat reader adds them they are used: `color` ("#rrggbb", on the payload or its
 * `user`), `fragments` (EventSub's list: `{ type: "emote", text, emote: { id } }` and text kinds)
 * or `emotes` (IRC's "id:start-end,..." tag, in code points), and `action` for "/me".
 *
 * O-03 (Stage 2): Twitch's badge for each role the line has (`display.badges`), and each cheer's prefix and
 * tier, go with the line so the page can draw Twitch's pictures, which it asks the Core's own server for
 * (protocol's overlayChatPicturePath). The badge's set and version and the cheer are public: Twitch shows
 * them beside the message in its own chat.
 */
import { badgeSetRole, CHAT_PICTURE_TOKEN } from "@showsteward/protocol";
import { CHAT_BADGES, CHAT_LIMITS, EMOTE_ID, type ChatBadge, type ChatFragment, type ChatLinePayload } from "./feed-events.js";

/**
 * Bus event types for messages taken off chat. Not in the event catalogue yet, so nothing
 * publishes them; the module listens for them so removals work as soon as the chat reader adds
 * them with these names and payloads.
 */
export const CHAT_REMOVAL_EVENTS = {
  /** `{ messageId }`: one message deleted by a moderator. */
  messageDeleted: "chat.message.deleted",
  /** `{ user: { id } }` or `{ userId }`: a viewer's messages removed (timeout or ban). */
  userCleared: "chat.user.cleared",
  /** `{}`: the whole chat cleared. */
  cleared: "chat.cleared",
} as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const id = (v: unknown): string | null => (typeof v === "string" && v.length >= 1 && v.length <= 64 ? v : null);
const COLOR = /^#[0-9a-fA-F]{6}$/;

/** Splits text by an IRC emote tag ("25:0-4,6-10/1902:12-16"). Positions count code points (as V1). */
export function fragmentsFromEmoteTag(text: string, tag: string): ChatFragment[] {
  const chars = Array.from(text);
  const ranges: { start: number; end: number; emote: string }[] = [];
  for (const group of tag.split("/")) {
    const colon = group.indexOf(":");
    const emote = group.slice(0, colon);
    if (colon < 0 || !EMOTE_ID.test(emote)) continue;
    for (const pair of group.slice(colon + 1).split(",")) {
      const [start, end] = pair.split("-").map(Number);
      if (Number.isInteger(start) && Number.isInteger(end) && start! >= 0 && end! >= start! && end! < chars.length)
        ranges.push({ start: start!, end: end!, emote });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const parts: ChatFragment[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start < cursor) continue; // overlapping ranges: keep the first
    if (r.start > cursor) parts.push({ text: chars.slice(cursor, r.start).join("") });
    parts.push({ emote: r.emote, text: chars.slice(r.start, r.end + 1).join("") });
    cursor = r.end + 1;
  }
  if (cursor < chars.length) parts.push({ text: chars.slice(cursor).join("") });
  return parts;
}

const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 10_000_000;
const isPictureToken = (v: unknown): v is string => typeof v === "string" && v.length >= 1 && v.length <= 64 && CHAT_PICTURE_TOKEN.test(v);

/** EventSub's message fragments: emotes keep their id and cheers their prefix and tier; everything else (mentions) is text. */
function fragmentsFromList(list: unknown[]): ChatFragment[] {
  return list.flatMap((f): ChatFragment[] => {
    if (!isObj(f) || typeof f.text !== "string") return [];
    // The Twitch mapper writes { type: "cheermote", text, prefix, bits, tier } (protocol chat-events.ts).
    if (f.type === "cheermote") {
      const prefix = typeof f.prefix === "string" ? f.prefix.toLowerCase() : "";
      const { tier, bits } = f;
      return isPictureToken(prefix) && isAmount(tier) && isAmount(bits) ? [{ text: f.text, cheer: { prefix, tier, bits } }] : [{ text: f.text }];
    }
    // The Twitch mapper writes { type: "emote", text, id }; older shapes carry `emote`.
    const emote = f.type === "emote" && typeof f.id === "string" ? f.id : isObj(f.emote) ? f.emote.id : f.emote;
    return typeof emote === "string" && EMOTE_ID.test(emote) ? [{ emote, text: f.text }] : [{ text: f.text }];
  });
}

/** Plain words, which run together with the words beside them. */
const isWords = (part: ChatFragment): boolean => !("emote" in part) && !("cheer" in part);

/** Joins neighbouring text, and keeps within the widget's limits (500 characters, 200 parts). */
function tidy(parts: ChatFragment[]): ChatFragment[] {
  const out: ChatFragment[] = [];
  let left: number = CHAT_LIMITS.text;
  for (const part of parts) {
    if (left <= 0 || out.length >= CHAT_LIMITS.fragments) break;
    const text = part.text.slice(0, left);
    left -= text.length;
    const last = out[out.length - 1];
    if ("emote" in part) out.push({ emote: part.emote, text });
    // A cheer cut short is no longer that cheer: its words only.
    else if ("cheer" in part && text === part.text) out.push({ text, cheer: part.cheer });
    else if (last && isWords(last)) out[out.length - 1] = { text: last.text + text };
    else if (text !== "") out.push({ text });
  }
  return out;
}

/**
 * Twitch's badge for each of the line's roles: the first of Twitch's badges that stands for it ("founder" for a
 * subscriber, "lead_moderator" for a moderator), in the order of `badges`. Badges for no role (bits, sub gifter,
 * Prime...) are not drawn on stream: O-03 draws the roles only, as S-O03's Show badges says.
 */
function badgePicturesOf(display: Obj | null, badges: readonly ChatBadge[]): NonNullable<ChatLinePayload["badgePictures"]> {
  const twitch: unknown[] = display && Array.isArray(display.badges) ? display.badges : [];
  return badges.flatMap((badge) => {
    for (const b of twitch) {
      if (!isObj(b) || !isPictureToken(b.setId) || !isPictureToken(b.id) || badgeSetRole(b.setId) !== badge) continue;
      return [{ badge, setId: b.setId, version: b.id }];
    }
    return [];
  });
}

/** A bus `chat.message` payload as a chat line for the overlay, or null if it cannot be drawn. */
export function toChatLine(payload: unknown): ChatLinePayload | null {
  if (!isObj(payload) || !isObj(payload.user) || typeof payload.text !== "string") return null;
  const user = payload.user;
  const messageId = id(payload.messageId);
  const userId = id(user.id);
  if (!messageId || !userId) return null;
  const name = (typeof user.displayName === "string" && user.displayName.trim()) || (typeof user.login === "string" ? user.login : "");
  const roles = Array.isArray(user.roles) ? user.roles : [];
  const badges = CHAT_BADGES.filter((b: ChatBadge) => roles.includes(b));
  // The Twitch mapper puts drawing details under `display` (protocol chat-events.ts).
  const display = isObj(payload.display) ? payload.display : null;
  const colour = [display?.color, payload.color, user.color].find((c): c is string => typeof c === "string" && COLOR.test(c));
  const parts =
    display && Array.isArray(display.fragments) && display.fragments.length > 0
      ? fragmentsFromList(display.fragments)
      : Array.isArray(payload.fragments)
        ? fragmentsFromList(payload.fragments)
        : typeof payload.emotes === "string" && payload.emotes !== ""
          ? fragmentsFromEmoteTag(payload.text, payload.emotes)
          : [{ text: payload.text }];
  const fragments = tidy(parts);
  if (fragments.length === 0) return null;
  const badgePictures = badgePicturesOf(display, badges);
  const pictureChannel = display?.channelId;
  return {
    id: messageId,
    userId,
    name: name.slice(0, CHAT_LIMITS.name),
    ...(colour ? { color: colour.toLowerCase() } : {}),
    badges,
    ...(badgePictures.length > 0 ? { badgePictures } : {}),
    ...(isPictureToken(pictureChannel) ? { pictureChannel } : {}),
    action: payload.action === true || display?.isAction === true,
    fragments,
  };
}

/** The user id in a `chat.user.cleared` payload. */
export function clearedUserId(payload: unknown): string | null {
  if (!isObj(payload)) return null;
  return id(payload.userId) ?? (isObj(payload.user) ? id(payload.user.id) : null);
}

/** The message id in a `chat.message.deleted` payload. */
export function deletedMessageId(payload: unknown): string | null {
  return isObj(payload) ? id(payload.messageId) : null;
}
