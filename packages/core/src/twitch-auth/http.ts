import type { HttpClient } from "../ports/index.js";

/** Long enough for a slow connection, short enough that a stalled request does not hang sign-in. */
const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * The real HttpClient: Node's built-in fetch with a timeout. It never logs; request and response
 * bodies carry tokens. Redirects are not followed, so a token never goes to a host it was not sent to.
 */
export function createFetchHttpClient(options: { timeoutMs?: number } = {}): HttpClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async request({ method, url, headers, body }) {
      const response = await fetch(url, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
      const out: Record<string, string> = {};
      response.headers.forEach((value, name) => {
        out[name.toLowerCase()] = value;
      });
      return { status: response.status, headers: out, body: await response.text() };
    },
  };
}
