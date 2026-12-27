/**
 * EventSub WebSocket client (task 2.2): one connection for the streamer's channel, with Twitch's
 * welcome, keepalive and reconnect handling, backoff after a drop, de-duplication, revocations,
 * and a registry of subscriptions that other modules declare. Notifications come out raw;
 * normalising them into engine events is task 2.3.
 */
export {
  createEventSub,
  EVENTSUB_URL,
  FAILED_AFTER,
  KEEPALIVE_GRACE_MS,
  KEEPALIVE_SECONDS,
  MAX_MESSAGE_AGE_MS,
  RECONNECT_DELAYS_MS,
  WELCOME_TIMEOUT_MS,
  type EventSub,
  type EventSubAuth,
  type EventSubDeps,
  type TwitchNotification,
} from "./client.js";
export { onListening } from "./follow.js";
export { ALERT_SUBSCRIPTIONS, CHARITY_SUBSCRIPTIONS, CHAT_READ_SUBSCRIPTIONS, DEFAULT_SUBSCRIPTIONS, type SubscriptionDeclaration } from "./subscriptions.js";
export { createNodeWebSocketConnect } from "./socket.js";
