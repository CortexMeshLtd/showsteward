/**
 * Reading the page's address, pure. Decision 61: `/overlay/<number>` is one layout's own address, and the
 * page asks the feed for "layout-<number>", that layout only. `/overlay/` is the old single address, which
 * follows the scene on air. An OBS source can also pick what it shows with query parameters:
 *   ?view=<name>      show only that view of the layout, from before layouts (default: the whole layout)
 *   ?overlay=<name>   which overlay's state to receive (default "overlay", or the layout's; the music source uses "music")
 * The feed is always ws://<same host>/feed. The page key in the address is page-key.ts's.
 */
import { NAME } from "./state/player-state.js";

export const DEFAULT_OVERLAY = "overlay";

export interface PageOptions {
  readonly overlay: string;
  readonly view: string | null;
  readonly feedUrl: string;
  /** Parameters that were present but not usable, for the status report. */
  readonly problems: readonly string[];
}

export function readPageOptions(href: string): PageOptions {
  const url = new URL(href);
  const problems: string[] = [];
  const name = (key: string): string | null => {
    const value = url.searchParams.get(key);
    if (value === null || value === "") return null;
    if (NAME.test(value)) return value;
    problems.push(`The address has a ${key} name that is not a lower-case word: "${value.slice(0, 40)}"`);
    return null;
  };
  const view = name("view");
  const numbered = /^\/[a-z][a-z0-9-]*\/([1-9][0-9]{0,3})$/.exec(url.pathname);
  const overlay = name("overlay") ?? (numbered ? `layout-${numbered[1]}` : DEFAULT_OVERLAY);
  const feed = new URL("/feed", url);
  feed.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return { overlay, view, feedUrl: feed.href, problems };
}

/**
 * Where to reload when the server speaks another protocol version: the same address with
 * `v=<server version>` to get past any cached copy. Null if this address already carries it, so
 * a page that is still wrong after one reload waits instead of reloading for ever.
 */
export function reloadTarget(href: string, serverVersion: number): string | null {
  const url = new URL(href);
  if (url.searchParams.get("v") === String(serverVersion)) return null;
  url.searchParams.set("v", String(serverVersion));
  return url.href;
}
