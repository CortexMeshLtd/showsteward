/**
 * Access checks for every HTTP request and WebSocket upgrade. Pure functions, no sockets.
 *
 * What is shown on stream needs no key (see index.ts). These checks keep web pages out of it anyway:
 * - Host: must name the loopback address and the bound port. A web page that uses DNS rebinding
 *   to reach 127.0.0.1 still sends its own host name, so it is refused.
 * - Origin: the server's own origin only. No origin, "null" and "file://" are refused on the feed (any
 *   web page can send "null"), as is every other origin, loopback ones on other ports included.
 *
 * A program that is no web page can send any Host, Origin and User-Agent it likes, so none of those says whose it is. What isn't
 * shown on stream goes only to a page that says the page key (PAGE_KEY_PARAM, page-key.ts).
 */
import { timingSafeEqual } from "node:crypto";

/** The only address the overlay server binds. */
export const OVERLAY_HOST = "127.0.0.1";

/** True when the Host header names 127.0.0.1 or localhost with exactly the bound port. */
export function isAllowedHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const value = host.toLowerCase();
  return value === `${OVERLAY_HOST}:${port}` || value === `localhost:${port}`;
}

/**
 * True only for the server's own origin (http://127.0.0.1:<port> or http://localhost:<port>): a page can't change its
 * Origin, so this is one of this server's own, in OBS or not. No Origin, "null" and "file://" are refused: a sandboxed
 * iframe on any web page sends "null", and that it says it is in OBS means nothing, as every browser source there does.
 * OBS gives the server's own origin for a page this server serves (looked at in OBS 33.0.3 on Windows, 2026-12-23).
 * (Plain HTTP requests with no Origin at all are always allowed by the HTTP handler: browsers
 * send none on navigations and same-origin loads. That is not true of WebSocket upgrades.)
 */
export function isAllowedOrigin(origin: string | undefined, port: number): boolean {
  const value = origin?.toLowerCase();
  return value === `http://${OVERLAY_HOST}:${port}` || value === `http://localhost:${port}`;
}

/**
 * Whether a request's Sec-Fetch-Site leaves it ours: another website's page can ask for a file here with a plain <img>, <audio> or
 * <script> tag, which sends no Origin, and learn from it that ShowSteward runs and what it has. Absent: not a browser, or an old one.
 * "none": typed in, or a browser source's own address.
 */
export function fromOwnPage(site: string | string[] | undefined): boolean {
  return site === undefined || site === "same-origin" || site === "none";
}

/**
 * Whether a page said the page key, where a browser can say one beside the address: as the connection's subprotocol. `key` null: there is
 * none to say, so nobody has.
 */
export function saysPageKey(said: string | undefined, key: string | null): boolean {
  if (key === null || said === undefined) return false;
  const [a, b] = [Buffer.from(said), Buffer.from(key)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** True when the User-Agent says the page is a browser source in OBS: which program it is in, not whose page it is. */
export function isObsPage(userAgent: string | undefined): boolean {
  return /\bOBS\/\d/.test(userAgent ?? "");
}
