/**
 * A fake of ShowSteward's relay (apps/relay) for tests, on a free port of 127.0.0.1: it follows the
 * shared contract in protocol relay.ts and uses none of this module's own code, so a wrong idea there
 * is not repeated here (lesson 40). Ko-fi's side is `fromKofi`, which posts what Ko-fi posts.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { KOFI_KEPT, RELAY_CLOSE, RELAY_LIMITS, RELAY_PROTOCOL } from "@showsteward/protocol";
import { WebSocketServer, type WebSocket } from "ws";

interface FakeInstall {
  readKey: string;
  writeKey: string;
  publicKey: string;
  seq: number;
  held: { seq: number; receivedAt: number; sealed: string; sender: string; id: unknown }[];
  missed: number;
  /** The one sender the app trusts, once it has said so. */
  sender: string | null;
  turnedAway: { count: number; at: number } | null;
  socket: WebSocket | null;
  /** The connection under `socket`. */
  line: Duplex | null;
}

export interface FakeRelayOptions {
  /** The relay's clock. */
  now?: () => number;
}

export interface FakeRelay {
  /** For SHOWSTEWARD_RELAY, or `relay: { fake: url }`. */
  readonly url: string;
  /** Ids of the installs it knows. */
  installs(): string[];
  /** How many are waiting to be collected and acknowledged, over all installs. */
  held(): number;
  /** Whether an app is connected. */
  connected(): boolean;
  /** Every ack it was sent, in order. */
  readonly acks: number[];
  /** Feeds opened so far. */
  readonly connections: number;
  /** Posts a message to a link as Ko-fi does. Resolves with the status. */
  fromKofi(link: string, message: Record<string, unknown>): Promise<number>;
  /** Everything kept for all installs, as text, to check that none of it can be read. */
  stored(): string;
  /** It keeps no sender, whatever the app says: messages from anybody get through, as before the app has said. */
  trusting: boolean;
  /** Says no "pong" and reads no acks: an app that stops before its ack arrives. */
  deaf: boolean;
  /** Apps can't connect, while Ko-fi's messages still get through and are held. */
  feedDown: boolean;
  /** Feeds turned away by `feedDown` so far. */
  turnedAway: number;
  /** Says why it closes a connection, then leaves the line open, as Cloudflare's runtime was seen to. */
  leavesLineOpen: boolean;
  /** Leaves its clock out of the hello. */
  quietClock: boolean;
  /** 429 to new installs: for a minute, or for the rest of the day. */
  busy: boolean | "today";
  /** Twitch's answer about the sign-in a new install comes with: 403 when it is refused, 502 when Twitch is away. */
  twitch: "fine" | "refused" | "away";
  /** Added to the next hello's "missed". */
  loseSome(count: number): void;
  /** Every connection drops; new ones are answered. */
  drop(): void;
  /** It can't be reached at all, until `comeBack`. */
  goAway(): Promise<void>;
  comeBack(): Promise<void>;
  /** As when the streamer's link was removed for being unused, or from another PC. */
  removeInstall(id: string): void;
  /** It no longer knows the read key: the next connection is refused. */
  forgetReadKey(id: string): void;
  close(): Promise<void>;
}

/** A message as Ko-fi's "Send test" sends it (docs/v2/archive/research/15-spike-kofi.md), with made-up people. Each has an id of its own. */
export function kofiSample(change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    verification_token: "11111111-2222-3333-4444-555555555555",
    message_id: randomBytes(16).toString("hex"),
    timestamp: new Date().toISOString(),
    type: "Donation",
    is_public: true,
    from_name: "Jo Example",
    message: "Good luck with the stream!",
    amount: "3.00",
    url: "https://ko-fi.com/Home/CoffeeShop?txid=00000000",
    email: "jo.example@example.com",
    currency: "GBP",
    is_subscription_payment: false,
    is_first_subscription_payment: false,
    kofi_transaction_id: randomBytes(16).toString("hex"),
    shop_items: null,
    tier_name: null,
    shipping: null,
    discord_username: "jo_example",
    discord_userid: "012345678901234567",
    ...change,
  };
}

const CURVE = { name: "ECDH", namedCurve: "P-256" };
/** As protocol relay.ts describes it ("Sealed messages"), by another road than the module's: WebCrypto. */
async function seal(install: string, publicKey: string, message: unknown): Promise<string> {
  const { subtle } = globalThis.crypto;
  const theirs = Buffer.from(publicKey, "base64url");
  const own = await subtle.generateKey(CURVE, true, ["deriveBits"]);
  const point = Buffer.from(await subtle.exportKey("raw", own.publicKey));
  const shared = await subtle.deriveBits({ name: "ECDH", public: await subtle.importKey("raw", theirs, CURVE, false, []) }, own.privateKey, 256);
  const hkdf = { name: "HKDF", hash: "SHA-256", salt: Buffer.concat([point, theirs]), info: Buffer.from(`showsteward-relay 1 ${install}`) };
  const bits = await subtle.deriveBits(hkdf, await subtle.importKey("raw", shared, "HKDF", false, ["deriveBits"]), 256);
  const iv = randomBytes(12);
  const key = await subtle.importKey("raw", bits, "AES-GCM", false, ["encrypt"]);
  const closed = Buffer.from(await subtle.encrypt({ name: "AES-GCM", iv }, key, Buffer.from(JSON.stringify(message))));
  return Buffer.concat([point, iv, closed]).toString("base64url");
}

const newKey = (): string => randomBytes(32).toString("base64url");
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function createFakeRelay(options: FakeRelayOptions = {}): Promise<FakeRelay> {
  const now = options.now ?? Date.now;
  const installs = new Map<string, FakeInstall>();
  const acks: number[] = [];
  let connections = 0;
  let port = 0;
  let server: Server | null = null;
  const sockets = new WebSocketServer({ noServer: true });

  const origin = (): string => `http://127.0.0.1:${port}`;
  const linkOf = (id: string, install: FakeInstall): string => `${origin()}/k/${id}.${install.writeKey}`;

  /** The install a request's read key opens. */
  function owner(req: IncomingMessage): [string, FakeInstall] | null {
    const match = /^Bearer ([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? "");
    const install = match && installs.get(match[1] as string);
    return match && install && same(install.readKey, match[2] as string) ? [match[1] as string, install] : null;
  }

  async function bodyOf(req: IncomingMessage): Promise<string | null> {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req as AsyncIterable<Buffer>) {
      size += part.length;
      if (size > RELAY_LIMITS.maxBodyBytes) return null;
      parts.push(part);
    }
    return Buffer.concat(parts).toString("utf8");
  }

  const eventText = ({ seq, receivedAt, sealed }: FakeInstall["held"][number]): string =>
    JSON.stringify({ type: "event", provider: "kofi", seq, receivedAt, sealed });

  async function webhook(req: IncomingMessage, id: string, writeKey: string): Promise<number> {
    const install = installs.get(id);
    if (!install || !same(install.writeKey, writeKey)) return 404;
    const body = await bodyOf(req);
    if (body === null) return 413;
    let message: unknown;
    try {
      message = JSON.parse(new URLSearchParams(body).get("data") ?? "");
    } catch {
      return 400;
    }
    if (typeof message !== "object" || message === null) return 400;
    const all = message as Record<string, unknown>;
    const kept = Object.fromEntries(KOFI_KEPT.filter((k) => k in all).map((k) => [k, all[k]]));
    if (Array.isArray(kept.shop_items)) kept.shop_items = kept.shop_items.map((item: { quantity?: unknown }) => ({ quantity: item.quantity }));
    const sender = createHash("sha256")
      .update(`${id}.${String(kept.verification_token)}`)
      .digest("base64url");
    if (install.sender !== null && install.sender !== sender) {
      const at = now();
      if (install.socket) install.socket.send(JSON.stringify({ type: "turned-away", count: 1, at }));
      else install.turnedAway = { count: (install.turnedAway?.count ?? 0) + 1, at };
      return 200;
    }
    if (kept.message_id && install.held.some((e) => e.sender === sender && e.id === kept.message_id)) return 200;
    const event = { seq: ++install.seq, receivedAt: now(), sealed: await seal(id, install.publicKey, kept), sender, id: kept.message_id };
    install.held.push(event);
    install.held.sort((a, b) => a.seq - b.seq);
    if (install.held.length > RELAY_LIMITS.heldEvents) {
      install.held.shift();
      install.missed++;
    }
    install.socket?.send(eventText(event));
    return 200;
  }

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", origin());
    const send = (status: number, body?: unknown): void =>
      void res.writeHead(status, { "content-type": "application/json" }).end(body === undefined ? "" : JSON.stringify(body));
    const at = `${req.method} ${url.pathname}`;
    const hook = /^POST \/k\/([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(at);
    if (hook) return send(await webhook(req, hook[1] as string, hook[2] as string));
    if (at === "POST /v1/installs") {
      const asked = await bodyOf(req);
      if (relay.busy) return void res.writeHead(429, { "retry-after": relay.busy === "today" ? "3600" : "60" }).end();
      const { publicKey } = JSON.parse(asked || "{}") as { publicKey?: unknown };
      if (typeof publicKey !== "string" || Buffer.from(publicKey, "base64url").length !== 65) return send(400);
      if (!/^Twitch [A-Za-z0-9_.-]+$/.test(req.headers.authorization ?? "")) return send(401);
      if (relay.twitch !== "fine") return send(relay.twitch === "away" ? 502 : 403);
      const id = randomBytes(16).toString("hex");
      const install: FakeInstall = {
        readKey: newKey(),
        writeKey: newKey(),
        publicKey,
        seq: 0,
        held: [],
        missed: 0,
        sender: null,
        turnedAway: null,
        socket: null,
        line: null,
      };
      installs.set(id, install);
      return send(201, { install: id, readKey: install.readKey, link: linkOf(id, install) });
    }
    req.resume();
    if (at !== "POST /v1/links" && at !== "DELETE /v1/installs") return send(404);
    const found = owner(req);
    if (!found) return send(401);
    const [id, install] = found;
    if (at === "POST /v1/links") {
      install.writeKey = newKey();
      install.sender = install.turnedAway = null;
      return send(200, { link: linkOf(id, install), lastSeq: install.seq });
    }
    relay.removeInstall(id);
    res.writeHead(204).end();
  }

  function end({ socket, line }: FakeInstall, code: number): void {
    if (!relay.leavesLineOpen || !line) return socket?.close(code);
    // A close frame, and then nothing: the answer is never read.
    line.pause();
    line.write(Buffer.from([0x88, 2, code >> 8, code & 0xff]));
  }

  function collect(socket: WebSocket, line: Duplex, install: FakeInstall): void {
    connections++;
    end(install, RELAY_CLOSE.replaced);
    install.socket = socket;
    install.line = line;
    const tooOld = install.held.filter((e) => e.receivedAt < now() - RELAY_LIMITS.heldMs).length;
    install.held.splice(0, tooOld);
    socket.send(
      JSON.stringify({
        type: "hello",
        protocol: RELAY_PROTOCOL,
        held: install.held.length,
        missed: install.missed + tooOld,
        ...(install.turnedAway ? { turnedAway: install.turnedAway } : {}),
        ...(relay.quietClock ? {} : { at: now() }),
      }),
    );
    install.missed = 0;
    install.turnedAway = null;
    for (const event of install.held) socket.send(eventText(event));
    socket.on("message", (data) => {
      const text = (data as Buffer).toString("utf8");
      if (relay.deaf) return;
      if (text === "ping") return socket.send("pong");
      const message = JSON.parse(text) as { type: string; seq: number; sender: string };
      if (message.type === "sender" && !relay.trusting) install.sender = message.sender;
      if (message.type !== "ack") return;
      acks.push(message.seq);
      install.held = install.held.filter((e) => e.seq > message.seq);
    });
    socket.on("close", () => {
      if (install.socket === socket) install.socket = install.line = null;
    });
    socket.on("error", () => undefined);
  }

  async function listen(): Promise<void> {
    const next = createServer((req, res) => {
      answer(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
    next.on("upgrade", (req, socket, head) => {
      if (relay.feedDown) relay.turnedAway++;
      if (relay.feedDown || new URL(req.url ?? "/", origin()).pathname !== "/v1/events") return void socket.destroy();
      const install = owner(req)?.[1];
      if (!install) return void socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      sockets.handleUpgrade(req, socket, head, (ws) => collect(ws, socket, install));
    });
    // The same port again after `goAway`.
    await new Promise<void>((resolve, reject) => next.once("error", reject).listen(port, "127.0.0.1", resolve));
    port = (next.address() as AddressInfo).port;
    server = next;
  }

  const relay: FakeRelay = {
    get url() {
      return origin();
    },
    installs: () => [...installs.keys()],
    held: () => [...installs.values()].reduce((sum, i) => sum + i.held.length, 0),
    stored: () => JSON.stringify([...installs.values()].map(({ held, publicKey, sender }) => ({ held, publicKey, sender }))),
    trusting: false,
    connected: () => [...installs.values()].some((i) => i.socket !== null),
    acks,
    get connections() {
      return connections;
    },
    async fromKofi(link, message) {
      const response = await fetch(link, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: JSON.stringify(message) }).toString(),
      });
      await response.arrayBuffer();
      return response.status;
    },
    deaf: false,
    feedDown: false,
    turnedAway: 0,
    leavesLineOpen: false,
    quietClock: false,
    busy: false,
    twitch: "fine",
    loseSome(count) {
      for (const install of installs.values()) install.missed += count;
    },
    drop() {
      for (const socket of sockets.clients) socket.terminate();
    },
    async goAway() {
      const old = server;
      server = null;
      relay.drop();
      if (!old) return;
      old.closeAllConnections();
      await new Promise<void>((resolve) => old.close(() => resolve()));
    },
    comeBack: async () => {
      if (!server) await listen();
    },
    removeInstall(id) {
      const install = installs.get(id);
      if (install) end(install, RELAY_CLOSE.removed);
      installs.delete(id);
    },
    forgetReadKey(id) {
      const install = installs.get(id);
      if (install) install.readKey = newKey();
    },
    close: () => relay.goAway(),
  };
  await listen();
  return relay;
}
