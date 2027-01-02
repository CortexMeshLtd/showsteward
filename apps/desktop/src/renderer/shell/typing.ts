/**
 * Whether somebody is part way through typing in `root`: the keyboard is in one of its text boxes. An editor that saves
 * as it goes waits until the box is left, so nothing half-typed is on stream (decision 94).
 */
import { useEffect, useRef, type RefObject } from "react";

const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

export const isTextBox = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TYPED.has(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

export const typingIn = (root: HTMLElement | null): boolean => root !== null && isTextBox(document.activeElement) && root.contains(document.activeElement);

/**
 * For a box that saves as it goes. Once what stands in it can't be used, the half of it that could goes back too: the 2
 * of "21" where 20 is the most, or the last letter of a name being taken away.
 */
export function useHalfTyped<T>(value: T, onValue: (value: T) => void): { usable: (next: T) => void; unusable: () => void; left: () => void } {
  const before = useRef<{ value: T } | null>(null);
  return {
    usable(next) {
      if (next === value) return;
      before.current ??= { value };
      onValue(next);
    },
    unusable() {
      const was = before.current;
      before.current = null;
      if (was) onValue(was.value);
    },
    left() {
      before.current = null;
    },
  };
}

/** Tells each keeper when a text box is left, whichever one it was. */
export function useKeepersLeft(keepers: RefObject<ReadonlyMap<string, { left(): void }>>): void {
  useEffect(() => {
    const left = (): void => keepers.current.forEach((keeper) => keeper.left());
    window.addEventListener("focusout", left);
    return () => window.removeEventListener("focusout", left);
  }, [keepers]);
}
