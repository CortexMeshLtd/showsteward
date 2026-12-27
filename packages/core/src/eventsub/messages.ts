/**
 * Twitch EventSub WebSocket messages (https://dev.twitch.tv/docs/eventsub/handling-websocket-events/),
 * read defensively: anything that does not match a documented shape is dropped.
 */

export interface SubscriptionRef {
  id: string;
  type: string;
  version: string;
}

export type EventSubMessage =
  | { kind: "welcome"; id: string; timestamp: number | null; sessionId: string; keepaliveSeconds: number | null }
  | { kind: "keepalive"; id: string; timestamp: number | null }
  | { kind: "reconnect"; id: string; timestamp: number | null; reconnectUrl: string }
  | { kind: "notification"; id: string; timestamp: number | null; subscription: SubscriptionRef; event: Record<string, unknown> }
  | { kind: "revocation"; id: string; timestamp: number | null; subscription: SubscriptionRef & { status: string } };

type Json = Record<string, unknown>;
const obj = (value: unknown): Json | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null);
const str = (value: unknown, max = 500): string | null => (typeof value === "string" && value.length > 0 && value.length <= max ? value : null);

/**
 * RFC 3339 with up to nanoseconds ("2023-07-19T14:56:51.634234626Z"), to milliseconds since the
 * Unix epoch. Extra fraction digits are cut first so every engine reads it the same way.
 */
export function parseTwitchTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value.replace(/(\.\d{3})\d+/, "$1"));
  return Number.isFinite(ms) ? ms : null;
}

function subscriptionRef(value: unknown): (SubscriptionRef & { status: string }) | null {
  const s = obj(value);
  const id = str(s?.id, 200);
  const type = str(s?.type, 100);
  const version = str(s?.version, 16);
  if (!id || !type || !version) return null;
  return { id, type, version, status: typeof s?.status === "string" ? s.status.slice(0, 100) : "" };
}

export function parseMessage(text: string): EventSubMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const metadata = obj(obj(data)?.metadata);
  const payload = obj(obj(data)?.payload);
  const id = str(metadata?.message_id, 200);
  if (!metadata || !payload || !id) return null;
  const timestamp = parseTwitchTime(metadata.message_timestamp);

  switch (metadata.message_type) {
    case "session_welcome": {
      const session = obj(payload.session);
      const sessionId = str(session?.id, 200);
      if (!sessionId) return null;
      const keepalive = session?.keepalive_timeout_seconds;
      return { kind: "welcome", id, timestamp, sessionId, keepaliveSeconds: typeof keepalive === "number" && keepalive > 0 ? keepalive : null };
    }
    case "session_keepalive":
      return { kind: "keepalive", id, timestamp };
    case "session_reconnect": {
      const reconnectUrl = str(obj(payload.session)?.reconnect_url, 2000);
      return reconnectUrl ? { kind: "reconnect", id, timestamp, reconnectUrl } : null;
    }
    case "notification": {
      const subscription = subscriptionRef(payload.subscription);
      const event = obj(payload.event);
      if (!subscription || !event) return null;
      const { status: _status, ...ref } = subscription;
      return { kind: "notification", id, timestamp, subscription: ref, event };
    }
    case "revocation": {
      const subscription = subscriptionRef(payload.subscription);
      return subscription ? { kind: "revocation", id, timestamp, subscription } : null;
    }
    default:
      return null;
  }
}

/**
 * Only follow a reconnect link to Twitch's own event service: wss, a twitch.tv host, no
 * credentials. The URL is otherwise used exactly as sent, as Twitch asks.
 */
export function isTwitchEventSubUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "wss:" && (parsed.hostname === "twitch.tv" || parsed.hostname.endsWith(".twitch.tv")) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Revocation reasons (`subscription.status`) in plain words. */
export function revocationReason(status: string): string {
  switch (status) {
    case "authorization_revoked":
      return "Twitch withdrew ShowSteward's permission for this. Connect Twitch again to restore it.";
    case "user_removed":
      return "Twitch says the account is no longer available, so this stopped.";
    case "version_removed":
      return "Twitch no longer offers this kind of event. A ShowSteward update will bring it back.";
    default:
      return "Twitch stopped sending this kind of event.";
  }
}
