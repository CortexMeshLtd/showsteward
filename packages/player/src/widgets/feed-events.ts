/**
 * The feed events the chat widget listens for. The schemas are protocol's
 * (packages/protocol/src/overlay-widgets.ts); this module only gives the widgets the shapes they
 * draw from, read-only, with empty optional text left out.
 *
 * Everything here is plain text and numbers: widgets put it on screen as text, never as HTML.
 */
import {
  CHAT_BADGES,
  CHAT_LIMITS,
  chatClearUserPayloadSchema,
  chatDeletePayloadSchema,
  chatMessagePayloadForOverlaySchema,
  OVERLAY_WIDGET_EVENTS,
  parseWith,
  type Result,
} from "@showsteward/protocol";

export { CHAT_BADGES, CHAT_LIMITS };

export const WIDGET_EVENTS = OVERLAY_WIDGET_EVENTS;

export type ChatBadge = (typeof CHAT_BADGES)[number];

/** A cheer ("Cheer100"): Twitch's picture for its prefix (lower case) and tier, then the amount. */
export interface ChatCheer {
  readonly prefix: string;
  readonly tier: number;
  readonly bits: number;
}

export type ChatFragment = { readonly text: string } | { readonly emote: string; readonly text: string } | { readonly cheer: ChatCheer; readonly text: string };

/** Twitch's own badge for one of the line's roles (O-03), for its picture. */
export interface ChatBadgePicture {
  readonly badge: ChatBadge;
  readonly setId: string;
  readonly version: string;
}

export interface ChatLine {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly color?: string;
  readonly badges: readonly ChatBadge[];
  /** Twitch's badge for a role in `badges`, when Twitch sent one. */
  readonly badgePictures?: readonly ChatBadgePicture[];
  /** The channel the line's badges and cheermotes are from; absent: the signed-in one. */
  readonly pictureChannel?: string;
  readonly action: boolean;
  readonly fragments: readonly ChatFragment[];
  /** D-35: from another channel in Twitch's shared chat: its name, and its picture on Twitch's picture server. */
  readonly source?: { readonly name: string; readonly picture?: string };
}

export function parseChatLine(raw: unknown): Result<ChatLine> {
  const parsed = parseWith(chatMessagePayloadForOverlaySchema, raw, "chat");
  if (!parsed.ok) return parsed;
  const { color, source, ...line } = parsed.value;
  const from = source ? { name: source.name, ...(source.picture ? { picture: source.picture } : {}) } : undefined;
  return { ok: true, value: { ...line, ...(color ? { color } : {}), ...(from ? { source: from } : {}) } };
}

/** `{ id }` of a deleted message. */
export function parseChatDelete(raw: unknown): Result<string> {
  const parsed = parseWith(chatDeletePayloadSchema, raw, "chat delete");
  return parsed.ok ? { ok: true, value: parsed.value.id } : parsed;
}

/** `{ userId }` whose messages were removed. */
export function parseChatClearUser(raw: unknown): Result<string> {
  const parsed = parseWith(chatClearUserPayloadSchema, raw, "chat clear");
  return parsed.ok ? { ok: true, value: parsed.value.userId } : parsed;
}
