/**
 * Test support only: Twitch's Send Chat Message endpoint on the fake Twitch, following the
 * reference's answers (user:write:chat, sender must be the token's user, 500 characters, drops
 * as 200 with is_sent false). Not exported from the module.
 */
import type { Clock, HttpResponse } from "../ports/index.js";
import type { FakeTwitch } from "../twitch-fake/index.js";

export interface PostedMessage {
  messageId: string;
  senderId: string;
  broadcasterId: string;
  text: string;
  replyTo: string | null;
  at: number;
}

export interface FakeChatRoom {
  /** Every message Twitch posted, in order. */
  readonly posted: PostedMessage[];
  /** Every attempt, posted or not, by sender. */
  readonly attempts: { senderId: string; text: string }[];
  /** Messages from this user are dropped with this drop code until `allow` is called. */
  drop(userId: string, code: string, message?: string): void;
  /** Messages from this user are refused with this HTTP status. */
  refuse(userId: string, status: number): void;
  allow(userId: string): void;
  /** The ids of what others have said, which can be replied to. */
  readonly said: Set<string>;
  /** Called as a message is posted, before Twitch answers: a chat event can arrive first. */
  onPost: ((message: PostedMessage) => void) | null;
}

const json = (status: number, body: unknown): HttpResponse => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function installFakeChat(twitch: FakeTwitch, clock: Clock): FakeChatRoom {
  const drops = new Map<string, { code: string; message: string }>();
  const refusals = new Map<string, number>();
  let serial = 0;
  const room: FakeChatRoom = {
    posted: [],
    attempts: [],
    drop: (userId, code, message = `Dropped: ${code}`) => void drops.set(userId, { code, message }),
    refuse: (userId, status) => void refusals.set(userId, status),
    allow(userId) {
      drops.delete(userId);
      refusals.delete(userId);
    },
    said: new Set(),
    onPost: null,
  };

  twitch.route("POST /helix/chat/messages", (req, _url, owner) => {
    if (!owner.scopes.includes("user:write:chat")) return json(401, { status: 401, message: "Missing scope: user:write:chat" });
    const body = JSON.parse(req.body ?? "{}") as { broadcaster_id?: string; sender_id?: string; message?: string; reply_parent_message_id?: string };
    if (!body.broadcaster_id || !body.sender_id || typeof body.message !== "string") return json(400, { status: 400, message: "Missing required parameter" });
    if (body.sender_id !== owner.user.id) return json(401, { status: 401, message: "The sender must match the user in the token" });
    if ("for_source_only" in body) return json(400, { status: 400, message: "for_source_only needs an app access token" });
    if (body.message.length > 500) return json(422, { status: 422, message: "The message is too large" });
    room.attempts.push({ senderId: body.sender_id, text: body.message });
    const refusal = refusals.get(body.sender_id);
    if (refusal) return json(refusal, { status: refusal, message: "The sender is not permitted to send chat messages to the broadcaster's chat room." });
    const replyTo = body.reply_parent_message_id ?? null;
    if (replyTo !== null && !room.said.has(replyTo) && !room.posted.some((m) => m.messageId === replyTo) && !replyTo.startsWith("viewer-")) {
      return json(400, { status: 400, message: "The reply_parent_message_id is not valid" });
    }
    const drop = drops.get(body.sender_id);
    if (drop) return json(200, { data: [{ message_id: "", is_sent: false, drop_reason: drop }] });
    const message: PostedMessage = {
      messageId: `msg-${++serial}`,
      senderId: body.sender_id,
      broadcasterId: body.broadcaster_id,
      text: body.message,
      replyTo,
      at: clock.now().getTime(),
    };
    room.posted.push(message);
    room.onPost?.(message);
    return json(200, { data: [{ message_id: message.messageId, is_sent: true, drop_reason: null }] });
  });
  return room;
}
