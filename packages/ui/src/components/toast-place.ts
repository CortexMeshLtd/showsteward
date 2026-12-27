/**
 * Where the toast stack sits: the window's bottom-right corner, or just above a bar of buttons along
 * the bottom of the page (S-A11's "Save changes" and "Hide it", an editor's Save), so a toast never
 * covers a control while it waits to fade. Pure, so it is tested alone.
 */

/** The part of a rectangle this needs (a DOMRect is one). */
export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The bars toasts sit above: any element marked `data-toasts-above`, the design system's wizard footer, and an open dialog's buttons. */
export const TOASTS_CLEAR_OF = "[data-toasts-above], .wizard-foot, dialog[open] > .row.end, dialog[open] > form > .row.end";

/** The gap between the stack and the window's edge, or the bar under it (--space-4). */
export const TOAST_GAP = 16;

/** Toasts are at most 380 px wide; a stack with nothing in it is treated as one this wide. */
const EMPTY_STACK_WIDTH = 400;
/** A stack with nothing in it yet is treated as one toast high. */
const EMPTY_STACK_HEIGHT = 56;

/**
 * How far above the window's bottom edge the stack's bottom goes: TOAST_GAP, or TOAST_GAP above the
 * highest bar that reaches into the corner the stack takes up. Bars that are scrolled out of view,
 * end left of the stack or stop short of the corner are ignored.
 */
export function toastBottom(bars: readonly Box[], stack: { width: number; height: number }, view: { width: number; height: number }): number {
  const width = stack.width > 0 ? stack.width : EMPTY_STACK_WIDTH;
  const height = stack.height > 0 ? stack.height : EMPTY_STACK_HEIGHT;
  const left = view.width - TOAST_GAP - width;
  const top = view.height - TOAST_GAP - height;
  let bottom = TOAST_GAP;
  for (const bar of bars) {
    if (bar.bottom <= bar.top || bar.right <= bar.left) continue;
    if (bar.top >= view.height || bar.bottom <= top) continue;
    if (bar.right <= left || bar.left >= view.width) continue;
    bottom = Math.max(bottom, view.height - bar.top + TOAST_GAP);
  }
  return Math.round(bottom);
}
