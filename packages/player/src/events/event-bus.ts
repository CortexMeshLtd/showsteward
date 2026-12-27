/**
 * Feed events for widgets: each `event` message from the overlay server is passed to the widgets
 * listening for its type (or for "*", every type). A handler that throws is dropped and reported.
 */
import type { StreamEvent } from "@showsteward/protocol";

export type EventHandler = (event: StreamEvent) => void;

export interface EventBus {
  /** Listen for one event type such as "twitch.follow", or "*" for all. Returns the unsubscribe function. */
  on(type: string, handler: EventHandler, onError?: (error: unknown) => void): () => void;
  emit(event: StreamEvent): void;
  clear(): void;
}

interface Listener {
  readonly type: string;
  readonly handler: EventHandler;
  readonly onError: ((error: unknown) => void) | undefined;
}

export function createEventBus(): EventBus {
  const listeners = new Set<Listener>();
  return {
    on(type, handler, onError) {
      const listener: Listener = { type, handler, onError };
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit(event) {
      for (const listener of [...listeners]) {
        if (!listeners.has(listener) || (listener.type !== "*" && listener.type !== event.type)) continue;
        try {
          listener.handler(event);
        } catch (error) {
          listeners.delete(listener);
          listener.onError?.(error);
        }
      }
    },
    clear: () => listeners.clear(),
  };
}
