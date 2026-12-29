/**
 * Where focus goes when a menu or pop-over closes, the same for every one of them (lesson 33):
 * Escape or a finished action gives it back to what opened it; a click elsewhere never does, so what
 * is typed next goes where the person clicked. Nor does an answer that comes after they have gone to
 * another box. Any pop-over can use it, whatever it looks like:
 *
 *   const close = usePopoverClose({ open, inside: wrap, opener: () => button.current, onClose: () => setOpen(false) });
 *   close("escape") on Esc, close("done") once something in it was chosen, close("away") on Tab.
 *
 * The click elsewhere is watched for here. A dialog opened from the pop-over, and the toasts, lie over it: a press in
 * one is not a click elsewhere (isOver). (Moved from the desktop app's shell/popover-focus.ts, which re-exports it.)
 */
import { useCallback, useEffect, useRef, type FocusEvent, type RefObject } from "react";

/**
 * Why a pop-over closes:
 *   escape  Esc, or its own button pressed again
 *   done    something in it was chosen
 *   moved   something in it was chosen that takes focus itself (it opens a drawer or goes to a box)
 *   away    a click, or Tab, somewhere else
 */
export type PopoverClose = "escape" | "done" | "moved" | "away";

export const givesFocusBack = (why: PopoverClose): boolean => why === "escape" || why === "done";

/** Whether something on the page lies over `popover` rather than beside it: in a dialog that doesn't hold it, or a toast. */
export function isOver(to: Node | null, popover: Element | null): boolean {
  const layer = to instanceof Element ? to.closest("dialog, .toasts") : null;
  return layer !== null && !layer.contains(popover);
}

/**
 * When the control that has the focus goes away (a Fix that worked), the pop-over takes the focus, or the page would
 * have it and Escape would reach nothing (lesson 168). Gives back what goes on the pop-over's onFocus.
 */
export function useKeepsFocus(open: boolean, panel: RefObject<HTMLElement | null>): (event: FocusEvent<HTMLElement>) => void {
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const keep = new MutationObserver(() => {
      const at = document.activeElement;
      if ((at === null || at === document.body) && focused.current && !focused.current.isConnected) el.focus({ preventScroll: true });
    });
    keep.observe(el, { childList: true, subtree: true });
    return () => {
      keep.disconnect();
      focused.current = null;
    };
  }, [open, panel]);
  return useCallback((event) => {
    // Not a dialog's own controls, which React sends here too.
    if (event.currentTarget.contains(event.target)) focused.current = event.target;
  }, []);
}

export interface PopoverFocus {
  open: boolean;
  /** The pop-over, or the wrapper that holds it and its button. */
  inside: RefObject<HTMLElement | null>;
  /** What opened it: a press on it is not a click elsewhere, and focus goes back to it. */
  opener: () => HTMLElement | null | undefined;
  onClose: () => void;
}

export function usePopoverClose(popover: PopoverFocus): (why: PopoverClose) => void {
  const latest = useRef(popover);
  latest.current = popover;
  const close = useCallback((why: PopoverClose): void => {
    const { inside, opener, onClose } = latest.current;
    const at = document.activeElement;
    const gone = at !== null && at !== document.body && !inside.current?.contains(at);
    onClose();
    // Nothing scrolls: a list that has moved on (chat) stays where it is.
    if (givesFocusBack(why) && !gone) opener()?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!popover.open) return;
    const outside = (event: Event): void => {
      const to = event.target as Node;
      const { inside, opener } = latest.current;
      if (!inside.current?.contains(to) && !opener()?.contains(to) && !isOver(to, inside.current)) close("away");
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [popover.open, close]);
  return close;
}
