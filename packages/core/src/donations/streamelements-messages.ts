/**
 * StreamElements' websocket gateway, Astro (decision 65), as its documents give it, checked 2026-12-22:
 * docs.streamelements.com/websockets, its topics page, channel-tips and channel-tips-moderation.
 *
 * - Every message from the gateway is JSON text with `type`: "welcome" (`data.client_id`), "response"
 *   (to a subscribe: `nonce`, and `error` when it failed, with `data.message`; a successful one has
 *   `data.room`, the channel's id), "message" (`topic`, `room`, `data`) or "reconnect"
 *   (`data.reconnect_token`).
 * - A subscribe is `{ type: "subscribe", nonce, data: { topic, token, token_type: "jwt" } }`. Without a
 *   room the gateway finds the channel from the token.
 * - A tip (`channel.tips`, and `channel.tips.moderation` when its state changes): `data._id`,
 *   `data.status` (the payment), `data.approved` ("pending", "allowed" or "rejected"), and
 *   `data.donation` with `user.username`, `amount`, `currency` and `message`. The donor's email and
 *   country (`user.email`, `user.geo`) are in it too: nothing here reads them, so they are never kept
 *   or logged (the relay drops Ko-fi's the same way).
 *
 * Only tips: StreamElements forwards Twitch's follows, subscriptions and the rest on other topics,
 * which ShowSteward hears from Twitch itself, so taking them would play everything twice.
 */
import { donorNameOf, textOf } from "./service-http.js";
import type { IncomingDonation } from "./types.js";

export const STREAMELEMENTS_GATEWAY = "wss://astro.streamelements.com";
export const TIPS_TOPIC = "channel.tips";
export const MODERATION_TOPIC = "channel.tips.moderation";
export const TIP_TOPICS: readonly string[] = [TIPS_TOPIC, MODERATION_TOPIC];

/** The gateway's error codes (its "Error codes" table). */
export type GatewayError =
  "err_internal_error" | "err_bad_request" | "err_unauthorized" | "err_deadline_exceeded" | "rate_limit_exceeded" | "invalid_message_type" | "other";

const ERRORS: readonly GatewayError[] = [
  "err_internal_error",
  "err_bad_request",
  "err_unauthorized",
  "err_deadline_exceeded",
  "rate_limit_exceeded",
  "invalid_message_type",
];

export type GatewayMessage =
  | { type: "welcome" }
  | { type: "response"; nonce: string | null; error: GatewayError | null; room: string }
  | { type: "message"; topic: string; data: unknown }
  | { type: "reconnect"; token: string }
  | { type: "unknown" };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string => (typeof v === "string" && v.length <= max ? v : "");

/** One message from the gateway; "unknown" for anything that does not have one of the documented shapes. */
export function readGatewayMessage(text: string): GatewayMessage {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { type: "unknown" };
  }
  if (!isObj(body)) return { type: "unknown" };
  const data = isObj(body.data) ? body.data : {};
  switch (body.type) {
    case "welcome":
      return { type: "welcome" };
    case "response": {
      const error = body.error === undefined || body.error === null || body.error === "" ? null : (ERRORS.find((e) => e === body.error) ?? "other");
      return { type: "response", nonce: str(body.nonce, 200) || null, error, room: str(data.room, 200) };
    }
    case "message":
      return typeof body.topic === "string" ? { type: "message", topic: body.topic, data: body.data } : { type: "unknown" };
    case "reconnect": {
      const token = str(data.reconnect_token, 4000);
      return token ? { type: "reconnect", token } : { type: "unknown" };
    }
    default:
      return { type: "unknown" };
  }
}

/** What to send to subscribe to one topic with the streamer's JWT. */
export const subscribeMessage = (topic: string, nonce: string, jwt: string): string =>
  JSON.stringify({ type: "subscribe", nonce, data: { topic, token: jwt, token_type: "jwt" } });

/**
 * What a tip message means for ShowSteward:
 * - "tip": paid and allowed, so it plays (handed over as a donation).
 * - "held": paid, and waiting for the streamer to approve it on StreamElements. Its moderation
 *   message says "allowed" when they do.
 * - "rejected": the streamer turned it down there. It never plays.
 * - "skip": not a payment that went through (`status` other than "success"), or a moderation state
 *   the documents do not name. Nothing is done with it.
 * - null: it can't be read.
 */
export type TipRead =
  | { kind: "tip"; id: string; donation: IncomingDonation }
  | { kind: "held"; id: string }
  | { kind: "rejected"; id: string }
  | { kind: "skip"; id: string; why: "not-paid" | "unknown-state" }
  | null;

const money = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null);

/**
 * Reads a `channel.tips` or `channel.tips.moderation` message's `data`. `at` is when it arrived, by this
 * PC's clock: a tip is heard of as it is made, or as it is approved, and either way it plays now.
 */
export function readTip(data: unknown, at: number): TipRead {
  if (!isObj(data)) return null;
  const id = str(data._id, 64).trim();
  if (!id) return null;
  if (data.status !== "success") return { kind: "skip", id, why: "not-paid" };
  if (data.approved === "pending") return { kind: "held", id };
  if (data.approved === "rejected") return { kind: "rejected", id };
  if (data.approved !== "allowed") return { kind: "skip", id, why: "unknown-state" };
  const donation = isObj(data.donation) ? data.donation : null;
  const amount = money(donation?.amount);
  if (!donation || amount === null) return null;
  const user = isObj(donation.user) ? donation.user : {};
  const currency =
    typeof donation.currency === "string" && /^[A-Z]{3}$/.test(donation.currency.trim().toUpperCase()) ? donation.currency.trim().toUpperCase() : null;
  // Only these: the donor's email and country stay behind in the message, which is dropped.
  return {
    kind: "tip",
    id,
    donation: {
      key: `tip:${id}`,
      kind: "donation",
      at,
      donorName: donorNameOf(user.username),
      amount,
      currency,
      message: textOf(donation.message, 1000),
      test: false,
    },
  };
}

/**
 * Whether what was pasted has the shape of a JWT: three parts of letters, digits, "-" and "_", split by
 * dots, the first of them a JSON header. StreamElements' Overlay Token does not, so pasting that one is
 * caught before anything is sent.
 */
export function looksLikeJwt(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return false;
  try {
    const header = JSON.parse(Buffer.from(parts[0]!, "base64url").toString("utf8")) as unknown;
    return isObj(header) && typeof header.alg === "string";
  } catch {
    return false;
  }
}
