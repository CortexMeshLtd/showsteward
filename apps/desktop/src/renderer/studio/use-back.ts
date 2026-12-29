/**
 * The ways back in the Studio's window (decision 94): the Back bar's button, Escape, Alt+Left and the mouse's back button,
 * which all do the same. Where they go is back.ts. Leaving goes through the address, so the leave guard asks about
 * anything not saved, as for every other way out.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefCallback } from "react";
import type { Crumb, PageFrame } from "@showsteward/ui";
import { isTextBox } from "../shell/typing.js";
import { pastAfter, wayBack, type Move, type Place } from "./back.js";

export interface WayBack {
  /** For the pages: where their Back bar goes. */
  frame: PageFrame;
  /** The place above the page that the bar is drawn in. */
  slot: RefCallback<HTMLElement>;
  /** Said just before the address changes, when it isn't a link or a button on the page. */
  going: (move: Move, to: string) => void;
}

/** What Escape closes before it is Back: a dialog, a menu or a pop-over (a tooltip looks after itself). */
const SMALLER = 'dialog[open], :popover-open:not([role="tooltip"]), select:open';

/** `nameOf`: the menu's name for a page with no path of its own. */
export function useBack(nameOf: (hash: string) => string): WayBack {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const past = useRef<readonly Place[]>([]);
  const said = useRef<{ move: Move; to: string } | null>(null);
  /** The page on show, by the last part of its path; null on one the menu opens itself. */
  const shown = useRef<string | null>(null);
  const names = useRef(nameOf);
  names.current = nameOf;

  const going = useCallback((move: Move, to: string): void => void (said.current = { move, to }), []);
  const frame = useMemo<PageFrame>(
    () => ({
      slot,
      back: (trail: readonly Crumb[]) => {
        shown.current = trail.at(-1)?.label ?? null;
        const { hash, label } = wayBack(past.current, trail);
        return {
          label,
          go: () => {
            going("back", hash);
            location.hash = hash;
          },
        };
      },
    }),
    [slot, going],
  );

  // Before the page is drawn again with the new address, so its bar already knows.
  useLayoutEffect(() => {
    let kind: NavigationType | null = null;
    const navigating = (event: NavigateEvent): void => void (kind = event.navigationType);
    const changed = (event: HashChangeEvent): void => {
      const from = new URL(event.oldURL).hash;
      const to = new URL(event.newURL).hash;
      const how = said.current;
      said.current = null;
      const move: Move = how?.to === to ? how.move : kind === "replace" ? "replace" : kind === "traverse" && past.current.at(-1)?.hash === to ? "back" : "link";
      past.current = pastAfter(past.current, { hash: from, name: shown.current ?? names.current(from) }, to, move);
      shown.current = null;
    };
    navigation.addEventListener("navigate", navigating);
    window.addEventListener("hashchange", changed, true);
    return () => {
      navigation.removeEventListener("navigate", navigating);
      window.removeEventListener("hashchange", changed, true);
    };
  }, []);

  // A part of the path pressed goes up it.
  useEffect(() => {
    if (!slot) return;
    const pressed = (event: MouseEvent): void => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (link) going("up", link.getAttribute("href") ?? "");
    };
    slot.addEventListener("click", pressed);
    return () => slot.removeEventListener("click", pressed);
  }, [slot, going]);

  useEffect(() => {
    if (!slot) return;
    const back = (): void => slot.querySelector<HTMLButtonElement>(".back")?.click();
    let open = false;
    let held = false;
    let reached: KeyboardEvent | null = null;
    // Looked at before anything has closed itself.
    const before = (event: KeyboardEvent): void => {
      if (event.key === "Escape") open = document.querySelector(SMALLER) !== null || held;
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key === "ArrowLeft" && event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
        // On a Mac it moves by a word in a text box.
        if (document.documentElement.dataset.platform === "mac" && isTextBox(event.target)) return;
        event.preventDefault();
        if (!event.repeat && document.querySelector("dialog[open]") === null) back();
        return;
      }
      if (event.key !== "Escape" || event.repeat || event.isComposing || open) return;
      reached = event;
      // Once everything else that listens for Escape has had it.
      setTimeout(() => {
        if (reached !== event) return;
        reached = null;
        if (event.defaultPrevented) return;
        // A text box being typed in is left first, which also keeps what was typed in it.
        if (isTextBox(event.target) && document.activeElement === event.target) event.target.blur();
        else back();
      });
    };
    const pressed = (event: PointerEvent): void => void (held = event.type === "pointerdown");
    const mouse = (event: MouseEvent): void => {
      if (event.button !== 3) return;
      event.preventDefault();
      if (document.querySelector("dialog[open]") === null) back();
    };
    window.addEventListener("keydown", before, true);
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", pressed, true);
    window.addEventListener("pointerup", pressed, true);
    window.addEventListener("pointercancel", pressed, true);
    window.addEventListener("mouseup", mouse);
    return () => {
      window.removeEventListener("keydown", before, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("pointerup", pressed, true);
      window.removeEventListener("pointercancel", pressed, true);
      window.removeEventListener("mouseup", mouse);
    };
  }, [slot]);

  return { frame, slot: setSlot, going };
}
