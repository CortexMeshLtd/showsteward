/** The end credits as "Look closer" has them on the page of their settings: the real player's, in the window itself. */
import type { Locator, Page } from "@playwright/test";
import type { Screen } from "./screen.js";

export interface CreditsSeen {
  /** Everything in them, and what is on show: the names while they roll, and then the last card. */
  words: string;
  shows: string;
  groups: string[];
  isRolling: boolean;
  /** How long all of it takes, in seconds. */
  length: number;
  /** How far up the names are, in shares of the box; and whether something moves them. */
  up: number;
  moves: boolean;
}
const closer = (page: Page): Locator => page.locator("dialog.ovs-closer[open]");
const drawn = (page: Page): Locator => closer(page).locator(".ovs-player-stage .op-player :is(.rolling, .over)");

/** Opens it when it isn't, and says whether it had to. */
export async function lookCloser(on: Screen): Promise<boolean> {
  if ((await closer(on.page).count()) > 0) return false;
  await on.press("Look closer");
  return true;
}
/** They are there once the player has been loaded. */
export const areDrawn = async (on: Screen): Promise<boolean> => (await drawn(on.page).count()) === 1;
export const creditsSeen = (on: Screen): Promise<CreditsSeen> =>
  drawn(on.page).evaluate((el) => {
    interface Part {
      textContent: string;
      classList: { contains(name: string): boolean };
      clientHeight: number;
      querySelector(selector: string): Part | null;
      querySelectorAll(selector: string): Iterable<Part>;
    }
    const page = globalThis as unknown as {
      getComputedStyle(of: unknown): { transform: string; animationName: string; getPropertyValue(name: string): string };
      DOMMatrix: new (from: string) => { m42: number };
    };
    const it = el as unknown as Part;
    const plain = (part: Part | null): string => (part?.textContent ?? "").replace(/\s+/g, " ").trim();
    const roll = it.querySelector(".roll")!;
    const { transform, animationName } = page.getComputedStyle(roll);
    const isRolling = it.classList.contains("rolling");
    return {
      words: plain(it),
      shows: plain(isRolling ? roll : it.querySelector(".end")),
      groups: [...it.querySelectorAll(".group h5")].map(plain),
      isRolling,
      length: Number(page.getComputedStyle(it).getPropertyValue("--length")),
      up: transform === "none" ? 0 : -new page.DOMMatrix(transform).m42 / it.clientHeight,
      moves: animationName !== "none",
    };
  });
/** What stands under the preview. */
export const noteUnderIt = (on: Screen): Promise<string> => closer(on.page).locator(".ovs-credits-note").innerText();
/** The groups in the settings, from the top. */
export const groupsListed = (on: Screen): Promise<string[]> => on.page.locator(".ovs-credits-group b").allInnerTexts();
/** What only a screen reader is told of, as it changes. */
export const readOut = async (on: Screen): Promise<string[]> =>
  (await on.page.locator("[aria-live], [role=status], [role=alert]").allTextContents()).map((one) => one.replace(/\s+/g, " ").trim()).filter(Boolean);
