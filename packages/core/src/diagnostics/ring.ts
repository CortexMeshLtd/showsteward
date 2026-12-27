/** Fixed-size buffer of the most recent items, with listeners for new ones. */
export interface Ring<T> {
  push(item: T): void;
  /** Oldest first; `limit` keeps only the newest `limit` items. */
  items(limit?: number): T[];
  /** Called for every new item. Returns a function that unsubscribes. Listener errors are ignored. */
  subscribe(listener: (item: T) => void): () => void;
}

export function createRing<T>(capacity: number): Ring<T> {
  const size = Math.max(1, Math.floor(capacity));
  const buffer: T[] = [];
  let start = 0; // index of the oldest item once the buffer is full
  const listeners = new Set<(item: T) => void>();

  return {
    push(item) {
      if (buffer.length < size) buffer.push(item);
      else {
        buffer[start] = item;
        start = (start + 1) % size;
      }
      for (const listener of listeners) {
        try {
          listener(item);
        } catch {
          // A broken listener must not break logging.
        }
      }
    },
    items(limit) {
      const ordered = [...buffer.slice(start), ...buffer.slice(0, start)];
      return limit === undefined ? ordered : ordered.slice(Math.max(0, ordered.length - limit));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
