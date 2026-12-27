/**
 * The web deck's calls to the Core's LAN listener (docs/v2/12-remote-api.md): JSON over its own
 * origin, the device key as a bearer token, and the state feed as a WebSocket. Nothing else is
 * ever reached: the page's CSP allows only 'self'.
 */
import { REMOTE_FEED_PATH, REMOTE_FEED_PROTOCOL, REMOTE_TOKEN_PROTOCOL_PREFIX } from "@showsteward/protocol";
import { KEY_STORAGE, NAME_STORAGE } from "./deck-format.js";

/** An answer that was not 2xx: the Core's `{ error: { code, message } }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The PC could not be reached at all (asleep, another network, ShowSteward closed). */
export class Unreachable extends Error {}

/** No answer in time. What was asked for may still happen, so this is not the same as unreachable to a press. */
export class Late extends Unreachable {}

const TIMEOUT_MS = 8000;

export async function api<T>(path: string, opts: { key?: string | null; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.key) headers.Authorization = `Bearer ${opts.key}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: opts.body === undefined ? "GET" : "POST",
      headers,
      body: opts.body === undefined ? null : JSON.stringify(opts.body),
      cache: "no-store",
      credentials: "omit",
      signal: abort.signal,
    });
  } catch {
    throw abort.signal.aborted ? new Late("ShowSteward has not answered.") : new Unreachable("ShowSteward could not be reached.");
  } finally {
    clearTimeout(timer);
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (json as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    throw new ApiError(
      res.status,
      typeof error?.code === "string" ? error.code : "failed",
      typeof error?.message === "string" ? error.message : "ShowSteward could not do that.",
    );
  }
  return json as T;
}

/** The state feed, with the key as a second subprotocol (a browser can't set headers on a WebSocket). */
export function openFeed(key: string): WebSocket {
  return new WebSocket(`ws://${location.host}${REMOTE_FEED_PATH}`, [REMOTE_FEED_PROTOCOL, `${REMOTE_TOKEN_PROTOCOL_PREFIX}${key}`]);
}

function read(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function write(name: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {
    // Private browsing with storage off: the key lasts as long as the page.
  }
}

export const storedKey = (): string | null => read(KEY_STORAGE);
export const storedName = (): string | null => read(NAME_STORAGE);
export const storeKey = (key: string, name: string | null): void => {
  write(KEY_STORAGE, key);
  if (name) write(NAME_STORAGE, name);
};
export const storeName = (name: string): void => write(NAME_STORAGE, name);
export const forgetKey = (): void => {
  write(KEY_STORAGE, null);
  write(NAME_STORAGE, null);
};
