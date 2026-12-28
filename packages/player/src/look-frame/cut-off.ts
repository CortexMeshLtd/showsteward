/**
 * S-O33 "Bigger than its box": how many px of a look are outside the widget's box, which cuts them off on stream. What a
 * part of the look hides itself (a name with an ellipsis, a bar's fill) isn't counted: only what the box takes away.
 *
 * In a chat box the older messages leave at the far end from the newest, which is how it should be: only the newest has to
 * be whole there. `blank`: nothing at all is seen in
 * its box. Whether an alert's words are is another matter (seen.ts).
 */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export interface Leaving {
  /** The end of the box that older items leave by; "both" for credits, which come in at one and leave at the other. */
  readonly by: "top" | "bottom" | "both";
  /** The newest item, which should still be there whole. */
  readonly newest: Element | null;
}
/** Under this is rounding. */
const LEAST_PX = 1;

const within = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

/** Drawn by the browser itself, whatever its style. */
const DRAWN: ReadonlySet<string> = new Set("img svg math hr progress meter input button select textarea".split(" "));
/** Whether it is seen by itself: a plain box round other things isn't. */
export const painted = (element: Element, style: CSSStyleDeclaration): boolean =>
  DRAWN.has(element.localName) ||
  style.backgroundImage !== "none" ||
  !/^(?:transparent|rgba\(.*, 0\))$/.test(style.backgroundColor) ||
  [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].some((w) => parseFloat(w) > 0);

export function cutOff(body: HTMLElement, win: Window, leaving?: Leaving): { readonly px: number; readonly blank: boolean } {
  const width = win.innerWidth;
  const height = win.innerHeight;
  const range = body.ownerDocument.createRange();
  let most = 0;
  let blank = true;
  const look = (seen: Box, by: Leaving["by"] | undefined) => {
    if (seen.right <= seen.left || seen.bottom <= seen.top) return;
    if (seen.right > 0 && seen.bottom > 0 && seen.left < width && seen.top < height) blank = false;
    const [above, below] = [by === "top" || by === "both", by === "bottom" || by === "both"];
    most = Math.max(most, -seen.left, seen.right - width, above ? 0 : -seen.top, below ? 0 : seen.bottom - height);
  };
  const visit = (parent: Element, clip: Box, by: Leaving["by"] | undefined) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === 3) {
        if ((node as Text).data.trim() === "") continue;
        range.selectNode(node);
        look(within(range.getBoundingClientRect(), clip), by);
        continue;
      }
      if (node.nodeType !== 1) continue;
      const element = node as Element;
      const style = win.getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
      const box = element.getBoundingClientRect();
      const leaves = element === leaving?.newest ? undefined : by;
      if (painted(element, style)) look(within(box, clip), leaves);
      // A drawing is one picture, cut off at its own edge.
      if (element.localName === "svg" || element.localName === "math") continue;
      visit(element, style.overflowX !== "visible" || style.overflowY !== "visible" ? within(box, clip) : clip, leaves);
    }
  };
  visit(body, { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }, leaving?.by);
  return { px: most < LEAST_PX ? 0 : Math.round(most), blank };
}
