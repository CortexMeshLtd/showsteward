/**
 * A change that is saved a moment after the last one (a slider, a box being typed in). One waiting
 * value for each thing saved, sent at once when the screen goes, never dropped.
 */
import { useEffect, useRef } from "react";

export interface DelayedSave<K, V> {
  /** Saves `value` for `key` after the delay, in place of the one waiting for that key. */
  later(key: K, value: V): void;
  /** Sends what waits for `key` now (for everything, without one). */
  flush(key?: K): void;
  /** Forgets what waits for `key`: something newer took its place. */
  drop(key: K): void;
  /** Whether anything waits (for `key`, when given). */
  waiting(key?: K): boolean;
}

export function createDelayedSave<K, V>(delayMs: number, send: (key: K, value: V) => void): DelayedSave<K, V> {
  const pending = new Map<K, { value: V; timer: ReturnType<typeof setTimeout> }>();
  const sendNow = (key: K): void => {
    const p = pending.get(key);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(key);
    send(key, p.value);
  };
  return {
    later(key, value) {
      clearTimeout(pending.get(key)?.timer);
      pending.set(key, { value, timer: setTimeout(() => sendNow(key), delayMs) });
    },
    flush(...only) {
      for (const key of only.length > 0 ? [only[0] as K] : [...pending.keys()]) sendNow(key);
    },
    drop(key) {
      clearTimeout(pending.get(key)?.timer);
      pending.delete(key);
    },
    waiting: (...only) => (only.length > 0 ? pending.has(only[0] as K) : pending.size > 0),
  };
}

/** `createDelayedSave` for a component: what waits is sent when it goes. `send` may change between renders. */
export function useDelayedSave<K, V>(delayMs: number, send: (key: K, value: V) => void): DelayedSave<K, V> {
  const latest = useRef(send);
  latest.current = send;
  const saver = useRef<DelayedSave<K, V> | null>(null);
  saver.current ??= createDelayedSave(delayMs, (key, value) => latest.current(key, value));
  useEffect(() => {
    const s = saver.current!;
    return () => s.flush();
  }, []);
  return saver.current;
}
