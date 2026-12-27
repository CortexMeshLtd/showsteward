/**
 * A long list, or a wall of covers, that draws only what is in view, so 10,000 tracks scroll as
 * quickly as ten (window-math.ts has the sums). The whole list is one stop for Tab: the arrows, Page
 * Up and Down, Home and End go from row to row and keep to the same button, and Tab goes along the
 * row. The row with the focus, and one being dragged, stay drawn wherever the list is scrolled to.
 *
 * A row is known by its item's key, not its number: when the list changes, a drag, an open menu and the
 * focus stay with the item they began on. When that item goes, so do they, and the focus falls on the
 * row now in its place, never on that row's buttons.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { Icon } from "@showsteward/ui";
import { columnsIn, movedBy, placeOf, rowNames, spanInView, type Held, type Span } from "./window-math.js";

export interface WindowedProps {
  count: number;
  /** The list's spoken name. */
  label: string;
  /** What is at a place, the same wherever it moves to; null while it is being read. */
  itemKey: (index: number) => string | null;
  /** One row or cover. `tab` goes on its buttons: 0 on the current one, -1 on the rest. */
  children: (index: number, tab: 0 | -1) => ReactNode;
  /**
   * A row's height in px (every row's); "track" for a track row, whose height is the CSS's `--mus-row`
   * (28 px in compact density, 36 px in comfortable, taller when a narrow list puts the artist under the
   * title: UX-087), read from the page as it is drawn; or the covers' smallest width and the height of
   * the words under each.
   */
  row: number | "track" | { cover: number; words: number };
  /** What is in view, to read it. */
  onSpan?: (from: number, to: number) => void;
  /** A row was moved, by dragging its grip or with Alt+Up and Alt+Down. */
  onMove?: (from: number, to: number) => void;
  /** Lines drawn beyond those in view, each way; a short list (search's 200 at most) can draw them all. */
  spare?: number;
  className?: string;
  id?: string;
}

const COVER_GAP = 16;
/** The dashboard's queue row's height, with its line below (two lines of words). The library's lists use `row="track"`. */
export const TRACK_ROW = 55;
/** A track row's height before the page has been measured: comfortable density's. */
const TRACK_ROW_FIRST = 36;

/** The element that scrolls `el`. */
function scrollerOf(el: HTMLElement): HTMLElement {
  for (let up = el.parentElement; up; up = up.parentElement) {
    const { overflowY } = getComputedStyle(up);
    if (overflowY === "auto" || overflowY === "scroll") return up;
  }
  return document.documentElement;
}

export function Windowed({ count, label, itemKey, children, row, onSpan, onMove, spare, className, id }: WindowedProps): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // A track row is as tall as the CSS says (`--mus-row`): a hidden box of that height is measured, and again when it changes.
  const probe = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(0);
  const tracks = row === "track";
  useLayoutEffect(() => {
    const box = probe.current;
    if (!tracks || !box) return;
    const read = (): void => setMeasured(box.offsetHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(box);
    return () => watch.disconnect();
  }, [tracks]);
  const { columns, cell } = typeof row === "object" ? columnsIn(width, row.cover, COVER_GAP) : { columns: 1, cell: 0 };
  const line = typeof row === "object" ? cell + row.words + COVER_GAP : row === "track" ? measured || TRACK_ROW_FIRST : row;
  const [span, setSpan] = useState<Span>({ from: 0, to: Math.min(count, 20) });
  const [current, setCurrent] = useState<Held>({ key: null, index: 0 });
  const at = placeOf(current, count, itemKey) ?? Math.min(current.index, Math.max(0, count - 1));
  const hold = (index: number): Held => ({ key: itemKey(index), index });

  const sizes = useRef({ columns, line, count, spare });
  sizes.current = { columns, line, count, spare };
  const look = useCallback((): void => {
    const el = list.current;
    if (!el) return;
    const view = scrollerOf(el).getBoundingClientRect();
    const box = el.getBoundingClientRect();
    setWidth(el.clientWidth);
    const { columns: c, line: l, count: n, spare: s } = sizes.current;
    const next = spanInView(n, c, l, view.top - box.top, view.height, s);
    setSpan((was) => (was.from === next.from && was.to === next.to ? was : next));
  }, []);

  useLayoutEffect(look, [look, count, columns, line, spare]);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    watch.observe(scrollerOf(el));
    document.addEventListener("scroll", look, { capture: true, passive: true });
    return () => {
      watch.disconnect();
      document.removeEventListener("scroll", look, true);
    };
  }, [look]);

  const asked = useRef(onSpan);
  asked.current = onSpan;
  const { from, to } = span;
  useEffect(() => {
    if (to > from) asked.current?.(from, to);
  }, [from, to, count]);

  // ---------- keys ----------
  /** Where the focus goes once its row is drawn, and to which of its buttons. */
  const wanted = useRef<{ index: number; col: string | null; waiting?: boolean } | null>(null);
  const [focused, setFocused] = useState(false);
  const focusGone = (): boolean => document.activeElement === null || document.activeElement === document.body;

  const reveal = (index: number): void => {
    const el = list.current;
    if (!el) return;
    const scroller = scrollerOf(el);
    const view = scroller.getBoundingClientRect();
    const top = el.getBoundingClientRect().top - view.top + Math.floor(index / columns) * line;
    if (top < 8) scroller.scrollTop += top - 8;
    else if (top + line > view.height - 8) scroller.scrollTop += top + line - view.height + 8;
  };

  useLayoutEffect(() => {
    const want = wanted.current;
    const index = want?.index ?? (focused && focusGone() ? at : null);
    if (index === null) return;
    const box = list.current?.querySelector<HTMLElement>(`:scope > [data-index="${index}"]`);
    if (!box) return;
    if (!want) {
      // The item that had the focus has gone.
      box.focus({ preventScroll: true });
      return;
    }
    // A row that has just been read is drawn anew, and the focus was on the empty one.
    const held = document.activeElement === box || focusGone();
    // The streamer has gone somewhere else while the row was being read.
    if (want.waiting && !held) {
      wanted.current = null;
      return;
    }
    const target = (want.col ? box.querySelector<HTMLElement>(`[data-col="${want.col}"]`) : null) ?? box.querySelector<HTMLElement>("[data-col], a, button");
    // Its page is still being read: the empty row holds the focus until its buttons are there.
    wanted.current = target ? null : { ...want, waiting: true };
    if (target) target.focus({ preventScroll: true });
    else if (!held) box.focus({ preventScroll: true });
  });

  const [said, setSaid] = useState("");
  const move = (fromIndex: number, toIndex: number): void => {
    if (!onMove || toIndex < 0 || toIndex >= count || toIndex === fromIndex) return;
    setCurrent({ key: itemKey(fromIndex), index: toIndex });
    reveal(toIndex);
    onMove(fromIndex, toIndex);
    setSaid(`Moved to ${toIndex + 1} of ${count}`);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement;
    // A menu or box open in the row has its own keys.
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || target.closest("[role=menu], [role=dialog], dialog, input:not([type=checkbox])")) return;
    const index = Number(target.closest<HTMLElement>("[data-index]")?.dataset.index ?? at);
    const col = target.closest<HTMLElement>("[data-col]")?.dataset.col ?? wanted.current?.col ?? null;
    if (event.altKey) {
      if (!onMove || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      move(index, index + (event.key === "ArrowUp" ? -1 : 1));
      return;
    }
    // The "..." button opens its menu with Down when it is pressed, not here: rows come first in a list.
    const view = list.current ? scrollerOf(list.current).clientHeight : 0;
    const next = movedBy(event.key, index, count, columns, Math.max(1, Math.floor(view / line)));
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (next === index) return;
    wanted.current = { index: next, col };
    setCurrent(hold(next));
    reveal(next);
  };

  // ---------- dragging ----------
  const [dragged, setDragged] = useState<Held | null>(null);
  const [over, setOver] = useState<number | null>(null);
  /** Where the dragged item is now; null when it has gone, and then there is nothing to drop. */
  const dragging = dragged && placeOf(dragged, count, itemKey);
  const placeUnder = (event: DragEvent<HTMLElement>): number => {
    const y = event.clientY - (list.current?.getBoundingClientRect().top ?? 0);
    return Math.min(count - 1, Math.max(0, Math.floor(y / line)));
  };
  const dropped = (): void => {
    setDragged(null);
    setOver(null);
  };
  const drag = onMove && {
    onDragStart: (event: DragEvent<HTMLElement>): void => {
      const box = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (!box) return;
      // The whole row goes with the pointer, not just its grip.
      event.dataTransfer.setDragImage(box, 16, 16);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", "");
      setDragged(hold(Number(box.dataset.index)));
    },
    onDragOver: (event: DragEvent<HTMLElement>): void => {
      if (dragging === null) return;
      event.preventDefault();
      setOver(placeUnder(event));
    },
    onDrop: (event: DragEvent<HTMLElement>): void => {
      event.preventDefault();
      if (dragging !== null) move(dragging, placeUnder(event));
      dropped();
    },
    onDragEnd: dropped,
  };

  const drawn: number[] = [];
  for (let i = from; i < Math.min(to, count); i++) drawn.push(i);
  for (const kept of [focused ? at : null, dragging]) {
    if (kept !== null && kept < count && !drawn.includes(kept)) drawn.push(kept);
  }
  drawn.sort((a, b) => a - b);
  const names = rowNames(drawn, itemKey);

  const lines = Math.ceil(count / columns);
  const height = typeof row === "object" ? Math.max(0, lines * line - COVER_GAP) : lines * line;
  return (
    <>
      <div
        ref={list}
        id={id}
        className={["mus-window", className].filter(Boolean).join(" ")}
        role="list"
        aria-label={label}
        style={{ height: `${height}px` }}
        onKeyDownCapture={onKeyDown}
        onFocus={(event) => {
          setFocused(true);
          const index = (event.target as HTMLElement).closest<HTMLElement>("[data-index]")?.dataset.index;
          if (index !== undefined) setCurrent(hold(Number(index)));
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
        }}
        {...(drag || {})}
      >
        {drawn.map((i, n) => (
          <div
            key={names[n]}
            role="listitem"
            aria-setsize={count}
            aria-posinset={i + 1}
            data-index={i}
            data-key={itemKey(i) ?? undefined}
            tabIndex={-1}
            className={[
              dragging === i && "is-dragged",
              over === i && dragging !== null && dragging !== i && (dragging < i ? "is-over below" : "is-over"),
              i === count - 1 && "last",
            ]
              .filter(Boolean)
              .join(" ")}
            style={
              typeof row === "object"
                ? { top: `${Math.floor(i / columns) * line}px`, left: `${(i % columns) * (cell + COVER_GAP)}px`, width: `${cell}px` }
                : { top: `${i * line}px`, height: `${line}px` }
            }
          >
            {children(i, i === at ? 0 : -1)}
          </div>
        ))}
        {/* Last, so the rows come first: as tall as a track row (app.css `.mus-window-probe`). */}
        {tracks && <div ref={probe} className="mus-window-probe" aria-hidden="true" />}
      </div>
      {onMove && (
        <div className="sr-only" role="status">
          {said}
        </div>
      )}
    </>
  );
}

/** The grip of a row that can be moved: drag it, or Alt+Up and Alt+Down on it. */
export function Grip({ name, tab, disabled }: { name: string; tab: 0 | -1; disabled?: boolean }): ReactElement {
  return (
    <button
      type="button"
      className="mus-grip"
      draggable={!disabled}
      disabled={disabled}
      tabIndex={tab}
      data-col="grip"
      aria-label={`Move ${name}: Alt with Up or Down`}
      title="Drag to reorder, or press Alt+Up and Alt+Down"
    >
      <Icon name="grip" size="sm" />
    </button>
  );
}
