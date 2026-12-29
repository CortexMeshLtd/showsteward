/**
 * The groups of a page of settings, in as many columns as the page has room for (decision 98): one, two from 1,500 px of
 * page, three from 2,400 px. Never more columns than groups, and a group is never split. Every column starts at the top,
 * so nothing wide goes between the page's title and this.
 *
 * The number of columns is the style sheet's (page.css .page-cols), from the number of groups written here. This also
 * chooses where each column begins, and then leaves it: a group that is opened makes its own column longer and moves
 * nothing to another. The groups stay the same elements whatever the width, so what is typed in one is kept.
 *
 * `beside`: these are the main part of a page that has a side column (.page-beside), which is a column of its own. So the
 * groups have one column until the page has room for three.
 */
import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";

/** The first group of each column after the first, so that the tallest column is as short as it can be. The order is kept. */
export function columnStarts(heights: readonly number[], columns: number): number[] {
  const count = Math.min(columns, heights.length);
  let best: { tallest: number; starts: number[] } = { tallest: Infinity, starts: [] };
  const place = (from: number, left: number, tallest: number, starts: number[]): void => {
    if (tallest >= best.tallest) return;
    if (left === 1) {
      const all = Math.max(tallest, sum(heights.slice(from)));
      if (all < best.tallest) best = { tallest: all, starts };
      return;
    }
    let height = 0;
    for (let next = from + 1; next <= heights.length - (left - 1); next++) {
      height += heights[next - 1]!;
      place(next, left - 1, Math.max(tallest, height), [...starts, next]);
    }
  };
  if (count > 1) place(0, count, 0, []);
  return best.starts;
}

/** What belongs with the group after it: a banner, or something marked so. A dialog is never a group, nor is anything empty. */
const LEADS = "dialog, .banner, .page-lead, :has(> .banner:only-child)";

/**
 * Where each group begins: a banner goes with the group after it and a closing line of words with the one before, so
 * neither is ever a column by itself.
 */
export function groupFirsts(items: readonly ("leads" | "group" | "ends")[]): number[] {
  const firsts: number[] = [];
  let waiting: number | null = null;
  items.forEach((item, i) => {
    if (item === "leads") waiting ??= i;
    if (item !== "group") return;
    firsts.push(firsts.length === 0 ? 0 : (waiting ?? i));
    waiting = null;
  });
  return firsts;
}

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

export interface PageColumnsProps {
  children: ReactNode;
  className?: string;
  beside?: boolean;
}

export function PageColumns({ children, className, beside }: PageColumnsProps): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    /** Once something here has been used, only a different number of columns places the groups again. */
    let used = false;
    let placed = "";
    const place = (): void => {
      const items = [...el.children] as HTMLElement[];
      const heights = items.map((item) => item.getBoundingClientRect().height);
      const firsts = groupFirsts(items.map((item, i) => (heights[i] === 0 || item.matches(LEADS) ? "leads" : item.matches("p") ? "ends" : "group")));
      const groups = String(Math.min(firsts.length, 3));
      if (el.dataset["groups"] !== groups) el.dataset["groups"] = groups;
      const columns = Number(getComputedStyle(el).columnCount) || 1;
      const now = `${columns} ${firsts.length}`;
      if (used && now === placed) return;
      placed = now;
      const starts = columnStarts(
        firsts.map((first, g) => sum(heights.slice(first, firsts[g + 1]))),
        columns,
      ).map((g) => firsts[g]);
      items.forEach((item, i) => item.toggleAttribute("data-column-start", starts.includes(i)));
    };
    const use = (): void => void (used = true);
    place();
    if (typeof ResizeObserver !== "function") return;
    // The page's width, and the groups' own heights while what is in them is still arriving.
    const sizes = new ResizeObserver(place);
    const watch = (): void => {
      sizes.disconnect();
      sizes.observe(el);
      for (const item of el.children) sizes.observe(item);
    };
    watch();
    // A group that comes or goes. Each one found is watched, which also places them.
    const groups = new MutationObserver(watch);
    groups.observe(el, { childList: true });
    el.addEventListener("pointerdown", use, true);
    el.addEventListener("keydown", use, true);
    return () => {
      sizes.disconnect();
      groups.disconnect();
      el.removeEventListener("pointerdown", use, true);
      el.removeEventListener("keydown", use, true);
    };
  }, []);
  return (
    <div className={["page-cols", beside && "beside", className].filter(Boolean).join(" ")} ref={root}>
      {children}
    </div>
  );
}
