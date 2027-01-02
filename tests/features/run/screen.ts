/**
 * One page, read and used the way a person does: by the words on it. Every sentence about a page goes through here, and no
 * selector is anywhere else. Nothing here waits: a page is looked at once everything is at rest (windows.ts).
 *
 * What can't be found is an error that says what there is instead.
 */
import type { CDPSession, Locator, Page } from "@playwright/test";
import { COLOURS } from "./theme-looks.js";
import { PAGE_ROUTES } from "./routes.js";
import type { World } from "./world.js";

type Role = Parameters<Page["getByRole"]>[0];
/** What a person would call pressing, wherever it is. */
const PRESSED: Role[] = ["button", "link", "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "option", "radio", "treeitem"];
const SWITCHES: Role[] = ["switch", "checkbox", "menuitemcheckbox"];
/** The boxes a page of code is typed in. */
const CODE = /^(HTML|CSS)$/;
const BOXES: Role[] = ["textbox", "searchbox", "combobox", "spinbutton"];
/** What a name can be of, beside what is pressed, typed in or switched. */
const NAMED: Role[] = ["heading", "slider", "group", "radiogroup", "region", "dialog", "list", "table"];
/** A thing of its own on a page: a row, a card, a panel. What it says is said about whatever it is headed with. */
const THING =
  "li, tr, article, section, dialog, fieldset, .item, .empty, [role=group], [role=treeitem], [role=row], [role=listitem], [role=group], [role=region], [role=option], [role=radio], .lin, .card, .tile, .row, .th-line, .setting, .toast, .banner, .conn-works, .rule-col, .tick-list > div";

/** What every page of the Studio has around it, by what a story calls it. */
const AROUND: Readonly<Record<string, string>> = {
  "the menu": "#sidebar",
  "the path": ".back-bar .crumbs",
  "the page": ".main-col",
  "the panic bar": "#panic-bar",
};

/** Each says something else while it is held, and once it is on. */
const PANIC: Readonly<Record<string, string>> = { Panic: "#panic-button", "Hold for panic": ".pkey" };

/** One row of a list. What is above its rows, and says what each column is, is none. */
const ROW =
  ".item:not(h3), .tick-list > div, li, tr:has(> td), [role=row]:not(:has([role=columnheader])), [role=listitem], [role=treeitem], [role=option], .blk:not(.re-blk)";

export interface Spot {
  x: number;
  y: number;
}
export const centre = ({ x, y, width, height }: Box): Spot => ({ x: x + width / 2, y: y + height / 2 });

/** An entry of the menu down the side, with the number after it when it has one. */
const withNumber = (name: string): RegExp => new RegExp(`^\\s*${wordsOf(name).source}\\s*\\d*\\s*$`);

/** What a person would call a colour, of the few ShowSteward says something with. */
function nameOf(drawn: string): "green" | "amber" | "red" | "blue" | "grey" {
  const [red = 0, green = 0, blue = 0] = (drawn.match(/[\d.]+/g) ?? []).map(Number);
  const most = Math.max(red, green, blue);
  if (most - Math.min(red, green, blue) < most / 4) return "grey";
  if (most === blue) return "blue";
  if (most === green) return "green";
  return green > most / 2 ? "amber" : "red";
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Less than any line of words is high. */
const LINE = 12;
/** All that a person can use, and what is one stop for Tab however much is in it. */
const USED =
  "a[href], button, input, select, textarea, summary, [contenteditable=true], [tabindex='0'], [role=button], [role=link], [role=switch], [role=checkbox], [role=radio], [role=tab], [role=slider], [role=option], [role=menuitem], [role=treeitem]";
const ONE_STOP = "[role=radiogroup], [role=tablist], [role=toolbar], [role=listbox], [role=menu], [role=tree], [role=grid], [role=treegrid]";
/** A line of what a screen reader has of a page, with a kind of thing and no name after it. */
const NAMELESS =
  /^\s*- (?:button|link|textbox|searchbox|combobox|spinbutton|checkbox|switch|radio|slider|tab|menuitem|menuitemcheckbox|menuitemradio|option|treeitem)(?! ["/])(?: \[[^\]]*\])*:?(?:\s|$)/;
/** What opens and closes a part of the page where it stands. A menu isn't one. */
const FOLDS = "[aria-expanded]:not([aria-haspopup])";

/** What a function that runs in the page needs to know of it: Node has no types for a page. */
interface El {
  innerText: string;
  textContent: string;
  tagName: string;
  id: string;
  tabIndex: number;
  parentElement: El | null;
  children: Iterable<El>;
  getAttribute(name: string): string | null;
  matches(selector: string): boolean;
  closest(selector: string): El | null;
  contains(other: unknown): boolean;
  querySelectorAll(selector: string): Iterable<El>;
  getBoundingClientRect(): { left: number; right: number; top: number; bottom: number; width: number; height: number };
}

/** A row of a list: all that it says, and, where the page has a heading over each column, what stands under each (in small letters). */
interface ListRow {
  words: string[];
  under: Record<string, string[]>;
}

/** What the Appearance page and its preview have, by what a person sees of it. */
export const LOOKS = {
  chat: ".apr-preview .chat-body",
  "the preview's button": ".apr-preview .btn",
  "the preview's heading": ".apr-preview h3",
  "a button of the page": ".setting-list .seg button",
  "a row of the page": ".setting-list .setting",
  "the page's title": "#appearance-title",
} as const;

/** How a part of the page is drawn. Colours are red, green and blue, 0 to 255. */
export interface Drawn {
  words: string;
  ink: number[];
  /** What its words are on. */
  paper: number[];
  edge: number[];
  size: number;
  height: number;
  /** It slides or fades as it comes. */
  moves: boolean;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** To a pixel, as edges fall between two. */
const isInside = (box: Box, around: Box): boolean =>
  box.x >= around.x - 1 && box.y >= around.y - 1 && box.x + box.width <= around.x + around.width + 1 && box.y + box.height <= around.y + around.height + 1;

interface Canvas2d {
  fillStyle: string;
  fillRect(x: number, y: number, width: number, height: number): void;
  getImageData(x: number, y: number, width: number, height: number): { data: ArrayLike<number> & Iterable<number> };
}

/** "30%" as 30, "2:00" as 120. */
const amount = (said: string): number => {
  const [, minutes, rest] = /(?:(-?\d+):)?(-?[\d.]+)/.exec(said.replace("−", "-")) ?? [];
  return Number(minutes ?? 0) * 60 + Number(rest ?? NaN);
};
/** A place in a song says how long that is as well: "2:00 of 4:00". A volume is read out as "45%", and is 45 on the page. */
export const saysIt = (now: string, to: string): boolean =>
  now === to ||
  now.startsWith(`${to} of `) ||
  now.replace(/ seconds?$/, " s") === to ||
  now.replace(/ per cent$/, "%") === to ||
  (/^\d+$/.test(to) && now === `${to}%`);

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
/** These words, however the page breaks its lines, and with either kind of quote. */
export function wordsOf(text: string, whole = false): RegExp {
  const said = squash(text)
    .replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
    .replace(/['’]/g, "['’]")
    .replace(/["“”]/g, '["“”]')
    .replace(/ /g, "\\s+");
  return whole ? new RegExp(`^\\s*${said}\\s*$`) : new RegExp(said);
}

/**
 * A name that is these words, or goes on after them with more about the same thing: "Move Hydrate!, 1 of 13", "Hide these 4 in OBS",
 * "Delete…". Another word makes it another thing: "Delete all" isn't "Delete".
 */
const goesOnFrom = (text: string): RegExp => new RegExp(`${wordsOf(text, true).source.slice(0, -1)}(?:$|[,:;(\\[·…–—"“]|[.-]\\s|\\s\\d)`);

export class Screen {
  constructor(
    readonly page: Page,
    private readonly world: World,
    readonly name: string,
  ) {}

  // ------------------------------------------------------------ finding

  /** Where a person can do anything now: the question or window in front when there is one, or the whole page. */
  async front(): Promise<Locator> {
    const inFront = this.page.locator("dialog:modal");
    const count = await inFront.count();
    return count > 0 ? inFront.nth(count - 1) : this.page.locator("body").first();
  }
  private named(area: Locator, roles: Role[], name: string, whole: boolean): Locator {
    return roles
      .map((role) => area.getByRole(role, { name: wordsOf(name, whole) }))
      .reduce((one, other) => one.or(other))
      .filter({ visible: true });
  }
  private async of(roles: Role[], name: string, where?: Locator): Promise<Locator> {
    const area = where ?? (await this.front());
    const named = (whole: boolean): Locator => this.named(area, roles, name, whole);
    // "Save" is the button called that, and never "Save a copy" while there is one.
    if ((await named(true).count()) > 0) return named(true);
    const some = await named(false).count();
    if (some > 1) {
      // "Follow" is the line "Follow · Cosy's own · 6 s" of the page, and never its "Open Follow".
      const begins = new RegExp(`^\\s*${wordsOf(name).source}`);
      const own = roles
        .map((role) => area.getByRole(role, { name: begins }))
        .reduce((one, other) => one.or(other))
        .filter({ visible: true })
        .and(this.page.locator("main *"));
      if ((await own.count()) === 1) return own;
    }
    if (some > 0) return named(false);
    // By what it says where it stands, as it is seen: "Use on stream" is read out as "Use Cosy on stream", and "Get the plugin" says whose.
    const written = roles
      .map((role) => area.getByRole(role).filter({ hasText: wordsOf(name, true) }))
      .reduce((one, other) => one.or(other))
      .filter({ visible: true });
    if (name !== "" && (await written.count()) > 0) return written;
    // A picture alone is known by the tip that comes up over it.
    const titled = roles
      .map((role) => area.getByRole(role).and(this.page.getByTitle(wordsOf(name, true))))
      .reduce((one, other) => one.or(other))
      .filter({ visible: true });
    if ((await titled.count()) > 0 || !roles.includes("button")) return titled;
    // "Won", which a screen reader reads as "No chance won".
    return area.locator("button").filter({ hasText: wordsOf(name, true), visible: true });
  }
  /** What a setting is set with: called that itself, or in the row with that title, as somebody who looks at the page has it. */
  private async control(roles: Role[], name: string): Promise<Locator> {
    const named = await this.of(roles, name);
    if ((await named.count()) > 0) return named;
    const front = await this.front();
    const within = (place: Locator): Locator =>
      roles
        .map((role) => place.getByRole(role))
        .reduce((one, other) => one.or(other))
        .filter({ visible: true });
    const titled = (rows: string, title: string): Locator =>
      front.locator(rows).filter({ has: this.page.locator(title).filter({ hasText: wordsOf(name, true) }) });
    // A row that folds open has rows of its own in it: the one of this name, and not the one around it.
    const own = titled(".setting, .pstp", "b").filter({ hasNot: this.page.locator(":is(.setting, .pstp) b").filter({ hasText: wordsOf(name, true) }) });
    const row = within(own.or(titled(".te-prop", "label, .te-prop-label")));
    if ((await row.count()) > 0) return row;
    // In a line of a rule, by the word it begins with: "From".
    const line = within(front.locator(".re-line").filter({ has: this.page.locator(".re-line-label").filter({ hasText: wordsOf(name, true) }) }));
    if ((await line.count()) === 1) return line;
    // By what an empty box says in it, or under the heading that has this name.
    const hint = front.getByPlaceholder(name).filter({ visible: true });
    if (roles.some((role) => BOXES.includes(role)) && (await hint.count()) > 0) return hint;
    // What has the name is a row of choices, and not another kind of thing below it.
    if (!roles.includes("radiogroup") && (await front.getByRole("radiogroup", { name: wordsOf(name, true) }).count()) > 0) return named;
    return within(front.getByRole("heading", { name, exact: true }).locator("xpath=following-sibling::*[1]"));
  }
  /** The only one there is, or an error that says what there is. */
  private async only(found: Locator, what: string, roles: Role[], where?: Locator): Promise<Locator> {
    const count = await found.count();
    if (count === 1) return found;
    if (count > 1 && !where) {
      // The page's own before the same one in the menu or in the player along the bottom.
      const own = found.and(this.page.locator("main *"));
      if ((await own.count()) === 1) return own;
    }
    const there = await this.names(roles, where);
    throw new Error(
      `${count === 0 ? "There is no" : `There are ${count} of`} ${what} in the ${this.name}. There ${there.length === 1 ? "is" : "are"}: ${there.join(" · ") || "none"}`,
    );
  }
  /** The lines of the menu that is open, as they look: "Allow (A)" with its key, and "Timeout: 1m, 10m" where some stand in one row. */
  /** The choices of the open menu this heading is over: each with its tick, and what stands beside it. */
  async ticksIn(name: string): Promise<{ name: string; ticked: "yes" | "no"; beside: string }[]> {
    const menu = this.page
      .getByRole("menu")
      .and(this.page.getByLabel(wordsOf(name, true)))
      .filter({ visible: true });
    const items = await menu.getByRole("menuitemcheckbox").all();
    return Promise.all(
      items.map(async (item) => ({
        name: squash(await item.locator(".grow").innerText()),
        ticked: (await item.getAttribute("aria-checked")) === "true" ? "yes" : "no",
        beside: (await item.locator(".hint").allInnerTexts()).map(squash).join(" "),
      })),
    );
  }
  async menuLines(): Promise<string[]> {
    const listed = this.page
      .getByRole("menuitem")
      .or(this.page.getByRole("menuitemcheckbox"))
      .or(this.page.getByRole("menuitemradio"))
      .filter({ visible: true });
    // "Send a test" is a small window of buttons, and a menu to whoever looks at it.
    const items = (await listed.count()) > 0 ? listed : this.page.locator("[role=dialog]:popover-open").getByRole("button").filter({ visible: true });
    const all = await items.evaluateAll((els) =>
      (els as unknown as (El & { closest(selector: string): El | null })[]).map((el) => {
        const group = el.closest("[role=group][aria-label]");
        const row = group?.getAttribute("aria-label") ?? "";
        const key = el.getAttribute("aria-keyshortcuts");
        const seen = el.innerText.replace(/\s+/g, " ").trim();
        // Under a heading they are one below another, each with a note of its own beside it: no row of buttons.
        const isUnder = [...(group?.querySelectorAll("[role^=menuitem]") ?? [])].some(
          (one) =>
            one.getBoundingClientRect().top > el.getBoundingClientRect().bottom - 1 || one.getBoundingClientRect().bottom < el.getBoundingClientRect().top + 1,
        );
        if (isUnder) return { row: "", name: [...el.querySelectorAll(".grow")][0]?.innerText.trim() ?? seen };
        if (row !== "") return { row, name: seen };
        const name = key && seen.endsWith(` ${key}`) ? `${seen.slice(0, -key.length - 1)} (${key})` : (el.getAttribute("aria-label") ?? seen);
        return { row, name };
      }),
    );
    return all.reduce<string[]>((lines, { row, name }, i) => {
      if (row !== "" && all[i - 1]?.row === row) lines.push(`${lines.pop()!}, ${name}`);
      else lines.push(row === "" ? name : `${row}: ${name}`);
      return lines;
    }, []);
  }
  /** What everything of these kinds is called; a very long name is cut, unless `whole`. */
  async names(roles: Role[], where?: Locator, whole = false): Promise<string[]> {
    const area = where ?? (await this.front());
    const all = roles
      .map((role) => area.getByRole(role))
      .reduce((one, other) => one.or(other))
      .filter({ visible: true });
    const names = await this.called(all);
    return whole ? names : names.map((name) => name.slice(0, 60));
  }
  private called(all: Locator): Promise<string[]> {
    return all.evaluateAll((elements) =>
      (elements as unknown as { getAttribute: (name: string) => string | null; innerText: string; labels?: { innerText: string }[] }[]).map((el) => {
        // A choice with a line under its name is called by the name alone.
        const { document } = globalThis as unknown as { document: { getElementById(id: string): { innerText: string } | null } };
        const by = el.innerText ? null : document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.innerText;
        return (el.getAttribute("aria-label") ?? by ?? (el.innerText || el.labels?.[0]?.innerText) ?? "?").replace(/\s+/g, " ").trim();
      }),
    );
  }
  /** The row, card, panel or part of the page these words are about: the smallest with them in it and what `has` looks for. */
  async thing(name: string, has?: Locator): Promise<Locator> {
    if (name in AROUND) return this.page.locator(AROUND[name]!);
    if (!has && name in PANIC && (await this.page.locator(PANIC[name]!).count()) === 1) return this.page.locator(PANIC[name]!);
    const area = await this.front();
    // A button of the web deck is a thing of its own.
    const key = this.keyCalled(name);
    if (!has && this.name === "deck" && (await key.count()) === 1) return key;
    const step = await this.stepCalled(name);
    if (step) return step;
    // The question in front, by what it asks.
    if (
      !has &&
      (await area
        .locator("h2")
        .and(this.page.getByRole("heading", { name: wordsOf(name, true) }))
        .count()) > 0 &&
      (await area.and(this.page.locator("dialog")).count()) > 0
    )
      return area;
    // "All" of "All 6": a choice that says how many there are of it.
    const counted = area
      .locator("select")
      .filter({ visible: true })
      .locator("option")
      .or(area.locator("[role=radio], [role=tab]").filter({ visible: true }))
      .filter({ hasText: new RegExp(`${wordsOf(name, true).source.replace(/\\s\*\$$/, "")}\\s+[\\d,]+\\s*$`) });
    if (!has && (await counted.count()) === 1) return counted;
    // An amount is in its boxes before it is in what is said of it elsewhere.
    const amounts = /^\d/.test(name) ? await this.rowOfBoxes(name, area, has) : null;
    if (amounts) return amounts;
    // From the page and not from what is in front: these are looked for inside each thing.
    const about = (whole: boolean): Locator => {
      const labelled = this.page.locator("[aria-label]").and(this.page.getByLabel(wordsOf(name, whole)));
      const things = area.locator(THING).filter({ visible: true });
      return things
        .filter({ has: this.page.getByText(wordsOf(name, whole)).filter({ visible: true }) })
        .or(things.filter({ has: labelled }))
        .or(things.and(labelled));
    };
    // In one place of it, in more words than those, or put together from more than one place: "Now:" and the song beside it.
    const together = (): Locator =>
      area
        .locator(THING)
        .filter({ visible: true })
        .filter({
          hasText: new RegExp(
            name
              .split(/\s+/)
              .map((word) => wordsOf(word).source)
              .join("\\s*"),
          ),
        });
    // What opened under a button in the top bar comes before the page behind it.
    const panel = this.page.locator("[role=dialog]:popover-open");
    if (!has && (await panel.and(this.page.getByLabel(wordsOf(name, true))).count()) === 1) return panel;
    const opened = panel.locator(THING).filter({ visible: true });
    // Each is called "Ko-fi: working", with the end of it for whoever hears the page.
    const inIt = opened.filter({ has: this.page.getByText(new RegExp(`^\\s*${wordsOf(name).source}\\s*(?::.*)?$`)) });
    if (!has && (await inIt.count()) === 1) return inIt;
    if (has && (await inIt.filter({ has }).count()) === 1) return inIt.filter({ has });
    for (const find of [() => about(true), () => about(false), together]) {
      let things = find();
      // A banner is whole in itself: what is around one has buttons that are not about it.
      if (has) things = things.filter({ has }).filter({ hasNot: this.page.locator(".banner").filter({ hasText: wordsOf(name) }) });
      if ((await things.count()) === 0) continue;
      // What a small picture of an alert is drawn with is in a shadow of its own, and no part of the page: there once it is drawn.
      const onThePage = things.and(this.page.locator("xpath=//*"));
      if ((await onThePage.count()) > 0) things = onThePage;
      // Those around it come before it in the page, so the last is the one inside the others; two apart from each other are a puzzle.
      const apart = async (among: Locator): Promise<number> =>
        among
          .last()
          .evaluate(
            (last, all) => (all as unknown as { contains: (el: unknown) => boolean }[]).filter((el) => !el.contains(last)).length,
            await among.elementHandles(),
          );
      const count = await apart(things);
      // The line a card or a question begins with is its heading: what they say is in the whole of it.
      if (count === 0) {
        const last = things.last();
        const headed = last
          .locator("xpath=self::*[contains(concat(' ', @class, ' '), ' row ')][h1 or h2 or h3]/..")
          .and(this.page.locator("dialog, section, .card"))
          // So is the line that says a group's name.
          .or(last.locator("xpath=..").and(this.page.getByRole("group", { name: wordsOf(name, true) })))
          // And the one that begins a source's card on the OBS page.
          .or(last.locator("xpath=..").and(this.page.locator(".conn-source")));
        return !has && (await headed.count()) === 1 ? headed : last;
      }
      // The page's own before the same name in the menu or in the player along the bottom.
      const own = things.and(this.page.locator("main *"));
      if ((await own.count()) > 0 && (await apart(own)) === 0) return own.last();
      // The line I chose in a list, before the part of the page that has opened for it.
      const chosen = own.filter({ has: this.page.locator("[aria-pressed=true], [aria-selected=true], [aria-current=true]") });
      if ((await chosen.count()) > 0 && (await apart(chosen)) === 0) return chosen.last();
      // The one line of a list, before the same name over what is shown beside the list.
      const lines = own.and(this.page.locator("li"));
      if ((await lines.count()) > 0 && (await apart(lines)) === 0) return lines.last();
      throw new Error(`There are ${count + 1} things about "${name}" in the ${this.name}`);
    }
    const its = await this.rowOfBoxes(name, area, has);
    if (its) return its;
    // An empty box, by what it asks for in grey: with what is round it.
    const box = area.getByPlaceholder(wordsOf(name)).filter({ visible: true });
    if (!has && (await box.count()) === 1) return box.locator("xpath=..");
    // The question I am asked, by what it asks: all that is said there is about it.
    const asking = this.page.locator("dialog:modal").last();
    if (!has && (await asking.count()) > 0 && (await asking.getByText(wordsOf(name, true)).filter({ visible: true }).count()) > 0) return asking;
    // One line of a menu that is open, with what it says beside its name.
    const item = this.page.getByRole("menuitem", { name: new RegExp(`^${wordsOf(name).source}`) }).filter({ visible: true });
    if (!has && (await item.count()) === 1) return item;
    // Else it is in the menu down the side.
    const inMenu = this.page
      .locator("#sidebar")
      .locator("button.nav-group, .nav-item")
      .filter({ visible: true, hasText: withNumber(name) });
    if (!has && (await inMenu.count()) === 1) return inMenu;
    throw new Error(`Nothing in the ${this.name} is about "${name}"${has ? " and has that in it" : ""}`);
  }
  /** A row by what stands in its boxes, as it reads with them: "100 to 999". */
  private async rowOfBoxes(name: string, area: Locator, has?: Locator): Promise<Locator | null> {
    const all = area.locator(ROW).filter({ visible: true, has: this.page.locator("input") });
    const boxed = has ? all.filter({ has }) : all;
    const read = await boxed.evaluateAll((rows) =>
      (rows as unknown as (El & { childNodes: Iterable<unknown> })[]).map((row) => {
        type Part = { nodeType: number; textContent: string; value?: string; tagName?: string; childNodes: Iterable<Part> };
        const words = (part: Part): string =>
          part.nodeType === 3 ? part.textContent : part.tagName === "INPUT" ? part.value! : [...part.childNodes].map(words).join(" ");
        return words(row as unknown as Part).replace(/\s+/g, " ");
      }),
    );
    const its = read.flatMap((words, i) => (new RegExp(`(?<![\\d,.])${wordsOf(name).source}(?![\\d,.])`).test(words) ? [i] : []));
    return its.length === 1 ? boxed.nth(its[0]!) : null;
  }
  button(name: string, where?: Locator): Promise<Locator> {
    return this.of(PRESSED, name, where);
  }

  // ------------------------------------------------------------ doing

  /** The menu that is open, if one is: what it offers comes before a button of the same name behind it. */
  private async openMenu(name: string): Promise<Locator | undefined> {
    const menu = this.page.getByRole("menu").filter({ visible: true }).last();
    if ((await menu.count()) === 0) return undefined;
    return (await (await this.of(PRESSED, name, menu)).count()) > 0 ? menu : undefined;
  }
  async menuOffers(name: string): Promise<boolean> {
    return (await this.openMenu(name)) !== undefined;
  }
  /** The row or part these words are about, with this button in it. */
  thingWith(on: string, button: string): Promise<Locator> {
    const { page } = this;
    const named = { name: wordsOf(button) };
    const titled = page.locator("button").and(page.getByTitle(wordsOf(button, true)));
    // Its word on the button, whatever longer name it has for a screen reader.
    const written = page.locator("button, a").filter({ hasText: wordsOf(button, true) });
    return this.thing(on, page.getByRole("button", named).or(page.getByRole("link", named)).or(titled).or(written));
  }
  /** `times`: that many presses, with no time between them. */
  async press(name: string, on?: string, times = 1): Promise<void> {
    // The three dots at the end of a row: they have a longer name for a screen reader.
    if (name === "…" && on !== undefined) return this.openMenuOf(on);
    const tile = on === undefined ? null : await this.besideTile(on);
    if (tile) {
      await this.tap(await this.only(await this.of(PRESSED, name, tile), `button "${name}" about "${on}"`, PRESSED, tile));
      return this.world.moment();
    }
    if (on === "the menu") await this.unfoldMenuTo(name);
    // "Set up" beside "Theme", for whoever hears the page, is called "Set up Theme".
    const both = on === undefined ? null : this.named(await this.front(), PRESSED, `${name} ${on}`, true);
    if (both && (await both.count()) === 1) {
      for (let i = 0; i < times; i++) await this.tap(both);
      return this.world.moment();
    }
    const where = on === undefined ? await this.openMenu(name) : await this.thingWith(on, name);
    // Where each row has one of its own, it is called after its row: "Change Links".
    const own = on === undefined ? null : this.named(where ?? (await this.front()), PRESSED, `${name} ${on}`, true);
    const it = await this.only(
      own && (await own.count()) === 1 ? own : await this.of(PRESSED, name, where),
      `"${name}" to press${on === undefined ? "" : ` on "${on}"`}`,
      PRESSED,
      where,
    );
    await this.tap(it);
    // The hand stays where it is, whatever the button says or is by then.
    for (let i = 1; i < times; i++) {
      await this.page.mouse.down();
      await this.page.mouse.up();
    }
    await this.world.moment();
  }
  /** The group of the Studio's menu this page is in may be folded. */
  private async unfoldMenuTo(name: string): Promise<void> {
    const group = this.page.locator("#sidebar [data-group]").filter({ has: this.page.locator("li").filter({ hasText: wordsOf(name, true) }) });
    const folded = group.locator("button[aria-expanded=false]");
    if ((await folded.count()) === 1) await folded.click();
  }
  /** Opens the part of the page this setting is folded away in, if it is. */
  private async unfoldTo(name: string): Promise<void> {
    if ((await (await this.control([...BOXES, ...SWITCHES, "slider", "radiogroup"], name)).count()) > 0) return;
    const part = this.page
      .locator("[id][hidden]")
      .filter({ has: this.page.locator("label, b, legend").filter({ hasText: wordsOf(name, true) }) })
      .last();
    if ((await part.count()) !== 1) return;
    const folds = this.page.locator(`button[aria-expanded=false][aria-controls="${await part.getAttribute("id")}"]`);
    if ((await folds.count()) === 1) await folds.click();
  }
  /** Where a person presses it: a choice drawn as a card is pressed on the card, which its own round button is hidden in. */
  private async tap(it: Locator): Promise<void> {
    // Still at work on the press before.
    for (let i = 0; i < 20 && (await it.getAttribute("aria-busy")) === "true"; i++) await this.world.time.advance(100);
    const card = it.locator("xpath=self::input[@type='radio' or @type='checkbox']/ancestor::label[1]");
    await ((await card.count()) === 1 ? card : it).click();
  }
  /** Twice, as quickly as a mouse can: a button, or whatever goes by that name. */
  async doublePress(name: string): Promise<void> {
    const pressed = await this.of(PRESSED, name, await this.openMenu(name));
    await ((await pressed.count()) === 1 ? pressed : await this.thing(name)).dblclick();
    await this.world.moment();
  }
  /** The arrow a row begins with, which opens it where it is. */
  async pressArrow(name: string): Promise<void> {
    await (await this.thing(name, this.page.locator("button"))).locator("button").first().click();
    await this.world.moment();
  }
  /** A folder of animations has what is known of one beside its tiles, once its tile is picked. Null where it is no tile. */
  private async besideTile(name: string): Promise<Locator | null> {
    const tile = (await this.front())
      .locator("button.af-tile")
      .filter({ visible: true })
      .filter({ has: this.page.locator("b").filter({ hasText: wordsOf(name, true) }) });
    if ((await tile.count()) !== 1 || (await tile.getAttribute("aria-pressed")) === null) return null;
    if ((await tile.getAttribute("aria-pressed")) === "false") {
      await this.tap(tile);
      await this.world.moment();
    }
    const about = this.page.locator(".af-about").filter({ visible: true });
    return (await about.count()) === 1 ? about : null;
  }
  /** Picks it: a tab, a card or a choice there is to press, or one in the only list on the page that has it. */
  async choose(name: string): Promise<void> {
    if (HEX.test(name) && !(await this.offers(name))) {
      // In the computer's own window for a colour, which the button that was pressed opened.
      const picker = this.page.locator("button:focus").locator("xpath=following-sibling::input[@type='color'][1]");
      await this.pickColour(await this.only(picker, "window for a colour", PRESSED), name);
      return;
    }
    // A file or a picture that is picked by its own name: not the buttons about it ("Play Whoosh").
    const picked = (await this.front())
      .locator("button.card[aria-pressed], .item button[aria-pressed], button.af-tile")
      .filter({ visible: true })
      .filter({ has: this.page.getByText(wordsOf(name, true)) });
    if ((await picked.count()) === 1) {
      await this.tap(picked);
      return this.world.moment();
    }
    if ((await (await this.of(PRESSED, name, await this.openMenu(name))).count()) > 0) return this.press(name);
    // "Off 2" says how many there are, too.
    const counted = new RegExp(`${wordsOf(name, true).source.replace(/\\s\*\$$/, "")}(?:\\s+[\\d,]+)?\\s*$`);
    const lists = (await this.front())
      .locator("select")
      .filter({ visible: true })
      .filter({ has: this.page.locator("option").filter({ hasText: counted }) });
    if ((await lists.count()) !== 1) return this.press(name);
    await lists.selectOption(
      await lists
        .locator("option")
        .filter({ hasText: counted })
        .first()
        .evaluate((el) => (el as unknown as { value: string }).value),
    );
    await this.world.moment();
  }
  /** The browser's own window for a colour is no page: what is picked in it comes as this does. */
  private async pickColour(picker: Locator, colour: string): Promise<void> {
    await picker.evaluate((el, value) => {
      const box = el as unknown as { dispatchEvent(event: unknown): void };
      const page = globalThis as unknown as { HTMLInputElement: { prototype: object }; Event: new (type: string, init: object) => unknown };
      // React has a setter of its own on the box itself.
      Object.getOwnPropertyDescriptor(page.HTMLInputElement.prototype, "value")!.set!.call(box, value);
      for (const type of ["input", "change"]) box.dispatchEvent(new page.Event(type, { bubbles: true }));
    }, colour);
    await this.world.moment();
  }
  /** A colour: one of those offered for it, any other in the computer's own window, or typed. False: this takes none. */
  private async setColour(name: string, colour: string): Promise<boolean> {
    const group = await this.control(["group"], name);
    const row = (await group.count()) === 1 ? group : (await this.front()).locator(".te-prop").filter({ has: this.page.getByText(name, { exact: true }) });
    if ((await row.count()) !== 1) return false;
    const offered = row.getByRole("button", { name: new RegExp(`^Use ${colour}$`, "i") });
    if ((await offered.count()) === 1) {
      await offered.click();
      await this.world.moment();
      return true;
    }
    if ((await group.count()) === 1 && (await group.locator("input[type=color]").count()) === 1) {
      await this.pickColour(group.locator("input[type=color]"), colour);
      return true;
    }
    const box = row.getByRole("textbox");
    if ((await box.count()) !== 1) return false;
    await box.fill(colour);
    await this.key("Tab");
    return true;
  }
  /** Opens what a page lists by its name there, which leads to a page of its own. */
  async open(name: string): Promise<void> {
    const links = this.page
      .getByRole("main")
      .getByRole("link", { name: wordsOf(name) })
      .filter({ visible: true });
    // "Cosy building", and not "Cosy building (copy)".
    const exactly = links.filter({ has: this.page.getByText(wordsOf(name, true)) });
    await (await this.only((await exactly.count()) > 0 ? exactly : links, `"${name}" to open`, ["link"])).click();
    await this.world.moment();
  }
  /** Opens the "…" menu of a row, a card or the page of that name. */
  async openMenuOf(name: string): Promise<void> {
    const more = this.page.locator("button[aria-haspopup=menu]");
    // By its own name for a screen reader, where that says whose it is: a row of the same name, or the menu at the side, is not it.
    const its = more
      .filter({ visible: true })
      .and(this.page.getByLabel(new RegExp(`^(?:More for ${wordsOf(name).source}|${wordsOf(name).source} panel options)$`)));
    if ((await its.count()) === 1) {
      await its.click();
      return this.world.moment();
    }
    // Straight after a button of that name: "New command", and then its "…".
    const beside = (await this.of(["button", "link"], name)).locator("xpath=following-sibling::*[1]/descendant-or-self::button[@aria-haspopup='menu']");
    if ((await beside.count()) === 1) {
      await beside.click();
      return this.world.moment();
    }
    const where =
      (await this.besideTile(name)) ??
      (await this.thing(name, more).catch(async (err: unknown) => {
        // On a thing's own page its menu is beside its name, at the top.
        const own = this.page
          .getByRole("button", { name: wordsOf(name) })
          .and(more)
          .filter({ visible: true });
        if ((await own.count()) === 1) return own.locator("..");
        const head = this.page
          .locator("header, .page-head, .row")
          .filter({ has: this.page.getByRole("heading", { name: wordsOf(name, true) }) })
          .filter({ has: more });
        if ((await head.count()) > 0) return head.last();
        throw err;
      }));
    // A row has one at its end; what opens something else is said by its own name.
    await where.locator("button[aria-haspopup=menu]").filter({ visible: true }).last().click();
    await this.world.moment();
  }
  /** What the open menu offers, and whether each is ticked. */
  async menu(): Promise<Map<string, "yes" | "no">> {
    const items = this.page.getByRole("menu").filter({ visible: true }).last().locator("[role^=menuitem]");
    return new Map(
      await items.evaluateAll((all) =>
        (all as unknown as El[]).map((el) => [el.innerText.replace(/\s+/g, " ").trim(), el.getAttribute("aria-checked") === "true" ? "yes" : "no"] as const),
      ),
    );
  }
  /** Whether the small window, menu or question of this name is there now. */
  async isOpen(name: string): Promise<boolean> {
    // The browser draws the choices of such a list itself, outside the page.
    const list = this.page.locator("select:open").filter({ visible: true });
    if ((await list.and(this.page.getByLabel(wordsOf(name, true))).count()) > 0) return true;
    return (
      (await this.page
        .locator("dialog, [role=dialog], [role=menu]")
        .filter({ visible: true })
        .and(this.page.getByLabel(wordsOf(name, true)))
        .count()) > 0
    );
  }
  async chooseInMenuOf(choice: string, name: string): Promise<void> {
    // A list that stays open while its choices are ticked is no menu to a screen reader.
    const list = (await this.front())
      .getByRole("button", { name: wordsOf(name, true) })
      .and(this.page.locator("[aria-expanded]:not([aria-haspopup=menu])"))
      .filter({ visible: true });
    // A panel of the same name as an icon beside the dashboard, which opens no list of choices.
    const isPanel = (await this.page.getByRole("button", { name: `${name} panel options`, exact: true }).count()) > 0;
    if (!isPanel && (await list.count()) === 1) {
      if ((await list.getAttribute("aria-expanded")) === "false") await this.press(name);
      return this.press(choice);
    }
    await this.openMenuOf(name);
    const menu = this.page.getByRole("menu").filter({ visible: true }).last();
    if ((await menu.count()) === 0) throw new Error(`No menu opened for "${name}"`);
    await (await this.only(await this.of(PRESSED, choice, menu), `choice "${choice}" in the menu of "${name}"`, PRESSED, menu)).click();
    await this.world.moment();
  }
  async pointAt(name: string, where?: Locator): Promise<void> {
    const area = where ?? (await this.front());
    // Not the words that are only for a screen reader; and a folder of that name before a heading that says the same.
    const seen = area.getByText(wordsOf(name)).filter({ visible: true }).and(this.page.locator(":not(.sr-only)"));
    const folder = seen.and(this.page.locator(".path-text-name"));
    // "128 viewers", the number and its word each by itself: what has a tip, and says no more than that.
    const both = new RegExp(
      `^\\s*${name
        .split(/\s+/)
        .map((word) => wordsOf(word).source)
        .join("\\s*")}\\s*$`,
      "i",
    );
    const tipped = area.locator("[title]").filter({ visible: true, hasText: both });
    const it = (await folder.count()) > 0 ? folder : (await seen.count()) > 0 ? seen : tipped;
    const what =
      (await it.count()) > 0 ? it.first() : await this.only(await this.of([...PRESSED, "img"], name, where), `"${name}" to point at`, PRESSED, where);
    this.menuWidth = await this.menuIsWide();
    await what.hover();
    // A tip comes up after the mouse has rested a while.
    await this.world.time.advance(1_000);
  }
  /** How wide the open menu was just before the mouse went to something. */
  menuWidth: number | null = null;
  async menuIsWide(): Promise<number | null> {
    const menu = this.page.getByRole("menu").filter({ visible: true }).last();
    return (await menu.count()) === 0 ? null : (await menu.boundingBox())!.width;
  }
  /** Presses it and doesn't let go, or lets go of what is held. */
  async hold(name: string, down: boolean): Promise<void> {
    if (this.name === "deck")
      return this.finger(down ? centre(await this.box(await this.only(await this.of(PRESSED, name), `"${name}" to hold`, PRESSED))) : null);
    const grips = this.page.locator("[draggable=true]");
    if (!down) await this.page.mouse.up();
    else if ((await grips.filter({ visible: true }).count()) > 0 && (await (await this.of(PRESSED, name)).count()) !== 1) {
      // A row, by its grip: a browser takes it up once the mouse has moved.
      const grip = (await this.thing(name, grips)).locator(grips).first();
      await grip.hover();
      await this.page.mouse.down();
      const { x, y, width, height } = await this.box(grip);
      await this.page.mouse.move(x + width / 2 + 8, y + height / 2 + 8, { steps: 3 });
    } else {
      await (await this.only(await this.of(PRESSED, name), `"${name}" to hold`, PRESSED)).hover();
      await this.page.mouse.down();
    }
    await this.world.moment();
  }
  /** My fingers on it, where each is now; or none. */
  async finger(...at: (Spot | null)[]): Promise<void> {
    this.touch ??= await this.page.context().newCDPSession(this.page);
    const touchPoints = at.flatMap((spot, id) => (spot ? [{ ...spot, id }] : []));
    const down = this.fingersDown;
    this.fingersDown = touchPoints.length;
    const type = touchPoints.length > down ? "touchStart" : touchPoints.length < down ? "touchEnd" : "touchMove";
    await this.touch.send("Input.dispatchTouchEvent", { type, touchPoints });
    await this.world.moment();
  }
  /** A finger is on it: what is held goes on while time does. */
  get isTouched(): boolean {
    return this.fingersDown > 0;
  }
  private touch: CDPSession | null = null;
  private fingersDown = 0;
  /** Lets go of what is held over the upper half of this row. */
  async letGoAbove(name: string): Promise<void> {
    const box = (await (await this.thing(name)).boundingBox())!;
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 4, { steps: 5 });
    await this.world.time.settle();
    await this.page.mouse.up();
    await this.world.moment();
  }
  /** When a slider was last taken hold of. */
  heldAt = 0;
  /** Takes a slider by its knob, moves it to what then says this, and keeps hold of it. */
  async holdSlider(name: string, to: string): Promise<void> {
    this.heldAt = this.world.time.now();
    const slider = await this.only(await this.control(["slider"], name), `slider "${name}"`, ["slider"]);
    await slider.scrollIntoViewIfNeeded();
    const box = (await slider.boundingBox())!;
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await this.page.mouse.down();
    let [low, high] = [box.x, box.x + box.width];
    // Halving what is left each time: a pixel is less than a second of a song, or as near as a hand gets.
    while (high - low > 0.5 && !saysIt(await this.setting(name), to)) {
      const middle = (low + high) / 2;
      await this.page.mouse.move(middle, box.y + box.height / 2);
      if (amount(await this.setting(name)) < amount(to)) low = middle;
      else high = middle;
    }
    await this.world.moment();
  }
  /** Holds a slider and moves it to every place it can stand in on the way there, as a slow hand does, and lets go. */
  async dragSlider(name: string, to: string): Promise<void> {
    const slider = await this.only(await this.control(["slider"], name), `slider "${name}"`, ["slider"]);
    await slider.scrollIntoViewIfNeeded();
    const box = (await slider.boundingBox())!;
    const { from, steps } = await slider.evaluate((el) => {
      const { min, max, step, value } = el as unknown as Record<"min" | "max" | "step" | "value", string>;
      return { from: (Number(value) - Number(min)) / (Number(max) - Number(min)), steps: (Number(max) - Number(min)) / Number(step) };
    });
    // The middle of its knob goes from half a knob in from one end to half a knob in from the other.
    const at = (part: number): number => box.x + box.height / 2 + part * (box.width - box.height);
    const [y, way] = [box.y + box.height / 2, amount(await this.setting(name)) < amount(to) ? 1 : -1];
    await this.page.mouse.move(at(from), y);
    await this.page.mouse.down();
    for (let part = from; !saysIt(await this.setting(name), to); part += way / steps) {
      if (part < -0.01 || part > 1.01) throw new Error(`"${name}" never says "${to}": it is at "${await this.setting(name)}"`);
      await this.page.mouse.move(at(part), y);
      await this.world.time.advance(50);
    }
    await this.page.mouse.up();
  }
  /** Where the edge between two panels of the dashboard is, across the page. */
  async edgeAt(one: string, other: string): Promise<number> {
    const box = (await (await this.edge(one, other)).boundingBox())!;
    return box.x + box.width / 2;
  }
  private edge(one: string, other: string): Promise<Locator> {
    // "Edge between Chat and the column with Music, OBS and Activity".
    const name = new RegExp(`^Edge between .*${wordsOf(one).source}.* and .*${wordsOf(other).source}`);
    const found = this.page.getByRole("separator", { name }).filter({ visible: true });
    return this.only(found, `edge between "${one}" and "${other}"`, ["separator"]);
  }
  /** Takes hold of the edge between two panels, moves the pointer this far to the right, and lets go. */
  async dragEdge(one: string, other: string, right: number): Promise<void> {
    const box = (await (await this.edge(one, other)).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + right, y, { steps: 5 });
    await this.page.mouse.up();
  }
  /** Where the page shows what something will look or read like: the part called "Preview", or "In chat". */
  async preview(): Promise<Locator> {
    const shown = this.page.getByRole("complementary", { name: /^(Preview|In chat)$/ }).filter({ visible: true });
    if ((await shown.count()) !== 1) throw new Error(`There are ${await shown.count()} previews in the ${this.name}`);
    return shown;
  }
  /** Whether the part of the page these words are about can be switched. */
  async hasSwitch(name: string): Promise<boolean> {
    if ((await (await this.control(SWITCHES, name)).count()) > 0) return true;
    const about = await this.thing(name);
    return (await about.getByRole("switch").or(about.getByRole("checkbox")).filter({ visible: true }).count()) > 0;
  }
  /** A row by its place in its list, counted from 1. A long list has only the rows in sight: it is scrolled there. */
  private async rowAt(place: number): Promise<Locator> {
    const row = this.page
      .locator(`[aria-posinset="${place}"]`)
      .filter({ visible: true })
      .filter({ has: this.page.getByRole("checkbox") });
    const some = this.page
      .locator("[aria-posinset]")
      .filter({ visible: true })
      .filter({ has: this.page.getByRole("checkbox") });
    for (let before = ""; (await row.count()) === 0;) {
      const now = (await some.last().getAttribute("aria-posinset")) ?? "";
      if (now === before) throw new Error(`The list ends at ${now || "nothing"}`);
      before = now;
      await some.last().hover();
      await this.page.mouse.wheel(0, 200);
      await this.world.time.advance(100);
    }
    return row;
  }
  /** Ticks the rows from the first to the last, counted from 1: the first with a press, the last with Shift held. */
  async tickRows(first: number, last: number): Promise<void> {
    await (await this.rowAt(first)).getByRole("checkbox").click();
    if (last !== first) await (await this.rowAt(last)).getByRole("checkbox").click({ modifiers: ["Shift"] });
    await this.world.moment();
  }
  /** To the next thing with Tab, which has to be this one. */
  async tabTo(name: string): Promise<void> {
    await this.key("Tab");
    if (!(await this.isKeyboardOn(name))) throw new Error(`After Tab the keyboard is not on "${name}" but on: ${await this.focus()}`);
  }
  /** Moves the keyboard to it: Tab from one thing to the next, and the arrows inside a list that is one stop. */
  async goWithKeyboard(name: string): Promise<void> {
    let before = "";
    // Once round everything, and what is left of a list of its own.
    const round = (await this.page.locator(USED).count()) * 2 + 20;
    for (let steps = 0; steps < round; steps++) {
      const now = await this.focus();
      if (await this.isKeyboardOn(name, now)) return this.world.moment();
      // Rows that are each a stop of their own have nothing for the arrows; on a grip they would move what it holds, on a choice change it.
      const inList = await this.page.evaluate((row) => {
        const own = (globalThis as unknown as { document: { activeElement: El | null } }).document.activeElement?.closest(row);
        const isChoice = [...(own?.querySelectorAll("select:focus") ?? [])].length > 0;
        const grips = [...(own?.parentElement?.querySelectorAll("button") ?? [])].filter((el) => /^Move /.test(el.getAttribute("aria-label") ?? ""));
        return own != null && !isChoice && grips.filter((el) => el.tabIndex >= 0).length < 2;
      }, ROW);
      const arrows = inList && now !== before;
      await this.page.keyboard.press(arrows ? "ArrowDown" : "Tab");
      await this.world.time.settle();
      before = now;
    }
    throw new Error(`The keyboard never got to "${name}". It is on: ${await this.focus()}`);
  }
  /**
   * Once round everything there is to press, tick, choose from or type in, with Tab. Gives what it never came to, or came to before something
   * that is read earlier. In a list or a row of choices that is one stop, the arrows go on from it: one of them stands for all.
   */
  async notByKeyboard(): Promise<string[]> {
    const front = await (await this.front()).elementHandle();
    const names = await this.page.evaluate(
      ([front, used, groups]) => {
        type It = El & { disabled?: boolean; type?: string; name?: string; checkVisibility(options: object): boolean };
        const all = [...(front as unknown as El).querySelectorAll(used)] as It[];
        const things = all.filter((el) => {
          const { width, height } = el.getBoundingClientRect();
          return (
            el.checkVisibility({ visibilityProperty: true }) &&
            width > 0 &&
            height > 0 &&
            !el.disabled &&
            // One as big as the canvas is chosen in the list of widgets: on the canvas it covers the others.
            !el.matches(".ol-whole[tabindex='-1']") &&
            !el.closest("[aria-hidden=true], [inert], fieldset:disabled")
          );
        });
        const stop = (el: It): unknown => (el.type === "radio" && el.name ? `radio ${el.name}` : (el.closest(groups) ?? el));
        Object.assign(globalThis, { showstewardStops: things.map(stop), showstewardStopOf: stop });
        return things.map((el) =>
          (el.getAttribute("aria-label") ?? (el.innerText || el.getAttribute("title") || el.getAttribute("name") || el.tagName)).replace(/\s+/g, " ").trim(),
        );
      },
      [front, USED, ONE_STOP] as const,
    );
    if (names.length === 0) throw new Error(`There is nothing to press in the ${this.name}`);
    const at = (): Promise<number> =>
      this.page.evaluate((used) => {
        const { document, showstewardStops, showstewardStopOf } = globalThis as unknown as {
          document: { activeElement: El | null };
          showstewardStops: unknown[];
          showstewardStopOf: (el: El) => unknown;
        };
        const on = document.activeElement?.closest(used);
        return on ? showstewardStops.indexOf(showstewardStopOf(on)) : -1;
      }, USED);
    const been: number[] = [];
    for (let steps = 0; steps < names.length * 2 + 20; steps++) {
      await this.page.keyboard.press("Tab");
      await this.world.time.settle();
      const now = await at();
      if (now >= 0 && now === been[0]) break;
      if (now >= 0 && now !== been.at(-1)) been.push(now);
    }
    const stops = await this.page.evaluate(() => {
      const { showstewardStops } = globalThis as unknown as { showstewardStops: unknown[] };
      return showstewardStops.map((stop) => showstewardStops.indexOf(stop));
    });
    const never = names.filter((_, i) => !been.includes(stops[i]!)).map((name) => `never: ${name}`);
    // Round again from the top is no step back.
    const first = been.indexOf(Math.min(...been));
    const inTurn = [...been.slice(first), ...been.slice(0, first)];
    return [...never, ...inTurn.flatMap((now, i) => (i > 0 && now < inTurn[i - 1]! ? [`too late: ${names[now]}`] : []))];
  }
  /** What a screen reader has no name for: it would say only "button". */
  async nameless(): Promise<string[]> {
    const said = await (await this.front()).ariaSnapshot();
    return said.split("\n").filter((line) => NAMELESS.test(line));
  }
  async size(wide: number, high: number): Promise<void> {
    if (await this.world.windows.resizes(this.name, wide, high)) return this.world.moment();
    const [width, height] = [Math.round(wide / this.larger), Math.round(high / this.larger)];
    const now = this.page.viewportSize();
    if (now?.width === width && now.height === height) return;
    // It has the size before it is told so, with its next frame. Until then it is at rest, drawn for the size it had.
    const told = await this.page.evaluateHandle(() => {
      const page = globalThis as unknown as { addEventListener(what: "resize", heard: () => void, how: { once: true }): void };
      return { heard: new Promise<void>((resolve) => page.addEventListener("resize", resolve, { once: true })) };
    });
    await this.page.setViewportSize({ width, height });
    await told.evaluate(({ heard }) => heard);
    await this.world.moment();
  }
  /** Everything on it is drawn this much larger: a window as large as before has less room for it by as much. */
  async zoom(larger: number): Promise<void> {
    const { width, height } = this.page.viewportSize()!;
    const by = this.larger / larger;
    this.larger = larger;
    if (Math.abs(by - 1) > 0.001) await this.page.setViewportSize({ width: Math.round(width * by), height: Math.round(height * by) });
  }
  private larger = 1;
  /** Answers the question in front. */
  async answer(name: string): Promise<void> {
    if ((await this.page.locator("dialog:modal").count()) === 0) throw new Error(`Nothing is asked in the ${this.name}`);
    // It takes no press as it opens, and nobody has read it by then.
    if ((await this.page.locator("dialog:modal[data-settling]").count()) > 0) await this.world.moment();
    await this.press(name);
  }
  /** `row`: one of several rows that each have it. */
  async turn(name: string, on: boolean, row?: string): Promise<void> {
    const button = (await this.of(["button"], name)).and(this.page.locator("[aria-pressed]"));
    // A button that stays in is one too.
    const isButton = !row && (await button.count()) === 1;
    const it = isButton
      ? button
      : row
        ? (await this.thing(row)).getByRole("switch", { name: wordsOf(name) })
        : await this.only(await this.control(SWITCHES, name), `switch "${name}"`, SWITCHES);
    if ((isButton ? (await it.getAttribute("aria-pressed")) === "true" : await it.isChecked()) === on)
      throw new Error(`"${name}" is ${on ? "on" : "off"} already`);
    await this.tap(it);
    await this.world.moment();
  }
  /** "HTML, line 5": the box, and where that line is in it. */
  private async lineOf(name: string): Promise<{ box: Locator; from: number; to: number } | null> {
    const [, code, line] = /^(HTML|CSS), line (\d+)$/.exec(name) ?? [];
    if (!code) return null;
    const box = this.page.getByRole("textbox", { name: code, exact: true }).filter({ visible: true });
    const lines = (await box.inputValue()).split("\n");
    const from = lines.slice(0, Number(line) - 1).join("\n").length + (line === "1" ? 0 : 1);
    return { box, from, to: from + (lines[Number(line) - 1] ?? "").length };
  }
  /** The whole of what a box has in it. */
  async valueOf(box: string): Promise<string> {
    return (await this.only(await this.control(BOXES, box), `box "${box}"`, BOXES)).inputValue();
  }
  async goTo(place: number, box: string, to = place): Promise<void> {
    const it = await this.only(await this.control(BOXES, box), `box "${box}"`, BOXES);
    await it.focus();
    await it.evaluate((el, [from, to]) => (el as unknown as { setSelectionRange(from: number, to: number): void }).setSelectionRange(from!, to!), [place, to]);
  }
  async field(name: string): Promise<Locator> {
    const words = await this.boxOfStep(name);
    if (words) return words;
    return this.only(await this.control(BOXES, name), `box "${name}"`, BOXES);
  }
  async type(words: string, box: string): Promise<void> {
    const line = await this.lineOf(box);
    if (line) {
      await this.goTo(line.from, box.split(",")[0]!, line.to);
      await this.page.keyboard.type(words);
      return this.world.moment();
    }
    const it = await this.field(box);
    await it.click();
    await it.press("ControlOrMeta+a");
    if (words === "") await this.page.keyboard.press("Delete");
    else await this.page.keyboard.type(words);
    this.typed.set(box, words);
    await this.world.moment();
  }
  /** What I have copied elsewhere, put in the box in place of what it had: the box hears of it as the browser tells it. */
  async paste(words: string, box: string): Promise<void> {
    const it = await this.field(box);
    await it.click();
    await it.press("ControlOrMeta+a");
    await it.evaluate((el, words) => {
      const page = globalThis as unknown as {
        DataTransfer: new () => { setData(type: string, data: string): void };
        ClipboardEvent: new (type: string, init: object) => { defaultPrevented: boolean };
        document: { execCommand(what: string, asks: boolean, value: string): void };
      };
      const clipboardData = new page.DataTransfer();
      clipboardData.setData("text/plain", words);
      const pasted = new page.ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
      (el as unknown as { dispatchEvent(event: unknown): void }).dispatchEvent(pasted);
      if (!pasted.defaultPrevented) page.document.execCommand("insertText", false, words);
    }, words);
    await this.world.moment();
  }
  /** Clicks in the box, just after these words in it. */
  async goAfter(words: string, box: string): Promise<void> {
    const it = await this.only(await this.control(BOXES, box), `box "${box}"`, BOXES);
    const at = (await it.inputValue()).indexOf(words);
    if (at < 0) throw new Error(`"${words}" isn't in "${box}"`);
    await it.click();
    // A long box takes seconds to walk through with the arrow keys.
    await it.evaluate((el, to) => (el as unknown as { setSelectionRange(from: number, to: number): void }).setSelectionRange(to, to), at + words.length);
  }
  /** Writes this in the place of those words, and leaves the rest of the box as it is. */
  async change(words: string, to: string, box: string): Promise<void> {
    await this.goAfter(words, box);
    for (let i = 0; i < words.length; i++) await this.page.keyboard.press("Backspace");
    await this.page.keyboard.type(to);
    await this.world.moment();
  }
  /** "Alt + Up, Alt + Up": one after the other, with no time between. */
  /** `times`: that often in a row, as while it is held down. */
  async key(keys: string, times = 1): Promise<void> {
    for (const one of Array.from({ length: times }, () => keys.split(/,\s+/)).flat())
      await this.page.keyboard.press(
        one
          .replace(/ ?\+ ?/g, "+")
          .replace(/\bCtrl\b/g, "ControlOrMeta")
          .replace(/\b(?:Command|Windows)\b/g, "Meta")
          .replace(/\bEsc$/, "Escape")
          .replace(/\bPage (Up|Down)$/, "Page$1")
          .replace(/\b(Up|Down|Left|Right)( arrow)?$/, "Arrow$1"),
      );
    await this.world.moment();
  }
  /** Presses it on a row, from the grip of one that can be moved, as somebody does who got there with the keyboard. */
  async keyOn(keys: string, name: string): Promise<void> {
    const grips = this.page.locator("[draggable=true]");
    await (await this.thing(name, grips)).locator(grips).first().focus();
    await this.key(keys);
  }
  /** Sets a slider, a list or a set of choices to what it would then say: "30%", "4 s", "On stream only". */
  /** How the Appearance page was drawn before I last set something there: its preview, and the page itself. */
  drawnBefore: Drawn[] = [];
  /** Sets a slider, a list or a set of choices. `of`: the part of the page it is in, where there is more than one of that name. */
  async set(name: string, to: string, of?: string): Promise<void> {
    if (this.isOnPage("Appearance")) this.drawnBefore = await this.drawnParts();
    await this.unfoldTo(name);
    const words = await this.boxOfStep(name);
    if (words) {
      await words.fill(to);
      return this.key("Tab");
    }
    if (/^(?:on|off)$/.test(to)) {
      const switched = await this.control(SWITCHES, name);
      if ((await switched.count()) === 1) return (await switched.isChecked()) === (to === "on") ? undefined : this.turn(name, to === "on");
    }
    // The list "Sound", and not the slider for how loud it is beside it.
    const isBox = (await this.named(await this.front(), BOXES, name, true).count()) === 1;
    const slider = await this.control(["slider"], name);
    if (!isBox && (await slider.count()) === 1) {
      if (await this.clickAlong(slider, name, amount(to))) return this.world.moment();
      await slider.focus();
      const from = await this.setting(name);
      // One at "Off" or "None" is at its lowest.
      const { value, ...along } = await slider.evaluate((el) => {
        const [least, most, step] = ["min", "max", "step"].map((of) => Number((el as unknown as El).getAttribute(of)));
        return { value: (el as unknown as { value?: string }).value, tenth: Math.max((most! - least!) / 10, step || 1) };
      });
      // A tenth of the way at a time while there is that much to go, where its words are the slider's own number.
      const far = to.endsWith("%") && value === String(amount(from)) ? along.tenth : Infinity;
      const isDown = amount(from) > amount(to) || Number.isNaN(amount(to));
      for (let before = "", now = from; !saysIt(now, to) && now !== before;) {
        before = now;
        const step = Math.abs(amount(now) - amount(to)) >= far ? "Page" : "Arrow";
        await this.page.keyboard.press(step === "Page" ? (isDown ? "PageDown" : "PageUp") : isDown ? "ArrowLeft" : "ArrowRight");
        now = await this.setting(name);
      }
      await this.world.moment();
      return this.is(name, to);
    }
    const colour = HEX.test(to) ? to : COLOURS[to];
    if (colour && (await this.setColour(name, colour))) return;
    const every = await this.control(["combobox"], name);
    const lists = of ? every.and(this.page.getByRole("region", { name: of, exact: true }).getByRole("combobox")) : every;
    // On a theme's page the whole theme's comes before the same one of its parts.
    const list = (await lists.and(this.page.locator(".th-set *")).count()) > 1 ? lists.first() : lists;
    // A box with a list of units beside it is typed in.
    const typed = await this.of(["textbox", "searchbox", "spinbutton"], name);
    if (
      (await typed.count()) !== 1 &&
      (await list.count()) === 1 &&
      (await list.evaluate((el) => (el as unknown as { tagName: string }).tagName)) === "SELECT"
    ) {
      // "BlockyCraft (this theme's own)" goes by its name.
      const all = (await list.locator("option").allInnerTexts()).map(squash);
      await list.selectOption({ label: all.includes(to) ? to : (all.find((one) => one.startsWith(`${to} (`)) ?? to) });
      return this.world.moment();
    }
    // One that is typed in, with a list to choose from under it.
    if (
      (await typed.count()) === 0 &&
      (await list.count()) === 1 &&
      (await list.evaluate((el) => (el as unknown as { tagName: string }).tagName)) === "INPUT"
    ) {
      await list.fill(to);
      return this.key("Tab");
    }
    const choices = await this.control(["radiogroup", "group"], name);
    // "Other…" is one of them, and what I then type has a box of its own.
    const other = await this.of(BOXES, name);
    const typedIn = (await other.count()) === 1 && (await choices.count()) === 1 && (await (await this.of(["radio", "button"], to, choices)).count()) === 0;
    if (typedIn) {
      await other.fill(to);
      return this.key("Tab");
    }
    if ((await choices.count()) === 1) {
      await this.tap(await this.only(await this.of(["radio", "button"], to, choices), `choice "${to}" for "${name}"`, ["radio", "button"], choices));
      return this.world.moment();
    }
    // A line of roles, with a button that adds one: "Or anyone with", "+ Role".
    const roles = (await this.front()).locator(".own-roles").filter({ visible: true, hasText: wordsOf(name) });
    if ((await roles.count()) === 1) {
      await this.tap(roles.getByRole("button", { name: "Role", exact: true }));
      return this.press(to);
    }
    // A day or a time of day, in the browser's own box for one: "1 June 2030", "19:30".
    const when = (await this.front()).getByLabel(wordsOf(name, true)).and(this.page.locator("input[type=date], input[type=time]")).filter({ visible: true });
    if ((await when.count()) === 1) {
      // "28 December": of this year.
      const full = /\d{4}$/.test(to) ? to : `${to} ${new Date(this.world.time.now()).getUTCFullYear()}`;
      const day = /^\d+:\d+$/.test(to) ? to : new Date(`${full} 12:00 UTC`).toISOString().slice(0, 10);
      await when.fill(day);
      return this.key("Tab");
    }
    if ((await (await this.control(BOXES, name)).count()) === 1) {
      // "50 characters": the unit is written beside the box already.
      await this.type(/^-?[\d.]+ /.test(to) ? to.split(" ")[0]! : to, name);
      // Leaves the box, as somebody who is done with it does: many save then. What it made of it is for a Then to say.
      return this.key("Tab");
    }
    // One that opens a list of its own. A music source's says its label too: "Quiet: Do not stream. Change the label".
    const label = this.page.getByRole("button", { name: new RegExp(`^${wordsOf(name).source}: .*Change the label$`) });
    if ((await label.count()) === 1) {
      await label.click();
      const labels = this.page.getByRole("dialog", { name: `Label for ${name}` }).or(this.page.getByRole("group", { name: `Label for ${name}` }));
      await (await this.only(await this.of(["button"], to, labels), `label "${to}" for "${name}"`, ["button"], labels)).click();
      return this.world.moment();
    }
    await this.press(name);
    await this.press(to);
  }

  /**
   * Pressed at the place along it where this stands, as a mouse does: one change, and not one for each step on the way. Only one with
   * room for that, with its number beside it. False when it isn't there afterwards; a question that came up first is for me to answer.
   */
  private async clickAlong(slider: Locator, name: string, to: number): Promise<boolean> {
    if ((await slider.locator("xpath=following-sibling::*[1][self::span]").count()) !== 1 || Number.isNaN(to)) return false;
    const [least, most] = await slider.evaluate((el) => [(el as unknown as El).getAttribute("min"), (el as unknown as El).getAttribute("max")].map(Number));
    await slider.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await this.box(slider);
    const steps = most! - least!;
    // The knob is as wide as the slider is high, and its middle is where it stands.
    const at = x + height / 2 + ((to - least!) / steps) * (width - height);
    if (steps <= 0 || (width - height) / steps < 3) return false;
    const questions = await this.page.locator("dialog:modal").count();
    await this.page.mouse.click(at, y + height / 2);
    await this.world.moment();
    // More than the dialog it may be in itself.
    if ((await this.page.locator("dialog:modal").count()) > questions) return true;
    return amount(await this.setting(name)) === to;
  }

  // ------------------------------------------------------------ looking. Each says what is wrong when it isn't so

  async words(where?: Locator): Promise<string> {
    // The page's own: a preview has one of its own in it.
    const said = squash(await (where ?? this.page.locator("body").first()).innerText());
    return (await this.world.disk()).said(said);
  }
  private wordsInFrames(within: string): Promise<string> {
    return this.page.locator(`${within} iframe`).evaluateAll((all) =>
      (all as unknown as { contentDocument: { body: El } | null }[])
        .map(({ contentDocument }) => contentDocument?.body.innerText ?? "")
        .join(" ")
        .replace(/\s+/g, " "),
    );
  }
  /** In a row or a card, " · " stands between what is in different places of it: "412 tracks · Play on stream". */
  async says(text: string, where?: Locator): Promise<void> {
    const said = await this.words(where);
    const parts = text.split(" · ");
    const apart = new RegExp(parts.map((part) => wordsOf(part).source).join(".*"), "i");
    if (wordsOf(text).test(said)) return;
    if (where) {
      // A heading or a badge may be drawn all in capitals.
      if (new RegExp(parts.map((part) => `(?:${wordsOf(part).source}|${wordsOf(part.toUpperCase()).source})`).join(".*")).test(said)) return;
      // What a button does isn't how things are: "Use on stream" never says "On stream".
      const buttons = (await where.getByRole("button").filter({ visible: true }).allInnerTexts()).map(squash).filter(Boolean);
      if (apart.test(buttons.reduce((words, button) => words.replaceAll(button, " "), said))) return;
    }
    // What a check is made with is drawn in a page of its own, which this page can read.
    if (!where && wordsOf(text).test(await this.wordsInFrames(".af-checks"))) return;
    // A badge and a group's name are drawn in capitals, whatever their words are: "Mods" as "MODS".
    const drawn = (
      await (where ?? this.page.locator("body")).locator(".badge, h3.item, .hk-group-title, .raid-panel h4").filter({ visible: true }).allTextContents()
    ).filter(Boolean);
    const asWritten = drawn.reduce((words, badge) => words.replaceAll(badge.toUpperCase(), badge), said);
    if (asWritten !== said && [wordsOf(text), ...(where ? [apart] : [])].some(({ source }) => new RegExp(source, "i").test(asWritten))) return;
    // The tip of what the mouse is on, which the browser draws.
    if (!where && wordsOf(text).test(await this.tip())) return;
    // What an empty box asks for, in grey in it.
    const asks = (where ?? this.page).getByPlaceholder(wordsOf(text)).filter({ visible: true });
    if (!(await asks.evaluateAll((all) => all.some((el) => (el as unknown as { value: string }).value === ""))))
      throw new Error(`It says: ${said.slice(0, 3_000)}`);
  }
  /** Said about this: beside its name, or anywhere on the card that is called that. */
  async saysOf(name: string, text: string): Promise<void> {
    // What I have written in a box, which is no words of the page.
    const box = await this.control(BOXES, name);
    if ((await box.count()) === 1 && wordsOf(text).test(await box.inputValue())) return;
    // The number after its name in the menu down the side.
    if (/^\d+$/.test(text)) {
      const entry = this.page
        .locator("#sidebar")
        .locator("button.nav-group, .nav-item")
        .filter({ visible: true, hasText: withNumber(name) });
      if ((await entry.count()) === 1 && wordsOf(`${name} ${text}`, true).test(await this.words(entry))) return;
    }
    const beside = await this.thing(name);
    // Or in the box of the row that is about it.
    const typed = await beside
      .locator("input[type=text], input:not([type]), textarea")
      .evaluateAll((all) => (all as unknown as { value: string }[]).map((el) => el.value));
    if (typed.some((one) => wordsOf(text).test(one))) return;
    const card = beside
      .locator("xpath=ancestor::*[@role='group'][1]")
      .and(this.page.getByLabel(wordsOf(name, true)))
      .or(beside.locator("xpath=ancestor::article[1]").filter({ has: this.page.getByRole("heading", { name: wordsOf(name, true) }) }));
    // What the page itself is of, by its heading or the way back to it: beside that heading.
    const isThePage = (await beside.and(this.page.locator("h1, .crumbs *")).count()) > 0;
    const head = this.page.getByRole("heading", { level: 1, name: wordsOf(name, true) }).locator("xpath=..");
    const [where = beside] = (await Promise.all([card, ...(isThePage ? [head] : [])].map(async (one) => ((await one.count()) === 1 ? [one] : [])))).flat();
    await this.says(text, where);
  }
  async saysNot(text: string, where?: Locator): Promise<void> {
    if (wordsOf(text).test(await this.words(where))) throw new Error(`"${text}" is still said`);
  }
  /** Said to them just now: in a message that comes up, or beside what they did. A screen reader says these by itself. */
  /** The messages in the corner that are up now. */
  async toasts(): Promise<string[]> {
    return (await this.page.locator(".toasts .toast").filter({ visible: true }).allInnerTexts()).map(squash);
  }
  async everTold(): Promise<string[]> {
    const telling = this.page.locator("[role=alert], [role=status], [aria-live], .field .error, .error[id]");
    const disk = await this.world.disk();
    // A window that comes up by itself says its title.
    return (await telling.or(this.page.locator("dialog:modal h2")).allInnerTexts()).map((one) => disk.said(squash(one))).filter(Boolean);
  }
  async told(text: string): Promise<void> {
    const said = await this.everTold();
    if (!said.some((one) => wordsOf(text).test(one))) throw new Error(`They are told: ${said.join(" · ") || "nothing"}`);
  }
  /** All that comes up to tell me something now. */
  async allTold(): Promise<string[]> {
    const said = await this.page.locator("[role=alert], [role=status], dialog:modal h2").filter({ visible: true }).allInnerTexts();
    return [...new Set(said.map(squash).filter(Boolean))];
  }
  /** The messages in its corner, which most often go by themselves. */
  async messages(): Promise<string[]> {
    return (await this.page.locator(".toast").filter({ visible: true }).allInnerTexts()).map(squash);
  }
  async notAsked(): Promise<void> {
    const asking = this.page.locator("dialog:modal");
    if ((await asking.count()) > 0) throw new Error(`They are asked: ${await this.words(asking.last())}`);
  }
  /** Its words are fainter than the page's usual ones: seen through, or in a quieter colour. */
  async isDimmed(name: string): Promise<boolean> {
    const row = await this.thing(name);
    const strength = (el: unknown): number => {
      const page = globalThis as unknown as {
        document: { body: El; createElement: (tag: "canvas") => { getContext: (sort: "2d") => Canvas2d } };
        getComputedStyle: (el: unknown) => { opacity: string; color: string; backgroundColor: string };
      };
      const canvas = page.document.createElement("canvas").getContext("2d");
      /** How bright a colour is, however the page writes it. */
      const light = (colour: string): number => {
        canvas.fillStyle = colour;
        canvas.fillRect(0, 0, 1, 1);
        const [red = 0, green = 0, blue = 0] = canvas.getImageData(0, 0, 1, 1).data;
        return 0.299 * red + 0.587 * green + 0.114 * blue;
      };
      const usual = page.getComputedStyle(page.document.body);
      const behind = light(usual.backgroundColor);
      let seen = (light(page.getComputedStyle(el).color) - behind) / (light(usual.color) - behind);
      for (let one = el as El | null; one; one = one.parentElement) seen *= Number(page.getComputedStyle(one).opacity);
      return seen;
    };
    return (await row.getByText(wordsOf(name)).first().evaluate(strength)) < 0.9;
  }
  /** What sticks out of the page to the side, or makes it scroll sideways. What scrolls by itself, or cuts what is in it, may. */
  async sticksOut(): Promise<string[]> {
    return this.page.evaluate(() => {
      const { document, getComputedStyle } = globalThis as unknown as {
        document: { querySelector(selector: string): El; documentElement: { scrollWidth: number; clientWidth: number } };
        getComputedStyle: (el: unknown) => { overflowX: string; position: string };
      };
      const main = document.querySelector("main") ?? document.querySelector("body");
      const { left, right } = main.getBoundingClientRect();
      const wrong = document.documentElement.scrollWidth > document.documentElement.clientWidth ? ["the whole window scrolls sideways"] : [];
      for (const el of main.querySelectorAll("*")) {
        const box = el.getBoundingClientRect();
        if (box.width < 2 || box.height < 2 || (box.right <= right + 1 && box.left >= left - 1)) continue;
        let kept = false;
        for (let one = el.parentElement; one && one !== main; one = one.parentElement) kept ||= getComputedStyle(one).overflowX !== "visible";
        if (!kept) wrong.push(`${el.tagName.toLowerCase()} "${(el.innerText ?? "").replace(/\s+/g, " ").slice(0, 40)}"`);
      }
      return wrong;
    });
  }
  /** What the page or question is headed with, and the button that is the point of it: those that can't be seen whole, with nothing scrolled. */
  async headOutOfView(): Promise<string[]> {
    const front = await this.front();
    const head = front.locator("h1, h2, .page-head input").filter({ visible: true }).first();
    const main = front.locator(".btn.primary").filter({ visible: true }).last();
    const { width, height } = this.page.viewportSize()!;
    const out = [];
    for (const [what, it] of [
      ["the title", head],
      ["the main button", main],
    ] as const) {
      const box = (await it.count()) === 1 ? await it.boundingBox() : null;
      if (!box) out.push(`${what} isn't there`);
      else if (box.x < -1 || box.y < -1 || box.x + box.width > width + 1 || box.y + box.height > height + 1)
        out.push(`${what} is at ${Math.round(box.x)}, ${Math.round(box.y)}`);
    }
    return out;
  }
  /** The buttons of what is in front that a message lies over. There has to be a message. */
  async underMessages(): Promise<{ covered: string[]; free: string[] }> {
    const boxes = async (all: Locator) =>
      Promise.all((await all.filter({ visible: true }).all()).map(async (one) => ({ ...(await one.boundingBox())!, words: squash(await one.innerText()) })));
    const messages = await boxes(this.page.locator(".toast"));
    if (messages.length === 0) throw new Error("There is no message");
    const buttons = await boxes((await this.front()).locator("button:not(.toast button)"));
    if (buttons.length === 0) throw new Error("There is no button");
    const isUnder = (one: (typeof buttons)[number]): boolean =>
      messages.some(({ x, y, width, height }) => one.x < x + width && x < one.x + one.width && one.y < y + height && y < one.y + one.height);
    const words = (all: typeof buttons): string[] => all.map((one) => one.words);
    return { covered: words(buttons.filter(isUnder)), free: words(buttons.filter((one) => !isUnder(one))) };
  }
  /** The page of this name shows: it is what the page is headed with, or what is in the box at its head. Or a part of the page has opened. */
  async isAt(name: string): Promise<void> {
    const head = this.page.getByRole("main").getByRole("heading", { level: 1 }).filter({ visible: true });
    const boxes = this.page.getByRole("main").locator(".page-head").getByRole("textbox").filter({ visible: true });
    const typed = await boxes.evaluateAll((all) => all.map((box) => (box as unknown as { value: string }).value));
    const heads = [...(await head.allInnerTexts()).map(squash), ...typed].filter(Boolean);
    if (heads.some((one) => wordsOf(name, true).test(one)) || (await this.isUnfolded(name).catch(() => false))) return;
    throw new Error(`The page is: ${heads.join(" · ") || "one with no name"}`);
  }
  /** What was done just now has shown on it. */
  rest(): Promise<void> {
    return this.world.moment();
  }
  /** Whether the picture a line begins with is red. */
  async isRed(about: string): Promise<boolean> {
    const colour = await (
      await this.thing(about)
    )
      .locator("svg, .i")
      .first()
      .evaluate((el) => {
        const page = globalThis as unknown as { getComputedStyle: (el: unknown) => { color: string } };
        return page.getComputedStyle(el).color;
      });
    const [red = 0, green = 0, blue = 0] = (colour.match(/[\d.]+/g) ?? []).map(Number);
    return red > 1.4 * green && red > 1.4 * blue;
  }
  /** Whether a button's words are in the pink of what is live. */
  async isPink(name: string): Promise<boolean> {
    const colour = await (
      await this.pressable(name)
    ).evaluate((el) => {
      const page = globalThis as unknown as { getComputedStyle: (el: unknown) => { color: string } };
      return page.getComputedStyle(el).color;
    });
    const [red = 0, green = 0, blue = 0] = (colour.match(/[\d.]+/g) ?? []).map(Number);
    return red > green * 1.15 && blue > green * 1.05 && red > blue;
  }
  /** How many lines of words a box is high, and whether some of what stands in it can't be seen. */
  async linesHigh(box: string): Promise<{ lines: number; hides: boolean }> {
    return (await this.field(box)).evaluate((el) => {
      const it = el as unknown as { clientHeight: number; scrollHeight: number };
      const { getComputedStyle } = globalThis as unknown as {
        getComputedStyle: (el: unknown) => { lineHeight: string; paddingTop: string; paddingBottom: string };
      };
      const { lineHeight, paddingTop, paddingBottom } = getComputedStyle(el);
      return {
        lines: Math.round((it.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)) / parseFloat(lineHeight)),
        hides: it.scrollHeight > it.clientHeight + 1,
      };
    });
  }
  private readonly thePill = (): Locator => this.page.locator("#top-pill").filter({ visible: true });
  async pressPill(): Promise<void> {
    await this.thePill().click();
    await this.world.moment();
  }
  async pill(): Promise<{ words: string; colour: string }> {
    const colour = nameOf(
      await this.thePill().evaluate((el) => (globalThis as unknown as { getComputedStyle: (el: unknown) => { color: string } }).getComputedStyle(el).color),
    );
    return { words: squash(await this.thePill().locator(".pill-words").innerText()), colour };
  }
  isInBox(): Promise<boolean> {
    return this.page.evaluate(
      () =>
        (globalThis as unknown as { document: { activeElement: El | null } }).document.activeElement?.matches("input, textarea, [contenteditable=true]") ===
        true,
    );
  }
  isInQuestion(): Promise<boolean> {
    return this.page.evaluate(
      () => (globalThis as unknown as { document: { activeElement: El | null } }).document.activeElement?.closest("dialog:modal") != null,
    );
  }
  /** What the menu down the side counts beside this entry. */
  async numberOf(name: string): Promise<string> {
    return squash(await (await this.thing(name)).innerText())
      .slice(name.length)
      .trim();
  }
  async hasMenu(): Promise<boolean> {
    return (await this.page.locator("[role=menu], [role=listbox], .popover").filter({ visible: true }).count()) > 0;
  }
  /** How each of these is drawn: its colours as they are seen, over all that is behind it, and how large. */
  async drawn(parts: string | Locator): Promise<Drawn[]> {
    const all = (typeof parts === "string" ? this.page.locator(parts) : parts).filter({ visible: true });
    return all.evaluateAll((elements) => {
      const page = globalThis as unknown as {
        document: { createElement: (tag: "canvas") => { getContext: (sort: "2d", how: object) => Canvas2d } };
        getComputedStyle: (
          el: unknown,
        ) => Record<"color" | "backgroundColor" | "borderTopColor" | "outlineColor" | "fontSize" | "animationName" | "animationDuration", string>;
      };
      const canvas = page.document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const seen = (...colours: string[]): number[] => {
        for (const colour of ["white", ...colours]) {
          canvas.fillStyle = colour;
          canvas.fillRect(0, 0, 1, 1);
        }
        return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      return (elements as unknown as El[]).map((el) => {
        const behind: string[] = [];
        for (let one: El | null = el; one; one = one.parentElement) behind.unshift(page.getComputedStyle(one).backgroundColor);
        const its = page.getComputedStyle(el);
        return {
          words: el.innerText,
          ink: seen(...behind, its.color),
          paper: seen(...behind),
          edge: seen(...behind, its.borderTopColor),
          size: Number.parseFloat(its.fontSize),
          height: el.getBoundingClientRect().height,
          moves: its.animationName !== "none" && Number.parseFloat(its.animationDuration) > 0.05,
        };
      });
    });
  }
  /** The first of each part of the Appearance page that a size changes, in the order of LOOKS. */
  async drawnParts(): Promise<Drawn[]> {
    return Promise.all(Object.values(LOOKS).map(async (part) => (await this.drawn(part))[0]!));
  }
  /** The words themselves, wherever they are on the page. */
  async drawnWords(words: string): Promise<Drawn[]> {
    return this.drawn((await this.front()).getByText(words, { exact: true }));
  }
  /** The dot that says I am live, as this page draws it: there is one only while I am. */
  async liveDot(): Promise<number[]> {
    const dot = await this.page.evaluateHandle(() => {
      const { document } = globalThis as unknown as {
        document: { body: { append(el: unknown): void }; createElement(tag: "span"): { className: string; id: string } };
      };
      const made = document.createElement("span");
      made.className = "dot live";
      made.id = "a-live-dot";
      document.body.append(made);
      return made;
    });
    const [{ paper }] = (await this.drawn("#a-live-dot")) as [Drawn];
    await dot.evaluate((made) => (made as unknown as { remove(): void }).remove());
    return paper;
  }
  /** Whether it is dark words on light, or light ones on dark. */
  async looks(): Promise<"light" | "dark"> {
    const [back, words] = await this.page
      .getByRole("main")
      .first()
      .evaluate((el) => {
        const { document, getComputedStyle } = globalThis as unknown as {
          document: { body: El };
          getComputedStyle: (el: unknown) => { color: string; backgroundColor: string };
        };
        return [getComputedStyle(document.body).backgroundColor, getComputedStyle(el).color];
      });
    const light = (colour: string): number => (colour.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((all, one) => all + Number(one), 0);
    return light(back) > light(words) ? "light" : "dark";
  }
  /** The bar of icons at the side of the dashboard, from the top. */
  async bar(): Promise<string[]> {
    const all = await this.page.locator("#rail").locator("a, button").and(this.page.locator(":not([role=menu] *)")).filter({ visible: true }).all();
    return Promise.all(all.map(async (one) => squash((await one.getAttribute("aria-label")) ?? (await one.innerText()))));
  }
  /** The colour that is written beside a line's dot, which only the page's style writes there. */
  async besideDot(list: Locator, line: string): Promise<string> {
    const dot = list
      .locator(".dot")
      .and(this.page.locator(`li:has-text("${line}") .dot`))
      .first();
    return dot.evaluate((el) => {
      const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (of: unknown, part: string) => { content: string } };
      return getComputedStyle(el, "::after").content.replace(/^"|"$/g, "");
    });
  }
  /** What a card says still works while something else doesn't. */
  async stillWorks(): Promise<string> {
    return (await this.page.locator(".conn-works .chip.good").filter({ visible: true }).allInnerTexts()).map(squash).join(", ");
  }
  /** Beside all that can be pressed, near the bottom of the page. */
  async pressNothing(): Promise<void> {
    const at = await this.page.locator("#rail").boundingBox();
    await this.page.mouse.click(at!.x + at!.width + 3, at!.y + at!.height - 3);
    await this.world.moment();
  }
  /** One of its icons: its name begins with this, and may go on with what there is of it now. */
  private icon = (name: string): Locator =>
    this.page
      .locator("#rail")
      .getByRole("button", { name: new RegExp(`^${wordsOf(name).source}(?:\\W|$)`) })
      .filter({ visible: true });
  async pressIcon(name: string): Promise<void> {
    await (await this.only(this.icon(name), `the "${name}" icon`, ["button"])).click();
    await this.world.moment();
  }
  /** One of the tips of the first time. */
  async hasTip(): Promise<boolean> {
    return (await this.page.locator(".coachtip").filter({ visible: true }).count()) > 0;
  }
  /** Whether its ring is around this. */
  async tipIsAt(name: string): Promise<boolean> {
    if (!(await this.hasTip())) throw new Error("There is no tip");
    const it = name === "the pill at the top" ? this.thePill() : await this.pressable(name);
    return isInside(await this.box(it), await this.box(this.page.locator(".coach-ring")));
  }
  /** Where the Help panel is, and the bar above it. */
  async helpAndTopBar(): Promise<[Box, Box]> {
    return [await this.box(this.page.locator(".help-layer .drawer")), await this.box(this.page.locator("#topbar"))];
  }
  /** Help's problems as it lists them, folded or not: the steps of each, whether it is open, and what its button says. */
  async problems(): Promise<Record<"problem" | "steps" | "open" | "button", string>[]> {
    const rows = await this.page.locator(".help-list > li").all();
    return Promise.all(
      rows.map(async (row) => {
        const steps = await row.locator(".help-steps > li").count();
        return {
          problem: await row.locator(".t").first().innerText(),
          steps: steps === 0 ? "" : String(steps),
          open: (await row.locator(".help-a").filter({ visible: true }).count()) > 0 ? "yes" : "",
          button: squash(
            (await row
              .locator(steps === 0 ? ".btn" : ".help-actions .btn")
              .first()
              .textContent()) ?? "",
          ),
        };
      }),
    );
  }
  /** ShowSteward's own sources, as the OBS page has them: each with its scenes, its address after the port, and what there is to press. */
  async obsSources(): Promise<Record<"source" | "scenes" | "address" | "buttons", string>[]> {
    const rows = await this.page.locator(".lsrc[data-layout]").all();
    const texts = async (all: Locator): Promise<string> => (await all.filter({ visible: true }).allInnerTexts()).map(squash).join(", ");
    return Promise.all(
      rows.map(async (row) => ({
        source: squash((await row.locator(".t").first().innerText()).split("\n")[0]!).replace(/ default$/i, ""),
        scenes: await texts(row.locator(".chip")),
        address: (await texts(row.locator(".addr"))).replace(/^[^/]*/, ""),
        buttons: await texts(row.getByRole("button")),
      })),
    );
  }
  /** The colour of the dot of a line, or of the picture a note begins with. */
  async colourOf(about: string): Promise<string> {
    const it = (await this.thing(about)).locator(".dot, svg, .i").first();
    return nameOf(
      await it.evaluate((el) => {
        const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { color: string; backgroundColor: string } };
        const { color, backgroundColor } = getComputedStyle(el);
        return (el as unknown as El).matches(".dot") ? backgroundColor : color;
      }),
    );
  }
  /** Whether it warns in the colour of a warning: the words themselves, the picture they begin with, or the note under them. */
  async isAmber(about: string): Promise<boolean> {
    const row = await this.thing(about);
    const places = row.getByText(wordsOf(about)).or(row.locator("svg, .i").first()).or(row.getByRole("note")).filter({ visible: true });
    return places.evaluateAll((all) => {
      const page = globalThis as unknown as {
        document: { body: { append(el: unknown): void }; createElement(tag: "i"): { style: { color: string }; remove(): void } };
        getComputedStyle: (el: unknown) => { color: string };
      };
      const amber = page.document.createElement("i");
      amber.style.color = "var(--warn)";
      page.document.body.append(amber);
      const { color } = page.getComputedStyle(amber);
      amber.remove();
      return all.some((el) => page.getComputedStyle(el).color === color);
    });
  }
  /** Opens it: what folds under its own name before the other buttons about it. */
  async unfold(name: string): Promise<void> {
    if (await this.stepCalled(name)) {
      await (await this.fold(name)).click();
      return this.world.moment();
    }
    // A part of the page with that heading, whose one line opens the rest. It may have started open.
    const part = this.page
      .getByRole("region", { name: wordsOf(name, true) })
      .filter({ visible: true })
      .locator(FOLDS);
    if ((await part.count()) === 1) {
      if ((await part.getAttribute("aria-expanded")) === "false") await part.click();
      return this.world.moment();
    }
    const it = this.named(await this.front(), ["button"], name, false).and(this.page.locator(FOLDS));
    // Open already, as Help's first problem is.
    if ((await it.count()) === 1 && (await it.getAttribute("aria-expanded")) === "true") return this.world.moment();
    const list = this.named(await this.front(), ["combobox"], name, true);
    // Windows draws the list of one itself, over the page: from here it is only gone to.
    if ((await list.count()) === 1) return list.focus();
    if ((await (await this.of(PRESSED, name)).count()) < 2 || (await it.count()) !== 1) return this.press(name);
    await it.click();
    await this.world.moment();
  }
  /** What opens and closes where it stands: a step of a rule, by its name or as "Step 1", or a part of the page that folds. */
  private async fold(name: string): Promise<Locator> {
    const folds = this.page.locator(FOLDS);
    const step = await this.stepCalled(name);
    if (step) return step.locator(folds).first();
    const named = this.named(await this.front(), ["button"], name, false).and(folds);
    return (await named.count()) === 1 ? named : (await this.thing(name, folds)).locator(folds).first();
  }
  async isUnfolded(name: string): Promise<boolean> {
    return (await this.isOpen(name)) || (await (await this.fold(name)).getAttribute("aria-expanded")) === "true";
  }
  /** Whether it is there to be set, or to be opened and set, and takes that now. */
  async canChange(name: string): Promise<boolean> {
    const set = await this.control([...SWITCHES, "slider", ...BOXES, "radiogroup"], name);
    return (await set.count()) > 0 ? set.first().isEnabled() : (await this.fold(name)).isEnabled();
  }
  /** What was copied here last. */
  copied(): Promise<string> {
    return this.page.evaluate(() => (globalThis as unknown as { navigator: { clipboard: { readText(): Promise<string> } } }).navigator.clipboard.readText());
  }
  /** The pictures in what is in front: how wide each is, how wide it is shown, and how many colours are in it. */
  async pictures(): Promise<{ width: number; shown: number; colours: number }[]> {
    return (await this.front()).locator("img[src^='data:image/']").evaluateAll((all) =>
      all.map((one) => {
        const it = one as unknown as {
          naturalWidth: number;
          naturalHeight: number;
          clientWidth: number;
          ownerDocument: { createElement(name: "canvas"): Canvas };
        };
        interface Canvas {
          width: number;
          height: number;
          getContext(kind: "2d"): {
            drawImage(of: unknown, x: number, y: number): void;
            getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
          };
        }
        const canvas = it.ownerDocument.createElement("canvas");
        [canvas.width, canvas.height] = [it.naturalWidth, it.naturalHeight];
        const on = canvas.getContext("2d");
        on.drawImage(it, 0, 0);
        const { data } = on.getImageData(0, 0, canvas.width, canvas.height);
        const colours = new Set<number>();
        for (let i = 0; i < data.length; i += 4) colours.add(data[i]! * 65_536 + data[i + 1]! * 256 + data[i + 2]!);
        return { width: it.naturalWidth, shown: it.clientWidth, colours: colours.size };
      }),
    );
  }
  /** Whether it shows a button of this name. */
  async offers(name: string): Promise<boolean> {
    return (await (await this.of(PRESSED, name)).count()) > 0;
  }
  /** What there is of that name to press, or to set: a switch, a slider, a list. */
  private async pressable(name: string): Promise<Locator> {
    const pressed = await this.of(PRESSED, name, await this.openMenu(name));
    if ((await pressed.count()) > 0) return this.only(pressed, `"${name}" to press`, PRESSED);
    const set = [...SWITCHES, "slider" as const, ...BOXES];
    return this.only(await this.control(set, name), `"${name}" to press`, [...PRESSED, ...set]);
  }
  /** Whether it is there and takes a press now; an error when it isn't there at all. */
  async canPress(name: string, where?: Locator): Promise<boolean> {
    // Words that are only words: a heading that sorts nothing.
    if (
      !where &&
      !(await this.offers(name)) &&
      (await this.control([...SWITCHES, "slider", ...BOXES], name).then((all) => all.count())) === 0 &&
      (await (await this.front()).getByText(wordsOf(name, true)).filter({ visible: true }).count()) > 0
    )
      return false;
    // The same one in two places of a page, as an empty list has it a second time: both take a press, or neither does.
    const same = where ? null : await this.of(PRESSED, name, await this.openMenu(name));
    if (same && (await same.count()) > 1 && new Set(await this.names(PRESSED).then((all) => all.filter((one) => one === name))).size === 1) {
      const off = await same.evaluateAll((all) => (all as unknown as El[]).map((el) => el.matches(":disabled, [aria-disabled=true]")));
      if (new Set(off).size > 1) throw new Error(`One "${name}" takes a press and another doesn't`);
      return !off[0];
    }
    const it = where ? await this.only(await this.of(PRESSED, name, where), `"${name}" to press`, PRESSED, where) : await this.pressable(name);
    return !(await it.evaluate((el) => (el as unknown as El).matches(":disabled, [aria-disabled=true]")));
  }
  /** Why it can't be pressed, in the words it says it with: on it, or read out with it. */
  async whyNot(name: string, where?: Locator): Promise<string> {
    const it = where ? await this.only(await this.of(PRESSED, name, where), `"${name}" to press`, PRESSED, where) : await this.pressable(name);
    return it.evaluate((el) => {
      const one = el as unknown as El;
      const { document } = globalThis as unknown as { document: { getElementById(id: string): El | null } };
      // Its own, or that of the group it is in: "Run an ad now".
      const said = [one, one.closest("[role=group]")].map((el) => el?.getAttribute("aria-describedby") ?? "").join(" ");
      const by = said.split(" ").map((id) => document.getElementById(id)?.textContent ?? "");
      return [one.getAttribute("title"), ...by, one.innerText].filter(Boolean).join(" · ");
    });
  }
  /** Nothing with these words is there: no button, box, heading, row or line of its own, nor one whose name goes on after them (`goesOnFrom`). */
  async hasNo(name: string, where?: Locator): Promise<void> {
    const area = where ?? (await this.openMenu(name)) ?? (await this.front());
    const named = [...PRESSED, ...BOXES, ...SWITCHES, ...NAMED]
      .map((role) => area.getByRole(role, { name: goesOnFrom(name) }))
      .reduce((one, other) => one.or(other))
      .filter({ visible: true });
    const [found] = (await named.count()) > 0 ? (await named.first().ariaSnapshot()).split("\n") : [];
    if (found) throw new Error(`There is a "${name}": ${found.replace(/^- /, "")}`);
    if ((await area.getByText(wordsOf(name, true)).filter({ visible: true }).count()) > 0) throw new Error(`There is a "${name}"`);
  }
  /** Picked among its choices, or the page that is open in a menu. */
  async isChosen(name: string): Promise<void> {
    const all = await this.of([...PRESSED, ...SWITCHES], name);
    const states = await all.evaluateAll((elements) =>
      (elements as unknown as El[]).map((el) =>
        el.matches(":checked, [aria-checked=true], [aria-selected=true], [aria-pressed=true], [aria-current]:not([aria-current=false])"),
      ),
    );
    if (states.length === 0) {
      // A list that opens says only what is picked in it.
      const picked = await (
        await this.front()
      )
        .locator("select")
        .evaluateAll((all) => (all as unknown as { selectedOptions: { text: string }[] }[]).map((one) => one.selectedOptions[0]?.text.trim()));
      if (picked.includes(name)) return;
      // The step I am at, of a row of them: "2 What to read".
      const steps = await (await this.front()).locator("ol [aria-current=step]").allInnerTexts();
      if (
        steps.some(
          (one) =>
            one
              .replace(/\s+/g, " ")
              .replace(/^\s*\d+ /, "")
              .trim() === name,
        )
      )
        return;
      throw new Error(`There is no "${name}" to choose. There are: ${(await this.names(PRESSED)).join(" · ")}`);
    }
    if (!states.includes(true)) throw new Error(`"${name}" isn't chosen`);
  }
  /** The names on the cards there are to pick from: pictures and videos stand in no rows. */
  cards(where?: Locator): Promise<string[]> {
    return (where ?? this.page).locator("button.card[aria-pressed]").filter({ visible: true }).locator("b").allInnerTexts();
  }
  /** What this window plays now, by where each file is. */
  plays(): Promise<string[]> {
    return this.page.evaluate(() => (globalThis as unknown as { showstewardPlays: () => string[] }).showstewardPlays());
  }
  /** Lets go of a file from my computer over it, or anywhere above the page. */
  async drop(file: string, over?: string): Promise<void> {
    const on = over === undefined ? await this.front() : this.page.getByText(wordsOf(over, true));
    await on.evaluate((el, file) => {
      const page = globalThis as unknown as {
        File: new (parts: unknown[], name: string) => unknown;
        DataTransfer: new () => { items: { add(file: unknown): void } };
        DragEvent: new (what: string, options: object) => unknown;
      };
      const dataTransfer = new page.DataTransfer();
      dataTransfer.items.add(new page.File([], file));
      for (const what of ["dragenter", "dragover", "drop"])
        (el as unknown as { dispatchEvent(event: unknown): void }).dispatchEvent(new page.DragEvent(what, { bubbles: true, cancelable: true, dataTransfer }));
    }, file);
    await this.world.moment();
  }
  /** What can be chosen for a setting, in order. */
  async choices(name: string): Promise<string[]> {
    // A menu that is open: a thing's own, or the second list in its place.
    const menu = this.page.getByRole("menu").filter({ visible: true }).last();
    const opened =
      (await this.named(await this.front(), ["button"], name, true)
        .and(this.page.locator("[aria-haspopup=menu][aria-expanded=true]"))
        .count()) === 1;
    if ((await menu.count()) === 1 && (opened || wordsOf(name).test(`${await menu.getAttribute("aria-label")} ${await menu.innerText()}`)))
      return this.names(["menuitem", "menuitemcheckbox", "menuitemradio"], menu, true);
    const list = await this.control(["combobox"], name);
    if ((await list.count()) === 1 && (await list.evaluate((el) => (el as unknown as El).tagName)) === "SELECT")
      return list.evaluate(
        (el) =>
          (el as unknown as { options: Iterable<{ text: string }> }).options &&
          // One that is greyed out is there to be seen, and can't be chosen. "Choose…" is what stands there before anything is chosen.
          [...(el as unknown as { options: Iterable<{ text: string; disabled: boolean }> }).options]
            .filter(({ disabled }) => !disabled)
            .map(({ text }) => text.trim())
            .filter((text) => text !== "Choose…"),
      );
    // One that is typed in, with a list under it.
    if ((await list.count()) === 1 && (await list.getAttribute("list")) !== null)
      return list.evaluate((el) => [...(el as unknown as { list: { options: Iterable<{ value: string }> } }).list.options].map(({ value }) => value));
    // One that opens under its button: each choice stays in when it is picked, and says under its name what it means.
    const panel = this.page.getByRole("dialog", { name: wordsOf(name) }).filter({ visible: true });
    if ((await panel.count()) === 1)
      return panel
        .locator("button[aria-pressed]")
        .evaluateAll((all) =>
          (all as unknown as (El & { querySelector(selector: string): El | null })[]).map((one) => (one.querySelector("b") ?? one).innerText.trim()),
        );
    const group = await this.only(await this.control(["radiogroup", "group"], name), `choices for "${name}"`, ["radiogroup", "group", "combobox"]);
    const radios = await this.names(["radio"], group);
    return radios.length > 0 ? radios : this.names(["button"], group);
  }

  /** What the keyboard is on, as a screen reader would say it, and the row it is in. */
  async focus(): Promise<string> {
    const cursor = await this.cursor();
    if (cursor) return cursor;
    return this.page.evaluate((row) => {
      const { document } = globalThis as unknown as { document: { activeElement: El | null; body: El; getElementById(id: string): El | null } };
      const on = document.activeElement;
      if (!on || on === document.body) return "nothing";
      const labels = (on as unknown as { labels?: Iterable<El> }).labels;
      const by = on
        .getAttribute("aria-labelledby")
        ?.split(" ")
        .map((id) => document.getElementById(id)?.innerText ?? "")
        .join(" ");
      const own = on.getAttribute("aria-label") ?? by ?? (labels && [...labels].map((one) => one.innerText).join(" ")) ?? on.innerText;
      const inside = on.closest(row);
      return [own || on.innerText, inside && inside !== on ? `in: ${inside.innerText}` : ""].filter(Boolean).join(" · ").replace(/\s+/g, " ").trim();
    }, ROW);
  }
  /** Where the cursor is in a box of code: "line 2 of the HTML". Null: the keyboard is somewhere else. */
  cursor(): Promise<string | null> {
    return this.page.evaluate(() => {
      type Area = { tagName: string; value: string; selectionStart: number; getAttribute(name: string): string | null };
      const on = (globalThis as unknown as { document: { activeElement: Area | null } }).document.activeElement;
      const name = on?.tagName === "TEXTAREA" ? on.getAttribute("aria-label") : null;
      return name === "HTML" || name === "CSS" ? `line ${on!.value.slice(0, on!.selectionStart).split("\n").length} of the ${name}` : null;
    });
  }
  /** On the thing itself, or on a row's first part when it is a row's name. `focus`: what the keyboard is on, where that is known. */
  async isKeyboardOn(name: string, focus?: string): Promise<boolean> {
    if (/^line \d+ of the /.test(name)) return (await this.cursor()) === name;
    const line = await this.lineOf(name);
    if (line)
      return line.box.evaluate(
        (el, [from, to]) => {
          const at = (el as unknown as { selectionStart: number }).selectionStart;
          return el === (globalThis as unknown as { document: { activeElement: unknown } }).document.activeElement && at >= from! && at <= to!;
        },
        [line.from, line.to],
      );
    const now = focus ?? (await this.focus());
    const [, held] = /^the handle of (.+)$/.exec(name) ?? [];
    if (held) return new RegExp(`^\\s*Move ${wordsOf(held).source}(?!\\w)`).test(now);
    const [, switched] = /^the switch of (.+)$/.exec(name) ?? [];
    if (switched) return new RegExp(`^\\s*${wordsOf(switched).source}\\b`).test(now) && (await this.page.locator("[role=switch]:focus").count()) === 1;
    // A row the keyboard is on as a whole goes by any line in it, as it is read there; so does what the page put it on.
    // And a box by what stands in it while it is empty.
    const lines = await this.page.evaluate((row) => {
      const on = (globalThis as unknown as { document: { activeElement: El | null } }).document.activeElement;
      // One of a row of choices goes by what the choice is about.
      const group = on?.getAttribute("role") === "radio" || (on as { type?: string } | null)?.type === "radio" ? on?.closest("[role=radiogroup]") : null;
      const { document } = globalThis as unknown as { document: { getElementById(id: string): El | null } };
      const about = group ? [group.getAttribute("aria-label") ?? document.getElementById(group.getAttribute("aria-labelledby") ?? "")?.innerText ?? ""] : [];
      if (on && (on.matches(row) || on.getAttribute("tabindex") === "-1")) return [...about, ...on.innerText.split("\n")];
      // A button by the words on it, whatever longer name it has for a screen reader; and one of a panic step's by the step.
      const own = on?.matches("button") ? [on.innerText.trim()] : [];
      const [title] = [...(on?.closest(".pstp")?.querySelectorAll("b") ?? [])];
      return [...about, ...own, ...(title ? [title.innerText] : []), ...(on?.getAttribute("placeholder")?.split(", ") ?? [])];
    }, ROW);
    if (lines.some((line) => wordsOf(name, true).test(line))) return true;
    const [own = "", row = ""] = now.split(" · in: ");
    return (
      wordsOf(name, true).test(own) ||
      new RegExp(`^\\s*${wordsOf(name).source}(?:\\W|$)`).test(own) ||
      (row !== "" && wordsOf(name).test(own) && wordsOf(name).test(row))
    );
  }

  /**
   * Exactly these rows, in this order, of the list that fits them best. A row says each of its cells in a place of its own: as
   * it stands there, or with its unit after it ("3" for "3 songs"). Where the page has the same heading over a column, the cell is
   * looked for under it. An empty cell means that nothing stands there: nothing under that heading or, where the page has no
   * headings, nothing of what the scenario has in that column for its other rows. A cell that is several is any of them.
   */
  async list(rows: Record<string, string | string[]>[], where?: Locator, howMany: "all" | "the first" | "the last" | "some of" = "all"): Promise<void> {
    const all = await this.listRows(where);
    const lists = howMany === "the last" ? all.map((list) => list.slice(-rows.length)) : all;
    const isSaid = (cells: string | string[], words: string[]): boolean =>
      [cells].flat().some(
        (cell) =>
          // A quote stands there in quotation marks.
          words.some((one) => [one, one.replace(/^["“](.*)["”]$/, "$1")].some((is) => wordsOf(cell, true).test(is))) ||
          words.some((one) => new RegExp(`^\\s*${wordsOf(cell).source}\\s\\w+$`).test(one)),
      );
    const first = (cell: string | string[]): string => [cell].flat()[0]!;
    /** What isn't as the scenario has it, in words. Null: it is all so. */
    const wrong = (cells: Record<string, string | string[]>, row: ListRow): string | null => {
      for (const [heading, cell] of Object.entries(cells)) {
        const its = row.under[heading.toLowerCase()];
        if (cell !== "") {
          if (!isSaid(cell, its ?? row.words))
            return `"${first(cell)}" isn't there${its ? ` under "${heading}", but ${its[0] ? `"${its[0]}"` : "nothing"}` : ""}`;
          continue;
        }
        const others = rows.map((one) => one[heading]!).filter((one) => one !== "");
        if (!its && others.length === 0) throw new Error(`"${heading}" is empty in every row, and the page has no such heading: nothing is looked for there`);
        const there = its ? its[0] : others.find((one) => isSaid(one, row.words));
        if (there) return `"${heading}" is empty in the scenario, and "${first(there)}" stands there`;
      }
      return null;
    };
    if (howMany === "some of") {
      const missing = rows.filter((cells) => !all.some((list) => list.some((row) => wrong(cells, row) === null)));
      if (missing.length === 0) return;
      const has = all.flat().map(({ words }) => `  ${words.join(" | ")}`);
      throw new Error(`The list has no ${missing.map((cells) => Object.values(cells).flat().join(" | ")).join(", nor ")}:\n${has.join("\n")}`);
    }
    const score = (list: ListRow[]): number => rows.filter((cells) => list.some((row) => wrong(cells, row) === null)).length;
    const best = lists.reduce<ListRow[]>((one, other) => (score(other) > score(one) ? other : one), lists[0] ?? []);
    const why = rows.flatMap((cells, i) => {
      const is = best[i] && wrong(cells, best[i]);
      return is ? [`\nRow ${i + 1}, "${first(Object.values(cells).find((cell) => cell !== "") ?? "")}": ${is}.`] : [];
    });
    if (howMany === "the first" ? best.length < rows.length : best.length !== rows.length)
      why.push(`\nIt has ${best.length} rows, and the scenario ${rows.length}.`);
    if (why.length > 0) throw new Error(`The list has:\n${best.map(({ words }) => `  ${words.join(" | ")}`).join("\n") || "  nothing"}${why.join("")}`);
  }
  /** The same of lists with a heading over each, which is the first cell of a row: every one of them, in the order of the page. */
  async listsUnder(rows: Record<string, string | string[]>[]): Promise<void> {
    const parts = (await this.front()).locator("section:has(> h2)").filter({ visible: true, has: this.page.locator(ROW) });
    const headings = (await parts.locator("> h2").allInnerTexts()).map(squash);
    const wanted = [...new Set(rows.map(({ Heading }) => String(Heading)))];
    if (headings.join() !== wanted.join()) throw new Error(`The lists are under: ${headings.join(" · ")}`);
    for (const [i, heading] of wanted.entries())
      await this.list(
        rows.filter(({ Heading }) => Heading === heading).map(({ Heading: _, ...cells }) => cells),
        parts.nth(i),
      );
  }
  /** "Step 2" of the rule that is open, by the number it has there. Null when that is no step's name, or no rule is open. */
  private async stepCalled(name: string): Promise<Locator | null> {
    const number = /^Step (\d+)$/.exec(name)?.[1];
    if (!number) return null;
    const step = (await this.front()).locator(".re-top-steps > .re-step").nth(Number(number) - 1);
    return (await step.count()) > 0 ? step : null;
  }
  /** The rows of the rule's steps, waits between them too: the number each has, and what it does. */
  async stepsInOrder(): Promise<{ number: string; step: string }[]> {
    const rows = await this.page.locator(".re-top-steps").locator(":scope > .re-step, :scope > .re-wait").filter({ visible: true }).all();
    return Promise.all(
      rows.map(async (row) => {
        const wait = await row.getAttribute("aria-label");
        if (wait !== null) return { number: "", step: squash(wait) };
        const head = row.locator(".re-blk-head").first();
        const number = await row.locator(".n").first().innerText();
        // Of an open one its words are in their box, and still there for a screen reader.
        const [title = "", detail = ""] = (await head.locator(":scope > *").allTextContents()).map(squash).filter(Boolean);
        return { number, step: detail ? `${title}: ${detail}` : title };
      }),
    );
  }
  /** What "Test this rule" says of the last test, a line at a time, but for the time each took; then how it went. */
  async testSays(): Promise<string[]> {
    const said = this.page.getByLabel("Test result", { exact: true });
    if ((await said.count()) === 0) throw new Error("Nothing is said of a test");
    const lines = await said.locator(".re-result-line .grow").allInnerTexts();
    return [...lines, await said.locator(".re-result-foot .chip").innerText()].map(squash);
  }
  /** The words in braces the page offers beside "This trigger gives:". */
  async gives(): Promise<string[]> {
    return (await this.page.locator(".re-gives .var").allInnerTexts()).map(squash);
  }
  /** What a menu with headings offers now, each with the heading it is under. */
  async underHeadings(): Promise<{ heading: string; name: string }[]> {
    const items = this.page.getByRole("menu").filter({ visible: true }).last().getByRole("menuitem").filter({ visible: true });
    return items.evaluateAll((all) =>
      (all as unknown as (El & { querySelector(selector: string): El | null })[]).map((el) => ({
        heading: el.closest("[role=group]")?.getAttribute("aria-label") ?? "",
        name: (el.querySelector(".grow") ?? el).innerText.trim(),
      })),
    );
  }
  /** The pages in the Studio's own menu, and the group each is in, folded or not. */
  studioPages(): Promise<{ name: string; under: string; route: string }[]> {
    return this.page.locator("#sidebar li a, #sidebar li [aria-disabled]").evaluateAll((all) =>
      (all as unknown as El[]).map((el) => ({
        name: ([...el.querySelectorAll(".grow")][0] ?? el).textContent.trim(),
        under: el.closest("[data-group]")?.getAttribute("data-group") ?? "",
        route: el.getAttribute("href")?.replace("#", "") ?? "",
      })),
    );
  }
  /** What a screen reader calls each box, switch, slider and button here. */
  async readsOut(name: string): Promise<boolean> {
    return (await this.named(await this.front(), [...BOXES, ...SWITCHES, "slider", ...PRESSED], name, true).count()) > 0;
  }
  /** Each of these, by its words, and in how many lines it is written. */
  async linesOf(selector: string): Promise<{ words: string; lines: number }[]> {
    const all = (await this.front()).locator(selector).filter({ visible: true });
    return all.evaluateAll((all) => {
      const { document } = globalThis as unknown as {
        document: { createRange(): { selectNodeContents(node: unknown): void; getClientRects(): Iterable<{ top: number; width: number }> } };
      };
      return (all as unknown as El[]).map((el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        const tops = [...words.getClientRects()].filter(({ width }) => width > 1).map(({ top }) => Math.round(top));
        return { words: el.innerText, lines: new Set(tops).size };
      });
    });
  }
  /** Turns the mouse wheel over the page this far down. */
  async scroll(down: number): Promise<void> {
    const box = await this.box(
      (await this.front())
        .locator("main")
        .or(await this.front())
        .last(),
    );
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await this.page.mouse.wheel(0, down);
    await this.world.moment();
  }
  /** Presses beside a box, where there is nothing: on the name over it. */
  async pressOutside(box: string): Promise<void> {
    const { x, y } = await this.box(await this.only(await this.control(BOXES, box), `box "${box}"`, BOXES));
    await this.page.mouse.click(x + 200, y - 8);
    await this.world.moment();
  }
  /** Which buttons of this group stay pressed. */
  async pressedIn(group: string): Promise<string[]> {
    const it = (await this.front()).getByRole("group", { name: wordsOf(group, true) }).getByRole("button", { pressed: true });
    return it.evaluateAll((all) => (all as unknown as El[]).map((el) => el.getAttribute("aria-label") ?? el.innerText));
  }
  /** Each row of the list, by its first words, and in how many lines the fullest of its cells is written. */
  async linesOfRows(): Promise<{ row: string; lines: number }[]> {
    const rows = (await this.front()).locator("table, [role=list]").first().locator(ROW).filter({ visible: true });
    return rows.evaluateAll((all) => {
      const { document } = globalThis as unknown as {
        document: { createRange(): { selectNodeContents(node: unknown): void; getClientRects(): Iterable<{ top: number; bottom: number; width: number }> } };
      };
      const linesOf = (cell: El): number => {
        const words = document.createRange();
        words.selectNodeContents(cell);
        let lines = 0;
        let middle = -Infinity;
        for (const line of [...words.getClientRects()].filter(({ width }) => width > 1).sort((a, b) => a.top - b.top)) {
          // One that begins below the middle of the last is under it, and not beside it.
          if (line.top < middle) continue;
          lines++;
          middle = (line.top + line.bottom) / 2;
        }
        return lines;
      };
      return (all as unknown as El[]).map((row) => ({
        row: row.innerText.replace(/\s+/g, " ").trim(),
        lines: Math.max(...[...row.children].map(linesOf)),
      }));
    });
  }
  /** The words in the list there is no room for, and how each ends where it is cut. */
  async cutInList(): Promise<{ words: string; ends: string }[]> {
    const parts = (await this.front()).locator("table, [role=list]").first().locator(ROW).locator("*").filter({ visible: true });
    return parts.evaluateAll((all) => {
      const page = globalThis as unknown as { getComputedStyle(el: El): { overflowX: string; textOverflow: string } };
      return (all as unknown as (El & { scrollWidth: number; clientWidth: number })[])
        .filter((el) => el.innerText && el.clientWidth > 1 && el.scrollWidth > el.clientWidth && page.getComputedStyle(el).overflowX !== "visible")
        .map((el) => ({ words: el.innerText, ends: page.getComputedStyle(el).textOverflow === "ellipsis" ? "…" : "cut through" }));
    });
  }
  /** The keyboard goes from the first of these to the last with Tab alone, and nowhere else on the way. */
  async tabsThrough(names: string[]): Promise<void> {
    await this.goWithKeyboard(names[0]!);
    for (const name of names.slice(1)) {
      await this.key("Tab");
      if (!(await this.isKeyboardOn(name))) throw new Error(`After Tab the keyboard is not on "${name}" but on: ${await this.focus()}`);
    }
  }
  /** How often a button of this name is on the page, and whether it is in the page's head. */
  async inHead(name: string): Promise<{ there: number; atTheTop: boolean }> {
    const all = this.page.getByRole("main").getByRole("button", { name, exact: true }).filter({ visible: true });
    return { there: await all.count(), atTheTop: (await all.and(this.page.locator(".page-head *")).count()) === 1 };
  }
  /** The side each alert in a preview that plays them comes in from. */
  async alertsPlayed(preview: string): Promise<(string | undefined)[]> {
    const all = this.page.getByRole("img", { name: wordsOf(preview, false) }).locator(".ss-anim");
    await this.world.moment();
    return all.evaluateAll((them) => (them as unknown as { dataset: Record<string, string | undefined> }[]).map(({ dataset }) => dataset.enter));
  }
  /** Lines of a file, each with its number before it, and those that are marked. */
  async numberedLines(name: string): Promise<{ marked: number[]; lines: number[] }> {
    const all = await (
      await this.only(await this.of(["group"], name), `"${name}"`, ["group"])
    )
      .locator(":scope > div")
      .evaluateAll((rows) => (rows as unknown as El[]).map((row) => ({ line: parseInt(row.innerText, 10), marked: row.matches(".bad") })));
    return { marked: all.filter(({ marked }) => marked).map(({ line }) => line), lines: all.map(({ line }) => line) };
  }
  /** The name of a file in the question in front, by the places where its line may break. */
  fileNameParts(): Promise<string[]> {
    return this.page
      .locator("dialog:modal .ot-file-name")
      .first()
      .evaluate((el) =>
        [...(el as unknown as { childNodes: Iterable<{ textContent: string; nodeName: string }> }).childNodes]
          .filter(({ nodeName }) => nodeName !== "WBR")
          .map(({ textContent }) => textContent),
      );
  }
  /** How high the open menu's own heading is, in lines; how wide the menu is, and how wide it would be with a short one. */
  async menuHeading(): Promise<{ words: string; lines: number; wide: number; usual: number }> {
    const head = this.page.locator(".menu").filter({ visible: true }).last().locator("h4").first();
    return head.evaluate((el) => {
      const page = globalThis as unknown as {
        getComputedStyle(el: unknown): { lineHeight: string; fontSize: string; paddingTop: string; paddingBottom: string };
      };
      const { lineHeight, fontSize, paddingTop, paddingBottom } = page.getComputedStyle(el);
      const high = (el as unknown as El).getBoundingClientRect().height - parseFloat(paddingTop) - parseFloat(paddingBottom);
      const menu = (el as unknown as El).closest(".menu")! as unknown as El & { offsetWidth: number };
      const words = (el as unknown as El).innerText;
      const wide = menu.offsetWidth;
      (el as unknown as { textContent: string }).textContent = "A";
      const usual = menu.offsetWidth;
      (el as unknown as { textContent: string }).textContent = words;
      return { words, lines: Math.round(high / (parseFloat(lineHeight) || parseFloat(fontSize) * 1.3)), wide, usual };
    });
  }
  /** What was typed on this page, and still stands in its boxes: what doesn't is given back. */
  async typedAndGone(): Promise<string[]> {
    if (this.typed.size === 0) throw new Error("Nothing has been typed on this page");
    const gone = [];
    for (const [box, words] of this.typed) if ((await this.setting(box)) !== words) gone.push(`${box}: ${await this.setting(box)}`);
    return gone;
  }
  private readonly typed = new Map<string, string>();
  /** The steps of the rule that is open, in order: what each does, and how. No row: the arrows move a step. */
  async steps(): Promise<string[][]> {
    const heads = await this.page.locator(".re-step .re-blk-head").filter({ visible: true }).all();
    return Promise.all(heads.map(async (head) => (await head.locator(":scope > *").allInnerTexts()).map(squash).filter(Boolean)));
  }
  /** Where something is: a button, a box, a heading, or else the words themselves. */
  async place(name: string): Promise<Box> {
    if (name === "Menu") {
      // The Studio's own menu, down its side: it has no such words on it.
      const menu = this.page.locator("#sidebar").filter({ visible: true });
      if ((await menu.count()) > 0) return this.box(menu);
    }
    const front = await this.front();
    const set: Role[] = [...BOXES, ...SWITCHES, "slider"];
    const words = (whole: boolean): Locator => front.getByText(wordsOf(name, whole)).filter({ visible: true });
    // What says just that comes before a button that has it among other words. A slider or a box is meant before the words beside it.
    for (const it of [
      this.named(front, [...PRESSED, ...set, "heading"], name, true),
      this.named(front, set, name, false),
      // The part called "Played this stream", before the "Played" over a column of its table.
      this.named(front, ["heading"], name, false),
      words(true),
      this.named(front, PRESSED, name, false),
      words(false),
    ]) {
      const box = (await it.count()) > 0 ? await it.first().boundingBox() : null;
      if (box) return box;
    }
    throw new Error(`There is no "${name}" in the ${this.name}`);
  }
  /** Where a part of the page is. */
  async box(it: Locator): Promise<Box> {
    const box = await it.boundingBox();
    if (!box) throw new Error(`It isn't to be seen in the ${this.name}`);
    return box;
  }
  /** The next switch under another one is this. */
  async isRightUnder(name: string, above: string): Promise<void> {
    const top = async (one: string): Promise<number> =>
      (await (await this.only(await this.control(SWITCHES, one), `switch "${one}"`, SWITCHES)).boundingBox())!.y;
    const [from, to] = [await top(above), await top(name)];
    const all = await this.named(await this.front(), SWITCHES, "", false).evaluateAll((every) =>
      (every as unknown as { getBoundingClientRect(): { y: number } }[]).map((one) => one.getBoundingClientRect().y),
    );
    const between = all.filter((y) => y > from + 1 && y < to - 1).length;
    if (to <= from || between > 0) throw new Error(`"${name}" is ${to <= from ? "above" : `${between + 1} under`} "${above}" in the ${this.name}`);
  }
  /** All of a part of the page, by its name: the menu, the player, or a box with a question in front. */
  async boxOf(name: string): Promise<Box> {
    const parts = ["navigation", "contentinfo", "region", "dialog"] as const;
    const it = parts.map((role) => this.page.getByRole(role, { name: wordsOf(name, true) })).reduce((one, other) => one.or(other));
    return (await (
      await this.only(it.or(this.page.locator("footer").and(this.page.getByLabel(wordsOf(name, true)))), `part "${name}"`, ["dialog"])
    ).boundingBox())!;
  }
  /** What is under a heading, down to the next one. */
  async below(heading: string): Promise<string> {
    const it = (await this.front()).getByRole("heading", { name: wordsOf(heading, true) });
    if ((await it.count()) !== 1) throw new Error(`There is no heading "${heading}" in the ${this.name}`);
    return squash(
      await it.evaluate((el) => {
        let words = "";
        for (
          let one = (el as unknown as { nextElementSibling: El | null }).nextElementSibling;
          one && !one.matches("h1, h2, h3, h4");
          one = (one as unknown as { nextElementSibling: El | null }).nextElementSibling
        )
          words += ` ${one.innerText}`;
        return words;
      }),
    );
  }
  /** A whole part of the page, by the name it has for a screen reader: "Player". */
  async part(name: string): Promise<Locator> {
    const it = this.page
      .locator("[aria-label]")
      .and(this.page.getByLabel(wordsOf(name, true)))
      .filter({ visible: true });
    if ((await it.count()) !== 1) throw new Error(`There are ${await it.count()} parts called "${name}" in the ${this.name}`);
    return it;
  }
  /** Whether anything that is worked with has this name, and is to be seen. */
  async sees(name: string): Promise<boolean> {
    return (await (await this.of([...PRESSED, ...BOXES, ...SWITCHES, "slider"], name)).count()) > 0;
  }
  async canTurn(name: string): Promise<boolean> {
    return (await this.only(await this.control(["slider"], name), `slider "${name}"`, ["slider"])).isEnabled();
  }
  /** What comes up beside what the mouse is on. */
  async tip(): Promise<string> {
    const shown = this.page.getByRole("tooltip").filter({ visible: true });
    if ((await shown.count()) > 0) return this.words(shown.last());
    const [title] = await this.page.locator("[title]:hover").evaluateAll((all) => (all as unknown as El[]).map((el) => el.getAttribute("title")).reverse());
    return title ?? "";
  }
  /** Words, buttons and pictures of this part that share a place with another, two by two. */
  onTopOfEachOther(where: Locator): Promise<string[]> {
    return where.evaluate((area) => {
      const seen = (el: El): boolean =>
        (el as unknown as { checkVisibility(how: object): boolean }).checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const worked = "button, a, input, select, [role=slider], [role=img], img";
      const parts = [...(area as unknown as El).querySelectorAll("*")].flatMap((el) => {
        const words = [...(el as unknown as { childNodes: Iterable<{ nodeType: number; textContent: string }> }).childNodes].some(
          ({ nodeType, textContent }) => nodeType === 3 && textContent.trim() !== "",
        );
        const box = el.getBoundingClientRect();
        if (!(words || el.matches(worked)) || el.parentElement?.closest(worked) || !seen(el) || box.width <= 1 || box.height <= 1) return [];
        return [{ el, box, name: (el.getAttribute("aria-label") ?? el.innerText).replace(/\s+/g, " ").trim().slice(0, 60) || el.tagName }];
      });
      return parts.flatMap((one, i) =>
        parts
          .slice(i + 1)
          .filter(
            ({ el, box }) =>
              !one.el.contains(el) &&
              Math.min(box.right, one.box.right) - Math.max(box.left, one.box.left) > 1 &&
              Math.min(box.bottom, one.box.bottom) - Math.max(box.top, one.box.top) > 1,
          )
          .map((other) => `"${one.name}" and "${other.name}"`),
      );
    });
  }
  /** The top of a panel: the row its name is in. */
  headOf(panel: Locator): Locator {
    return panel
      .locator("div, header")
      .filter({ has: this.page.getByRole("heading") })
      .last();
  }
  /** What of these names isn't there, or not whole, inside this part of the page. */
  async missingFrom(names: string[], where: Locator): Promise<string[]> {
    const around = await this.box(where);
    const missing: string[] = [];
    for (const name of names) {
      const it = (await this.of([...PRESSED, "slider"], name, where)).or(where.getByText(wordsOf(name, true)).filter({ visible: true }));
      const box = (await it.count()) > 0 ? await it.first().boundingBox() : null;
      if (!box || !isInside(box, around)) missing.push(`"${name}"${box ? " (not all of it)" : ""}`);
    }
    return missing;
  }
  /**
   * What is cut off: words in too small a box, or anything that sticks out of what is around it and can't be scrolled to. What
   * only a screen reader is told of doesn't count.
   */
  async cutOff(where?: Locator): Promise<string[]> {
    return (where ?? (await this.front())).evaluate((area) => {
      type Seen = Omit<ReturnType<El["getBoundingClientRect"]>, "width" | "height">;
      const page = globalThis as unknown as {
        getComputedStyle(el: unknown): Record<"overflowX" | "overflowY" | "position" | "textOverflow", string>;
        innerWidth: number;
        innerHeight: number;
      };
      const hides = (how: string): boolean => how === "hidden" || how === "clip";
      const found = new Set<string>();
      for (const el of (area as unknown as El).querySelectorAll("*")) {
        const own = [...(el as unknown as { childNodes: Iterable<{ nodeType: number; textContent: string }> }).childNodes].some(
          ({ nodeType, textContent }) => nodeType === 3 && textContent.trim() !== "",
        );
        if (!own && !el.matches("button, input, select")) continue;
        // It waits above the page until the keyboard is on it.
        if (el.matches(".skip-link:not(:focus)")) continue;
        if (!(el as unknown as { checkVisibility(how: object): boolean }).checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const box = el.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1) continue;
        const { scrollWidth, clientWidth } = el as unknown as { scrollWidth: number; clientWidth: number };
        // What stands in a box can be longer than it: a person goes along it. What it asks for can't be gone along.
        const typed = el.matches("input:not(:placeholder-shown)");
        // One line on purpose, which ends in "…": all of it is in its tip.
        const inItsTip = page.getComputedStyle(el).textOverflow === "ellipsis" && (el.getAttribute("title") ?? "").length >= el.innerText.trim().length;
        let cut = !typed && !inItsTip && hides(page.getComputedStyle(el).overflowX) && scrollWidth > clientWidth + 1;
        let read = false;
        // What scrolls can be scrolled to: beyond it, only its other way counts.
        let [across, down] = [true, true];
        const out = (around: Seen): boolean =>
          (across && (box.left < around.left - 1 || box.right > around.right + 1)) || (down && (box.top < around.top - 1 || box.bottom > around.bottom + 1));
        for (let up = el.parentElement; up; up = up.parentElement) {
          const { overflowX, overflowY, position } = page.getComputedStyle(up);
          const around = up.getBoundingClientRect();
          if (around.width <= 1 && hides(overflowX)) read = true;
          if (/auto|scroll/.test(overflowX)) across = false;
          if (/auto|scroll/.test(overflowY)) down = false;
          if ((hides(overflowX) || hides(overflowY)) && out(around)) cut = true;
          // It stands in the window: what it hangs under in the page neither cuts it off nor scrolls it.
          if (position === "fixed") break;
        }
        if (out({ left: 0, top: 0, right: page.innerWidth, bottom: page.innerHeight })) cut = true;
        if (cut && !read) found.add((el.getAttribute("aria-label") ?? el.innerText).replace(/\s+/g, " ").trim().slice(0, 60) || el.tagName);
      }
      return [...found];
    });
  }
  /** Takes the edge beside a panel and makes it narrower a little at a time, as a slow hand does, with a look at each stop. */
  async narrowPanel(name: string, by: number, least: number, look: () => Promise<void>): Promise<void> {
    const panel = await this.thing(name);
    const now = await this.box(panel);
    const { x, way } = await this.edgeOf(name, now);
    await this.page.mouse.move(x, now.y + 10);
    await this.page.mouse.down();
    for (let moved = by; now.width - moved >= least; moved += by) {
      await this.page.mouse.move(x - moved * way, now.y + 10);
      await this.world.time.settle();
      await look();
    }
    await this.page.mouse.up();
    await this.world.moment();
  }
  /**
   * Scrolls to it, and waits until the page has been told. What is drawn only in sight goes by an IntersectionObserver, which the
   * browser tells in its own time and not the pretend clock's: on a busy computer that is later than any number of pretend seconds.
   * One made now is told after those the page has.
   */
  async comeTo(it: Locator): Promise<void> {
    await it.scrollIntoViewIfNeeded();
    await it.evaluate((el) => {
      interface Observer {
        observe(el: unknown): void;
        disconnect(): void;
      }
      const { IntersectionObserver } = globalThis as unknown as { IntersectionObserver: new (told: () => void) => Observer };
      return new Promise<void>((resolve) => {
        const observer = new IntersectionObserver(() => {
          observer.disconnect();
          resolve();
        });
        observer.observe(el);
      });
    });
    await this.world.moment();
  }
  /** Makes a panel of the dashboard this wide, by the edge between it and the one beside it. */
  async widenPanel(name: string, width: number): Promise<void> {
    // Its edge can be held only where it can be seen.
    await (await this.thing(name)).scrollIntoViewIfNeeded();
    const now = await this.box(await this.thing(name));
    await this.dragEdgeOf(name, now, width - now.width);
    // The edge stops up to 4 pixels short of the pointer, as the room round a column isn't shared out: past it by as much.
    const then = await this.box(await this.thing(name));
    await this.dragEdgeOf(name, then, 2 * (width - then.width));
    const { width: is } = await this.box(await this.thing(name));
    if (Math.abs(is - width) > 1) throw new Error(`"${name}" is ${Math.round(is)} pixels wide`);
  }
  /** Where it is, and which way makes the panel wider: 1 is to the right. */
  private async edgeOf(name: string, now: Box): Promise<{ x: number; way: 1 | -1 }> {
    const edges = this.page.locator("[role=separator][aria-orientation=vertical]").filter({ visible: true });
    const beside = (
      await edges.evaluateAll((all) => (all as unknown as El[]).map((el) => el.getBoundingClientRect()).map(({ left, right }) => ({ left, right })))
    )
      .map(({ left, right }) => ({ x: (left + right) / 2, before: Math.abs(right - now.x), after: Math.abs(left - now.x - now.width) }))
      .sort((a, b) => Math.min(a.before, a.after) - Math.min(b.before, b.after))[0];
    if (!beside) throw new Error(`Nothing beside "${name}" can be dragged`);
    return { x: beside.x, way: beside.before < beside.after ? -1 : 1 };
  }
  private async dragEdgeOf(name: string, now: Box, wider: number): Promise<void> {
    const { x, way } = await this.edgeOf(name, now);
    await this.page.mouse.move(x, now.y + 10);
    await this.page.mouse.down();
    await this.page.mouse.move(x + wider * way, now.y + 10, { steps: 4 });
    await this.page.mouse.up();
    await this.world.moment();
  }
  /** All of it can be seen as the page stands: nothing it scrolls in, no edge of the window and nothing in front of it hides a part. */
  async isInView(name: string): Promise<boolean> {
    const at = await this.place(name);
    return this.page.evaluate(({ x, y, width, height }) => {
      const { document, innerWidth, innerHeight } = globalThis as unknown as {
        document: { elementFromPoint(x: number, y: number): El | null };
        innerWidth: number;
        innerHeight: number;
      };
      if (x < -1 || y < -1 || x + width > innerWidth + 1 || y + height > innerHeight + 1) return false;
      // What is there when it is looked at in its middle and near each corner: always it, or what it is written on.
      const inset = (long: number): number => Math.min(3, long / 4);
      const across = [x + inset(width), x + width / 2, x + width - inset(width)];
      const down = [y + inset(height), y + height / 2, y + height - inset(height)];
      const middle = document.elementFromPoint(across[1]!, down[1]!);
      if (!middle) return false;
      return across.every((left) =>
        down.every((top) => {
          const there = document.elementFromPoint(left, top);
          if (!there) return false;
          const { left: from, right, top: above, bottom } = there.getBoundingClientRect();
          // Something of its own size or inside it, or around it: never something else that ends within it.
          const inside = from >= x - 1 && right <= x + width + 1 && above >= y - 1 && bottom <= y + height + 1;
          return inside || there.contains(middle) || middle.contains(there);
        }),
      );
    }, at);
  }
  /**
   * What is ticked, by the words beside each tick, and which of these names has none. Only of the lists these stand in: a page
   * may have other boxes to tick. A tick can be a box, or a picture that is read out as "Done".
   */
  async ticks(names: string[]): Promise<{ ticked: string[]; more: string[] }> {
    const rows = await (
      await this.front()
    )
      .locator("input[type=checkbox], [role=checkbox], input[type=radio], [role=radio], [role=option], .vw-tick[aria-pressed], li > * > .sr-only:first-child")
      .filter({ visible: true })
      .evaluateAll((all) => {
        const lists: (El | null)[] = [];
        return (all as unknown as (El & { labels?: { innerText: string }[] })[]).map((el) => {
          const picture = el.matches(".sr-only");
          const row = el.closest("[aria-posinset], li, tr, [role=listitem], [role=option]") ?? el.closest("label, .setting, .row") ?? el;
          const list = row.closest("ul, ol, table, [role=list], [role=listbox], [role=group], [role=radiogroup], fieldset, section, dialog, main");
          if (!lists.includes(list)) lists.push(list);
          const words = [el.getAttribute("aria-label") ?? "", el.labels?.[0]?.innerText ?? "", row.innerText.replace(/^Done:\s*/, "")];
          return {
            words: words.flatMap((one) => [one, ...one.split("\n")]).map((one) => one.replace(/\s+/g, " ").trim()),
            list: lists.indexOf(list),
            on: picture ? el.innerText.trim() === "Done:" : el.matches(":checked, [aria-checked=true], [aria-selected=true], [aria-pressed=true]"),
          };
        });
      });
    const called = (name: string): typeof rows => rows.filter(({ words }) => words.some((one) => wordsOf(name, true).test(one)));
    const meant = names.flatMap(called);
    return {
      ticked: names.filter((name) => called(name).some(({ on }) => on)),
      more: rows.filter((row) => row.on && !meant.includes(row) && meant.some(({ list }) => list === row.list)).map(({ words }) => words.find(Boolean) ?? "?"),
    };
  }
  /** The Studio's own menu down its side: its groups, and the pages in each, folded away or not. */
  async studioMenu(): Promise<{ group: string; pages: string[] }[]> {
    const groups = await this.page.locator("#sidebar .nav-group-box").all();
    return Promise.all(
      groups.map(async (group) => ({
        group: squash((await group.locator(".nav-group-name").allTextContents()).join("")),
        pages: (await group.locator(".nav-item .grow").allTextContents()).map(squash),
      })),
    );
  }
  isOnPage(page: string): boolean {
    return new URL(this.page.url()).hash === PAGE_ROUTES[page];
  }
  /** What the page is headed with, all of it. */
  async title(): Promise<string> {
    const head = this.page.getByRole("main").getByRole("heading", { level: 1 }).filter({ visible: true });
    return squash(await (await this.only(head, "title", ["heading"])).innerText());
  }
  /** The page's headings, in the order a screen reader goes through them. */
  async headings(): Promise<{ level: number; heading: string }[]> {
    const all = await this.page.getByRole("main").getByRole("heading").filter({ visible: true }).all();
    return Promise.all(
      all.map(async (one) => ({
        level: await one.evaluate((el) => Number(/^H(\d)$/.exec((el as unknown as { tagName: string }).tagName)?.[1])),
        heading: squash(await one.innerText()),
      })),
    );
  }
  /** "Backups and moving › Restore from a backup": the path in the bar above a page that is below another. */
  async pathAbove(): Promise<string> {
    const steps = this.page.locator(".back-bar .crumb").filter({ visible: true });
    return (await steps.locator("a, b, span:not([aria-hidden])").allInnerTexts()).map(squash).join(" › ");
  }
  /** One of the ways back there are: "Back" and what else its button says, a page of the path, a key, the mouse. */
  async goBack(way: string): Promise<void> {
    if (way === "Esc" || way === "Alt + Left") return this.key(way);
    if (way === "the back button on my mouse")
      // Playwright has no such button to press.
      await this.page.evaluate(() => {
        const { document, MouseEvent } = globalThis as unknown as {
          document: { body: { dispatchEvent(event: unknown): void } };
          MouseEvent: new (type: string, init: object) => unknown;
        };
        for (const type of ["mousedown", "mouseup"]) document.body.dispatchEvent(new MouseEvent(type, { button: 3, bubbles: true, cancelable: true }));
      });
    else {
      const bar = this.page.locator(".back-bar").filter({ visible: true });
      await this.tap(
        await this.only(bar.locator("a, button").filter({ hasText: wordsOf(way, true) }), `"${way}" in the bar above the page`, ["link", "button"], bar),
      );
    }
    await this.world.moment();
  }
  /** The groups of the menu down the side that are open, or all there are. */
  async menuGroups(which: "open" | "all" = "open"): Promise<string[]> {
    const names = this.page.locator(`#sidebar button.nav-group${which === "open" ? "[aria-expanded=true]" : ""} .nav-group-name`);
    return (await names.allTextContents()).map(squash);
  }
  /** Presses a group's heading there: it folds, or opens. */
  async foldMenu(group: string): Promise<void> {
    await this.page
      .locator("#sidebar button.nav-group")
      .filter({ hasText: withNumber(group) })
      .click();
    await this.world.moment();
  }
  async litInMenu(): Promise<string[]> {
    return (await this.page.locator("#sidebar [aria-current=page]").allTextContents()).map((words) => squash(words).replace(/\d+$/, ""));
  }
  /** How many things need a look there, by the number beside a page or a folded group; none: "". */
  async needsInMenu(name: string): Promise<string> {
    const like = new RegExp(`^\\s*${wordsOf(name).source}[\\s\\d]*$`);
    const entry = this.page.locator("#sidebar").locator(".nav-item, .nav-group").filter({ hasText: like }).filter({ visible: true });
    return (await entry.locator(".chip").allTextContents()).map(squash).join(" ");
  }
  /** Below its groups, always in view. */
  async footOfMenu(): Promise<string[]> {
    return (await this.page.locator("#sidebar .sb-foot .nav-item").filter({ visible: true }).allTextContents()).map(squash);
  }
  /** Whether the menu can be scrolled, and whether this stays in view when it is, to its end and back. */
  async staysInMenu(name: string): Promise<{ scrolls: boolean; isIn: boolean }> {
    const menu = this.page.locator("#sidebar");
    const entry = menu.locator(".nav-item").filter({ hasText: wordsOf(name, true) });
    const isIn: boolean[] = [];
    let scrolls = false;
    for (const to of [0, 100_000, 0]) {
      const now = await menu.evaluate((el, to) => {
        type Part = El & { scrollTop: number; scrollHeight: number; clientHeight: number };
        const parts = [el as unknown as Part, ...((el as unknown as El).querySelectorAll("*") as Iterable<Part>)];
        const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { overflowY: string } };
        const scrolling = parts.filter((one) => one.scrollHeight > one.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(one).overflowY));
        for (const one of scrolling) one.scrollTop = to;
        return scrolling.length > 0;
      }, to);
      scrolls ||= now;
      isIn.push(await this.inWindow(entry));
    }
    return { scrolls, isIn: isIn.every(Boolean) };
  }
  private async inWindow(it: Locator): Promise<boolean> {
    const { width, height } = this.page.viewportSize()!;
    return isInside(await this.box(it), { x: 0, y: 0, width, height });
  }
  menuEntryHeights(): Promise<number[]> {
    return this.page
      .locator("#sidebar .nav-item")
      .filter({ visible: true })
      .evaluateAll((all) => (all as unknown as El[]).map((el) => el.getBoundingClientRect().height));
  }
  /** A page of the menu down the side, by a click; its group is opened first where it is folded. */
  async chooseInStudioMenu(page: string): Promise<void> {
    const entry = this.page.locator("a.nav-item").filter({ hasText: withNumber(page) });
    if ((await entry.count()) !== 1) throw new Error(`The menu has no "${page}" that opens`);
    if (!(await entry.isVisible())) await this.page.locator("#sidebar [data-group]").filter({ has: entry }).locator("button.nav-group").click();
    await entry.click();
    await this.world.moment();
  }
  /**
   * The columns the open page stands in, from the left, each with its headings (of the second level) and where it starts;
   * and how far under the page's head the first of it is.
   */
  async columns(): Promise<{ gap: number; columns: { top: number; headings: string[] }[] }> {
    await this.world.time.settle();
    return this.page.getByRole("main").evaluate((main) => {
      const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { position: string } };
      const seen = (el: El): boolean => {
        const { width, height } = el.getBoundingClientRect();
        return width > 1 && height > 1 && !/absolute|fixed/.test(getComputedStyle(el).position) && !el.matches(".page-head, .crumbs");
      };
      const kids = (el: El): El[] => [...el.children].filter(seen);
      /** Of the parts of a page, those that stand beside each other. */
      const split = (el: El): El[][] => {
        const parts = kids(el);
        if (el.matches("section, .card, .sec, ul, ol, table, form") || parts.length === 0) return [[el]];
        const byLeft = new Map<number, El[]>();
        for (const part of parts) {
          const left = Math.round(part.getBoundingClientRect().left);
          byLeft.set(left, [...(byLeft.get(left) ?? []), part]);
        }
        // Buttons in a row are no columns.
        const columns = [...byLeft.entries()]
          .sort(([a], [b]) => a - b)
          .map(([, its]) => its)
          .filter((its) => its.some((part) => part.getBoundingClientRect().width >= 200));
        if (columns.length > 1) return columns;
        // A row of two cards is no column: only what most of the page is in has any.
        const most = parts.filter((part) => part.getBoundingClientRect().height > 0.6 * el.getBoundingClientRect().height);
        return most.map(split).find((its) => its.length > 1) ?? [parts];
      };
      const page = main as unknown as El;
      const head = [...page.querySelectorAll(".page-head")][0] ?? [...page.querySelectorAll("h1")][0]!;
      const { bottom } = head.getBoundingClientRect();
      /** What comes first after the head, wherever that is. */
      const after = [...page.querySelectorAll("*")]
        .filter((el) => seen(el) && !head.contains(el) && !el.contains(head))
        .map((el) => el.getBoundingClientRect().top);
      const around = head.parentElement!;
      return {
        gap: Math.round(Math.min(...after.filter((top) => top > bottom - 1)) - bottom),
        // An editor and a wide table have a layout of their own.
        columns: (page.getAttribute("data-page") === "full" ? [] : split(around)).map((its) => ({
          top: Math.round(Math.min(...its.map((el) => el.getBoundingClientRect().top))),
          headings: its
            .flatMap((el) => (el.matches("h2") ? [el] : [...el.querySelectorAll("h2")]))
            .filter(seen)
            .map((el) => (el.innerText ?? "").replace(/\s+/g, " ").trim()),
        })),
      };
    });
  }
  /** Every box that is ticked, by its own name: a card's title, not all that is said on the card. */
  async allTicked(): Promise<string[]> {
    const boxes = (await this.front()).getByRole("checkbox", { checked: true });
    return boxes.evaluateAll((all) =>
      (all as unknown as (El & { labels?: El[] })[]).map((el) => {
        const beside = el.labels?.[0]?.innerText ?? el.closest("label, li, tr, .row, .setting")?.innerText ?? "";
        return (el.getAttribute("aria-label") ?? beside).trim().split("\n")[0]!;
      }),
    );
  }
  /** Where setup is: its page's heading, and what the foot says the step is. null: this is no page of setup. */
  async setupPlace(): Promise<string[] | null> {
    if (!new URL(this.page.url()).hash.startsWith("#setup")) return null;
    const words = await this.page.locator("main h1, .wz-mid .where").allInnerTexts();
    return words.flatMap((one) => [one, ...one.split(" · ")]).map((one) => one.replace(/\s+/g, " ").trim());
  }
  /** Adds words of my own to a list of them: in its box, with Enter or the button beside it. Some have the box behind "Add". */
  async add(words: string, list: string): Promise<void> {
    const adding = this.page.getByRole("button", { name: /^Add\b/ });
    const boxes = BOXES.map((role) => this.page.getByRole(role)).reduce((one, other) => one.or(other));
    const part = await this.thing(list, adding.or(boxes));
    if ((await part.locator(boxes).filter({ visible: true }).count()) === 0) {
      await (await this.only(part.locator(adding).filter({ visible: true }), `"Add" in "${list}"`, PRESSED, part)).click();
      await this.world.time.settle();
    }
    const box = await this.only((await this.thing(list, boxes)).locator(boxes).filter({ visible: true }), `box to add to "${list}" with`, BOXES);
    await box.click();
    // What it wouldn't take before may still be in it.
    await box.press("ControlOrMeta+a");
    await this.page.keyboard.type(words);
    await this.page.keyboard.press("Enter");
    await this.world.moment();
  }
  /** A box that is there and takes no words now. */
  async canType(box: string): Promise<boolean> {
    const it = await this.only(await this.control(BOXES, box), `box "${box}"`, BOXES);
    return it.isEditable();
  }
  /** What the page itself has to type in; around it are the Studio's own. */
  async boxes(): Promise<string[]> {
    const all = this.page.locator(AROUND["the page"]!);
    return all
      .locator("input:not([type=checkbox], [type=radio], [type=range]), textarea, [contenteditable=true]")
      .filter({ visible: true })
      .evaluateAll((boxes) => (boxes as unknown as { outerHTML: string }[]).map((box) => box.outerHTML));
  }
  /** How many places say it. */
  async timesSaid(text: string): Promise<number> {
    return [...(await this.words(await this.front())).matchAll(new RegExp(wordsOf(text).source, "g"))].length;
  }
  /** Side by side: on one line, however tall each is. */
  async isBeside(one: string, other: string): Promise<boolean> {
    // Two tabs take turns: only one of the parts they open is there.
    if ((await (await this.of(["tab"], one)).count()) === 1 && (await (await this.of(["tab"], other)).count()) === 1) return false;
    const [a, b] = [await this.place(one), await this.place(other)];
    return a.y < b.y + b.height && b.y < a.y + a.height && (a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1);
  }
  /** The list of this name, the one under that heading ("Made elsewhere · 3"), or else what the name is about. */
  async listCalled(name: string): Promise<Locator> {
    // The show's own page has it under that heading; the dashboard's panel is nothing but it.
    const onPanel = (await this.front()).locator(".ro-panel :is(.ro-plan, .ro-list)").filter({ visible: true });
    if (name === "Parts, in order" && (await onPanel.count()) === 1) return onPanel;
    const named = (await this.front())
      .locator("ul, ol, table, [role=list], [role=listbox], [role=table], nav, .so-have")
      .and(this.page.getByLabel(wordsOf(name, true)));
    const seen = named.filter({ visible: true });
    if ((await seen.count()) === 1) return seen;
    // Pictures or videos to pick from, in a part of the page with that name.
    const cards = (await this.front())
      .locator("section")
      .and(this.page.getByLabel(wordsOf(name, true)))
      .filter({ visible: true, has: this.page.locator("button.card[aria-pressed]") });
    if ((await cards.count()) === 1) return cards;
    const inMenu = this.page
      .getByRole("menu")
      .getByRole("group", { name: wordsOf(name, true) })
      .filter({ visible: true });
    if ((await inMenu.count()) === 1) return inMenu;
    // The actions a deck's button can have, in groups.
    const group = (await this.front()).locator(".dke-group").filter({ has: this.page.getByRole("heading", { name: wordsOf(name, true) }) });
    if ((await group.count()) === 1) return group;
    // What needs a look, one under another.
    const notes = this.page.getByRole("region", { name: wordsOf(name, true) }).filter({ visible: true, has: this.page.locator(".banner") });
    if ((await notes.count()) === 1) return notes;
    const heading = (await this.front()).getByRole("heading", { name: new RegExp(`^\\s*${wordsOf(name).source}( · .*)?\\s*$`) }).filter({ visible: true });
    const column = heading.last().locator("xpath=ancestor::*[contains(concat(' ', @class, ' '), ' rule-col ')]");
    if ((await heading.count()) > 0 && (await column.count()) > 0) return column;
    const under = heading
      .last()
      .locator(
        "xpath=following::*[self::ul or self::ol or self::table or @role='list' or contains(concat(' ', @class, ' '), ' list ') or contains(@class, 'vw-roles-card')][1]",
      );
    return (await heading.count()) > 0 && (await under.count()) > 0 ? under : this.thing(name);
  }
  /** The lines of the lists on the page that have no button (or switch, as "Switch") of one of these names that can be pressed. */
  async linesWithout(buttons: string[], lines: number): Promise<string[]> {
    const rows = (await this.front()).locator(ROW).filter({ visible: true, has: this.page.locator("button, a, [role=switch]") });
    const all = await rows.all();
    const without = [];
    let whole = 0;
    for (const row of all) {
      const found = await Promise.all(
        buttons.map(async (name) => {
          const it =
            name === "Switch" ? row.getByRole("switch") : row.getByRole("button", { name: wordsOf(name) }).or(row.getByRole("link", { name: wordsOf(name) }));
          return (await it.count()) === 1 && (await it.isEnabled()) && (await it.isVisible());
        }),
      );
      if (found.every(Boolean)) whole++;
      else without.push(`${squash(await row.innerText())}: no ${buttons.filter((_, i) => !found[i]).join(", ")}`);
    }
    return whole === lines ? [] : [`${whole} of the ${lines} lines have them all`, ...without];
  }
  /** Which stop of the keyboard's it is on: a list or a row of choices is one, whichever of them is chosen. */
  async stop(): Promise<number> {
    return this.page.evaluate(
      ([used, groups]) => {
        const { document } = globalThis as unknown as { document: { activeElement: El | null; querySelectorAll(selector: string): Iterable<El> } };
        const now = document.activeElement;
        const group = now?.closest(groups) ?? now;
        return [...document.querySelectorAll(`${used}, ${groups}`)].findIndex((el) => el === group);
      },
      [USED, ONE_STOP] as const,
    );
  }
  /** How many rows that list has. A long one is drawn only where it is seen, and says how long it is. */
  async rowsOf(name: string): Promise<number> {
    const list = await this.listCalled(name);
    const long = list.locator("[aria-posinset]");
    if ((await long.count()) > 0) return Number(await long.first().getAttribute("aria-setsize"));
    return (await this.lists(list)).flat().length;
  }
  /** What slides in over the page's right side: the list of who is in chat, somebody's card. */
  private drawer(name: string): Locator {
    return this.page
      .locator(".drawer")
      .filter({ visible: true })
      .filter({ has: this.page.getByRole("heading", { name: wordsOf(name, true) }) });
  }
  /** Presses somebody in the list of who is in chat, which is open. False when they aren't in it. */
  async pressChatter(name: string): Promise<boolean> {
    const them = this.drawer("Chatters")
      .locator("[data-person]")
      .filter({ hasText: wordsOf(name) });
    if ((await them.count()) === 0) return false;
    await them.first().click();
    await this.world.moment();
    return true;
  }
  /** Somebody's card, which has to be open: each part of it by its name, what it says and what is under that. */
  async card(name: string): Promise<Map<string, { says: string; under: string }>> {
    const card = this.drawer(name);
    if ((await card.count()) !== 1) throw new Error(`${name}'s card isn't open in the ${this.name}`);
    const parts = new Map<string, { says: string; under: string }>();
    for (const tile of await card.locator(".tile").all()) {
      const line = async (tag: string): Promise<string> => squash((await tile.locator(tag).allInnerTexts())[0] ?? "");
      const [label = "", won] = (await line("span")).split(/(?<=^Won)$/);
      parts.set(won ?? label, { says: await line("b"), under: await line("small") });
    }
    const roles = card.locator(".vw-chip");
    parts.set("Your roles", { says: (await roles.allInnerTexts()).map(squash).join(", "), under: "" });
    const note = card.getByRole("textbox", { name: "Your note" });
    parts.set("Your note", { says: (await note.count()) > 0 ? await note.inputValue() : "", under: "" });
    const lines = card.locator(".chat-user-lines .chat-line .chat-body");
    parts.set("Recent messages", { says: (await lines.allInnerTexts()).map(squash).join("\n"), under: "" });
    return parts;
  }
  /** Which of the two comes first in the page, from its top, or from the left where they are on one line. */
  async comesAfter(one: string, other: string): Promise<boolean> {
    const [a, b] = [await this.place(one), await this.place(other)];
    return a.y >= b.y + b.height / 2 || (Math.abs(a.y - b.y) < b.height / 2 && a.x >= b.x + b.width - 1);
  }
  /** The words in the part of the page headed with this, each as it stands there. */
  async under(heading: string): Promise<string[]> {
    const inMenu = this.page.getByRole("menu").filter({ visible: true }).last();
    if ((await inMenu.count()) > 0) {
      const all = (await this.underHeadings()).filter((one) => one.heading === heading);
      if (all.length > 0) return all.map(({ name }) => name);
    }
    const named = { name: wordsOf(heading, true) };
    const front = await this.front();
    const parts = front
      .getByRole("region", named)
      .or(front.getByRole("group", named))
      .or(front.getByRole("list", named))
      .or(front.getByRole("table", named))
      .filter({ visible: true });
    // The choices of a list that opens, which are in groups there.
    const choices = front.locator("select").filter({ visible: true }).locator(`optgroup[label="${heading}"] option`);
    if ((await choices.count()) > 0) return (await choices.allTextContents()).map(squash);
    if ((await parts.count()) === 0) throw new Error(`Nothing in the ${this.name} is headed "${heading}"`);
    return (await parts.first().innerText())
      .split(/[\n\t]/)
      .map(squash)
      .filter(Boolean);
  }
  /** In the part headed with that; or, where it heads nothing, in the next line below it. */
  async isUnder(name: string, heading: string): Promise<boolean> {
    const said = await this.under(heading).catch(() => null);
    if (said) return said.includes(name);
    const [a, b] = [await this.place(name), await this.place(heading)];
    const over = a.x < b.x + b.width && b.x < a.x + a.width;
    // A part that begins with those words has this inside it, a line lower.
    if (a.y + a.height <= b.y + b.height) return over && a.y >= b.y + LINE;
    return over && a.y >= b.y + b.height / 2 && a.y - (b.y + b.height) < a.height;
  }
  async isAbove(one: string, other: string): Promise<boolean> {
    const [a, b] = [await this.place(one), await this.place(other)];
    return a.y + a.height <= b.y;
  }
  /** The rows of a table that stop before its edge, or go past it, by their words. */
  async shortRows(): Promise<string[]> {
    const rows = this.page.locator("tr").filter({ visible: true });
    if ((await rows.count()) === 0) throw new Error("There is no table on the page");
    return rows.evaluateAll((all) =>
      (all as unknown as (Omit<El, "closest"> & { closest(selector: string): El })[]).flatMap((row) => {
        const ends = Math.max(...[...row.children].map((cell) => cell.getBoundingClientRect().right));
        return Math.abs(row.closest("table").getBoundingClientRect().right - ends) > 2 ? [row.innerText] : [];
      }),
    );
  }
  /** How much of the page's width the panel headed with this takes, from 0 to 1. */
  async widthTaken(heading: string): Promise<number> {
    const panel = (await this.front())
      .locator("section, .panel")
      .filter({ has: this.page.getByRole("heading", { name: wordsOf(heading) }) })
      .last();
    return panel.evaluate((el) => {
      const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { paddingLeft: string; paddingRight: string } };
      const taken = (el as unknown as El).getBoundingClientRect().width;
      let room = 0;
      // All there is between the page's own edges, but for the space that is left empty along them.
      for (let one = (el as unknown as El).parentElement; one; one = one.parentElement) {
        room -= parseFloat(getComputedStyle(one).paddingLeft) + parseFloat(getComputedStyle(one).paddingRight);
        if (one.matches("main")) return taken / (room + (one as unknown as { clientWidth: number }).clientWidth);
      }
      return 0;
    });
  }
  /** The whole of these words can be read: none of them cut off where they stand, or in the tip of what the mouse is over. */
  async seesWhole(text: string, said: (words: string) => string): Promise<void> {
    const { read, tips } = await this.page.evaluate(() => {
      const { document } = globalThis as unknown as {
        document: { querySelectorAll(selector: string): Iterable<El & { scrollWidth: number; clientWidth: number }> };
      };
      const shown = [...document.querySelectorAll("body *")].filter(
        (el) => el.innerText && [...el.children].length === 0 && el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().width > 1,
      );
      return {
        read: shown.map((el) => el.innerText),
        tips: [...document.querySelectorAll(":hover")].flatMap((el) => el.getAttribute("title") ?? []),
      };
    });
    const all = [...read, ...tips].map((one) => squash(said(one)));
    if (!all.includes(squash(text))) throw new Error(`The mouse shows: ${tips.map(said).join(" · ") || "nothing"}`);
  }
  /** Each place on the page where this folder's path stands: its own name, and how the rest of the path looks beside that. */
  async paths(name: string): Promise<{ name: string; dimmer: boolean; cut: "at the start" | "at the end" | "no"; path: string }[]> {
    const all = (await this.front())
      .locator(".path-text")
      .filter({ visible: true })
      .filter({ has: this.page.getByText(wordsOf(name, true)) });
    return all.evaluateAll((paths) =>
      (paths as unknown as (El & { querySelector(selector: string): El | null })[]).map((el) => {
        const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { color: string; opacity: string; fontSize: string } };
        const [own, rest] = [...el.children].filter((child) => child.getBoundingClientRect().width > 1) as [El, El | undefined];
        /** How light it is. The Studio is dark, so what is dimmed is darker. */
        const light = (one: El): number => (getComputedStyle(one).color.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((sum, part) => sum + Number(part), 0);
        const inside = rest && [...rest.children][0]?.getBoundingClientRect();
        const box = rest?.getBoundingClientRect();
        return {
          name: own.innerText,
          path: rest?.textContent ?? "",
          dimmer: rest !== undefined && light(rest) < light(own),
          cut: !inside || !box ? "no" : inside.left < box.left - 1 ? "at the start" : inside.right > box.right + 1 ? "at the end" : "no",
        };
      }),
    );
  }
  /** Every list on the page: its rows, and what each says, a place at a time. With no rows, the small names that can each be taken away. */
  async lists(where?: Locator): Promise<string[][][]> {
    return (await this.listRows(where)).map((list) => list.map(({ words }) => words));
  }
  private async listRows(where?: Locator): Promise<ListRow[][]> {
    const area = where ?? (await this.front());
    // A part of a menu that is open: what it offers. A name with "New" or a reason after it is there by itself as well.
    if (where && (await where.locator("xpath=ancestor-or-self::*[@role='menu']").count()) > 0) {
      const all = await this.names(["menuitem", "menuitemcheckbox", "menuitemradio"], where, true);
      const alone = await this.underHeadings();
      return [all.map((name) => ({ words: [name, ...alone.flatMap((one) => (name.startsWith(`${one.name} `) ? [one.name] : []))], under: {} }))];
    }
    // A list of the pages there are, each a link: what each says, and its parts.
    if (where && (await where.evaluate((el) => (el as unknown as El).tagName)) === "NAV")
      return [
        await where
          .getByRole("link")
          .evaluateAll((all) =>
            (all as unknown as El[]).map((el) => ({ words: [el, ...el.children].map((one) => one.innerText.replace(/\s+/g, " ").trim()), under: {} })),
          ),
      ];
    // Rows as such; or, as setup has the services, cards one under another; or the small names.
    const kinds = [ROW, ".setup-don", ".setting:has(> .so-have-tick)", ".chip:has(button)", "button.chip", ...(where ? [".banner"] : [])];
    const counts = await Promise.all(kinds.map((kind) => area.locator(kind).filter({ visible: true }).count()));
    const rows = kinds[counts.findIndex((count) => count > 0)] ?? ROW;
    return area.evaluate((area, selector) => {
      const seen = (el: El): boolean => {
        const { width, height } = el.getBoundingClientRect();
        return width > 0 && height > 0 && (el as unknown as { checkVisibility(options: object): boolean }).checkVisibility({ visibilityProperty: true });
      };
      type Row = { words: string[]; under: Record<string, string[]> };
      const tidy = (all: string[]): string[] => [...new Set(all.map((one) => one.replace(/\s+/g, " ").trim()).filter(Boolean))];
      /** All that is said in a row, or in one cell of it, a place at a time. */
      const sayings = (row: El): string[] => {
        // Of a choice only what is chosen.
        const SAID = "*:not(option:not(:checked))";
        const parts = [...row.querySelectorAll(SAID)].filter(
          (el) => [...el.children].every((child) => !child.textContent.trim()) && el.textContent.trim() !== "" && seen(el),
        );
        /** Words with something else beside them: "One.m4a" and, in a part of its own, "ALAC". */
        const between = [row, ...row.querySelectorAll(SAID)].flatMap((el) =>
          [...(el as unknown as { childNodes: Iterable<{ nodeType: number; textContent: string }> }).childNodes]
            .filter(({ nodeType }) => nodeType === 3)
            .map(({ textContent }) => textContent),
        );
        // A badge is drawn in capitals, whatever its word is.
        const cells = [row, ...row.children].filter((el) => [...el.querySelectorAll(".badge")].length > 0).map((el) => el.textContent);
        // Whether it is ticked is a cell of its own.
        const ticks = [...row.querySelectorAll("input[type=checkbox]")];
        const ticked = ticks.length === 1 ? [ticks[0]!.matches(":checked") ? "on" : "off"] : [];
        return [
          row.innerText,
          ...cells,
          ...ticked,
          ...parts.map((el) => el.innerText || el.textContent),
          ...between,
          ...[...row.querySelectorAll(SAID)].map((el) => ("innerText" in el ? el.innerText : "")),
          // Its switch, which says nothing itself.
          ...[...row.querySelectorAll("[role=switch]")].map((el) => (el.matches(":checked, [aria-checked=true]") ? "on" : "off")),
          // "Tidewater · Moss Radio": the song, and who it is by.
          ...row.innerText.split(" · "),
        ];
      };
      /** What stands under each heading that shows, of the table it is in: a narrow window leaves some out. One cell across all of them stands under the first. */
      const underHeadings = (row: El): Record<string, string[]> => {
        const table = row.closest("table, [role=table], [role=grid], [role=treegrid]");
        const headings = table
          ? [...table.querySelectorAll("thead th, [role=columnheader]")].map((el) => (seen(el) ? el.textContent.trim().toLowerCase() : ""))
          : [];
        const under: Record<string, string[]> = {};
        let at = 0;
        for (const cell of [...row.children].filter((el) => el.matches("td, th, [role=cell], [role=gridcell], [role=rowheader]"))) {
          const heading = headings[at];
          const its = seen(cell) ? sayings(cell) : [];
          // A switch says its column too: "Windows: on".
          const isOn = [...cell.querySelectorAll("[role=switch]")].map((el) => `${heading}: ${el.matches(":checked, [aria-checked=true]") ? "on" : "off"}`);
          const said = tidy([...its, ...isOn]);
          const across = Number(cell.getAttribute("colspan") ?? 1);
          for (let i = 0; i < across; i++, at++) if (headings[at]) under[headings[at]!] = i === 0 ? said : [];
        }
        return under;
      };
      const lists = new Map<El | null, Row[]>();
      const all = [...(area as unknown as El).querySelectorAll(selector)].filter(
        (row) => seen(row) && !row.closest("nav, [role=menu], [role=dialog]")?.matches("nav, [role=menu]"),
      );
      for (const row of all) {
        // The one inside is the row, when what is around it is one as well.
        if (all.some((other) => other !== row && row.contains(other) && !other.closest("ul ul, ol ol"))) continue;
        /** A switch in a table: "Windows: on", by the heading of its column. */
        const headings = [...(row.closest("table")?.querySelectorAll("thead th") ?? [])].map((el) => el.textContent.trim());
        const switches = [...row.children].flatMap((cell, i) => {
          const it = [...cell.querySelectorAll("[role=switch]")][0] as unknown as { checked: boolean } | undefined;
          return it && headings[i] ? [`${headings[i]}: ${it.checked ? "on" : "off"}`] : [];
        });
        // Lists that are drawn in blocks have each row in one of its own.
        let list = row.parentElement;
        while (list && list.querySelectorAll(selector)[Symbol.iterator]().next().value === row && [...list.querySelectorAll(selector)].length === 1)
          list = list.parentElement;
        lists.set(list, [...(lists.get(list) ?? []), { words: tidy([...sayings(row), ...switches]), under: underHeadings(row) }]);
      }
      return [...lists.values()];
    }, rows);
  }

  async has(words: string, box: string, disk?: { said(text: string): string }): Promise<void> {
    const value = await this.valueOf(box);
    const now = disk?.said(value) ?? value;
    // A page of code has them somewhere in it.
    if (now !== words && !(CODE.test(box) && now.includes(words))) throw new Error(`"${box}" has: ${now}`);
  }
  async asked(text: string): Promise<void> {
    // In a dialog, or beside the button that was pressed.
    const asking = this.page.locator("dialog:modal, [role=dialog]:popover-open").last();
    // It may be asked of itself, once ShowSteward has looked at OBS.
    await this.world.time.sees(
      async () => {
        if ((await asking.count()) === 0) throw new Error(`Nothing is asked in the ${this.name}`);
      },
      100,
      3_000,
    );
    await this.says(text, asking);
  }
  /** The words of a rule's step that is called this, opened to be read or typed in: "Send a chat message". Null when there is no such step. */
  private async boxOfStep(name: string): Promise<Locator | null> {
    const step = (await this.front())
      .locator(".re-step")
      .filter({ has: this.page.locator(".re-blk-head > b").filter({ hasText: wordsOf(name, true) }) })
      .filter({ visible: true });
    if ((await step.count()) !== 1) return null;
    const head = step.locator("button.re-blk-head");
    if ((await head.getAttribute("aria-expanded")) === "false") {
      await head.click();
      await this.world.moment();
    }
    const box = step.locator(".re-fields").getByRole("textbox").filter({ visible: true });
    return (await box.count()) > 0 ? box.first() : null;
  }
  /** What a setting is at, in the words it says it with. */
  async setting(name: string): Promise<string> {
    const words = await this.boxOfStep(name);
    if (words) return words.inputValue();
    // The menu of that name, open in front of me: what is ticked in it.
    const ticked = this.page
      .getByRole("menu", { name: wordsOf(name, true) })
      .getByRole("menuitemradio", { checked: true })
      .filter({ visible: true });
    if ((await ticked.count()) === 1) return squash(await ticked.innerText());
    const switched = await this.control(SWITCHES, name);
    if ((await switched.count()) === 1) return (await switched.isChecked()) ? "on" : "off";
    const slider = await this.control(["slider"], name);
    // The box "Text", and not the slider "Text size" under it.
    const isBox = (await this.named(await this.front(), BOXES, name, true).count()) === 1;
    if (!isBox && (await slider.count()) === 1)
      return squash(
        await slider.evaluate((el) => {
          const it = el as unknown as { getAttribute: (name: string) => string | null; value: string; nextElementSibling: { textContent: string } | null };
          // "6 px": its number and what that is of stand beside it.
          const beside = it.nextElementSibling?.textContent.trim() ?? "";
          return it.getAttribute("aria-valuetext") ?? (/^[^\d-]/.test(beside.slice(it.value.length)) && beside.startsWith(it.value) ? beside : it.value);
        }),
      );
    // A button that stays in: its own on the page, and the same one in the player, are one thing.
    const pressed = await (
      await this.of(["button"], name)
    ).evaluateAll((all) => (all as unknown as El[]).map((el) => el.getAttribute("aria-pressed")).filter((is) => is !== null));
    if (pressed.length > 0 && new Set(pressed).size === 1) return pressed[0] === "true" ? "on" : "off";
    const choices = await this.control(["radiogroup"], name);
    if ((await choices.count()) === 1) {
      const on = choices.getByRole("radio", { checked: true });
      // By its name alone, where what it does is written after it.
      const [name] = await on.evaluateAll((all) =>
        (all as unknown as { labels?: Iterable<{ querySelector(selector: string): El | null }> }[]).flatMap((el) =>
          [...(el.labels ?? [])].map((label) => label.querySelector("b")?.innerText),
        ),
      );
      return name ? squash(name) : (await this.called(on)).join(" · ") || ((await on.getAttribute("aria-label")) ?? "");
    }
    // Colours to pick from: "White, Clean's own".
    const pressedIn = (await this.control(["group"], name)).getByRole("button", { pressed: true });
    if ((await pressedIn.count()) === 1) return squash((await pressedIn.getAttribute("aria-label")) ?? (await pressedIn.innerText())).split(", ")[0]!;
    // What I have put in, each with an x of its own: "Gameplay, BRB".
    const chips = (await this.control(["group"], name)).locator(".chip").filter({ has: this.page.getByRole("button") });
    if ((await chips.count()) > 0) return (await chips.allInnerTexts()).map(squash).join(", ");
    // A number between "one fewer" and "one more".
    const number = (await this.control(["group"], name)).locator("b.num");
    if ((await number.count()) === 1) return squash(await number.innerText());
    const box = await this.only(await this.control(BOXES, name), `setting "${name}"`, [...SWITCHES, "slider", "radiogroup", ...BOXES]);
    return box.evaluate((el) => {
      const box = el as unknown as { value: string; selectedOptions?: { text: string }[]; nextElementSibling: { textContent: string; tagName: string } | null };
      const beside = box.nextElementSibling;
      const unit = /^-?[\d.]+$/.test(box.value) && beside?.tagName === "SPAN" ? ` ${beside.textContent.trim()}` : "";
      return box.selectedOptions?.[0]?.text.trim() ?? box.value + unit;
    });
  }
  async is(name: string, value: string): Promise<void> {
    const now = await this.setting(name);
    // One that can be off as well has what it is set to beside its switch.
    if (now === "on" && value !== "on") {
      const list = await this.control(["combobox"], name);
      if (
        (await list.count()) === 1 &&
        saysIt(await list.evaluate((el) => (el as unknown as { selectedOptions: { text: string }[] }).selectedOptions[0]!.text), value)
      )
        return;
    }
    // A colour is the same one in capitals.
    if (HEX.test(value) && now.toLowerCase() === value.toLowerCase()) return;
    if (!saysIt(now, value)) throw new Error(`"${name}" is ${now}`);
  }

  // ------------------------------------------------------------ the web deck's page

  /** What is on its buttons, in their order. */
  deckButtons(): Promise<string[]> {
    return this.page.locator(".dk-body .key-btn .kl").filter({ visible: true }).allInnerTexts();
  }
  private keyCalled(name: string): Locator {
    return this.page.locator(".key-btn").filter({ has: this.page.locator(".kl").filter({ hasText: wordsOf(name, true) }) });
  }
  /** How one of them looks, and the small line under its words. */
  async deckButton(name: string): Promise<{ look: "lit" | "plain"; says: string }> {
    const button = this.keyCalled(name);
    if ((await button.count()) !== 1) throw new Error(`The deck has no button "${name}". It has: ${(await this.deckButtons()).join(" · ") || "none"}`);
    return button.evaluate((el) => {
      const it = el as unknown as { classList: { contains(name: string): boolean }; querySelector(what: string): { textContent: string } | null };
      return { look: it.classList.contains("on") ? "lit" : "plain", says: it.querySelector("small")?.textContent ?? "" };
    });
  }
  /** To another of its pages, a finger's swipe for each on the way. */
  async swipeTo(name: string): Promise<void> {
    const tabs = this.page.getByRole("navigation", { name: "Deck pages" }).getByRole("button");
    const names = (await tabs.allInnerTexts()).map(squash);
    const to = names.indexOf(name);
    if (to < 0) throw new Error(`The deck has no page "${name}". It has: ${names.join(" · ")}`);
    const at = (): Promise<number> => tabs.evaluateAll((all) => (all as unknown as El[]).findIndex((el) => el.getAttribute("aria-current") === "page"));
    const fingers = await this.page.context().newCDPSession(this.page);
    const { width, height } = this.page.viewportSize()!;
    for (let left = Math.abs(to - (await at())), way = Math.sign(to - (await at())); left > 0; left--) {
      const across = (part: number): number => width * (0.5 - way * (part - 0.5) * 0.6);
      // Where there is room for a finger: a slider, or a button to hold, takes it for itself.
      const y = await this.page.evaluate(
        ([x, middle]) => {
          const { document } = globalThis as unknown as { document: { elementFromPoint: (x: number, y: number) => El | null } };
          const free = (at: number): boolean => [-20, 0, 20].every((off) => !document.elementFromPoint(x, at + off)?.closest(".tslider, .hold, [data-hold]"));
          for (let off = 0; off < middle / 2; off += 10) for (const at of [middle + off, middle - off]) if (free(at)) return at;
          return middle;
        },
        [across(0), height / 2] as const,
      );
      const point = (part: number): { x: number; y: number }[] => [{ x: across(part), y }];
      await fingers.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
      for (const part of [0.25, 0.5, 0.75, 1]) await fingers.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(part) });
      await fingers.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await this.world.moment();
    }
    await fingers.detach();
    if ((await at()) !== to) throw new Error(`A swipe led to "${names[await at()]}", and not to "${name}"`);
  }
  /** The code on the Decks page that a phone's camera reads, and the address and six digits for somebody who types them. */
  async pairingCode(): Promise<{ picture: string; address: string; digits: string }> {
    const picture = this.page.getByRole("img", { name: "QR code" }).locator("path");
    const typed = this.page.locator("p").filter({ hasText: "Can't scan?" });
    if ((await picture.count()) !== 1 || (await typed.count()) !== 1) throw new Error("The page shows no QR code, or nothing to type instead of it");
    const [, address = "", digits = ""] = /open (\S+) and type (\d{3} \d{3})\./.exec(squash(await typed.innerText())) ?? [];
    return { picture: (await picture.getAttribute("d")) ?? "", address, digits };
  }
  /** What is in a box that is only to be copied from. */
  async readOnly(name: string): Promise<string> {
    return (await this.only(await this.of(["textbox"], name), `box "${name}"`, ["textbox"])).inputValue();
  }
  /** Whether the strip with chat and events is there, and where. */
  async chatStrip(): Promise<"not there" | "at the side" | "somewhere else"> {
    const strip = this.page.getByRole("complementary", { name: "Chat and events" });
    if ((await strip.count()) === 0) return "not there";
    const [around, main] = [await this.box(strip), await this.box(this.page.locator(".dk-body"))];
    const { width } = this.page.viewportSize()!;
    return around.x >= main.x + main.width - 1 && Math.abs(around.x + around.width - width) <= 1 ? "at the side" : "somewhere else";
  }
}
