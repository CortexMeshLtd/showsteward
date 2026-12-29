/**
 * Where Back goes in the Studio (decision 94). Pure, so it is tested alone; studio-app.tsx keeps the places and draws the bar.
 *
 * Back goes to where the streamer came from inside the Studio. A page picked in the menu, or opened from outside (the
 * dashboard, a link, a new start), starts afresh: from there Back goes to the page above, the last link of its path.
 */
import type { Crumb } from "@showsteward/ui";

/** A page that was open: its address and its name. */
export interface Place {
  hash: string;
  name: string;
}

/**
 * How the window came to an address: picked in the menu, asked for from outside, Back, a part of the path pressed, the
 * address put right in place (a new thing given its own), or a link or button on a page.
 */
export type Move = "menu" | "outside" | "back" | "up" | "replace" | "link";

const MOST = 50;

/**
 * The tabs of one page: going between them is not going anywhere, for Back. A theme's, with what is picked in them; the
 * HTML of one of its parts, its versions and one of its animations are pages below it.
 */
const TABS: readonly RegExp[] = [
  /^#overlay-themes\/(?!(?:animations|files)(?:\/|$))([^/]+)(?!\/animations\/)(?!.*\/(?:html|versions)$)(?:\/.*)?$/,
  /^#(commands\/built-in)\/[^/]+$/,
];

/** Whether both addresses are tabs of the same page: one theme's Look and Alerts. */
export const samePage = (a: string, b: string): boolean =>
  a === b ||
  TABS.some((tab) => {
    const page = tab.exec(a)?.[1];
    return page !== undefined && page === tab.exec(b)?.[1];
  });

/** The places behind the page at `to`, newest last, after going there from `from`. */
export function pastAfter(past: readonly Place[], from: Place, to: string, move: Move): readonly Place[] {
  switch (move) {
    case "menu":
    case "outside":
      return [];
    case "back":
      return past.slice(0, -1);
    case "replace":
      return past;
    case "up": {
      // Up the path: what was behind that page is behind it again; a page not been to has only the one above it.
      const at = past.findLastIndex((p) => samePage(p.hash, to));
      return at < 0 ? [] : past.slice(0, at);
    }
    case "link":
      return samePage(from.hash, to) ? past : [...past, from].slice(-MOST);
  }
}

/** Where Back goes from a page with this path, and its words: "Back", or "Back to Home" when that isn't the page above. */
export function wayBack(past: readonly Place[], trail: readonly Crumb[]): { hash: string; label: string } {
  const above = trail.slice(0, -1).findLast((c) => c.href !== undefined);
  const from = past.at(-1);
  if (!from) return { hash: above?.href ?? "#home", label: "Back" };
  return { hash: from.hash, label: from.name === above?.label || from.hash === above?.href ? "Back" : `Back to ${from.name}` };
}
