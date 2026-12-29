/**
 * How an animation's lines fit, once they are laid out (S-10's fit guide, S-A12's checks "The name fits its box" and
 * "Everything stays inside the vertical safe area"). The page measures them (html-page.ts); this says what it means.
 */
import type { TagBox } from "@showsteward/protocol";
import type { LineFit } from "./html-page.js";
import { shownText } from "./shown-text.js";

export interface LineReport extends Omit<LineFit, "element" | "node"> {
  /** Its words, and as many of them as can be seen; null when that can't be told. */
  readonly text: string;
  readonly shown: string | null;
  /** Part of it is outside the safe area; null when there is none to check. */
  readonly outsideSafeArea: boolean | null;
}
export interface LayoutReport {
  readonly lines: readonly LineReport[];
  /** The area checked, stage px, or null. */
  readonly safeArea: TagBox | null;
}

/**
 * S-A12's "Vertical safe area (9:16)" on a landscape stage: the middle column a phone crop keeps,
 * full width of a 9:16 frame as tall as the stage, inset 2% top and bottom as the mock-up draws
 * it. Null on a stage that is not wider than 9:16.
 */
export function verticalSafeArea(stage: { width: number; height: number }): TagBox | null {
  const width = (stage.height * 9) / 16;
  if (width >= stage.width) return null;
  return { x: (stage.width - width) / 2, y: stage.height * 0.02, width, height: stage.height * 0.96 };
}

const inside = (a: TagBox, b: TagBox): boolean =>
  a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;

/** `safeArea` null: no safe-area check. */
export const layoutReport = (lines: readonly LineFit[], safeArea: TagBox | null): LayoutReport => ({
  lines: lines.map(({ element, node, ...fit }) => ({
    ...fit,
    text: node.data,
    shown: shownText(element, node),
    outsideSafeArea: safeArea ? !inside(fit.box, safeArea) : null,
  })),
  safeArea,
});
