/**
 * The overlay feed events this module publishes for the chat widget. The schemas are
 * protocol's (packages/protocol/src/overlay-widgets.ts); these are the names the overlay module
 * uses for them.
 *
 * Decision record 24: the feed has no key, so only on-stream content goes in these payloads.
 */
import type { CHAT_BADGES } from "@showsteward/protocol";
import { OVERLAY_WIDGET_EVENTS, OVERLAY_WIDGET_SOURCE, type ChatLinePayload } from "@showsteward/protocol";

export { CHAT_BADGES, CHAT_LIMITS, type ChatLinePayload } from "@showsteward/protocol";

export const WIDGET_EVENTS = OVERLAY_WIDGET_EVENTS;

/** The `source` of every event this module publishes. */
export const WIDGET_EVENT_SOURCE = OVERLAY_WIDGET_SOURCE;

export type ChatBadge = (typeof CHAT_BADGES)[number];

export type ChatFragment = ChatLinePayload["fragments"][number];

/** Twitch emote ids (protocol's emoteIdSchema). */
export const EMOTE_ID = /^[A-Za-z0-9_]{1,64}$/;
