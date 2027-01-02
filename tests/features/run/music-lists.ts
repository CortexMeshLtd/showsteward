/** The lists of songs and albums on the music pages: their rows, cells, ticks and heights. Part of screen.ts, for lists alone. */
import type { Locator } from "@playwright/test";
import { wordsOf, type Screen } from "./screen.js";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class MusicLists {
  constructor(private readonly screen: Screen) {}

  private get page(): Screen["page"] {
    return this.screen.page;
  }
  /** The list of that name, or the one there is. */
  private async list(name?: string): Promise<Locator> {
    const all = this.page.getByRole("main").getByRole("list", name === undefined ? {} : { name: wordsOf(name) });
    const lists = all.filter({ visible: true }).filter({ has: this.page.locator("[aria-posinset]") });
    const count = await lists.count();
    if (count !== 1) throw new Error(`There are ${count} lists${name === undefined ? "" : ` "${name}"`} on the page`);
    return lists;
  }
  /** Only the rows in sight are drawn: each says how many there are. */
  async rowsOf(name?: string): Promise<number> {
    const rows = (await this.list(name)).locator("[aria-posinset]");
    return Number(await rows.first().getAttribute("aria-setsize"));
  }
  /** What every row is called, from the first to the last: a long list is scrolled through. */
  async namesIn(name?: string): Promise<string[]> {
    const list = await this.list(name);
    const names = new Map<number, string>();
    const count = await this.rowsOf(name);
    while (names.size < count) {
      const before = names.size;
      for (const row of await list.locator("[aria-posinset]").all())
        names.set(Number(await row.getAttribute("aria-posinset")), (await row.locator(".t").first().innerText()).trim());
      if (names.size === count) break;
      if (names.size === before) throw new Error(`Only ${before} of ${count} rows can be scrolled to`);
      await list.locator("[aria-posinset]").last().hover();
      await this.page.mouse.wheel(0, 400);
      await this.screen.rest();
    }
    return [...names].sort(([one], [other]) => one - other).map(([, called]) => called);
  }
  /** The albums in sight, as covers: how wide each is, and what is under it. */
  async covers(): Promise<{ width: number; name: string; lines: number; line: string; under: boolean }[]> {
    const covers = this.page.getByRole("main").locator("[aria-posinset] a").filter({ visible: true });
    return covers.evaluateAll((all) => {
      interface Part {
        innerText: string;
        children: Iterable<Part>;
        getBoundingClientRect(): { width: number; height: number; top: number; bottom: number };
      }
      const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { lineHeight: string } };
      return (all as unknown as Part[]).map((cover) => {
        const [art, name, line] = [...cover.children] as [Part, Part, Part];
        const [picture, called, by] = [art, name, line].map((one) => one.getBoundingClientRect()) as [DOMBox, DOMBox, DOMBox];
        type DOMBox = ReturnType<Part["getBoundingClientRect"]>;
        return {
          width: Math.round(picture.width),
          name: name.innerText.trim(),
          lines: Math.round(called.height / parseFloat(getComputedStyle(name).lineHeight)),
          line: line.innerText.trim(),
          under: called.top >= picture.bottom - 1 && by.top >= called.bottom - 1 && by.height > 0,
        };
      });
    });
  }
  private row(name: string): Locator {
    return this.page
      .getByRole("main")
      .locator("[aria-posinset]")
      .filter({ visible: true })
      .filter({ has: this.page.locator(".t, .mus-cover-name").filter({ hasText: wordsOf(name, true) }) });
  }
  /**
   * How the rows in sight lie under the headings: the headings, and what is wrong with a row. A row is on one line when all it
   * says is on one, and under a heading when that part of it is where the heading is.
   */
  async asTable(): Promise<{ headings: string[]; wrong: string[]; from: number; rows: number }> {
    const card = this.page.getByRole("main").locator(".mus-table").filter({ visible: true });
    if ((await card.count()) !== 1) throw new Error(`There are ${await card.count()} lists of songs on the page`);
    return card.evaluate((el) => {
      interface Part {
        className: string;
        innerText: string;
        children: Iterable<Part>;
        getBoundingClientRect(): { left: number; right: number; top: number; bottom: number; width: number; height: number };
        querySelector(selector: string): Part | null;
        querySelectorAll(selector: string): Iterable<Part>;
      }
      const part = (of: string): string => /mus-c-\w+/.exec(of)?.[0] ?? "";
      const seen = (one: Part): boolean => one.getBoundingClientRect().width > 0 && one.getBoundingClientRect().height > 0;
      const table = el as unknown as Part;
      const heads = [...table.querySelector(".mus-thead")!.children].filter((one) => one.innerText.trim() !== "" && seen(one));
      const rows = [...table.querySelectorAll("[aria-posinset]")];
      const wrong: string[] = [];
      let from = 0;
      for (const row of rows) {
        const { top, bottom } = row.getBoundingClientRect();
        const middle = (top + bottom) / 2;
        const name = row.querySelector(".t")!.innerText;
        for (const words of row.querySelectorAll(".truncate, .num, .chip")) {
          const at = words.getBoundingClientRect();
          if (seen(words) && Math.abs((at.top + at.bottom) / 2 - middle) > 3) wrong.push(`"${words.innerText}" of "${name}" is on a line of its own`);
        }
        for (const head of heads) {
          const cell = row.querySelector(`.${part(head.className)}`)?.getBoundingClientRect();
          const above = head.getBoundingClientRect();
          if (!cell || Math.abs(cell.left - above.left) > 2 || Math.abs(cell.right - above.right) > 2)
            wrong.push(`"${name}" has nothing under "${head.innerText}"`);
        }
        const source = row.querySelector(".mus-c-src");
        if (source && seen(source) && source.innerText.trim() !== "") from++;
      }
      return { headings: heads.map((one) => one.innerText.trim()), wrong, from, rows: rows.length };
    });
  }
  /** What can be done with the ticked songs, but for ticking none of them. */
  async forTicked(): Promise<string[]> {
    const bar = this.page.getByRole("group", { name: "Ticked tracks" });
    const all = await bar
      .getByRole("button")
      .evaluateAll((buttons) => (buttons as unknown as { innerText: string }[]).map(({ innerText }) => innerText.trim()));
    // "Untick all" is only a cross.
    return all.filter(Boolean);
  }
  /** The rows whose tick box can be seen. */
  async withTickBox(): Promise<string[]> {
    return this.page
      .getByRole("main")
      .locator("[aria-posinset]")
      .filter({ visible: true })
      .evaluateAll((rows) =>
        (rows as unknown as { querySelector(selector: string): { innerText: string } | null }[]).flatMap((row) => {
          const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { opacity: string; visibility: string } };
          const box = row.querySelector("input[type=checkbox]");
          if (!box) return [];
          let shown = getComputedStyle(box).visibility === "visible" ? 1 : 0;
          for (let one: unknown = box; one; one = (one as { parentElement: unknown }).parentElement) shown *= Number(getComputedStyle(one).opacity);
          return shown > 0.5 ? [row.querySelector(".t")!.innerText] : [];
        }),
      );
  }
  /** In sight: all of its row is between the top of what scrolls and the player along the bottom. */
  async inView(name: string): Promise<boolean> {
    const row = this.row(name);
    if ((await row.count()) !== 1) return false;
    const at = await this.box(row);
    const player = await this.box(this.page.getByRole("contentinfo", { name: "Player" }));
    const main = await this.box(this.page.getByRole("main"));
    return at.y >= main.y && at.y + at.height <= player.y + 1;
  }
  /** Scrolls down with the mouse wheel until it is in sight, and then to the middle of the page, as whoever looks at it does. */
  async scrollTo(name: string): Promise<void> {
    const rows = this.page.getByRole("main").locator("[aria-posinset]").filter({ visible: true });
    await rows.first().hover();
    for (let before = ""; !(await this.inView(name));) {
      const now = (await rows.last().getAttribute("aria-posinset")) ?? "";
      const top = (await this.box(rows.last())).y;
      if (`${now} ${top}` === before) throw new Error(`The list ends before "${name}"`);
      before = `${now} ${top}`;
      await this.page.mouse.wheel(0, 300);
      await this.screen.rest();
    }
    const main = await this.box(this.page.getByRole("main"));
    await this.page.mouse.wheel(0, (await this.box(this.row(name))).y - (main.y + main.height / 3));
    await this.screen.rest();
  }
  /** Where the rows in sight are, from the top one down. */
  async heights(): Promise<{ heights: number[]; gaps: number[] }> {
    const rows = this.page.getByRole("main").locator("[aria-posinset]").filter({ visible: true });
    const boxes = await rows.evaluateAll((all) =>
      (all as unknown as { getAttribute(name: string): string; getBoundingClientRect(): { top: number; bottom: number } }[])
        .map((row) => ({ place: Number(row.getAttribute("aria-posinset")), top: row.getBoundingClientRect().top, bottom: row.getBoundingClientRect().bottom }))
        .sort((one, other) => one.place - other.place),
    );
    return {
      heights: [...new Set(boxes.map(({ top, bottom }) => Math.round(bottom - top)))],
      // The row the keyboard is on stays drawn, however far off it is.
      gaps: boxes.slice(1).flatMap((row, i) => (row.place === boxes[i]!.place + 1 ? [Math.round(row.top - boxes[i]!.bottom)] : [])),
    };
  }
  private async box(of: Locator): Promise<Box> {
    const box = await of.first().boundingBox();
    if (!box) throw new Error("It isn't on the page");
    return box;
  }
  async linkIsUnder(name: string, list: string): Promise<boolean> {
    const above = await this.box(await this.list(list));
    const link = this.page
      .getByRole("main")
      .getByRole("link", { name: wordsOf(name) })
      .filter({ visible: true });
    if ((await link.count()) !== 1) throw new Error(`There are ${await link.count()} links to "${name}"`);
    return (await this.box(link)).y >= above.y + above.height;
  }
  async boldIn(name: string): Promise<string[]> {
    const called = this.page
      .locator("[aria-posinset] .t")
      .filter({ visible: true })
      .filter({ hasText: wordsOf(name, true) });
    if ((await called.count()) !== 1) throw new Error(`There are ${await called.count()} rows "${name}"`);
    return called.evaluate((el) => {
      const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { fontWeight: string } };
      const row = el as unknown as { querySelectorAll(selector: string): Iterable<{ innerText: string }> };
      const weight = (one: unknown): number => Number(getComputedStyle(one).fontWeight);
      return [...row.querySelectorAll("*")].filter((part) => weight(part) > weight(el)).map(({ innerText }) => innerText);
    });
  }
}
