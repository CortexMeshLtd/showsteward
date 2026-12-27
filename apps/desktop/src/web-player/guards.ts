/** What the web player's panel may do, decided without Electron so it can be tested alone. panel.ts applies it. */
import { webPlayerAddress, webPlayerMayLoad } from "@showsteward/protocol";

export interface GuardOptions {
  /** Tests only (webPlayerTestOrigin). */
  testOrigin: string | null;
}

export type Verdict = { do: "allow" } | { do: "upgrade"; url: string } | { do: "refuse"; why: string };

const ALLOW: Verdict = { do: "allow" };

/** A page the panel, a frame in it or its sign-in window is about to show. */
export function checkPage(address: string, options: GuardOptions, frame: "top" | "inner" = "top"): Verdict {
  // Empty pages a site fills itself: a frame before it loads, or a sign-in window before its address is set.
  if (address === "about:blank" || (frame === "inner" && (address === "about:srcdoc" || /^(blob|data):/.test(address)))) return ALLOW;
  const answer = webPlayerAddress(address, options);
  if (answer.ok) return ALLOW;
  // A link still written with http: the same page, the secure way.
  if (/^http:/i.test(address)) {
    const secure = `https:${address.slice(5)}`;
    if (webPlayerAddress(secure, options).ok) return { do: "upgrade", url: secure };
  }
  return { do: "refuse", why: answer.why };
}

/** Anything the page loads. `type` as Electron names it ("mainFrame", "subFrame", "script"…). */
export function checkRequest(address: string, type: string, options: GuardOptions): Verdict {
  if (type === "mainFrame" || type === "subFrame") return checkPage(address, options, type === "mainFrame" ? "top" : "inner");
  if (webPlayerMayLoad(address, options)) return ALLOW;
  if (/^http:/i.test(address)) {
    const secure = `https:${address.slice(5)}`;
    if (webPlayerMayLoad(secure, options)) return { do: "upgrade", url: secure };
  }
  return { do: "refuse", why: "The page asked for something that isn't on a secure website." };
}

/** Sign-in windows open at once. */
export const MAX_SIGN_IN_WINDOWS = 2;
/** Links a site may open in the streamer's browser within OUTSIDE_LINKS_MS, so it can't fill the screen with tabs. */
export const MAX_OUTSIDE_LINKS = 3;
export const OUTSIDE_LINKS_MS = 10_000;

/** How soon after a click or a key press a page may open something. */
export const PRESS_COUNTS_MS = 1_500;

export interface Presses {
  /** A mouse button or a key went down in the page. */
  down(): void;
  /** It came up again: that is when most buttons and links act. */
  up(): void;
  /** Whether somebody pressed just now. Each press opens one thing. */
  take(): boolean;
}

/** Electron has no pop-up blocker: a page may open a window or a link only for somebody who pressed something in it. */
export function createPresses(now: () => number = () => performance.now()): Presses {
  let at: number | null = null;
  return {
    down: () => void (at = now()),
    up: () => void (at = at === null ? null : now()),
    take() {
      const just = at !== null && now() - at <= PRESS_COUNTS_MS;
      at = null;
      return just;
    },
  };
}

export type NewWindow = "sign-in" | "browser" | "refuse";

/**
 * A site asks for a new window. One with a size of its own is how "Sign in with…" works: it opens over
 * the Studio, with the site's own session, under the same rules. Any other is a link, and opens in the
 * streamer's own browser.
 */
export function newWindow(asked: { url: string; disposition: string }, now: { signInWindows: number; recentLinks: number }, options: GuardOptions): NewWindow {
  if (asked.disposition === "new-window") return now.signInWindows < MAX_SIGN_IN_WINDOWS && checkPage(asked.url, options).do === "allow" ? "sign-in" : "refuse";
  return now.recentLinks < MAX_OUTSIDE_LINKS && /^https:/i.test(asked.url) && webPlayerMayLoad(asked.url) ? "browser" : "refuse";
}

/** The site an address belongs to, as the panel's bar and the sign-in window show it: never hidden behind "https://". */
export function shownAddress(address: string): string {
  try {
    const url = new URL(address);
    if (url.protocol === "about:") return "";
    const path = `${url.pathname}${url.search}`;
    return `${url.protocol === "https:" ? "" : `${url.protocol}//`}${url.host}${path === "/" ? "" : path}`.slice(0, 500);
  } catch {
    return "";
  }
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Where the page wants the panel, in its own pixels: the whole panel, and the part of it that can be seen. */
export interface Placement {
  panel: Box;
  seen: Box;
}

const number = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 100_000;
const box = (v: unknown): Box | null => {
  if (typeof v !== "object" || v === null) return null;
  const { x, y, width, height } = v as Record<string, unknown>;
  return number(x) && number(y) && number(width) && number(height) && width >= 0 && height >= 0 ? { x, y, width, height } : null;
};

export function parsePlacement(v: unknown): Placement | null {
  if (typeof v !== "object" || v === null) return null;
  const { panel, seen } = v as Record<string, unknown>;
  const [p, s] = [box(panel), box(seen)];
  return p && s ? { panel: p, seen: s } : null;
}

/** The window's pixels for a placement: the frame that cuts the panel to what can be seen, and the panel inside it. */
export function toWindow({ panel, seen }: Placement, zoom: number): { frame: Box; inside: Box } | null {
  const at = (n: number): number => Math.round(n * zoom);
  const left = Math.max(at(panel.x), at(seen.x));
  const top = Math.max(at(panel.y), at(seen.y));
  const right = Math.min(at(panel.x + panel.width), at(seen.x + seen.width));
  const bottom = Math.min(at(panel.y + panel.height), at(seen.y + seen.height));
  if (right - left < 1 || bottom - top < 1) return null;
  return {
    frame: { x: left, y: top, width: right - left, height: bottom - top },
    inside: { x: at(panel.x) - left, y: at(panel.y) - top, width: at(panel.x + panel.width) - at(panel.x), height: at(panel.y + panel.height) - at(panel.y) },
  };
}
