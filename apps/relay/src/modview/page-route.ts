/**
 * The mod view's page (MV-01 to MV-18) at /mods and /mods/<channel>[/<area>], on showsteward.com (zone routes in
 * wrangler.jsonc) and on the relay's own address. The page itself is drawn by ../modview-page; this gives it a new
 * nonce for each answer and a Content-Security-Policy that lets it run its own script and style, talk to its own
 * origin and to Twitch's API (moderating is done by the page as the mod), and nothing else.
 */
import { modLoginSchema } from "@showsteward/protocol/modview";
import type { Env } from "../env.js";
import { loopbackOrigin, notFound, redirect } from "../http.js";
import { renderModViewPage } from "../modview-page/page.js";

export const MODS_PAGE_PATH = "/mods";
const TWITCH_AUTH = "https://id.twitch.tv";
const TWITCH_API = "https://api.twitch.tv";
/** The page's own words for an area in its address: letters and dashes. The page decides which there are. */
const AREA = /^[a-z][a-z-]{0,29}$/;

/** As the list page of sounds (sounds.ts): nothing in the address but the channel, nothing kept by the browser. */
const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

const nonceOf = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

/** The channel and area in the address; null when it can't be the page. */
function routeOf(path: string): { channel: string | null } | null {
  const rest = path.slice(MODS_PAGE_PATH.length);
  if (rest === "" || rest === "/") return { channel: null };
  // "/modsomething" is not the page.
  if (!rest.startsWith("/")) return null;
  const parts = rest.slice(1).replace(/\/$/, "").split("/");
  if (parts.length > 2 || parts.some((part) => part === "")) return null;
  const channel = parts[0]!.toLowerCase();
  if (!modLoginSchema.safeParse(channel).success) return null;
  if (parts.length === 2 && !AREA.test(parts[1]!)) return null;
  return { channel };
}

export function showModViewPage(env: Env, url: URL): Response {
  // One address with Twitch for the sign-in to come back to: www goes to the bare name.
  if (url.hostname === "www.showsteward.com") return redirect(`https://showsteward.com${url.pathname}`);
  const route = routeOf(url.pathname);
  if (!route) return notFound();
  const test = env.TWITCH_TEST_URL ? loopbackOrigin(env.TWITCH_TEST_URL) : null;
  // A test address anywhere but this computer: the page says it can't sign in, as with no client ID.
  const testRefused = env.TWITCH_TEST_URL !== undefined && test === null;
  const twitchAuthBase = test ?? TWITCH_AUTH;
  const twitchApiBase = test ?? TWITCH_API;
  const nonce = nonceOf();
  const html = renderModViewPage({
    nonce,
    channel: route.channel,
    clientId: testRefused ? null : (env.TWITCH_CLIENT_ID ?? null),
    twitchAuthBase,
    twitchApiBase,
    redirectUri: `${url.origin}${MODS_PAGE_PATH}/`,
  });
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    `connect-src 'self' ${twitchApiBase}`,
    "img-src data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
  return new Response(html, { status: 200, headers: { ...PAGE_HEADERS, "content-security-policy": csp } });
}
