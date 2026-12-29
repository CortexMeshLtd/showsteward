/**
 * Whether somebody is part way through typing in `root`: the keyboard is in one of its text boxes. An editor that saves
 * as it goes waits until the box is left, so nothing half-typed is on stream (decision 94).
 */
import { useEffect, type RefObject } from "react";

const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

export const isTextBox = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TYPED.has(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

export const typingIn = (root: HTMLElement | null): boolean => root !== null && isTextBox(document.activeElement) && root.contains(document.activeElement);

/** Tells each keeper when a text box is left, whichever one it was. */
export function useKeepersLeft(keepers: RefObject<ReadonlyMap<string, { left(): void }>>): void {
  useEffect(() => {
    const left = (): void => keepers.current.forEach((keeper) => keeper.left());
    window.addEventListener("focusout", left);
    return () => window.removeEventListener("focusout", left);
  }, [keepers]);
}
