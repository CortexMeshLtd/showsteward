/** Nothing the relay answers may be kept by a browser or passed on as the page someone came from. */
const HEADERS = { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };

export const text = (status: number, body: string, headers: Record<string, string> = {}): Response =>
  new Response(`${body}\n`, { status, headers: { "content-type": "text/plain; charset=utf-8", ...HEADERS, ...headers } });

export const json = (status: number, body: unknown): Response => Response.json(body, { status, headers: HEADERS });

export const redirect = (to: string): Response => new Response(null, { status: 302, headers: { location: to, ...HEADERS } });

/** One answer for every address that leads nowhere, so a wrong key looks like any other wrong address. */
export const notFound = (): Response => text(404, "There is nothing here.");
export const wrongReadKey = (): Response => text(401, "That key does not open anything here.", { "www-authenticate": "Bearer" });
export const wrongMethod = (allow: string): Response => text(405, "That does not work here.", { allow });
export const tooMany = (): Response => text(429, "Too many requests. Try again in a minute.", { "retry-after": "60" });
/** One of the day's counts is used up (budget.ts). */
export const tooManyToday = (): Response => text(429, "That is all the relay takes from one place in a day. Try again later.", { "retry-after": "3600" });

/** The same for every address donations use, whatever was sent, while they are switched off. */
export const donationsOff = (): Response => text(503, "This relay does not take donations yet.");

/** A year, as browsers want it: after one visit they never ask this address for http again. */
const HSTS = "max-age=31536000";
/** This computer, where the tests' relay runs. */
const isLocal = (hostname: string): boolean => ["127.0.0.1", "localhost", "[::1]"].includes(hostname);

/**
 * What comes over http has been on the internet in the open already, so nothing it carries is used: a page is asked
 * for again over https, and anything else is refused. Null: it came over https. Cloudflare's "Always Use HTTPS" does
 * the same before the Worker is asked at all (README.md); this holds without it.
 */
export function overHttp(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.protocol !== "http:" || isLocal(url.hostname)) return null;
  const page = (request.method === "GET" || request.method === "HEAD") && !request.headers.has("upgrade") && !request.headers.has("authorization");
  if (!page) return text(403, "This address answers only over https.");
  url.protocol = "https:";
  return new Response(null, { status: 301, headers: { location: url.href, ...HEADERS } });
}

/** Every answer says to use https from now on. A WebSocket's answer is passed on as it is: its page had the header. */
export function withHsts(answer: Response): Response {
  if (answer.webSocket) return answer;
  const told = new Response(answer.body, answer);
  told.headers.set("strict-transport-security", HSTS);
  return told;
}

/**
 * The body as text, or null when it is larger than `maxBytes`. The bytes are counted as they arrive
 * and the rest is never read: Content-Length is only what the sender says.
 */
export async function readText(source: Request | Response, maxBytes: number): Promise<string | null> {
  if (!source.body) return "";
  const reader = (source.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let all = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return all + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    all += decoder.decode(value, { stream: true });
  }
}

/** The tests' stand-in for a service, only ever on this computer: null for any other address. */
export function loopbackOrigin(address: string): string | null {
  const url = URL.canParse(address) ? new URL(address) : null;
  return url?.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ? url.origin : null;
}

/**
 * Who a limit is counted for. Cloudflare sets this header itself. One home or office has a whole /64
 * of IPv6 addresses, so those count as one.
 */
export function visitor(request: Request): string {
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!address.includes(":") || address.includes(".")) return address;
  const [head = "", tail] = address.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - front.length - back.length);
  const network = [...front, ...Array<string>(gap).fill("0"), ...back].slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${network.join(":")}::/64`;
}

/** The body's bytes, as they came, or null when there are more than `maxBytes`: a signature is over the bytes, not the text. */
export async function readBytes(source: Request, maxBytes: number): Promise<ArrayBuffer | null> {
  if (!source.body) return new ArrayBuffer(0);
  const reader = (source.body as ReadableStream<Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  return all.buffer;
}
