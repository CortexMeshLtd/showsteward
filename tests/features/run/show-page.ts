/** What is to be seen of a running order: on the dashboard's panel, on the show's own page and on the page of one of its parts. */
import type { Locator } from "@playwright/test";
import { wordsOf, type Box, type Screen } from "./screen.js";

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
const names = async (all: Locator): Promise<string[]> =>
  Promise.all((await all.filter({ visible: true }).all()).map(async (one) => squash((await one.getAttribute("aria-label")) ?? (await one.innerText()))));

// ------------------------------------------------------------ the panel

const panel = (on: Screen): Locator => on.page.locator(".ro-panel");
/** What moves the show on, back or to its end: under the part it is in first, and then what stands in the line at the top. */
export const panelButtons = async (on: Screen): Promise<string[]> => [
  ...(await names(panel(on).locator(".ro-go button"))),
  ...(await names(panel(on).locator(".dash-head-action button"))),
];
/** How much of the part has gone, from 0 to 1, as the bar has it. */
export async function barFilled(on: Screen): Promise<number> {
  const bar = panel(on).locator(".ro-now .progress");
  return (await on.box(bar.locator("i"))).width / (await on.box(bar)).width;
}
export const hasClockOrBar = async (on: Screen): Promise<boolean> => (await panel(on).locator(".ro-clock, .progress").filter({ visible: true }).count()) > 0;
export const clockOf = (on: Screen): Promise<string> => panel(on).locator(".ro-clock .t").innerText();
/** The parts in the panel's list that are marked as the one the show is in. */
export const markedParts = (on: Screen): Promise<string[]> => names(panel(on).locator("[aria-current=step] .ro-name"));
export const partsOnPanel = (on: Screen): Promise<Box> => on.box(panel(on).locator(".ro-plan, .ro-list"));

/** What each widget says in the picture of an overlay layout; null on a page without one. */
export async function drawnOnCanvas(on: Screen): Promise<string[] | null> {
  const pictures = on.page.locator(".ol-still .op-player");
  if ((await pictures.count()) === 0) return null;
  const all = await pictures.evaluateAll((hosts) => {
    interface El {
      tagName?: string;
      nodeValue: string | null;
      childNodes: Iterable<El>;
      shadowRoot?: { childNodes: Iterable<El> } | null;
    }
    // A theme's words are in a place of their own again, inside the widget's.
    const said = (one: El): string =>
      /^(STYLE|SCRIPT)$/.test(one.tagName ?? "") ? "" : [one.nodeValue ?? "", ...[...(one.shadowRoot ?? one).childNodes].map(said)].join(" ");
    return (hosts as unknown as El[]).map(said);
  });
  return all.map(squash).filter(Boolean);
}
// ------------------------------------------------------------ the show's page

export const isOnPart = async (on: Screen): Promise<boolean> => (await on.page.getByLabel("Name of this part").filter({ visible: true }).count()) === 1;
/** What the page says of a change that isn't kept yet, or "". */
export const notSaved = async (on: Screen): Promise<string> => squash((await on.page.locator(".sw-save").allInnerTexts()).join(" "));
/** The names of the parts as the page has them, whichever page of the show it is. */
export async function partsOnPage(on: Screen): Promise<string[]> {
  return (await on.page.locator(".sw-parts .sw-part b").allInnerTexts()).map(squash);
}
export const lastPart = (on: Screen): Locator => on.page.locator(".sw-parts > li").last();
export const partList = (on: Screen): Promise<Box> => on.box(on.page.locator(".sw-parts"));
/** The card beside the parts, or under them, that is headed so. */
export const card = (on: Screen, name: string): Locator =>
  on.page.locator(".sw-side > section").filter({ has: on.page.getByRole("heading", { name: wordsOf(name, true) }) });

// ------------------------------------------------------------ a part's page

export interface Thing {
  name: string;
  /** How many boxes, lists and buttons it is set with, inside its own frame and lower than its name begins. */
  settings: number;
}
export function thingsOnPage(on: Screen): Promise<Thing[]> {
  return on.page.locator(".sw-things > li").evaluateAll((rows) => {
    interface El {
      innerText: string;
      querySelector(selector: string): El;
      querySelectorAll(selector: string): Iterable<El>;
      getBoundingClientRect(): { top: number; bottom: number; height: number };
    }
    return (rows as unknown as El[]).map((row) => {
      const name = row.querySelector(".doit-what b");
      const own = row.getBoundingClientRect();
      const inside = [...row.querySelectorAll(":is(.doit-set, .doit-more) :is(input, select, textarea, button)")].filter((it) => {
        const at = it.getBoundingClientRect();
        return at.height > 0 && at.top >= name.getBoundingClientRect().top - 12 && at.bottom <= own.bottom + 1;
      });
      return { name: name.innerText, settings: inside.length };
    });
  });
}

/** From now on, each thing the page has a screen reader say, as often as it says it: what comes into a place whose changes are read out. */
export async function hearsWhatChanges(on: Screen): Promise<() => Promise<string[]>> {
  const said = await on.page.evaluateHandle(() => {
    interface Place {
      querySelectorAll(selector: string): Iterable<Place>;
      textContent: string;
    }
    const { document, MutationObserver: Watches } = globalThis as unknown as {
      document: Place;
      MutationObserver: new (told: () => void) => { observe(where: Place, what: object): void };
    };
    const now = (): Map<Place, string> =>
      new Map([...document.querySelectorAll("[aria-live], [role=status], [role=alert]")].map((one) => [one, one.textContent.replace(/\s+/g, " ").trim()]));
    const all: string[] = [];
    let before = now();
    new Watches(() => {
      const after = now();
      for (const [place, words] of after) if (words !== "" && words !== before.get(place)) all.push(words);
      before = after;
    }).observe(document, { subtree: true, childList: true, characterData: true });
    return all;
  });
  return () => said.jsonValue();
}
