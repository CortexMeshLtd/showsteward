/**
 * Twitch's Send Chat Message endpoint (https://dev.twitch.tv/docs/api/reference/#send-chat-message),
 * checked against the reference on 2026-12-17:
 *
 *   POST /helix/chat/messages, user access token with user:write:chat.
 *   Body: broadcaster_id, sender_id (must be the token's user), message (at most 500 characters),
 *   reply_parent_message_id (optional). `for_source_only` is for app tokens only (400 with a user
 *   token) and `pin` is not used here.
 *   200: data[0] = { message_id, is_sent, drop_reason: { code, message } | null }.
 *   400 bad field, 401 token or scope, 403 sender not permitted in that chat, 422 too large, 429.
 *
 * A 200 with is_sent false is a message Twitch dropped; drop_reason says why.
 */
import type { TwitchSlot } from "@showsteward/protocol";
import { TwitchApiError, type HelixClient } from "../helix/index.js";

export interface SentMessage {
  messageId: string;
}

/** Why Twitch did not post a message, in plain words, plus whether another account might manage it. */
export interface DropReason {
  /** Twitch's code, e.g. "slow_mode". */
  code: string;
  /** Plain words for a person: "the chat is in slow mode". Completes "Twitch did not post the message because ...". */
  words: string;
  /**
   * True when the cause is the sending account (banned, timed out, a chat mode the channel owner is
   * exempt from), so the streamer's own account may still get the message through. False when the
   * message itself is the problem and any account would have the same result.
   */
  accountProblem: boolean;
}

/** Twitch's drop codes, from the reference's list. */
const DROPS: Readonly<Record<string, { words: string; accountProblem: boolean }>> = {
  msg_duplicate: { words: "the same message was sent moments ago", accountProblem: false },
  user_banned: { words: "the account is banned in this channel", accountProblem: true },
  user_warned: { words: "the account has a warning in this channel it must acknowledge first", accountProblem: true },
  user_timed_out: { words: "the account is timed out in this channel", accountProblem: true },
  emote_only_mode: { words: "the chat is in emote-only mode", accountProblem: true },
  slow_mode: { words: "the chat is in slow mode", accountProblem: true },
  followers_only_mode: { words: "the chat is in followers-only mode", accountProblem: true },
  subs_only_mode: { words: "the chat is in subscriber-only mode", accountProblem: true },
  unique_mode: { words: "the chat only allows messages that have not been sent before", accountProblem: true },
  verified_account: { words: "the channel only allows accounts with a verified email or phone number", accountProblem: true },
  channel_settings: { words: "the channel's chat settings did not allow it", accountProblem: true },
  // Open question (unproven): if a moderator approves a held message later, it may reach chat with an id ShowSteward does not know.
  automod_held: { words: "AutoMod held it for a moderator to check", accountProblem: false },
  msg_rejected: { words: "Twitch rejected the message", accountProblem: false },
  msg_bad_characters: { words: "it has characters Twitch does not allow", accountProblem: false },
  banned_email_alias: { words: "the account's email address is linked to an account banned in this channel", accountProblem: true },
  banned_phone_alias: { words: "the account's phone number is linked to an account banned in this channel", accountProblem: true },
  verified_phone_number: { words: "the channel only allows accounts with a verified phone number", accountProblem: true },
  channel_suspended: { words: "the channel is suspended", accountProblem: false },
};

export function describeDrop(code: string, twitchMessage: string): DropReason {
  const known = Object.hasOwn(DROPS, code) ? DROPS[code] : undefined;
  if (known) return { code, ...known };
  const said = twitchMessage.trim().slice(0, 200);
  return { code, words: said ? `Twitch said: "${said}"` : "Twitch gave no reason", accountProblem: false };
}

/** Twitch answered 200 but did not post the message. */
export class MessageDroppedError extends Error {
  readonly drop: DropReason;
  /** Twitch's own message, for logs. */
  readonly detail: string;
  constructor(drop: DropReason, detail: string) {
    super(`Twitch did not post the message because ${drop.words}.`);
    this.name = "MessageDroppedError";
    this.drop = drop;
    this.detail = detail;
  }
}

interface SendBody {
  broadcaster_id: string;
  sender_id: string;
  message: string;
  reply_parent_message_id?: string;
}

interface SendAnswer {
  data?: { message_id?: unknown; is_sent?: unknown; drop_reason?: { code?: unknown; message?: unknown } | null }[];
}

/**
 * Sends one message (at most 500 characters) from `slot`. Throws TwitchApiError for a refused
 * request and MessageDroppedError for a dropped message.
 */
export async function postChatMessage(
  helix: Pick<HelixClient, "request">,
  slot: TwitchSlot,
  message: { broadcasterId: string; senderId: string; text: string; replyTo?: string | null },
): Promise<SentMessage> {
  const body: SendBody = { broadcaster_id: message.broadcasterId, sender_id: message.senderId, message: message.text };
  if (message.replyTo) body.reply_parent_message_id = message.replyTo;
  // Never repeated after a server error: Twitch may have posted it already, and a repeat would skip the chat queue's pacing.
  const { body: answer } = await helix.request<SendAnswer | null>(slot, {
    method: "POST",
    path: "chat/messages",
    body,
    feature: "chat-send",
    retryServerError: false,
  });
  const result = answer?.data?.[0];
  if (!result) throw new TwitchApiError("request-failed", "Twitch sent an answer ShowSteward could not read.", { slot, status: 200 });
  if (result.is_sent !== true) {
    const code = typeof result.drop_reason?.code === "string" ? result.drop_reason.code : "";
    const detail = typeof result.drop_reason?.message === "string" ? result.drop_reason.message : "";
    throw new MessageDroppedError(describeDrop(code, detail), detail);
  }
  if (typeof result.message_id !== "string" || !result.message_id) {
    throw new TwitchApiError("request-failed", "Twitch sent an answer ShowSteward could not read.", { slot, status: 200 });
  }
  return { messageId: result.message_id };
}
