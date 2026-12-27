/**
 * What the long tables of S-46 (regulars) and S-50 (point balances) share (UX-068): the bar of search and filters
 * stays at the top of the page while it scrolls, the table's header row sticks just under it, and the rows come
 * 50 at a time, with "Show 50 more" and how many of all there are shown.
 *
 *   const bar = useStickyBar();             <div className="row long-bar" ref={bar}>…search, filters…</div>
 *   const paged = usePaged(`${find}|${order}`);   rows.slice(0, paged.shown)
 *   <table className="table long-head">…</table>
 *   <ShowMore shown={…} of={…} more={paged.more} />
 *
 * The sticky header is opt-in (`long-head`, app.css), never a change to the shared `.table`.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Button } from "@showsteward/ui";

/** Rows shown at first, and added by each "Show 50 more". */
export const PAGE_ROWS = 50;

/** How many rows to show: 50, then 50 more for each press; back to 50 when `from` changes (another search, filter or order). */
export function usePaged(from: string): { shown: number; more: () => void } {
  const [paged, setPaged] = useState({ from, shown: PAGE_ROWS });
  // A new question starts at the top again; worked out while drawing, so the old count is never drawn with it.
  const shown = paged.from === from ? paged.shown : PAGE_ROWS;
  if (paged.from !== from) setPaged({ from, shown: PAGE_ROWS });
  const more = useCallback(() => setPaged((now) => ({ from: now.from, shown: now.shown + PAGE_ROWS })), []);
  return { shown, more };
}

/**
 * A ref for the sticky bar. Its height, as drawn (it can wrap to two lines in a narrow window), goes on its parent
 * as --long-bar-h, so the header row sticks right under it.
 */
export function useStickyBar(): (el: HTMLElement | null) => void {
  const seen = useRef<ResizeObserver | null>(null);
  useEffect(() => () => seen.current?.disconnect(), []);
  return useCallback((el: HTMLElement | null) => {
    seen.current?.disconnect();
    seen.current = null;
    if (!el) return;
    const tell = (): void => el.parentElement?.style.setProperty("--long-bar-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    tell();
    seen.current = new ResizeObserver(tell);
    seen.current.observe(el);
  }, []);
}

/** "50 of 240 shown". */
export const shownWords = (shown: number, of: number): string => `${shown.toLocaleString("en-GB")} of ${of.toLocaleString("en-GB")} shown`;

/**
 * Under the table: "Show 50 more" while there are more rows here to show, with how many of all are shown (left out
 * with `counted` false, where a line of the page's own says it).
 */
export function ShowMore({
  shown,
  here,
  of,
  more,
  counted = true,
}: {
  shown: number;
  here: number;
  of: number;
  more: () => void;
  counted?: boolean;
}): ReactElement | null {
  if (shown >= here) return null;
  return (
    <div className="row long-more">
      <Button label={`Show ${Math.min(PAGE_ROWS, here - shown)} more`} size="sm" onClick={more} />
      {counted && <span className="small muted">{shownWords(shown, of)}</span>}
    </div>
  );
}
