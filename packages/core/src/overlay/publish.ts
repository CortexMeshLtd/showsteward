/** Sending an event to the overlay's pages, for the actions and handlers that play something on them. */
import type { StreamEvent } from "@showsteward/protocol";
import { WIDGET_EVENT_SOURCE } from "./feed-events.js";

/** Publishes an event to the overlay feed. A returned `{ ok: false, error }` counts as a failure. */
export type PublishEvent = (event: StreamEvent) => unknown;

/** Publishes and throws if the publisher said it failed (so a run records why). Returns the publisher's answer. */
export function publishOrThrow(publish: PublishEvent, event: StreamEvent): unknown {
  const result = publish(event);
  if (typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === false) {
    const error = (result as { error?: unknown }).error;
    throw new Error(`The alert could not be sent to the overlay: ${typeof error === "string" ? error : "unknown reason"}`);
  }
  return result;
}

export function widgetEvent(type: string, payload: unknown, deps: { readonly newId: () => string; readonly now: () => number }): StreamEvent {
  return { id: deps.newId(), type, timestamp: deps.now(), source: WIDGET_EVENT_SOURCE, payload };
}
