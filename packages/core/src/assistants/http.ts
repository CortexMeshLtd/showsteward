/**
 * The Remote API's loopback listener for assistants (decision record 12): the MCP endpoint, POST /mcp,
 * and GET /presence, on 127.0.0.1 only, never 0.0.0.0. Every request must:
 * - name this server in its Host header (127.0.0.1 or localhost, with the port), against DNS
 *   rebinding;
 * - carry no Origin header: browsers always send one, MCP clients do not, so a web page can never
 *   reach it (the MCP spec's "MUST validate the Origin header", answered 403);
 * - carry an assistant's key as `Authorization: Bearer <key>` (401 otherwise);
 * - be one JSON-RPC message as application/json, at most 2 MiB.
 * GET and DELETE on /mcp are answered 405: no server-to-client stream and no sessions (streamable-http,
 * revision 2026-07-28, "Backward Compatibility"). No CORS headers are ever sent.
 *
 * GET /presence is ShowSteward's own, not MCP's: the stdio bridge holds it open for as long as its
 * assistant app runs it, so S-26 can say "Connected now" (MCP over HTTP has no connection to watch).
 * It answers a line every PRESENCE_BEAT_MS and nothing else.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { decodeJson } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { rpcError, RPC, type McpHeaders, type McpReply } from "./mcp.js";

export const MCP_PATH = "/mcp";
export const PRESENCE_PATH = "/presence";
/** How often an open presence line hears from ShowSteward; the bridge gives up on one silent for three times this. */
export const PRESENCE_BEAT_MS = 20_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface HttpEndpointDeps<Caller> {
  /** Preferred port; 0 picks a free one. */
  port: number;
  logger: Logger;
  /** The assistant a key belongs to, or null. */
  authenticate: (key: string) => Caller | null;
  /** One authenticated message. */
  handle: (message: unknown, headers: McpHeaders, caller: Caller) => Promise<McpReply>;
  /** Told about requests refused before they reach `handle` (for the log). */
  onRefused?: (status: number, reason: string) => void;
  /** An assistant's bridge opened its presence line. `end` closes it; the answer is called once it has closed. */
  onPresence?: (caller: Caller, end: () => void) => () => void;
  /** Tests pass a shorter beat. */
  presenceBeatMs?: number;
}

export interface HttpEndpoint {
  start(): Promise<number>;
  stop(): Promise<void>;
  port(): number | null;
}

const header = (req: IncomingMessage, name: string): string | null => {
  const value = req.headers[name];
  return typeof value === "string" ? value : Array.isArray(value) ? (value[0] ?? null) : null;
};

export function createHttpEndpoint<Caller>(deps: HttpEndpointDeps<Caller>): HttpEndpoint {
  let server: Server | null = null;
  let boundPort: number | null = null;
  const sockets = new Set<Socket>();

  const send = (res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void => {
    if (res.headersSent) return;
    const text = body === null ? "" : JSON.stringify(body);
    res.writeHead(status, {
      ...(body === null ? {} : { "Content-Type": "application/json; charset=utf-8" }),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    });
    res.end(text);
  };

  const refuse = (res: ServerResponse, status: number, reason: string, extra: Record<string, string> = {}): void => {
    deps.onRefused?.(status, reason);
    send(res, status, rpcError(undefined, RPC.invalidRequest, reason), extra);
  };

  const hostAllowed = (host: string | null): boolean => {
    if (!host || boundPort === null) return false;
    return host === `127.0.0.1:${boundPort}` || host === `localhost:${boundPort}`;
  };

  async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = req.url ?? "/";
    const path = url.split("?")[0];
    if (path !== MCP_PATH && path !== PRESENCE_PATH) return refuse(res, 404, "Not found. The MCP endpoint is /mcp.");
    if (!hostAllowed(header(req, "host"))) return refuse(res, 403, "Forbidden: this endpoint answers only requests addressed to 127.0.0.1 or localhost.");
    if (header(req, "origin") !== null) return refuse(res, 403, "Forbidden: requests from web pages are not accepted.");
    const presence = path === PRESENCE_PATH;
    if (presence ? req.method !== "GET" : req.method !== "POST")
      return refuse(res, 405, presence ? "Method not allowed: open it with GET." : "Method not allowed: send each JSON-RPC message as a POST.", {
        Allow: presence ? "GET" : "POST",
      });
    const auth = header(req, "authorization");
    const key = auth && /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    const caller = key ? deps.authenticate(key) : null;
    if (!caller)
      return refuse(res, 401, "Unauthorised: add the key ShowSteward gave this assistant as a Bearer token.", {
        "WWW-Authenticate": 'Bearer realm="ShowSteward"',
      });
    if (presence) return holdPresence(req, res, caller);
    const type = header(req, "content-type") ?? "";
    if (!/^application\/json\b/i.test(type)) return refuse(res, 415, "Send the JSON-RPC message as application/json.");
    const accept = header(req, "accept");
    if (accept !== null && !/application\/json|\*\/\*|application\/\*/i.test(accept)) return refuse(res, 406, "This endpoint answers with application/json.");

    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return refuse(res, 413, `The message is too big (at most ${MAX_BODY_BYTES / 1024 / 1024} MiB).`, { Connection: "close" });
      chunks.push(chunk);
    }
    const decoded = decodeJson(Buffer.concat(chunks).toString("utf8"), MAX_BODY_BYTES);
    if (!decoded.ok) return send(res, 400, rpcError(undefined, RPC.parseError, "Parse error: the body is not JSON."));
    const reply = await deps.handle(
      decoded.value,
      { protocolVersion: header(req, "mcp-protocol-version"), method: header(req, "mcp-method"), name: header(req, "mcp-name") },
      caller,
    );
    send(res, reply.status, reply.body);
  }

  /** Keeps the bridge's presence line open, with a line every beat, until either side closes it. */
  function holdPresence(req: IncomingMessage, res: ServerResponse, caller: Caller): void {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.write("connected\n");
    const beat = setInterval(() => res.write("still here\n"), deps.presenceBeatMs ?? PRESENCE_BEAT_MS);
    beat.unref?.();
    let released = false;
    const release = deps.onPresence?.(caller, () => res.end()) ?? (() => undefined);
    const done = (): void => {
      if (released) return;
      released = true;
      clearInterval(beat);
      release();
    };
    req.socket.setTimeout(0);
    res.on("close", done);
  }

  return {
    start() {
      return new Promise<number>((resolve, reject) => {
        const created = createServer((req, res) => {
          onRequest(req, res).catch((err: unknown) => {
            deps.logger.error("assistant request failed", { error: err });
            send(res, 500, rpcError(undefined, RPC.internalError, "ShowSteward could not answer that request."));
          });
        });
        created.on("connection", (socket) => {
          sockets.add(socket);
          socket.on("close", () => sockets.delete(socket));
        });
        created.headersTimeout = 10_000;
        created.requestTimeout = 120_000;
        created.once("error", reject);
        // 127.0.0.1 only: never every interface.
        created.listen(deps.port, "127.0.0.1", () => {
          created.off("error", reject);
          const address = created.address();
          boundPort = typeof address === "object" && address ? address.port : null;
          server = created;
          resolve(boundPort ?? 0);
        });
      });
    },
    async stop() {
      const current = server;
      server = null;
      boundPort = null;
      if (!current) return;
      await new Promise<void>((resolve) => {
        current.close(() => resolve());
        for (const socket of sockets) socket.destroy();
        sockets.clear();
      });
    },
    port: () => boundPort,
  };
}
