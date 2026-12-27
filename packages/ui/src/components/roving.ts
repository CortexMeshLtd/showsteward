/**
 * Arrow-key movement inside a composite widget (tabs, segmented control, rail): one stop in
 * the Tab order, arrows move between items, Home and End jump to the ends, disabled items are
 * skipped, and movement wraps. Pure, so it is tested without a DOM.
 */

export type Orientation = "horizontal" | "vertical";

/**
 * The index focus moves to for `key`, or null when the key is not a movement key for this
 * orientation (let it through) or nothing is enabled.
 */
export function nextIndex(current: number, key: string, enabled: readonly boolean[], orientation: Orientation = "horizontal"): number | null {
  const count = enabled.length;
  if (!enabled.some(Boolean)) return null;
  const forward = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
  const back = orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
  const scan = (from: number, step: 1 | -1): number => {
    let i = from;
    for (let n = 0; n < count; n++) {
      i = (i + step + count) % count;
      if (enabled[i]) return i;
    }
    return current;
  };
  switch (key) {
    case forward:
      return scan(current, 1);
    case back:
      return scan(current, -1);
    case "Home":
      return scan(-1, 1);
    case "End":
      return scan(count, -1);
    default:
      return null;
  }
}
