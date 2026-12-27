/**
 * Where focus goes when a menu or pop-over closes, the same for every one of them (lesson 33):
 * Escape or a finished action gives it back to what opened it; a click elsewhere never does, so what
 * is typed next goes where the person clicked. Nor does an answer that comes after they have gone to
 * another box. Any pop-over can use it, whatever it looks like:
 *
 *   const close = usePopoverClose({ open, inside: wrap, opener: () => button.current, onClose: () => setOpen(false) });
 *   close("escape") on Esc, close("done") once something in it was chosen, close("away") on Tab.
 *
 * The click elsewhere is watched for here. (Moved from the desktop app's shell/popover-focus.ts,
 * which re-exports it.)
 */
import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * Why a pop-over closes:
 *   escape  Esc, or its own button pressed again
 *   done    something in it was chosen
 *   moved   something in it was chosen that takes focus itself (it opens a drawer or goes to a box)
 *   away    a click, or Tab, somewhere else
 */
export type PopoverClose = "escape" | "done" | "moved" | "away";

export const givesFocusBack = (why: PopoverClose): boolean => why === "escape" || why === "done";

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
      if (!latest.current.inside.current?.contains(to) && !latest.current.opener()?.contains(to)) close("away");
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [popover.open, close]);
  return close;
}
