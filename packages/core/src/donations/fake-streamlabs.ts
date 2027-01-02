/**
 * A fake Streamlabs for tests, on a free port of 127.0.0.1 (decision record 65): its sign-in page, its
 * token, socket token and user addresses (API v2.0), and its Socket API, a Socket.IO 2 server at
 * /socket.io/. One address does for the API and the socket (SHOWSTEWARD_STREAMLABS). The relay's own
 * sign-in routes are not here: tests run the real relay (apps/relay, `streamlabs` option) in front of it.
 *
 * Shapes are those Streamlabs documents (research 20): the socket's `event` with `type`, `message` as a
 * list and `for`, and a donation's `id`, `name`, `amount` as a string, `currency`, `message` and `_id`.
 * The socket is written from Socket.IO's and Engine.IO's own protocol documents (Engine.IO 3: open
 * packet, client pings, server pongs; Socket.IO 4: "40" on joining, "42" events, "44" errors), not from
 * ShowSteward's client, so a wrong idea there is not repeated here (lesson 40). It pongs, and it notices
 * a client that stops pinging, as a Socket.IO 2 server does.
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import { systemSchedule, type Schedule } from "../ports/index.js";

export interface FakeStreamlabsTip {
  name?: string;
  amount?: string | number;
  currency?: string;
  message?: string;
  /** The donation's own id; a new one when left out. */
  id?: number;
}

export interface FakeStreamlabs {
  /** What SHOWSTEWARD_STREAMLABS is set to, and what the relay's `streamlabs.url` is. */
  readonly url: string;
  /** The client the relay must use. Anything else is refused. */
  readonly clientId: string;
  readonly clientSecret: string;
  user: { id: number; display_name: string };
  /**
   * What the streamer does on Streamlabs' sign-in page. "not-let-in": as the real one does for an account that is not
   * on the list of an app it has not approved: the page and the token go through, and every question with the token is 401.
   */
  answersSignIn: "yes" | "no" | "not-let-in";
  /** /user answers 403, as it might if it wanted a scope. */
  userRefused: boolean;
  /** 503 to every HTTP question and to every new socket. */
  down: boolean;
  /** The socket answers the upgrade with 401 to every token, and the socket tokens given out stay refused. */
  refuseSockets: boolean;
  /** Socket.IO's ping times, as the open packet says them. */
  pingInterval: number;
  pingTimeout: number;
  /** Sends a donation, as Streamlabs does, to every socket that has joined. Answers the donation's id. */
  tip(from?: FakeStreamlabsTip): number;
  /** Sends any `event` as it is: a Twitch follow, a YouTube super chat. */
  send(event: unknown): void;
  /** Sends one raw packet to every open socket: "44\"Not authorized\"", "41". */
  sendRaw(packet: string): void;
  /** Cuts every socket off without a word. */
  dropSockets(): void;
  /** Every access, refresh and socket token given so far stops working. */
  endSignIns(): void;
  /** Only the access tokens and socket tokens stop working; refresh tokens still work. */
  endAccess(): void;
  /** Sockets open now, and joined. */
  sockets(): number;
  /** Every HTTP question and socket, "GET /path" with no query: the query holds tokens. */
  readonly requests: string[];
  /** Every token and code given out, to check that none is written down anywhere. */
  readonly secrets: string[];
  stop(): Promise<void>;
}

const token = (): string => randomBytes(24).toString("base64url");

/** `schedule`: a test's own timers, in place of the computer's. */
export async function createFakeStreamlabs(schedule: Schedule = systemSchedule): Promise<FakeStreamlabs> {
  const codes = new Map<string, string>();
  const access = new Set<string>();
  const refresh = new Set<string>();
  const socketTokens = new Set<string>();
  let made = 96_164_120;
  const joined = new Set<WebSocket>();
  const open = new Set<WebSocket>();

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });
  const sockets = new WebSocketServer({ noServer: true });

  function send(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    fake.requests.push(`${req.method} ${url.pathname}`);
    const text = await bodyOf(req);
    if (fake.down) return send(res, 503, { error: "unavailable" });
    if (req.method === "GET" && url.pathname === "/api/v2.0/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri") ?? "http://127.0.0.1/");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      if (url.searchParams.get("client_id") !== fake.clientId || url.searchParams.get("response_type") !== "code" || !url.searchParams.get("scope"))
        return send(res, 400, { error: "invalid_request" });
      if (fake.answersSignIn !== "no") {
        const code = token();
        codes.set(code, url.searchParams.get("redirect_uri") ?? "");
        fake.secrets.push(code);
        back.searchParams.set("code", code);
      } else back.searchParams.set("error", "access_denied");
      res.writeHead(302, { Location: back.href });
      res.end();
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v2.0/token") {
      let asked: Record<string, unknown>;
      try {
        asked = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return send(res, 400, { error: "invalid_request" });
      }
      if (asked.client_id !== fake.clientId || asked.client_secret !== fake.clientSecret) return send(res, 401, { error: "invalid_client" });
      const ok =
        asked.grant_type === "authorization_code"
          ? codes.get(String(asked.code)) === asked.redirect_uri && codes.delete(String(asked.code))
          : asked.grant_type === "refresh_token" && refresh.delete(String(asked.refresh_token));
      if (!ok) return send(res, 400, { error: "invalid_grant", message: "The authorization grant is invalid." });
      const [a, r] = [token(), token()];
      fake.secrets.push(a, r);
      if (fake.answersSignIn !== "not-let-in") access.add(a);
      refresh.add(r);
      return send(res, 200, { access_token: a, refresh_token: r, token_type: "Bearer", expires_in: 3600 });
    }
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if (req.method !== "GET" || !url.pathname.startsWith("/api/v2.0/")) return send(res, 404, { error: "Not found" });
    if (!access.has(given)) return send(res, 401, { error: "Unauthorized" });
    if (url.pathname === "/api/v2.0/socket/token") {
      const s = token();
      fake.secrets.push(s);
      socketTokens.add(s);
      return send(res, 200, { socket_token: s });
    }
    if (url.pathname === "/api/v2.0/user") {
      if (fake.userRefused) return send(res, 403, { error: "Forbidden" });
      return send(res, 200, { streamlabs: fake.user, twitch: { id: 12_345, display_name: "comedymonkey", name: "comedymonkey" } });
    }
    return send(res, 404, { error: "Not found" });
  }

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    fake.requests.push(`SOCKET ${url.pathname}`);
    const refuse = (status: number): void => {
      socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    if (fake.down) return refuse(503);
    if (url.pathname !== "/socket.io/" || url.searchParams.get("transport") !== "websocket") return refuse(404);
    // Socket.IO 2 speaks Engine.IO 3 only.
    if (url.searchParams.get("EIO") !== "3") return refuse(400);
    if (fake.refuseSockets || !socketTokens.has(url.searchParams.get("token") ?? "")) return refuse(401);
    sockets.handleUpgrade(req, socket, head, (ws) => welcome(ws));
  });

  function welcome(ws: WebSocket): void {
    open.add(ws);
    let stopWaiting = (): void => undefined;
    // A Socket.IO 2 server closes a client it has not heard a ping from in pingInterval + pingTimeout.
    const listen = (): void => {
      stopWaiting();
      stopWaiting = schedule(() => ws.terminate(), fake.pingInterval + fake.pingTimeout);
    };
    ws.on("message", (data, binary) => {
      if (binary) return;
      const text = (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");
      if (text.startsWith("2")) {
        listen();
        ws.send(`3${text.slice(1)}`);
      }
    });
    ws.on("close", () => {
      stopWaiting();
      open.delete(ws);
      joined.delete(ws);
    });
    ws.on("error", () => undefined);
    ws.send(`0${JSON.stringify({ sid: token(), upgrades: [], pingInterval: fake.pingInterval, pingTimeout: fake.pingTimeout })}`);
    // The default namespace is joined at once.
    ws.send("40");
    joined.add(ws);
    listen();
  }

  const broadcast = (packet: string): void => {
    for (const ws of joined) ws.send(packet);
  };

  const fake: FakeStreamlabs = {
    url: "",
    clientId: "streamlabs-client",
    clientSecret: "streamlabs-secret",
    user: { id: 3_929_217, display_name: "ComedyMonkey" },
    answersSignIn: "yes",
    userRefused: false,
    down: false,
    refuseSockets: false,
    pingInterval: 25_000,
    pingTimeout: 60_000,
    tip(from = {}) {
      const id = from.id ?? ++made;
      const amount = from.amount ?? "5.00";
      const currency = from.currency ?? "GBP";
      const name = from.name ?? "Mossy Owl";
      fake.send({
        type: "donation",
        message: [
          {
            id,
            name,
            amount,
            formatted_amount: `${currency} ${amount}`,
            formattedAmount: `${currency} ${amount}`,
            message: from.message ?? "",
            currency,
            emotes: null,
            iconClassName: "user",
            to: { name: fake.user.display_name },
            from: name,
            from_user_id: null,
            _id: randomBytes(16).toString("hex"),
          },
        ],
        event_id: `evt_${randomBytes(16).toString("hex")}`,
      });
      return id;
    },
    send(event) {
      broadcast(`42${JSON.stringify(["event", event])}`);
    },
    sendRaw(packet) {
      for (const ws of open) ws.send(packet);
    },
    dropSockets() {
      for (const ws of open) ws.terminate();
    },
    endSignIns() {
      access.clear();
      refresh.clear();
      socketTokens.clear();
    },
    endAccess() {
      access.clear();
      socketTokens.clear();
    },
    sockets: () => joined.size,
    requests: [],
    secrets: [],
    stop() {
      for (const ws of open) ws.terminate();
      sockets.close();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  (fake as { url: string }).url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}

async function bodyOf(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return Buffer.concat(parts).toString("utf8");
}
