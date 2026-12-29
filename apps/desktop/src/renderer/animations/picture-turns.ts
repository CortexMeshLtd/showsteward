/**
 * The pictures of a folder full of animations (S-O86): each is drawn by the real player once, a few at a time, and kept, so
 * sixty tiles scroll as easily as sixty photos. Which are drawn now, and which are kept. No page in here, so it is tested alone.
 */

/** So many at a time; the others wait, first come first served. */
export interface Turns {
  /** `start` when there is room. What it gives back ends the turn, or the wait for one. */
  ask(start: () => void): () => void;
}
export function createTurns(most: number): Turns {
  const drawing = new Set<object>();
  const waiting = new Map<object, () => void>();
  const next = (): void => {
    for (const [who, start] of waiting) {
      if (drawing.size >= most) return;
      waiting.delete(who);
      drawing.add(who);
      start();
    }
  };
  return {
    ask(start) {
      const who = {};
      waiting.set(who, start);
      next();
      return () => {
        waiting.delete(who);
        if (drawing.delete(who)) next();
      };
    },
  };
}

/** The last ones used. */
export interface Kept<T> {
  get(key: string): T | null;
  put(key: string, value: T): void;
}
export function createKept<T>(most: number): Kept<T> {
  const kept = new Map<string, T>();
  const touch = (key: string, value: T): void => {
    kept.delete(key);
    kept.set(key, value);
  };
  return {
    get(key) {
      const value = kept.get(key);
      if (value === undefined) return null;
      touch(key, value);
      return value;
    },
    put(key, value) {
      touch(key, value);
      for (const oldest of kept.keys()) {
        if (kept.size <= most) return;
        kept.delete(oldest);
      }
    },
  };
}

/** Whether there is anything in a picture: every fourth byte is how solid a pixel is. */
export function hasSomething(pixels: { readonly length: number; readonly [at: number]: number }): boolean {
  for (let i = 3; i < pixels.length; i += 4 * 7) if (pixels[i]! > 8) return true;
  return false;
}
