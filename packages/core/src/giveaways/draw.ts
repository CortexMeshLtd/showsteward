/**
 * The fair draw (decision 68): every pick a giveaway or a Coins raffle makes comes from `node:crypto`'s `randomInt`, in
 * the Core, never in the overlay page or a window. Tests pass their own `FairDraw` to choose the outcome.
 *
 * One entry each, the same chance each: a pick is a whole number from 0 up to (not including) the number in the draw.
 */
import { randomInt } from "node:crypto";

export interface FairDraw {
  /** A whole number from 0 up to, not including, `count` (at least 1). */
  index(count: number): number;
}

/** The real draw: `node:crypto`'s `randomInt`, which has no bias for any count. */
export const CRYPTO_DRAW: FairDraw = {
  index(count) {
    if (!Number.isSafeInteger(count) || count < 1) throw new Error("There is nobody to draw from.");
    return randomInt(0, count);
  },
};

/** `count` different places from `size`, each from the fair draw, in the order drawn. */
export function drawPlaces(draw: FairDraw, size: number, count: number): number[] {
  const left = Array.from({ length: size }, (_, i) => i);
  const out: number[] = [];
  for (let n = 0; n < Math.min(count, size); n++) {
    const at = draw.index(left.length);
    out.push(left[at]!);
    left[at] = left[left.length - 1]!;
    left.pop();
  }
  return out;
}

/** A copy of `items` in an order from the fair draw (Fisher-Yates), so where somebody sits tells nothing. */
export function shuffled<T>(draw: FairDraw, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = draw.index(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
