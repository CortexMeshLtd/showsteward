/**
 * Calls to a charity service, the same way for all of them: no redirect is followed (so nothing is
 * ever sent to another host), an answer is only read up to a size, and a call gives up after a time.
 * Errors say what went wrong, never an address or what was sent.
 */
export type ServiceFetch = (url: string, init: RequestInit) => Promise<Response>;

export type CallFailure =
  /** Not reached: no route, refused, a bad certificate. */
  | "network"
  | "timeout"
  /** It answered with something that is not what this call gives, or far too much of it. */
  | "unreadable"
  /** Given up because ShowSteward is closing or the service was disconnected. */
  | "stopped";

export class ServiceCallError extends Error {
  readonly failure: CallFailure;
  constructor(failure: CallFailure) {
    super(`call failed: ${failure}`);
    this.name = "ServiceCallError";
    this.failure = failure;
  }
}

export interface ServiceCall {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
  signal: AbortSignal;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface ServiceAnswer {
  status: number;
  header(name: string): string | null;
  /** The body as JSON. Throws "unreadable" when it is not. */
  json(): unknown;
  /** The service's own clock when it answered; null when it does not say. */
  serverTime: number | null;
}

const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

export async function callService(fetch: ServiceFetch, url: string, call: ServiceCall): Promise<ServiceAnswer> {
  const late = AbortSignal.timeout(call.timeoutMs ?? TIMEOUT_MS);
  const signal = AbortSignal.any([late, call.signal]);
  const failure = (): ServiceCallError => new ServiceCallError(call.signal.aborted ? "stopped" : late.aborted ? "timeout" : "network");
  try {
    const response = await fetch(url, {
      method: call.method ?? "GET",
      headers: { Accept: "application/json", ...(call.body === undefined ? {} : { "Content-Type": "application/json" }), ...call.headers },
      ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
      redirect: "manual",
      signal,
    });
    const text = await readUpTo(response, call.maxBytes ?? MAX_BYTES);
    const date = Date.parse(response.headers.get("date") ?? "");
    return {
      status: response.status,
      header: (name) => response.headers.get(name),
      json() {
        try {
          return JSON.parse(text) as unknown;
        } catch {
          throw new ServiceCallError("unreadable");
        }
      },
      serverTime: Number.isFinite(date) && date > 0 ? date : null,
    };
  } catch (err) {
    throw err instanceof ServiceCallError ? err : failure();
  }
}

async function readUpTo(response: Response, max: number): Promise<string> {
  if (!response.body) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts).toString("utf8");
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new ServiceCallError("unreadable");
    }
    parts.push(value);
  }
}

const MAX_WAIT_MS = 60 * 60_000;

/** What `Retry-After` asks for: seconds, or a date. `fallback` without a readable one. Never more than an hour. */
export function retryAfterMs(header: string | null, now: number, fallback: number): number {
  const value = header?.trim() ?? "";
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : value === "" ? NaN : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 1_000), MAX_WAIT_MS) : fallback;
}

// ---------------------------------------------------------------- reading answers

export type Row = Record<string, unknown>;
export const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
export const rowsOf = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);

/** Somebody else's text: trimmed and cut to length on a whole character. "" when there is none. */
export function textOf(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  const text = v.trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** An id, which services give as a number or as text. "" when there is none. */
export const idOf = (v: unknown): string => (typeof v === "number" && Number.isSafeInteger(v) ? String(v) : textOf(v, 200));

/** Only an https address that a browser may be sent to; null otherwise. */
export function httpsUrl(v: unknown): string | null {
  const text = typeof v === "string" ? v.trim() : "";
  if (text === "" || text.length > 1000) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password && url.href.length <= 1000 ? url.href : null;
  } catch {
    return null;
  }
}

/** A donor who gave no name, or whose service says "Anonymous" in its place, asked to stay private. */
export function donorNameOf(v: unknown): string | null {
  const name = textOf(v, 100);
  return name === "" || /^anonymous$/i.test(name) ? null : name;
}
