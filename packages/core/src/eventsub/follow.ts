/**
 * For a module that keeps state from Twitch's events. Twitch does not send again what happened while
 * nothing was listening, so the state is read from Twitch each time listening starts: after every
 * reconnect, and when one of the module's kinds is received again.
 */
import type { EventSub } from "./client.js";

/** Calls `listener` each time one of these kinds starts being received. Returns a function that stops. */
export function onListening(eventSub: Pick<EventSub, "state" | "subscribe">, types: readonly string[], listener: () => void): () => void {
  const received = (state: ReturnType<EventSub["state"]>): Set<string> =>
    new Set(state.state === "connected" ? state.active.map((k) => k.type).filter((type) => types.includes(type)) : []);
  let before = received(eventSub.state());
  return eventSub.subscribe((state) => {
    const now = received(state);
    const started = [...now].some((type) => !before.has(type));
    before = now;
    if (started) listener();
  });
}
