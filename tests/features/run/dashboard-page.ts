/** The dashboard's board, as it is drawn: where each panel is, how it is folded, its edges, and what shows while one is dragged. */
import type { Locator } from "@playwright/test";
import { wordsOf, type Box, type Screen } from "./screen.js";

export type Side = "left" | "right" | "top" | "bottom";
/** The board itself, where a panel is dragged to one of its edges. */
export const THE_BOARD = "the board";

const cells = (on: Screen): Locator => on.page.locator(".dash-cell").filter({ visible: true });
export const panelCell = (on: Screen, name: string): Locator =>
  cells(on).filter({ has: on.page.locator(".panel-head").getByRole("heading", { name: wordsOf(name, true) }) });
const head = (cell: Locator): Locator => cell.locator(".panel-head").first();
export const panelBox = (on: Screen, name: string): Promise<Box> => on.box(panelCell(on, name));

export interface Placed extends Box {
  name: string;
}
/** Every panel there is, wherever the board scrolls to. */
export async function placed(on: Screen): Promise<Placed[]> {
  return cells(on).evaluateAll((all) =>
    (
      all as unknown as { querySelector(s: string): { innerText: string }; getBoundingClientRect(): { x: number; y: number; width: number; height: number } }[]
    ).map((cell) => {
      const { x, y, width, height } = cell.getBoundingClientRect();
      return { name: cell.querySelector(".panel-head h2").innerText.replace(/\s+/g, " ").trim(), x, y, width, height };
    }),
  );
}
/** The columns the panels stand in, left to right: what is in each, from the top. A panel over two of them is in both. */
export async function columns(on: Screen): Promise<string[][]> {
  const all = await placed(on);
  const lefts = [...all]
    .map(({ x }) => x)
    .sort((a, b) => a - b)
    .filter((x, i, sorted) => i === 0 || x - sorted[i - 1]! > 8);
  return lefts.map((left) =>
    all
      .filter(({ x, width }) => x <= left + 8 && x + width > left + 16)
      .sort((a, b) => a.y - b.y)
      .map(({ name }) => name),
  );
}

// ------------------------------------------------------------ a panel's header, and its fold

export interface Head {
  name: string;
  grip: boolean;
  menu: boolean;
  height: number;
  /** How many rows what is in it takes. */
  rows: number;
}
export function heads(on: Screen): Promise<Head[]> {
  return cells(on).evaluateAll((all) => {
    interface El {
      innerText: string;
      querySelector(selector: string): El | null;
      children: Iterable<El>;
      getBoundingClientRect(): { top: number; bottom: number; height: number; width: number };
    }
    const seen = (el: El | null): boolean => el !== null && el.getBoundingClientRect().width > 0;
    return (all as unknown as El[]).map((cell) => {
      const top = cell.querySelector(".panel-head")!;
      const parts = [...top.children].map((el) => el.getBoundingClientRect()).filter(({ width }) => width > 0);
      // A row begins where nothing of the one before goes on.
      const rows = [...parts]
        .sort((a, b) => a.top - b.top)
        .reduce((now, { top: from, bottom }) => (from >= now.end - 2 ? { count: now.count + 1, end: bottom } : { ...now, end: Math.max(now.end, bottom) }), {
          count: 0,
          end: -1,
        });
      return {
        name: top.querySelector("h2")!.innerText.replace(/\s+/g, " ").trim(),
        grip: seen(top.querySelector(".grip")),
        menu: seen(top.querySelector("button.dash-options")),
        height: Math.round(top.getBoundingClientRect().height),
        rows: rows.count,
      };
    });
  });
}
/** Only its header is drawn: "header", a strip with its name down it: "strip", or all of it: "whole". */
export async function foldOf(on: Screen, name: string): Promise<"header" | "strip" | "whole"> {
  const cell = panelCell(on, name);
  const [all, top] = [await on.box(cell), await on.box(head(cell))];
  if (all.width <= 64 && all.height > 3 * all.width && (await head(cell).getByRole("heading").isVisible())) return "strip";
  return all.height - top.height <= 6 ? "header" : "whole";
}
/** The lines of its list that can be seen whole, as it stands. */
export async function linesInView(on: Screen, name: string): Promise<number> {
  const cell = panelCell(on, name);
  const all = await on.box(cell);
  const rows = cell.locator("li, [role=listitem], [role=row]").filter({ visible: true });
  const boxes = await Promise.all((await rows.all()).map((row) => row.boundingBox()));
  return boxes.filter((box) => box !== null && box.y >= all.y - 1 && box.y + box.height <= all.y + all.height + 1).length;
}
/** Every panel is drawn as one that is being laid out: how each is outlined. */
export const outlines = (on: Screen): Promise<string[]> =>
  cells(on)
    .locator("> .panel")
    .evaluateAll((all) =>
      all.map(
        (el) => (globalThis as unknown as { getComputedStyle(el: unknown): { outlineStyle: string; outlineWidth: string } }).getComputedStyle(el).outlineStyle,
      ),
    );

// ------------------------------------------------------------ dragging one

async function takeUp(on: Screen, name: string): Promise<void> {
  const grip = head(panelCell(on, name)).getByRole("heading");
  await grip.evaluate((el) => (el as unknown as { scrollIntoView(how: object): void }).scrollIntoView({ block: "nearest" }));
  const box = await on.box(grip);
  // The hand let go of the last one, wherever that ended.
  await on.page.mouse.up();
  await on.page.mouse.move(box.x + Math.min(20, box.width / 2), box.y + box.height / 2);
  await on.page.mouse.down();
}
/** Holds a panel over a side of another, or of the board, by its header. */
export async function holdPanel(on: Screen, name: string, side: Side, of: string): Promise<void> {
  const onBoard = of === THE_BOARD;
  if (!onBoard) await panelCell(on, of).evaluate((el) => (el as unknown as { scrollIntoView(how: object): void }).scrollIntoView({ block: "nearest" }));
  await takeUp(on, name);
  const board = await on.box(on.page.locator(".dash-board"));
  const box = onBoard ? board : await panelBox(on, of);
  // Well inside the side of a panel; of the board only its own edge, outside every panel.
  const [inX, inY] = onBoard ? [5, 5] : [box.width * 0.1, box.height * 0.1];
  const top = onBoard ? box.y : Math.max(box.y, board.y + 30);
  const bottom = onBoard ? box.y + box.height : Math.min(box.y + box.height, board.y + board.height - 30);
  const x = side === "left" ? box.x + inX : side === "right" ? box.x + box.width - inX : box.x + box.width / 2;
  const y = side === "top" ? box.y + inY : side === "bottom" ? box.y + box.height - inY : (top + bottom) / 2;
  await on.page.mouse.move(x, y, { steps: 10 });
  await on.rest();
}
export const letGo = async (on: Screen): Promise<void> => {
  await on.page.mouse.up();
  await on.rest();
};
/** Which sides of which panels, and of the board, a panel can be let go on now. */
export async function dropZones(on: Screen): Promise<Record<string, string[]>> {
  const sides = (all: Locator): Promise<string[]> =>
    all.evaluateAll((them) => them.map((el) => (el as unknown as { getAttribute(name: string): string }).getAttribute("data-side")));
  const found: Record<string, string[]> = { [THE_BOARD]: await sides(on.page.locator(".dash-board-zone")) };
  const names = await placed(on);
  for (const target of await on.page.locator(".dash-target").all()) {
    const { x, y } = await on.box(target);
    const name = names.find((one) => Math.abs(one.x - x) < 4 && Math.abs(one.y - y) < 4)?.name ?? "nothing";
    found[name] = await sides(target.locator(".dash-zone"));
  }
  return found;
}
/** The zones that are lit, and what the box where it would go says. */
export async function aim(on: Screen): Promise<{ lit: string[]; box: string[] }> {
  const names = await placed(on);
  const lit: string[] = [];
  for (const target of await on.page.locator(".dash-target").all()) {
    const { x, y } = await on.box(target);
    const name = names.find((one) => Math.abs(one.x - x) < 4 && Math.abs(one.y - y) < 4)?.name ?? "nothing";
    for (const zone of await target.locator(".dash-zone[data-active]").all()) lit.push(`${await zone.getAttribute("data-side")} of ${name}`);
  }
  for (const zone of await on.page.locator(".dash-board-zone[data-active]").all()) lit.push(`${await zone.getAttribute("data-side")} of ${THE_BOARD}`);
  return { lit, box: (await on.page.locator(".dash-drop-label").allInnerTexts()).map((text) => text.trim()) };
}

// ------------------------------------------------------------ its edges

/** Drags the edge between two panels beside each other, or between one and the column the other is in, this far to the right. */
export async function dragEdge(on: Screen, one: string, other: string, by: number): Promise<void> {
  const [a, b] = [await panelBox(on, one), await panelBox(on, other)];
  const edges = on.page.locator("[role=separator][aria-orientation=vertical]").filter({ visible: true });
  for (const edge of await edges.all()) {
    const box = await on.box(edge);
    const middle = box.x + box.width / 2;
    const beside = middle >= a.x + a.width - 4 && middle <= b.x + 4 && box.y < a.y + a.height && box.y + box.height > b.y;
    if (!beside) continue;
    const y = Math.max(box.y, b.y) + 10;
    await on.page.mouse.move(middle, y);
    await on.page.mouse.down();
    await on.page.mouse.move(middle + by, y, { steps: 5 });
    await on.page.mouse.up();
    return on.rest();
  }
  throw new Error(`No edge between "${one}" and "${other}" can be dragged`);
}

// ------------------------------------------------------------ the bars above it

/** What stands in the bar at the top, left to right: what a screen reader calls each button, and the words of the rest. */
export function topBar(on: Screen): Promise<{ id: string; name: string; words: string; x: number; y: number; width: number; height: number; right: number }[]> {
  return on.page.locator("#topbar").evaluate((bar) => {
    interface El {
      id: string;
      innerText: string;
      getAttribute(name: string): string | null;
      querySelectorAll(selector: string): Iterable<El>;
      parentElement: El | null;
      closest(selector: string): El | null;
      getBoundingClientRect(): { x: number; y: number; width: number; height: number; right: number };
    }
    return [...(bar as unknown as El).querySelectorAll(".stat, .chip, button, .tsep")]
      .filter((el) => el.getBoundingClientRect().width > 0 && !el.parentElement?.closest(".chip, button, [role=dialog], [role=menu]"))
      .map((el) => {
        const { x, y, width, height, right } = el.getBoundingClientRect();
        const words = el.innerText.replace(/\s+/g, " ").trim();
        return { id: el.id, name: el.getAttribute("aria-label")?.replace(/\s+/g, " ").trim() ?? words, words, x, y, width, height, right };
      })
      .sort((a, b) => a.x - b.x);
  });
}
/** What the bar has given up so far, in the order it does. */
export const foldedInBar = async (on: Screen): Promise<string[]> =>
  ((await on.page.locator("#topbar").getAttribute("data-fold")) ?? "").split(" ").filter(Boolean);
export const windowTitle = async (on: Screen): Promise<string> => (await on.page.locator("#view-title").innerText()).trim();
/** The keyboard is somewhere in this panel. */
export const isKeyboardIn = (on: Screen, name: string): Promise<boolean> =>
  panelCell(on, name).evaluate((cell) =>
    (cell as unknown as { contains(it: unknown): boolean }).contains(
      (globalThis as unknown as { document: { activeElement: unknown } }).document.activeElement,
    ),
  );
/** What the buttons in a panel's header are called, as they stand there now. */
export async function inHeader(on: Screen, name: string): Promise<string[]> {
  const buttons = head(panelCell(on, name)).locator(".dash-head-action button").filter({ visible: true });
  return buttons.evaluateAll((all) =>
    (all as unknown as { innerText: string; getAttribute(name: string): string | null }[]).map((el) =>
      (el.getAttribute("aria-label") ?? el.innerText).replace(/\s+/g, " ").trim(),
    ),
  );
}
