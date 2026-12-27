/**
 * Shuffle, and the random port it uses.
 *
 * The algorithm, in plain terms:
 * - **One pass at a time.** A shuffled order is a Fisher-Yates permutation: every order is equally
 *   likely, and every track appears exactly once. A track never plays twice before every other
 *   track has played once (fair).
 * - **Worked out once.** The order is fixed when shuffle is turned on or a new pass begins, and is
 *   what the queue shows. Adding a track does not reshuffle the rest (stable), and turning shuffle
 *   off puts the queue back in the order it was arranged in.
 * - **No repeat across a pass boundary.** When a pass ends and a new one is shuffled, the track
 *   that just played is not allowed to come first (it moves to the end), as in V1.
 */

/** A number from 0 (inclusive) to 1 (exclusive). Math.random in the app; seeded in tests. */
export type Random = () => number;

/** A Fisher-Yates shuffle of a copy of `items`. */
export function shuffled<T>(items: readonly T[], random: Random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** A new shuffled pass that does not start with `last` (when there is any choice). */
export function nextPass<T>(items: readonly T[], random: Random, isLast: (item: T) => boolean): T[] {
  const order = shuffled(items, random);
  if (order.length > 1 && isLast(order[0] as T)) order.push(order.shift() as T);
  return order;
}

/** Moves one item of a list from index `from` to index `to`. Out-of-range indexes change nothing (as V1). */
export function moveItem<T>(items: T[], from: number, to: number): boolean {
  const len = items.length;
  if (![from, to].every((n) => Number.isInteger(n) && n >= 0 && n < len)) return false;
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item as T);
  return true;
}

/** A small seedable generator (mulberry32) for tests and reproducible checks. */
export function seededRandom(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
