/**
 * A list whose rows are put in order: dragged by the grip, with the arrow keys on the grip, and with
 * Alt and an arrow key anywhere in the row. Everything goes by a row's id, as the list can change
 * under it while it is held.
 */
import { useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type RefObject } from "react";
import { afterFor, movedWords } from "./show-things.js";

export interface Rows {
  list: RefObject<HTMLOListElement | null>;
  /** For a polite live region. */
  said: string;
  /** Puts the row at `to`, and says so. */
  moveTo: (id: string, to: number) => void;
  /** Moves focus, once drawn, to what `pick` finds in the row (default: its grip). */
  focusRow: (id: string, pick?: string) => void;
  row: (id: string, at: number) => Record<string, unknown>;
  grip: (id: string, at: number, name: string) => Record<string, unknown>;
}

const GRIP = ".alerts-grip";

export function useRows(ids: readonly string[], move: (id: string, after: string | null) => void): Rows {
  const list = useRef<HTMLOListElement>(null);
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<{ id: string; below: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const [focus, setFocus] = useState<{ id: string; pick: string } | null>(null);
  useLayoutEffect(() => {
    if (focus) list.current?.querySelector<HTMLElement>(`[data-row="${focus.id}"] :is(${focus.pick})`)?.focus();
  }, [focus]);

  const focusRow = (id: string, pick = GRIP): void => setFocus({ id, pick });
  const moveTo = (id: string, to: number): void => {
    if (to < 0 || to >= ids.length || ids[to] === id || !ids.includes(id)) return;
    setSaid(movedWords(to, ids.length));
    move(id, afterFor(ids, id, to));
  };
  const step = (event: KeyboardEvent, id: string, at: number, pick: string): void => {
    event.preventDefault();
    event.stopPropagation();
    moveTo(id, at + (event.key === "ArrowUp" ? -1 : 1));
    focusRow(id, pick);
  };
  const isArrow = (event: KeyboardEvent): boolean => event.key === "ArrowUp" || event.key === "ArrowDown";
  return {
    list,
    said,
    moveTo,
    focusRow,
    row: (id, at) => ({
      "data-row": id,
      "data-over": over?.id === id ? (over.below ? "below" : "above") : undefined,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        // Alt and an arrow key open a list, and a grip inside the row has moved its own step.
        if (!event.altKey || !isArrow(event) || event.isDefaultPrevented()) return;
        if ((event.target as Element).matches("select, input, textarea")) return;
        // Focus stays on what it was on, which names itself for this with data-keep.
        const keep = (event.target as Element).closest("[data-keep]")?.getAttribute("data-keep");
        step(event, id, at, keep ? `[data-keep="${keep}"]` : GRIP);
      },
      onDragOver: (event: DragEvent) => {
        if (dragged.current === null) return;
        event.preventDefault();
        const next = dragged.current === id ? null : { id, below: ids.indexOf(dragged.current) < at };
        if (next?.id !== over?.id || next?.below !== over?.below) setOver(next);
      },
      onDrop: (event: DragEvent) => {
        const from = dragged.current;
        if (from === null) return;
        event.preventDefault();
        setOver(null);
        moveTo(from, at);
      },
    }),
    grip: (id, at, name) => ({
      type: "button",
      // 24 px to hit, 18 drawn (UX-102).
      className: "alerts-grip hit",
      draggable: true,
      "aria-label": `Move ${name}, ${at + 1} of ${ids.length}`,
      title: "Drag to move, or use the up and down arrow keys",
      onKeyDown: (event: KeyboardEvent) => {
        if (isArrow(event)) step(event, id, at, GRIP);
      },
      onDragStart: (event: DragEvent<HTMLElement>) => {
        dragged.current = id;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", name);
        const row = event.currentTarget.closest("li");
        if (row) event.dataTransfer.setDragImage(row, 12, 12);
      },
      onDragEnd: () => {
        dragged.current = null;
        setOver(null);
      },
    }),
  };
}
