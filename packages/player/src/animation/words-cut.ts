/**
 * Whether anything round an animation's words cuts some of them off as they stand (S-O88 "Words always fit"). It measures every
 * value, so HTML that never asked for its words to be fitted is seen to cut them too.
 */
import type { Word } from "../look-frame/seen.js";

/** Of a line's height. The letters' own box is taller than what is drawn, and spaced letters end in a space. */
const SPARE = { across: 0.15, down: 0.3 } as const;

type Rect = Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width" | "height">;
export interface WordsPage {
  styleOf(element: Element): Pick<CSSStyleDeclaration, "display" | "visibility" | "opacity" | "position" | "overflowX" | "overflowY">;
  /** The lines its words are on. */
  linesOf(node: Text): readonly Rect[];
}

const browser: WordsPage = {
  styleOf: (element) => element.ownerDocument.defaultView!.getComputedStyle(element),
  linesOf(node) {
    const range = node.ownerDocument.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()];
  },
};

function cut(node: Text, page: WordsPage): boolean {
  const lines = page.linesOf(node).filter((line) => line.width >= 1 && line.height >= 1);
  const boxes: { readonly box: Rect; readonly x: boolean; readonly y: boolean }[] = [];
  let placed = "static";
  for (let at = node.parentElement; at; at = at.parentElement) {
    // These are read as they go by, however long they are (scroll-once.ts).
    if (at.classList.contains("ss-scrolls")) return false;
    const style = page.styleOf(at);
    if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0) return false;
    // One that is placed by an element further out isn't cut by those between.
    const cuts = at === node.parentElement || placed !== "absolute" || style.position !== "static";
    if (!cuts) continue;
    const [x, y] = [style.overflowX !== "visible", style.overflowY !== "visible"];
    if (style.display !== "inline" && (x || y)) boxes.push({ box: at.getBoundingClientRect(), x, y });
    placed = style.position;
  }
  return lines.some((line) =>
    boxes.some(
      ({ box, x, y }) =>
        (x && Math.max(box.left - line.left, line.right - box.right) > line.height * SPARE.across) ||
        (y && Math.max(box.top - line.top, line.bottom - box.bottom) > line.height * SPARE.down),
    ),
  );
}

/** What is said in full somewhere else isn't lost: some cards have a shorter place for the same words. */
export function wordsCut(words: readonly Word[], page = browser): boolean {
  const said = words.filter(({ node }) => node.data.trim() !== "");
  const whole = new Set<string>();
  const lost = said.filter(({ node }) => cut(node, page) || (whole.add(node.data), false));
  return lost.some(({ node }) => !whole.has(node.data));
}
