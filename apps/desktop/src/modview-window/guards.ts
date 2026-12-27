/**
 * What an MV-18 window's page may do (decision record 64), decided without Electron so it is tested alone; host.ts
 * applies it. The page is the relay's mod view page for one channel, a page from the internet: it may load and talk
 * to its own origin, move between its own /mods pages, and nothing else (lesson 105: an embedded page gets none of a
 * browser's manners for free).
 */
import { modLoginSchema, modViewWindowCallParamsSchema, type ModViewWindowCallParams } from "@showsteward/protocol";

/** The page's address from `modView.windowSession`, checked: https, or http on this computer for a test's own relay. */
export interface PageAddress {
  /** "https://relay.showsteward.com" */
  origin: string;
  /** The whole address to load. */
  url: string;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** A relay address the window may load: https anywhere, http only on this computer (a test's relay, SHOWSTEWARD_RELAY). */
function relayOrigin(parsed: URL): string | null {
  if (parsed.username || parsed.password) return null;
  if (parsed.protocol === "https:") return parsed.origin;
  if (parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname)) return parsed.origin;
  return null;
}

/** The page for `channel` at the address the Core gave: `<origin>/mods/<channel>`, or null when it is anything else. */
export function pageAddress(url: string | null, channel: string): PageAddress | null {
  if (url === null || !modLoginSchema.safeParse(channel).success) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const origin = relayOrigin(parsed);
  if (!origin) return null;
  const path = parsed.pathname.replace(/\/+$/, "");
  if (path !== `/mods/${channel}` && !path.startsWith(`/mods/${channel}/`)) return null;
  return { origin, url: parsed.href };
}

/** A page the window's top frame may move to: its own origin's /mods pages, nothing else. */
export function mayNavigate(url: string, origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.origin !== origin || parsed.username || parsed.password) return false;
  return parsed.pathname === "/mods" || parsed.pathname.startsWith("/mods/");
}

/**
 * A request the page makes. Its own origin over http(s), the same host over ws(s) (the live connection), and data or
 * blob addresses the page made itself; never a frame from anywhere else, never another site.
 */
export function mayRequest(url: string, resourceType: string, origins: ReadonlySet<string>): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === "data:" || parsed.protocol === "blob:") return resourceType !== "mainFrame" && resourceType !== "subFrame";
  if (parsed.username || parsed.password) return false;
  if (parsed.protocol === "http:" || parsed.protocol === "https:") return origins.has(parsed.origin);
  if (parsed.protocol === "ws:" || parsed.protocol === "wss:") {
    const as = `${parsed.protocol === "wss:" ? "https:" : "http:"}//${parsed.host}`;
    return origins.has(as);
  }
  return false;
}

/** The only addresses a press may open in the streamer's own browser: plain https links. */
export function mayOpenOutside(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Links a page may open in the browser within OUTSIDE_LINKS_MS, so it can't fill the screen with tabs. */
export const MAX_OUTSIDE_LINKS = 3;
export const OUTSIDE_LINKS_MS = 10_000;

/**
 * What the page asks `call` to do, read at the boundary (refuse, don't clean), for this window's channel only. A page
 * naming another channel is refused: one window speaks in one channel.
 */
export function readCall(params: unknown, channel: string): { ok: true; params: ModViewWindowCallParams } | { ok: false; message: string } {
  const read = modViewWindowCallParamsSchema.safeParse(params);
  if (!read.success) return { ok: false, message: "That isn't something this window can do." };
  if (read.data.channel !== channel) return { ok: false, message: `This window is for ${channel} only.` };
  return { ok: true, params: read.data };
}

/** The page's device key as it says it for a session: an ECDH P-256 public key in base64url, or nothing at all. */
export function devicePublicKey(device: unknown): string | null {
  if (typeof device !== "object" || device === null) return null;
  const key = (device as { publicKey?: unknown }).publicKey;
  return typeof key === "string" && /^[A-Za-z0-9_-]{87}$/.test(key) ? key : null;
}

/** The session is handed out again while it has this long left; nearer its end, a new one is made. */
export const SESSION_KEPT_MS = 10 * 60_000;
export const sessionFresh = (expiresAt: number, now: number): boolean => expiresAt - now > SESSION_KEPT_MS;

/** The window's title: whose channel it is, never what the page calls itself. */
export const windowTitle = (name: string): string => `Modding ${name}`;
