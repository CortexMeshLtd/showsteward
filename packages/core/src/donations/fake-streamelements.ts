/**
 * A stand-in for StreamElements' websocket gateway, Astro (decision 65), on 127.0.0.1, for tests and the
 * plan suite. It behaves as the documents at docs.streamelements.com/websockets describe, by itself:
 *
 * - "welcome" on connecting, with a client id.
 * - A subscribe is answered with its nonce: "successfully subscribed to topic" and the channel's id as
 *   the room, or `err_unauthorized` for a JWT it doesn't know (or one revoked), `err_bad_request` for a
 *   topic it doesn't have or a token type other than "jwt", and `rate_limit_exceeded`, without a
 *   nonce, past one command every 100 ms when `strictCommands` is on.
 * - Only subscribed topics are sent, to each connection that subscribed for that channel; `forwardAll`
 *   also sends what nobody subscribed to, to show a client ignores it.
 * - "reconnect" with a token; a connection that brings the token back has its subscriptions put back,
 *   and one with a token it doesn't know is closed at once.
 * - 429 with Retry-After (`busySeconds`) while `busy` turns connections away, 502 while `draining`.
 * - A ping every `pingMs`; a connection that doesn't answer within 70 seconds is closed.
 * - A tip carries what the documents' example does, the donor's email and country included.
 */
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import { systemSchedule, type Schedule } from "../ports/index.js";

export interface FakeSeChannel {
  /** The channel's id: 24 hexadecimal characters, as StreamElements' are. */
  id: string;
  /** A JWT for it, the length of a real one. */
  jwt: string;
}

export interface FakeSeTip {
  name?: string;
  amount?: number;
  currency?: string;
  message?: string;
  email?: string;
  /** "allowed" unless said. */
  approved?: "allowed" | "pending" | "rejected";
  /** "success" unless said. */
  status?: string;
  id?: string;
}

export interface FakeSeSubscribe {
  topic: string;
  tokenType: unknown;
  /** Whether the JWT was a known one. */
  known: boolean;
  /** "ok", "silent", or the error it answered with. */
  answered: string;
}

export interface FakeStreamElements {
  /** http://127.0.0.1:<port>: what SHOWSTEWARD_STREAMELEMENTS is set to. */
  readonly url: string;
  /** `id`: what it is known by there; one of its own when left out. */
  addChannel(id?: string): FakeSeChannel;
  /** The JWT stops working: later subscribes with it are refused. */
  revoke(jwt: string): void;
  /** Sends a tip on channel.tips to whoever subscribed for the channel. Gives back its `_id`. */
  tip(channel: FakeSeChannel, tip?: FakeSeTip): string;
  /** A held tip approved or rejected on the dashboard: channel.tips.moderation. */
  moderate(channel: FakeSeChannel, id: string, approved: "allowed" | "rejected", tip?: FakeSeTip): void;
  /** A follow on channel.activities, sent to every connection for the channel whether it subscribed or not. */
  forwardFollow(channel: FakeSeChannel, name: string): void;
  /** The gateway is shutting down: "reconnect" with a token, then the line closes. */
  reconnectAll(): void;
  /** Reconnect tokens given out and not brought back yet are no longer known: they have run out. */
  forgetTokens(): void;
  /** Every line closes without a word. */
  dropAll(): void;
  /** Turns connections away with 429 and Retry-After. */
  busy: boolean;
  /** The Retry-After while `busy`, in seconds: 2 unless said. */
  busySeconds: number;
  /** Turns connections away with 502, as a gateway being drained does. */
  draining: boolean;
  /** Answers no subscribes at all. */
  silent: boolean;
  /** Sends no pings: a line that has died without closing. */
  quiet: boolean;
  /** The lines open now are cut on the way: nothing gets through on them, and neither end is told. */
  goDead(): void;
  /** Refuses the moderation topic, as for a token without tips:moderation. */
  refuseModeration: boolean;
  /** Connections opened so far, those turned away included. */
  readonly connections: number;
  /** Lines open now. */
  open(): number;
  /** Every subscribe, in order. */
  subscribes(): FakeSeSubscribe[];
  /** Every text sent by clients, as it came: to show where the JWT went. */
  received(): string[];
  /** Reconnect tokens that came back and were taken. */
  readonly resumed: number;
  stop(): Promise<void>;
}

const TOPICS = new Set(["channel.tips", "channel.tips.moderation", "channel.activities", "channel.session.update"]);
const SILENT_AFTER_MS = 70_000;

const hex = (n: number): string => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");

interface Line {
  ws: WebSocket;
  /** topic -> channel id */
  subs: Map<string, string>;
  alive: number;
  lastCommand: number;
  dead: boolean;
}

/** `now` and `schedule`: a test's own clock, in place of the computer's. */
export async function createFakeStreamElements(options: { pingMs?: number; now?: () => number; schedule?: Schedule } = {}): Promise<FakeStreamElements> {
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? systemSchedule;
  const channels = new Map<string, FakeSeChannel>();
  const revoked = new Set<string>();
  const lines = new Set<Line>();
  const tokens = new Map<string, Map<string, string>>();
  const subscribed: FakeSeSubscribe[] = [];
  const texts: string[] = [];
  let connections = 0;
  let resumed = 0;
  const server = http.createServer((_req, res) => res.writeHead(426).end());
  const wss = new WebSocketServer({ noServer: true });
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  const stamp = (): { id: string; ts: string } => ({ id: hex(26).toUpperCase(), ts: new Date(now()).toISOString().replace(/\.\d+Z$/, "Z") });
  const send = (line: Line, message: object): void => {
    if (!line.dead && line.ws.readyState === line.ws.OPEN) line.ws.send(JSON.stringify(message));
  };

  const fake: FakeStreamElements = {
    url: "",
    busy: false,
    busySeconds: 2,
    draining: false,
    silent: false,
    quiet: false,
    refuseModeration: false,
    get connections() {
      return connections;
    },
    get resumed() {
      return resumed;
    },
    open: () => lines.size,
    subscribes: () => [...subscribed],
    received: () => [...texts],
    addChannel(id = hex(24)) {
      const jwt = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
        citadel: hex(24),
        channel: id,
        role: "owner",
        authToken: randomUUID().replaceAll("-", "") + hex(14),
        user: hex(24),
        user_id: randomUUID(),
        provider: "twitch",
        provider_id: String(Math.floor(Math.random() * 1e9)),
        channel_id: randomUUID(),
        creator_id: randomUUID(),
      })}.${Buffer.from(hex(64), "hex").toString("base64url")}`;
      const channel = { id, jwt };
      channels.set(jwt, channel);
      return channel;
    },
    revoke(jwt) {
      revoked.add(jwt);
    },
    tip(channel, tip = {}) {
      const id = tip.id ?? hex(24);
      publish(channel, "channel.tips", tipData(channel, id, tip));
      return id;
    },
    moderate(channel, id, approved, tip = {}) {
      publish(channel, "channel.tips.moderation", { ...tipData(channel, id, { ...tip, approved }), approvedBy: "comedymonkey" });
    },
    forwardFollow(channel, name) {
      for (const line of lines)
        if ([...line.subs.values()].includes(channel.id))
          send(line, {
            ...stamp(),
            type: "message",
            topic: "channel.activities",
            room: channel.id,
            data: { type: "follow", provider: "twitch", channel: channel.id, data: { username: name, displayName: name } },
          });
    },
    reconnectAll() {
      for (const line of [...lines]) {
        const token = hex(40);
        tokens.set(token, new Map(line.subs));
        send(line, { ...stamp(), type: "reconnect", data: { message: "server shutting down, please reconnect", reconnect_token: token } });
        schedule(() => line.ws.close(1001, "going away"), 300);
      }
    },
    forgetTokens() {
      tokens.clear();
    },
    goDead() {
      for (const line of lines) line.dead = true;
    },
    dropAll() {
      for (const line of [...lines]) line.ws.terminate();
    },
    async stop() {
      stopPinging();
      for (const line of [...lines]) line.ws.terminate();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };

  function tipData(channel: FakeSeChannel, id: string, tip: FakeSeTip): Record<string, unknown> {
    const at = new Date(now()).toISOString();
    return {
      donation: {
        user: { username: tip.name ?? "Styler", geo: "GB", email: tip.email ?? "styler@example.com", channel: hex(24) },
        message: tip.message ?? "",
        amount: tip.amount ?? 4.2,
        currency: tip.currency ?? "GBP",
        paymentMethod: "scheme",
      },
      _id: id,
      channel: channel.id,
      provider: "paypal",
      approved: tip.approved ?? "allowed",
      status: tip.status ?? "success",
      createdAt: at,
      updatedAt: at,
      transactionId: hex(17).toUpperCase(),
    };
  }

  function publish(channel: FakeSeChannel, topic: string, data: object): void {
    for (const line of lines) if (line.subs.get(topic) === channel.id) send(line, { ...stamp(), type: "message", topic, room: channel.id, data });
  }

  function onCommand(line: Line, text: string): void {
    texts.push(text);
    let body: { type?: unknown; nonce?: unknown; data?: { topic?: unknown; token?: unknown; token_type?: unknown } };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      return send(line, { ...stamp(), type: "response", error: "err_bad_request", data: { message: "invalid message" } });
    }
    const nonce = typeof body.nonce === "string" ? body.nonce : "";
    const reply = (error: string | null, data: object): void =>
      send(line, { ...stamp(), type: "response", ...(nonce ? { nonce } : {}), ...(error ? { error } : {}), data });
    const at = now();
    // "1 command per 100 ms" (with a burst of 100 per 10 seconds, which this does not count).
    const tooSoon = at - line.lastCommand < 100;
    line.lastCommand = at;
    if (tooSoon) return send(line, { ...stamp(), type: "response", error: "rate_limit_exceeded", data: { message: "rate limit exceeded" } });
    if (body.type !== "subscribe" && body.type !== "unsubscribe") return reply("invalid_message_type", { message: "invalid message type" });
    const topic = typeof body.data?.topic === "string" ? body.data.topic : "";
    const jwt = typeof body.data?.token === "string" ? body.data.token : "";
    const channel = channels.get(jwt);
    const known = !!channel && !revoked.has(jwt);
    const note = (answered: string): void => void subscribed.push({ topic, tokenType: body.data?.token_type, known, answered });
    if (fake.silent) return note("silent");
    if (!TOPICS.has(topic) || body.data?.token_type !== "jwt") {
      note("err_bad_request");
      return reply("err_bad_request", { message: "bad request" });
    }
    if (!known || (topic === "channel.tips.moderation" && fake.refuseModeration)) {
      note("err_unauthorized");
      return reply("err_unauthorized", { message: "unauthorized" });
    }
    if (body.type === "unsubscribe") {
      line.subs.delete(topic);
      return reply(null, { message: "successfully unsubscribed from topic", topic });
    }
    line.subs.set(topic, channel.id);
    note("ok");
    reply(null, { message: "successfully subscribed to topic", topic, room: channel.id });
  }

  server.on("upgrade", (request, socket, head) => {
    connections++;
    const refuse = (status: number, words: string, extra = ""): void => {
      socket.end(`HTTP/1.1 ${status} ${words}\r\n${extra}Content-Length: 0\r\nConnection: close\r\n\r\n`);
    };
    if (fake.busy) return refuse(429, "Too Many Requests", `Retry-After: ${fake.busySeconds}\r\n`);
    if (fake.draining) return refuse(502, "Bad Gateway");
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const token = url.searchParams.get("reconnect_token");
    wss.handleUpgrade(request, socket, head, (ws) => {
      const line: Line = { ws, subs: new Map(), alive: now(), lastCommand: 0, dead: false };
      if (token !== null) {
        const subs = tokens.get(token);
        tokens.delete(token);
        // "Invalid, expired, or tampered tokens cause the new connection to close immediately."
        if (!subs) return ws.close(4001, "invalid reconnect token");
        line.subs = subs;
        resumed++;
      }
      lines.add(line);
      ws.on("pong", () => (line.alive = now()));
      ws.on("message", (data, binary) => {
        line.alive = now();
        if (!binary && !line.dead)
          onCommand(line, (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8"));
      });
      ws.on("close", () => lines.delete(line));
      send(line, { ...stamp(), type: "welcome", data: { message: "welcome", client_id: hex(26).toUpperCase() } });
    });
  });

  let stopPinging = (): void => undefined;
  const pingLater = (): void => {
    stopPinging = schedule(() => {
      for (const line of [...lines]) {
        if (line.dead) continue;
        if (now() - line.alive > SILENT_AFTER_MS) line.ws.terminate();
        else if (!fake.quiet) line.ws.ping();
      }
      pingLater();
    }, options.pingMs ?? 30_000);
  };
  pingLater();

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return Object.assign(fake, { url: `http://127.0.0.1:${port}` });
}
