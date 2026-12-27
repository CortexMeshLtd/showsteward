/**
 * One Remote API listener: the loopback one (127.0.0.1, always) or the LAN one (every interface,
 * only while the web deck is switched on). Both answer the same routes; see
 * docs/v2/12-remote-api.md. Every request is checked in this order, and the first failure answers:
 *
 * 1. The path is under /api/v1 (404).
 * 2. LAN only: the caller is on the home network, never the internet (403).
 * 3. The Host header names this listener (403): stops DNS rebinding.
 * 4. No Origin, or this listener's own (403): a web page elsewhere can never use it.
 * 5. A token as `Authorization: Bearer <token>` (or, for a browser's WebSocket, the subprotocol
 *    `showsteward-token.<token>`) that belongs to a client (401). A right token is always let in.
 *    Only wrong ones are counted: too many from one address in a minute answer 429 for the rest of
 *    the minute, to wrong ones only. A request with no token is refused and costs nobody anything:
 *    any web page can make a browser send one (an <img> sends no Origin), and on this PC every
 *    caller has the same address. On the loopback listener the token may be the local key
 *    ShowSteward's own plugins read from the connection file (decision 44).
 * 6. LAN only: the client is a paired device (403): app tokens work only on this PC.
 * 7. The client's scopes allow it (403).
 * 8. Writes are POST with application/json, at most 64 KiB, matching the action schema (405, 415, 413, 400).
 *
 * No CORS headers are ever sent, so browsers keep cross-origin pages from reading any answer.
 *
 * The LAN listener also serves the web deck's page (`/`, `/pair` and `/assets/...`, after steps 2 to
 * 4) and pairing (`/api/v1/pair/...`, after steps 2 to 4 with no key: a short-lived, single-use code
 * instead, with a limit of its own on wrong codes). A paired device presses its deck's buttons
 * (`/api/v1/deck/press`) and may not run other actions.
 */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import nodePath from "node:path";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import {
  LOCAL_HARDWARE_PATH,
  localHardwareSchema,
  REMOTE_API_BASE,
  REMOTE_API_VERSION,
  REMOTE_APP_HEADER,
  REMOTE_APP_PROTOCOL_PREFIX,
  REMOTE_BEAT_MS,
  REMOTE_FEED_PATH,
  REMOTE_FEED_PROTOCOL,
  REMOTE_LIMITS,
  REMOTE_TOKEN_PROTOCOL_PREFIX,
  remoteAction,
  remoteActionCallSchema,
  deckPanicSchema,
  deckPressSchema,
  pairOpenParamsSchema,
  pairRequestParamsSchema,
  type DeckPanic,
  type DeckPress,
  type LocalHardware,
  type RemoteActionCall,
  type RemoteActionResult,
  type RemoteClientKind,
  type RemoteErrorCode,
  type RemoteFeedMessage,
  type RemoteScope,
} from "@showsteward/protocol";
import { WebSocketServer, type WebSocket } from "ws";
import type { Logger } from "../ports/index.js";
import { hostAllowed, isHomeAddress, originAllowed } from "./access.js";

export interface ListenerClient {
  id: string;
  name: string;
  kind: RemoteClientKind;
  scopes: readonly RemoteScope[];
  /** Set for ShowSteward's own plugins, which use the local key: their name for Activity ("Loupedeck"). */
  app?: string;
}

export interface ListenerApi {
  actions(): unknown;
  choices(): Promise<unknown>;
  state(): Promise<unknown>;
  run(call: RemoteActionCall, client: ListenerClient): Promise<RemoteActionResult>;
  /** The deck layouts and names (`GET /deck`). */
  deck(client: ListenerClient): unknown;
  /** What a press on the deck runs, or why it can't. */
  resolvePress(press: DeckPress): { ok: true; call: RemoteActionCall } | { ok: false; reason: string; needsConfirm?: boolean };
  /** The pinned panic key (K-06), from a device whose key is on (S-21). */
  panic(what: DeckPanic, client: ListenerClient): { ok: true; done: string } | { ok: false; reason: string };
  /** K-03's chat and events strip (`GET /recent`). */
  recent(): Promise<unknown>;
}

/** Pairing a device (K-01); the LAN listener only. Each answers the body to send, or why not. */
export interface ListenerPairing {
  open(code: string, userAgent: string | undefined, address: string): { ok: true; body: unknown } | { ok: false; reason: string };
  ask(request: string): unknown;
  status(request: string): unknown;
  cancel(request: string): unknown;
}

export interface ListenerDeps {
  kind: "loopback" | "lan";
  /** Preferred port; 0 picks any free one. A taken port moves up, up to `attempts` times. */
  port: number;
  attempts?: number;
  /** Where the LAN listener binds (default every address, 0.0.0.0); tests keep it on 127.0.0.1. */
  lanBind?: string;
  /** The names a Host header may give, without the port. */
  hostNames: () => readonly string[];
  /** `app` is what the caller says it is (protocol localAppText), if it does. */
  authenticate: (token: string, app: string | null) => ListenerClient | null;
  api: ListenerApi;
  /** LAN only: pairing, and the web deck's built page (index.html and assets/); null when it is not built. */
  pairing?: ListenerPairing;
  deckPageDir?: string | null;
  /** A client made a request or opened a feed. */
  onUsed?: (client: ListenerClient) => void;
  /** The number of open feeds changed. */
  onFeedsChanged?: () => void;
  /** Loopback only: one of ShowSteward's own plugins says which decks are plugged in (S-21). */
  onHardware?: (client: ListenerClient, report: LocalHardware) => void;
  logger: Logger;
  now?: () => number;
  /** How often every feed hears something (default REMOTE_BEAT_MS). */
  beatMs?: number;
}

export interface Listener {
  start(): Promise<number>;
  stop(): Promise<void>;
  port(): number | null;
  /** Sends a message to every open feed. */
  broadcast(message: RemoteFeedMessage): void;
  /** Tells a client's feeds it was revoked and closes them. */
  dropClient(id: string): void;
  /** Closes a client's feeds without revoking it (its permissions changed): it connects again with what it may have now. */
  closeFeeds(id: string): void;
  feeds(clientId?: string): number;
  /** The clients with a feed open now. */
  feedClients(): ReadonlySet<string>;
}

/** WebSocket close code for a revoked client (4000-4999 are the application's). */
export const CLOSE_REVOKED = 4001;
/** "Service restart": connect again. Its permissions changed, and a feed keeps the ones it opened with. */
export const CLOSE_PERMISSIONS_CHANGED = 1012;
const FAILURE_WINDOW_MS = 60_000;
const MAX_FAILURES = 20;
const MAX_FEEDS = 32;
/** The LAN listener, which anything on the Wi-Fi can call before it has shown a key: open connections in all, and from one address. */
const MAX_LAN_CONNECTIONS = 128;
/** A browser opens six at a time and a feed for each page, so this is a few pages on one phone. */
export const MAX_LAN_CONNECTIONS_EACH = 24;
const FEED_MAX_INBOUND = 1024;

const header = (req: IncomingMessage, name: string): string | undefined => {
  const value = req.headers[name];
  return typeof value === "string" ? value : Array.isArray(value) ? value[0] : undefined;
};

const STATUS: Readonly<Record<RemoteErrorCode, number>> = {
  unauthorised: 401,
  forbidden: 403,
  "not-found": 404,
  "method-not-allowed": 405,
  "unsupported-media-type": 415,
  "too-large": 413,
  "bad-request": 400,
  "too-many-requests": 429,
  "needs-confirm": 409,
  failed: 422,
};

class Refusal extends Error {
  constructor(
    readonly code: RemoteErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const has = (client: ListenerClient, scope: RemoteScope): boolean => client.scopes.includes(scope);

/** Failures by address: full after MAX_FAILURES, until FAILURE_WINDOW_MS after the first. */
function createFailureCount(now: () => number): { full(address: string): boolean; note(address: string): void } {
  const counts = new Map<string, { count: number; since: number }>();
  const current = (address: string): { count: number; since: number } | null => {
    const entry = counts.get(address);
    if (entry && now() - entry.since <= FAILURE_WINDOW_MS) return entry;
    counts.delete(address);
    return null;
  };
  return {
    full: (address) => (current(address)?.count ?? 0) >= MAX_FAILURES,
    note(address) {
      const entry = current(address);
      if (entry) entry.count += 1;
      else {
        if (counts.size >= 1000) counts.clear();
        counts.set(address, { count: 1, since: now() });
      }
    },
  };
}

export function createListener(deps: ListenerDeps): Listener {
  const log = deps.logger.child(`remote-api-${deps.kind}`);
  const now = deps.now ?? Date.now;
  let server: Server | null = null;
  let wss: WebSocketServer | null = null;
  let boundPort: number | null = null;
  const sockets = new Set<Socket>();
  const feeds = new Map<WebSocket, ListenerClient>();
  /** Wrong keys and wrong pairing codes, each on its own count: one never locks out the other. */
  const wrongKeys = createFailureCount(now);
  const wrongCodes = createFailureCount(now);
  /** Feeds that have answered the last ping (or have just opened). */
  const answering = new WeakSet<WebSocket>();
  let beat: ReturnType<typeof setInterval> | null = null;

  const send = (res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void => {
    if (res.headersSent) return;
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      ...extra,
    });
    res.end(JSON.stringify(body));
  };

  const fail = (res: ServerResponse, code: RemoteErrorCode, message: string, extra: Record<string, string> = {}): void => {
    send(res, STATUS[code], { error: { code, message } }, extra);
  };

  // ---------- the checks every request and feed goes through

  /** Steps 2 to 4; throws a Refusal. */
  function checkWhere(req: IncomingMessage): void {
    if (deps.kind === "lan" && !isHomeAddress(req.socket.remoteAddress))
      throw new Refusal("forbidden", "Only devices on your home network can use the web deck.");
    const host = header(req, "host");
    if (!hostAllowed(host, boundPort, deps.hostNames())) throw new Refusal("forbidden", "This address is not ShowSteward's.");
    if (!originAllowed(header(req, "origin"), host)) throw new Refusal("forbidden", "Requests from other web pages are not accepted.");
  }

  /** Steps 5 and 6; throws a Refusal. */
  function checkWho(req: IncomingMessage, token: string | null, app: string | null = header(req, REMOTE_APP_HEADER.toLowerCase()) ?? null): ListenerClient {
    // Who it is comes first: the limit is for wrong keys, and never stands in front of a right one.
    const client = token ? deps.authenticate(token, app) : null;
    if (!client) {
      if (token) {
        const address = req.socket.remoteAddress ?? "unknown";
        if (wrongKeys.full(address)) throw new Refusal("too-many-requests", "Too many wrong keys. Wait a minute, then try again.");
        wrongKeys.note(address);
      }
      throw new Refusal("unauthorised", "Add the key ShowSteward gave this app or device as a Bearer token.");
    }
    if (deps.kind === "lan" && client.kind !== "device")
      throw new Refusal("forbidden", "This key works only on this PC. Pair the device to use it on your network.");
    deps.onUsed?.(client);
    return client;
  }

  const bearer = (req: IncomingMessage): string | null => /^Bearer\s+(\S+)$/i.exec(header(req, "authorization") ?? "")?.[1] ?? null;

  // ---------- HTTP

  async function readJson(req: IncomingMessage): Promise<unknown> {
    if (!/^application\/json\b/i.test(header(req, "content-type") ?? "")) throw new Refusal("unsupported-media-type", "Send the request as application/json.");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > REMOTE_LIMITS.maxBodyBytes) throw new Refusal("too-large", `The request is too big (at most ${REMOTE_LIMITS.maxBodyBytes / 1024} KiB).`);
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new Refusal("bad-request", "The body is not JSON.");
    }
  }

  function need(client: ListenerClient, scope: RemoteScope): void {
    if (!has(client, scope))
      throw new Refusal(
        "forbidden",
        scope === "look" ? "This key may not see what is happening." : `This key may not ${scope === "control" ? "control the stream" : "moderate"}.`,
      );
  }

  // ---------- the web deck's page (LAN only)

  const PAGE_TYPES: Readonly<Record<string, string>> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
    ".webmanifest": "application/manifest+json",
  };

  /** `/`, `/pair` and `/assets/<file>`: the built page, never anything outside its folder. */
  async function servePage(req: IncomingMessage, res: ServerResponse, urlPath: string): Promise<void> {
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") throw new Refusal("method-not-allowed", "Use GET.");
    const dir = deps.deckPageDir;
    if (!dir) throw new Refusal("not-found", "The web deck's page is missing from this copy of ShowSteward.");
    const asset = /^\/assets\/([A-Za-z0-9_-][A-Za-z0-9._-]{0,99})$/.exec(urlPath)?.[1];
    if (urlPath.startsWith("/assets/") && (!asset || asset.includes(".."))) throw new Refusal("not-found", "Not found.");
    const file = asset ? nodePath.join(dir, "assets", asset) : nodePath.join(dir, "index.html");
    const type = PAGE_TYPES[nodePath.extname(file).toLowerCase()];
    if (!type) throw new Refusal("not-found", "Not found.");
    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      throw new Refusal("not-found", "Not found.");
    }
    const host = header(req, "host") ?? "";
    const headers: Record<string, string> = {
      "Content-Type": type,
      "Content-Length": String(body.length),
      // The page's own files only; its feed is on the same host (named, for browsers that don't count ws: as 'self').
      "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws://${host}; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Cache-Control": asset ? "public, max-age=31536000, immutable" : "no-cache",
    };
    res.writeHead(200, headers);
    res.end(method === "HEAD" ? undefined : body);
  }

  // ---------- pairing (LAN only; no key, a code)

  async function pair(req: IncomingMessage, res: ServerResponse, step: string): Promise<void> {
    const pairing = deps.pairing;
    if (!pairing) throw new Refusal("not-found", "Pairing is on the web deck's own address.");
    if ((req.method ?? "GET") !== "POST") throw new Refusal("method-not-allowed", "Send it as a POST.");
    const body = await readJson(req);
    if (step === "open") {
      const address = req.socket.remoteAddress ?? "unknown";
      // Six digits can be guessed, so here the limit does come before the code is looked at. The
      // other steps name a request by its own long secret and need none.
      if (wrongCodes.full(address)) throw new Refusal("too-many-requests", "Too many wrong codes. Wait a minute, then try again.");
      const parsed = pairOpenParamsSchema.safeParse(body);
      if (!parsed.success) throw new Refusal("bad-request", "Type the code your PC shows.");
      const outcome = pairing.open(parsed.data.code, header(req, "user-agent"), address);
      if (!outcome.ok) {
        wrongCodes.note(address);
        throw new Refusal("forbidden", outcome.reason);
      }
      return send(res, 200, outcome.body);
    }
    const parsed = pairRequestParamsSchema.safeParse(body);
    if (!parsed.success) throw new Refusal("bad-request", "That is not a pairing request.");
    const answer =
      step === "ask" ? pairing.ask(parsed.data.request) : step === "status" ? pairing.status(parsed.data.request) : pairing.cancel(parsed.data.request);
    return send(res, 200, answer);
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? "/").split("?")[0] ?? "/";
    if (deps.kind === "lan" && (path === "/" || path === "/pair" || path.startsWith("/assets/"))) {
      checkWhere(req);
      return servePage(req, res, path);
    }
    if (path !== REMOTE_API_BASE && !path.startsWith(`${REMOTE_API_BASE}/`))
      throw new Refusal("not-found", `Not found. The Remote API is under ${REMOTE_API_BASE}.`);
    checkWhere(req);
    const pairStep = /^\/api\/v1\/pair\/(open|ask|status|cancel)$/.exec(path)?.[1];
    if (pairStep && deps.kind === "lan") return pair(req, res, pairStep);
    const client = checkWho(req, bearer(req));
    const method = req.method ?? "GET";
    const read = method === "GET" || method === "HEAD";
    switch (path) {
      case `${REMOTE_API_BASE}/whoami`:
        if (!read) throw new Refusal("method-not-allowed", "Use GET.");
        return send(res, 200, { client: { name: client.name, kind: client.kind, scopes: client.scopes } });
      case `${REMOTE_API_BASE}/actions`:
        if (!read) throw new Refusal("method-not-allowed", "Use GET.");
        need(client, "look");
        return send(res, 200, deps.api.actions());
      case `${REMOTE_API_BASE}/choices`:
        if (!read) throw new Refusal("method-not-allowed", "Use GET.");
        need(client, "look");
        return send(res, 200, await deps.api.choices());
      case `${REMOTE_API_BASE}/state`:
        if (!read) throw new Refusal("method-not-allowed", "Use GET.");
        need(client, "look");
        return send(res, 200, await deps.api.state());
      case `${REMOTE_API_BASE}/deck`:
        if (!read) throw new Refusal("method-not-allowed", "Use GET.");
        need(client, "look");
        return send(res, 200, deps.api.deck(client));
      case `${REMOTE_API_BASE}/recent`:
        if (!read) throw new Refusal("method-not-allowed", "Use GET.");
        need(client, "look");
        return send(res, 200, await deps.api.recent());
      case `${REMOTE_API_BASE}/deck/press`: {
        if (method !== "POST") throw new Refusal("method-not-allowed", "Send presses as a POST.");
        const parsed = deckPressSchema.safeParse(await readJson(req));
        if (!parsed.success) throw new Refusal("bad-request", "That is not a press ShowSteward knows.");
        const resolved = deps.api.resolvePress(parsed.data);
        if (!resolved.ok) throw new Refusal(resolved.needsConfirm ? "needs-confirm" : "failed", resolved.reason);
        need(client, remoteAction(resolved.call.action)!.scope);
        const result = await deps.api.run(resolved.call, client);
        if (result.ok) return send(res, 200, result);
        throw new Refusal(result.needsConfirm ? "needs-confirm" : "failed", result.reason);
      }
      case `${REMOTE_API_BASE}/deck/panic`: {
        if (method !== "POST") throw new Refusal("method-not-allowed", "Send it as a POST.");
        need(client, "moderate");
        const parsed = deckPanicSchema.safeParse(await readJson(req));
        if (!parsed.success) throw new Refusal("bad-request", "That is not something the panic key does.");
        const result = deps.api.panic(parsed.data, client);
        if (result.ok) return send(res, 200, result);
        throw new Refusal("forbidden", result.reason);
      }
      case `${REMOTE_API_BASE}/actions/run`: {
        if (method !== "POST") throw new Refusal("method-not-allowed", "Send actions as a POST.");
        // S-21: a paired device "can press the buttons on its deck and nothing else".
        if (client.kind === "device") throw new Refusal("forbidden", "A paired device presses the buttons on its deck, and nothing else.");
        const parsed = remoteActionCallSchema.safeParse(await readJson(req));
        if (!parsed.success)
          throw new Refusal("bad-request", `That is not an action ShowSteward knows: ${parsed.error.issues[0]?.message ?? "check the body"}.`);
        const info = remoteAction(parsed.data.action);
        if (!info) throw new Refusal("bad-request", "That is not an action ShowSteward knows.");
        need(client, info.scope);
        const result = await deps.api.run(parsed.data, client);
        if (result.ok) return send(res, 200, result);
        throw new Refusal(result.needsConfirm ? "needs-confirm" : "failed", result.reason);
      }
      case LOCAL_HARDWARE_PATH: {
        if (method !== "POST") throw new Refusal("method-not-allowed", "Send it as a POST.");
        // Only ShowSteward's own plugins, on this PC, say what is plugged in: S-21 shows it as theirs.
        if (deps.kind !== "loopback" || !client.app || !deps.onHardware)
          throw new Refusal("forbidden", "Only ShowSteward's own plugins say which decks are plugged in.");
        const parsed = localHardwareSchema.safeParse(await readJson(req));
        if (!parsed.success) throw new Refusal("bad-request", "That is not a list of decks ShowSteward knows.");
        deps.onHardware(client, parsed.data);
        return send(res, 200, { ok: true });
      }
      case REMOTE_FEED_PATH:
        throw new Refusal("bad-request", "The feed is a WebSocket: connect with an Upgrade request.");
      default:
        throw new Refusal("not-found", "Not found.");
    }
  }

  function onRequest(req: IncomingMessage, res: ServerResponse): void {
    route(req, res).catch((err: unknown) => {
      if (err instanceof Refusal) {
        if (err.code !== "not-found") log.debug("refused a request", { code: err.code });
        const extra: Record<string, string> =
          err.code === "unauthorised"
            ? { "WWW-Authenticate": 'Bearer realm="ShowSteward"' }
            : err.code === "method-not-allowed"
              ? { Allow: req.url?.startsWith(`${REMOTE_API_BASE}/actions/run`) || req.url?.startsWith(LOCAL_HARDWARE_PATH) ? "POST" : "GET" }
              : err.code === "too-large"
                ? { Connection: "close" }
                : {};
        return fail(res, err.code, err.message, extra);
      }
      log.error("a Remote API request failed", { error: err });
      fail(res, "failed", "ShowSteward could not answer that request.");
    });
  }

  // ---------- the feed

  function refuseUpgrade(socket: Duplex, refusal: Refusal): void {
    const status = STATUS[refusal.code];
    const text = JSON.stringify({ error: { code: refusal.code, message: refusal.message } });
    if (socket.writable)
      socket.end(
        `HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`,
      );
    socket.destroy();
  }

  function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on("error", () => socket.destroy());
    try {
      const path = (req.url ?? "/").split("?")[0];
      if (path !== REMOTE_FEED_PATH) throw new Refusal("not-found", "Not found. The feed is at /api/v1/feed.");
      checkWhere(req);
      const offered = (header(req, "sec-websocket-protocol") ?? "")
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const fromProtocol = (prefix: string): string | undefined => offered.find((p) => p.startsWith(prefix))?.slice(prefix.length);
      const client = checkWho(req, bearer(req) ?? fromProtocol(REMOTE_TOKEN_PROTOCOL_PREFIX) ?? null, fromProtocol(REMOTE_APP_PROTOCOL_PREFIX));
      need(client, "look");
      if (feeds.size >= MAX_FEEDS) throw new Refusal("too-many-requests", "Too many feeds are open.");
      if (!wss) throw new Refusal("failed", "The Remote API is stopping.");
      wss.handleUpgrade(req, socket, head, (ws) => attach(ws, client));
    } catch (err) {
      refuseUpgrade(socket, err instanceof Refusal ? err : new Refusal("failed", "ShowSteward could not open the feed."));
    }
  }

  function attach(ws: WebSocket, client: ListenerClient): void {
    feeds.set(ws, client);
    answering.add(ws);
    ws.on("pong", () => answering.add(ws));
    deps.onFeedsChanged?.();
    // The feed is read-only: anything the client sends is ignored, and a big message closes it (maxPayload).
    ws.on("message", () => undefined);
    ws.on("error", () => undefined);
    ws.on("close", () => {
      feeds.delete(ws);
      deps.onFeedsChanged?.();
    });
    const hello: RemoteFeedMessage = { type: "hello", client: { name: client.name, scopes: [...client.scopes] }, version: REMOTE_API_VERSION };
    ws.send(JSON.stringify(hello));
    void deps.api.state().then(
      (state) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "state", state } satisfies RemoteFeedMessage));
      },
      (err: unknown) => log.warn("could not send the first state", { error: err }),
    );
  }

  /**
   * Every feed hears something now and then, so a page can tell a quiet feed from a dead one (a phone
   * that slept, a router that forgot the connection). Feeds that stopped answering pings are closed
   * here too: without this a phone that left the Wi-Fi would count as connected for hours, holding
   * whatever it held.
   */
  function beatNow(): void {
    const text = JSON.stringify({ type: "beat" } satisfies RemoteFeedMessage);
    for (const ws of feeds.keys()) {
      if (!answering.has(ws)) {
        ws.terminate();
        continue;
      }
      answering.delete(ws);
      if (ws.readyState !== ws.OPEN) continue;
      ws.send(text);
      ws.ping();
    }
  }

  return {
    start() {
      return new Promise<number>((resolve, reject) => {
        const created = createServer({ requestTimeout: 30_000, headersTimeout: 10_000, maxHeaderSize: 16 * 1024 }, onRequest);
        const sockets_ = new WebSocketServer({
          noServer: true,
          maxPayload: FEED_MAX_INBOUND,
          perMessageDeflate: false,
          // Answers with ShowSteward's protocol when the client offered it; never echoes the token.
          handleProtocols: (protocols) => (protocols.has(REMOTE_FEED_PROTOCOL) ? REMOTE_FEED_PROTOCOL : false),
        });
        created.on("upgrade", onUpgrade);
        if (deps.kind === "lan") created.maxConnections = MAX_LAN_CONNECTIONS;
        created.on("connection", (socket) => {
          // One device can't take every place and shut the others out.
          if (deps.kind === "lan" && [...sockets].filter((s) => s.remoteAddress === socket.remoteAddress).length >= MAX_LAN_CONNECTIONS_EACH) {
            socket.destroy();
            return;
          }
          sockets.add(socket);
          socket.on("close", () => sockets.delete(socket));
        });
        const attempts = deps.attempts ?? 10;
        let tries = 0;
        const host = deps.kind === "loopback" ? "127.0.0.1" : (deps.lanBind ?? "0.0.0.0");
        const tryPort = (port: number): void => {
          tries += 1;
          const onError = (err: NodeJS.ErrnoException): void => {
            if ((err.code === "EADDRINUSE" || err.code === "EACCES") && port !== 0 && tries < attempts && port < 65535) {
              log.warn("Remote API port unavailable, trying the next one", { port, code: err.code });
              tryPort(port + 1);
              return;
            }
            reject(err);
          };
          created.once("error", onError);
          created.listen(port, host, () => {
            created.off("error", onError);
            const address = created.address();
            boundPort = typeof address === "object" && address ? address.port : null;
            server = created;
            wss = sockets_;
            beat = setInterval(beatNow, deps.beatMs ?? REMOTE_BEAT_MS);
            beat.unref();
            log.info("listening", { port: boundPort, kind: deps.kind });
            resolve(boundPort ?? 0);
          });
        };
        tryPort(deps.port);
      });
    },
    async stop() {
      const current = server;
      server = null;
      boundPort = null;
      if (beat) clearInterval(beat);
      beat = null;
      for (const ws of feeds.keys()) ws.terminate();
      feeds.clear();
      wss?.close();
      wss = null;
      if (!current) return;
      await new Promise<void>((resolve) => {
        current.close(() => resolve());
        for (const socket of sockets) socket.destroy();
        sockets.clear();
      });
    },
    port: () => boundPort,
    broadcast(message) {
      const text = JSON.stringify(message);
      for (const ws of feeds.keys()) if (ws.readyState === ws.OPEN) ws.send(text);
    },
    dropClient(id) {
      const revoked = JSON.stringify({ type: "revoked" } satisfies RemoteFeedMessage);
      for (const [ws, client] of feeds) {
        if (client.id !== id) continue;
        if (ws.readyState === ws.OPEN) ws.send(revoked);
        ws.close(CLOSE_REVOKED, "revoked");
        // Cut off at once, whether or not the other end answers the close.
        setTimeout(() => ws.terminate(), 1000).unref();
        feeds.delete(ws);
      }
      deps.onFeedsChanged?.();
    },
    closeFeeds(id) {
      for (const [ws, client] of feeds) {
        if (client.id !== id) continue;
        ws.close(CLOSE_PERMISSIONS_CHANGED, "permissions changed");
        setTimeout(() => ws.terminate(), 1000).unref();
        feeds.delete(ws);
      }
      deps.onFeedsChanged?.();
    },
    feedClients: () => new Set([...feeds.values()].map((c) => c.id)),
    feeds: (clientId) => (clientId === undefined ? feeds.size : [...feeds.values()].filter((c) => c.id === clientId).length),
  };
}
