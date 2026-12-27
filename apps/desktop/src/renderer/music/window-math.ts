/**
 * The sums behind a long list or a wall of covers that only draws what is in view (windowed.tsx).
 * Pure, so they are tested alone.
 */

export interface Span {
  /** The first one drawn. */
  from: number;
  /** One past the last. */
  to: number;
}

/**
 * Which of `count` things to draw: those in lines that cross the view, and `spare` lines more each
 * way. `top` is how far the view's top edge is below the list's top (negative: the list starts below it).
 */
export function spanInView(count: number, columns: number, lineHeight: number, top: number, viewHeight: number, spare = 6): Span {
  const lines = Math.ceil(count / columns);
  if (lines === 0 || lineHeight <= 0) return { from: 0, to: 0 };
  const first = Math.min(lines - 1, Math.max(0, Math.floor(top / lineHeight) - spare));
  const last = Math.min(lines - 1, Math.max(0, Math.floor((top + viewHeight) / lineHeight) + spare));
  return { from: first * columns, to: Math.min(count, (last + 1) * columns) };
}

/** Where a key moves from `at` among `count` things in `columns` columns; null for any other key. `page` is the lines in view. */
export function movedBy(key: string, at: number, count: number, columns: number, page: number): number | null {
  const clamp = (n: number): number => Math.min(count - 1, Math.max(0, n));
  switch (key) {
    case "ArrowDown":
      // The last line may be short: down from above its gap goes to its end.
      return Math.floor(at / columns) === Math.floor((count - 1) / columns) ? at : clamp(at + columns);
    case "ArrowUp":
      return at - columns < 0 ? at : at - columns;
    case "ArrowRight":
      return columns > 1 ? clamp(at + 1) : null;
    case "ArrowLeft":
      return columns > 1 ? clamp(at - 1) : null;
    case "PageDown":
      return clamp(at + Math.max(1, page - 1) * columns);
    case "PageUp":
      return clamp(at - Math.max(1, page - 1) * columns);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** The columns a wall of covers has in `width`, and how wide each is (CSS `repeat(auto-fill, minmax(min, 1fr))`). */
export function columnsIn(width: number, min: number, gap: number): { columns: number; cell: number } {
  const columns = Math.max(1, Math.floor((width + gap) / (min + gap)));
  return { columns, cell: (width - gap * (columns - 1)) / columns };
}

/** An item of a list that changes: its key, and where it was last. No key: the place itself. */
export interface Held {
  key: string | null;
  index: number;
}

/** Where a held item is now, the nearest when it is there twice; null when it has gone. */
export function placeOf(held: Held, count: number, itemKey: (index: number) => string | null): number | null {
  const { key, index } = held;
  if (key === null) return index < count ? index : null;
  for (let away = 0; away < Math.max(index + 1, count - index); away++) {
    for (const at of [index + away, index - away]) if (at >= 0 && at < count && itemKey(at) === key) return at;
  }
  return null;
}

/** A name for each row drawn, all different: its item's key, or its place while that is being read. */
export function rowNames(drawn: readonly number[], itemKey: (index: number) => string | null): string[] {
  const used = new Set<string>();
  return drawn.map((index) => {
    let name = itemKey(index) ?? `place ${index}`;
    while (used.has(name)) name += " again";
    used.add(name);
    return name;
  });
}
