/**
 * Talking to Plex: plex.tv for the sign-in and the list of servers, and the streamer's own server for
 * everything else. Shapes are read loosely and checked before use; an answer that is not what was
 * expected is an error, never an empty list.
 *
 * Where each call comes from (docs/v2/research): "trial" was made against a real server in spike 0.5;
 * "documented" is on developer.plex.tv but has not been tried, and its user checks the result.
 *
 * Rules kept here:
 * - A token is only ever sent as a header, never in an address, and never to another host: redirects
 *   are not followed, and an address built from a server's answer must stay on that server.
 * - Errors carry what went wrong, never an address: Node's own messages hold the streamer's IP address.
 */
import { createHash } from "node:crypto";
import { LIBRARY_KEY } from "./area.js";

export type PlexFetch = (url: string, init: RequestInit) => Promise<Response>;

export type PlexFailure =
  /** Not reached: no route, refused, a bad certificate. */
  | "network"
  | "timeout"
  /** 401 or 498: the token is not accepted (any more). 498 is a short-lived sign-in that has run out, and can be renewed. */
  | "token"
  /** 422: plex.tv refused a signed request (a key it doesn't take, or one it already has). */
  | "refused"
  /** 402 or 403. */
  | "forbidden"
  /** 404. */
  | "missing"
  /** 429. */
  | "busy"
  /** 503: the server is starting up. */
  | "starting"
  | "server"
  /** It answered with something that is not what this call gives. */
  | "unreadable";

export class PlexCallError extends Error {
  readonly failure: PlexFailure;
  readonly status: number | null;
  constructor(failure: PlexFailure, status: number | null = null) {
    super(`Plex call failed: ${failure}${status === null ? "" : ` (${status})`}`);
    this.name = "PlexCallError";
    this.failure = failure;
    this.status = status;
  }
}

export const failureOf = (err: unknown): PlexFailure => (err instanceof PlexCallError ? err.failure : "server");

export function failureForStatus(status: number): PlexFailure {
  if (status === 401 || status === 498) return "token";
  if (status === 402 || status === 403) return "forbidden";
  if (status === 404) return "missing";
  if (status === 422) return "refused";
  if (status === 429) return "busy";
  if (status === 503) return "starting";
  return "server";
}

/** Plex's own names for the systems (the trial sent "Windows"). */
const DEVICE: Partial<Record<NodeJS.Platform, string>> = { win32: "Windows", darwin: "OSX" };

export interface PlexIdentity {
  clientId: string;
  appVersion: string;
  platform?: NodeJS.Platform;
}

/** Sent with every call. Nothing here names the streamer or the computer. "Chrome" is what the trial sent, so conversions are for what Chromium plays. */
export function identityHeaders(identity: PlexIdentity): Record<string, string> {
  return {
    "X-Plex-Product": "ShowSteward",
    "X-Plex-Client-Identifier": identity.clientId,
    "X-Plex-Version": identity.appVersion,
    "X-Plex-Platform": "Chrome",
    "X-Plex-Device": DEVICE[identity.platform ?? process.platform] ?? "Linux",
    "X-Plex-Device-Name": "ShowSteward",
  };
}

/** The most read from one answer. A page of 500 tracks is about a megabyte; a server in someone else's hands could send anything. */
const MAX_JSON_BYTES = 32 * 1024 * 1024;

export interface CallOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  token?: string | null;
  query?: Record<string, string | number>;
  /** Sent as JSON (plex.tv's sign-in calls). */
  body?: Record<string, unknown>;
  /** For the whole answer. */
  timeoutMs?: number;
}

export interface OpenOptions extends CallOptions {
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface PlexApi {
  /** One call, read as JSON. Throws PlexCallError. */
  json(base: string, path: string, options?: CallOptions): Promise<unknown>;
  /** One call whose answer does not matter beyond having worked. */
  send(base: string, path: string, options?: CallOptions): Promise<void>;
  /** One call whose body is read by the caller. `timeoutMs` is for the answer to start. Any status is an answer. */
  open(base: string, path: string, options?: OpenOptions): Promise<Response>;
  /** A whole body, up to `max` bytes. */
  bytes(base: string, path: string, max: number, options?: CallOptions): Promise<{ body: Uint8Array; type: string }>;
}

/** The address of `path` on `base`, which must stay on it: a path from a server's answer can't lead elsewhere. */
export function addressOn(base: string, path: string, query: Record<string, string | number> = {}): string {
  let url: URL;
  let root: URL;
  try {
    root = new URL(base);
    url = new URL(path, root);
  } catch {
    throw new PlexCallError("unreadable");
  }
  if (!path.startsWith("/") || url.origin !== root.origin) throw new PlexCallError("unreadable");
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, String(value));
  return url.href;
}

async function readUpTo(response: Response, max: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new PlexCallError("unreadable", response.status);
    }
    parts.push(value);
  }
}

export function createPlexApi(deps: { fetch: PlexFetch; identity: () => PlexIdentity }): PlexApi {
  const init = (options: CallOptions & { headers?: Record<string, string> }, signal: AbortSignal): RequestInit => ({
    method: options.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...identityHeaders(deps.identity()),
      ...(options.token ? { "X-Plex-Token": options.token } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    redirect: "manual",
    signal,
  });

  async function open(base: string, path: string, options: OpenOptions = {}): Promise<Response> {
    const url = addressOn(base, path, options.query);
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), options.timeoutMs ?? 15_000);
    timer.unref();
    try {
      return await deps.fetch(url, init(options, options.signal ? AbortSignal.any([late.signal, options.signal]) : late.signal));
    } catch {
      throw new PlexCallError(late.signal.aborted ? "timeout" : "network");
    } finally {
      clearTimeout(timer);
    }
  }

  async function whole(base: string, path: string, max: number, options: CallOptions): Promise<{ body: Uint8Array; type: string }> {
    const url = addressOn(base, path, options.query);
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), options.timeoutMs ?? 8_000);
    timer.unref();
    try {
      const response = await deps.fetch(url, init(options, late.signal));
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new PlexCallError(failureForStatus(response.status), response.status);
      }
      return { body: await readUpTo(response, max), type: response.headers.get("content-type") ?? "" };
    } catch (err) {
      if (err instanceof PlexCallError) throw err;
      throw new PlexCallError(late.signal.aborted ? "timeout" : "network");
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    open,
    bytes: (base, path, max, options = {}) => whole(base, path, max, options),
    async send(base, path, options = {}) {
      await whole(base, path, MAX_JSON_BYTES, options);
    },
    async json(base, path, options = {}) {
      const { body } = await whole(base, path, MAX_JSON_BYTES, options);
      try {
        return JSON.parse(Buffer.from(body).toString("utf8")) as unknown;
      } catch {
        throw new PlexCallError("unreadable");
      }
    },
  };
}

// ---------------------------------------------------------------- reading answers

export type Row = Record<string, unknown>;
export const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
export const textOf = (v: unknown, max = 300): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Plex gives numbers as numbers in JSON, and now and then as text. */
export const numberOf = (v: unknown): number | null => {
  const n = typeof v === "string" && v !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
const flag = (v: unknown): boolean => v === true || v === 1 || v === "1";

/** Every answer from a server is inside `MediaContainer`. */
export function container(answer: unknown): Row {
  if (isRow(answer) && isRow(answer.MediaContainer)) return answer.MediaContainer;
  throw new PlexCallError("unreadable");
}

/** A page of things, and how many there are in all. `first`: where this page really starts. */
export function pageOf(answer: unknown): { items: Row[]; total: number } {
  const box = container(answer);
  const items = rows(box.Metadata);
  return { items, total: numberOf(box.totalSize) ?? numberOf(box.size) ?? items.length };
}

/** A short name for a server or account, so Plex's own ids stay out of settings, windows and the overlay server. */
export const shortId = (id: string): string => createHash("sha256").update(id).digest("hex").slice(0, 12);

export type ConnectionKind = "home" | "outside" | "relay";
export interface PlexConnection {
  uri: string;
  kind: ConnectionKind;
}

/**
 * Which of a server's addresses may be used: only https with a certificate Plex issued
 * (`*.plex.direct`), as every address in the trial was. `plainOrigin` is for the tests' fake server.
 */
export function usableAddress(uri: string, allowLoopback: boolean): string | null {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === "https:" && url.hostname.endsWith(".plex.direct")) return url.origin;
  if (allowLoopback && url.protocol === "http:" && url.hostname === "127.0.0.1") return url.origin;
  return null;
}

export interface FoundServer {
  id: string;
  /** Plex's id for it, which its playlists need. Never leaves this module and the secret store. */
  machineId: string;
  name: string;
  owned: boolean;
  token: string | null;
  connections: PlexConnection[];
  /** It has addresses, and none of them is secure. */
  insecure: boolean;
  lastSeenAt: number | null;
}

const KIND_ORDER: readonly ConnectionKind[] = ["home", "outside", "relay"];

/** The account's servers (trial: `/api/v2/resources`). */
export function readServers(answer: unknown, accountToken: string, allowLoopback: boolean): FoundServer[] {
  if (!Array.isArray(answer)) throw new PlexCallError("unreadable");
  const out: FoundServer[] = [];
  for (const row of rows(answer)) {
    if (!textOf(row.provides).split(",").includes("server")) continue;
    const machineId = textOf(row.clientIdentifier, 200);
    if (!machineId) continue;
    const owned = flag(row.owned);
    const all = rows(row.connections);
    const connections = all
      .map((c): PlexConnection | null => {
        const uri = usableAddress(textOf(c.uri, 500), allowLoopback);
        return uri === null ? null : { uri, kind: flag(c.relay) ? "relay" : flag(c.local) ? "home" : "outside" };
      })
      .filter((c): c is PlexConnection => c !== null)
      .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
      .slice(0, 20);
    // "lastSeenAt" was not read in the trial, so it is only used when it is there and is a date.
    const seen = Date.parse(textOf(row.lastSeenAt));
    out.push({
      id: shortId(machineId),
      machineId,
      name: textOf(row.name, 200) || "Plex server",
      owned,
      // The server's own token. The account's is only for a server of the streamer's own: never for someone else's.
      token: textOf(row.accessToken, 2000) || (owned ? accountToken : null),
      connections,
      insecure: all.length > 0 && connections.length === 0,
      lastSeenAt: Number.isFinite(seen) && seen > 0 ? seen : null,
    });
  }
  return out.slice(0, 100);
}

export interface PlexSection {
  key: string;
  name: string;
}

/** Music libraries only (trial: `type` "artist"). */
export function readSections(answer: unknown): PlexSection[] {
  return rows(container(answer).Directory)
    .filter((row) => row.type === "artist")
    .map((row) => ({ key: typeof row.key === "number" ? String(row.key) : textOf(row.key, 64), name: textOf(row.title, 200) || "Music" }))
    .filter((section) => LIBRARY_KEY.test(section.key));
}
