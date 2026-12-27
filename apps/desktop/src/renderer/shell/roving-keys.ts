/**
 * Arrow keys for a row of buttons that is one choice (role="radiogroup") or a set of tabs
 * (role="tablist") but is drawn by its screen rather than by the ui package's Segmented or Tabs:
 * the arrows, Home and End move to another one and choose it. Give the chosen one tabIndex 0 and the
 * others -1 (`rovingTab`), so the group is one stop for Tab.
 */
import type { KeyboardEvent } from "react";
import { nextIndex } from "@showsteward/ui";

export function rovingKeys(event: KeyboardEvent<HTMLElement>): void {
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(":scope > [role=radio], :scope > [role=tab]")];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  // A row that wraps onto more lines also moves with Up and Down, one at a time.
  const key = event.key === "ArrowDown" ? "ArrowRight" : event.key === "ArrowUp" ? "ArrowLeft" : event.key;
  const to = nextIndex(
    at,
    key,
    items.map((el) => !el.disabled),
  );
  if (to === null) return;
  event.preventDefault();
  items[to]!.focus();
  items[to]!.click();
}

/** The Tab stop: the chosen one, or the first while none is. */
export const rovingTab = (index: number, chosen: number): 0 | -1 => (index === Math.max(0, chosen) ? 0 : -1);
