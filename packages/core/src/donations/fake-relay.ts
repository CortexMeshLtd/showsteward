/**
 * A fake of ShowSteward's relay (apps/relay) for tests, on a free port of 127.0.0.1: it follows the
 * shared contract in protocol relay.ts and uses none of this module's own code, so a wrong idea there
 * is not repeated here (lesson 40). Ko-fi's side is `fromKofi`, which posts what Ko-fi posts.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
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
  /** The Twitch account it was made for (FakeRelayOptions.account). */
  owner: string | null;
  /** When an app was last connected. */
  collectedAt: number;
  /** What it is for, and the key that service signs with. Absent: Ko-fi. */
  service?: OtherService;
  webhookKey?: string;
}

/** Patreon and Fourthwall (decision record 65), and Throne (decision 110), which sign what they send; and Buy Me a Coffee (decision 111), which the link alone lets in. */
export type OtherService = "patreon" | "fourthwall" | "throne" | "bmac";
export interface OtherMessage {
  service: OtherService;
  body: Buffer;
  headers: IncomingHttpHeaders;
  key: string | undefined;
}

export interface FakeRelayOptions {
  /** The relay's clock. */
  now?: () => number;
  /** Asked first, for what the relay does besides Ko-fi. True: it has answered. */
  also?: (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;
  /** The same for a connection that isn't about donations. True: it takes it with `accept`, or closes the socket. */
  alsoConnects?: (req: IncomingMessage, socket: Duplex, accept: (taken: (ws: WebSocket) => void) => void) => boolean;
  /** The Twitch account a sign-in belongs to: each has three installs for a service, and a new one more takes the oldest's place. Left out: nobody is counted. */
  account?: (twitchToken: string) => string;
  /** What the relay keeps of another service's message, and which one it is (null: one that is never a repeat). "unsigned": its signature isn't right, or is too old. null: not one it keeps. `account`: whose it is there, where a link belongs to the account of its first message (Throne). */
  signed?: (message: OtherMessage) => Promise<{ kept: object; id: string | null; account?: string } | "unsigned" | null>;
  /** The same of what Ko-fi posts, and how all of it is sealed. Left out: as this one does both by itself. */
  kofi?: (body: string) => object | null;
  seal?: (install: string, publicKey: string, message: object) => Promise<string>;
  /** Which of an account's installs, the oldest first, a new one for this service leaves no room for. Left out: all but the newest three. */
  over?: (made: readonly { id: string; service: "kofi" | OtherService }[], service: "kofi" | OtherService) => string[];
}

export interface FakeRelay {
  /** For SHOWSTEWARD_RELAY, or `relay: { fake: url }`. */
  readonly url: string;
  /** Ids of the installs it knows, for one service or for all. */
  installs(service?: "kofi" | OtherService): string[];
  /** How many are waiting to be collected and acknowledged, over all installs. */
  held(): number;
  /** Whether an app is connected, for this service or for any. */
  connected(service?: "kofi" | OtherService): boolean;
  /** Every ack it was sent, in order. */
  readonly acks: number[];
  /** Feeds opened so far. */
  readonly connections: number;
  /** Posts a message to a link as Ko-fi does. Resolves with the status. */
  fromKofi(link: string, message: Record<string, unknown>): Promise<number>;
  /** Posts a body to a link as Throne and Buy Me a Coffee do, with what the first puts beside it. Resolves with the status. */
  fromService(link: string, body: string, signed?: Record<string, string>): Promise<number>;
  /** This link has had its first message, from this account of the service. */
  belongsTo(id: string, account: string): void;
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
  /** What it says it speaks: a later one needs a newer ShowSteward. */
  protocol: number;
  /** Leaves its clock out of the hello. */
  quietClock: boolean;
  /** 429 to new installs: for a minute, or for the rest of the day. */
  busy: boolean | "today";
  /** Twitch's answer about the sign-in a new install comes with: 403 when it is refused, 502 when Twitch is away. */
  twitch: "fine" | "refused" | "away";
  /** Added to the next hello's "missed". */
  loseSome(count: number): void;
  /** What it holds for this service is gone, as if it had never been sent. */
  loses(service: OtherService): void;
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
async function sealed(install: string, publicKey: string, message: unknown): Promise<string> {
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
/** Ko-fi's message with only what ShowSteward uses, or null when it is not one. */
function keptOf(body: string): object | null {
  let message: unknown;
  try {
    message = JSON.parse(new URLSearchParams(body).get("data") ?? "");
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null) return null;
  const all = message as Record<string, unknown>;
  const kept = Object.fromEntries(KOFI_KEPT.filter((k) => k in all).map((k) => [k, all[k]]));
  if (Array.isArray(kept.shop_items)) kept.shop_items = kept.shop_items.map((item: { quantity?: unknown }) => ({ quantity: item.quantity }));
  return kept;
}
const newest = (made: readonly { id: string; service: "kofi" | OtherService }[], service: "kofi" | OtherService): string[] =>
  made
    .filter((one) => one.service === service)
    .slice(0, -RELAY_LIMITS.installsOfAKind)
    .map(({ id }) => id);
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function createFakeRelay(options: FakeRelayOptions = {}): Promise<FakeRelay> {
  const now = options.now ?? Date.now;
  const { kofi = keptOf, seal = sealed, over = newest } = options;
  const installs = new Map<string, FakeInstall>();
  const acks: number[] = [];
  let connections = 0;
  let port = 0;
  let server: Server | null = null;
  const sockets = new WebSocketServer({ noServer: true });

  const origin = (): string => `http://127.0.0.1:${port}`;
  const linkOf = (id: string, { writeKey, service }: FakeInstall): string => `${origin()}/k/${id}.${writeKey}${service ? `/${service}` : ""}`;

  /** An install nobody has collected from for 90 days is gone. */
  function removeUnused(): void {
    for (const [id, install] of installs) if (!install.socket && now() - install.collectedAt >= RELAY_LIMITS.unusedMs) relay.removeInstall(id);
  }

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

  const eventText = ({ service }: FakeInstall, { seq, receivedAt, sealed }: FakeInstall["held"][number]): string =>
    JSON.stringify({ type: "event", provider: service ?? "kofi", seq, receivedAt, sealed });

  function turnAway(install: FakeInstall): void {
    const at = now();
    if (install.socket) install.socket.send(JSON.stringify({ type: "turned-away", count: 1, at }));
    else install.turnedAway = { count: (install.turnedAway?.count ?? 0) + 1, at };
  }
  async function hold(id: string, install: FakeInstall, kept: object, sender: string, message: unknown): Promise<void> {
    if (message && install.held.some((e) => e.sender === sender && e.id === message)) return;
    const event = { seq: ++install.seq, receivedAt: now(), sealed: await seal(id, install.publicKey, kept), sender, id: message };
    install.held.push(event);
    install.held.sort((a, b) => a.seq - b.seq);
    if (install.held.length > RELAY_LIMITS.heldEvents) {
      install.held.shift();
      install.missed++;
    }
    install.socket?.send(eventText(install, event));
  }

  const accountOf = (id: string, account: string): string => createHash("sha256").update(`${id}.${account}`).digest("base64url");
  async function signedWebhook(req: IncomingMessage, id: string, writeKey: string, service: OtherService): Promise<number> {
    const install = installs.get(id);
    if (!install || !same(install.writeKey, writeKey) || install.service !== service) return 404;
    const body = await bodyOf(req);
    if (body === null) return 413;
    const read = await options.signed!({ service, body: Buffer.from(body), headers: req.headers, key: install.webhookKey });
    if (read === "unsigned") {
      // Throne signs with a key that everybody can check, so what isn't signed is nobody's: refused, and not told of.
      if (service === "throne") return 401;
      turnAway(install);
    } else if (read) {
      if (read.account !== undefined) {
        const account = accountOf(id, read.account);
        install.sender ??= account;
        if (install.sender !== account) {
          turnAway(install);
          return 200;
        }
      }
      await hold(id, install, read.kept, service, read.id);
    }
    return 200;
  }

  async function webhook(req: IncomingMessage, id: string, writeKey: string): Promise<number> {
    const install = installs.get(id);
    if (!install || !same(install.writeKey, writeKey) || install.service) return 404;
    const body = await bodyOf(req);
    if (body === null) return 413;
    const kept = kofi(body) as { verification_token?: unknown; message_id?: unknown } | null;
    if (!kept) return 400;
    const sender = createHash("sha256")
      .update(`${id}.${String(kept.verification_token)}`)
      .digest("base64url");
    if (install.sender !== null && install.sender !== sender) {
      turnAway(install);
      return 200;
    }
    await hold(id, install, kept, sender, kept.message_id);
    return 200;
  }

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (await options.also?.(req, res)) return;
    removeUnused();
    const url = new URL(req.url ?? "/", origin());
    const send = (status: number, body?: unknown): void =>
      void res.writeHead(status, { "content-type": "application/json" }).end(body === undefined ? "" : JSON.stringify(body));
    const at = `${req.method} ${url.pathname}`;
    const hook = /^POST \/k\/([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(at);
    if (hook) return send(await webhook(req, hook[1] as string, hook[2] as string));
    const signed = options.signed && /^POST \/k\/([a-f0-9]{32})\.([A-Za-z0-9_-]{43})\/(patreon|fourthwall|throne|bmac)$/.exec(at);
    if (signed) return send(await signedWebhook(req, signed[1]!, signed[2]!, signed[3] as OtherService));
    if (at === "POST /v1/installs") {
      const asked = await bodyOf(req);
      if (relay.busy) return void res.writeHead(429, { "retry-after": relay.busy === "today" ? "3600" : "60" }).end();
      const { publicKey, service } = JSON.parse(asked || "{}") as { publicKey?: unknown; service?: OtherService };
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
        owner: options.account?.(req.headers.authorization!.slice("Twitch ".length)) ?? null,
        collectedAt: now(),
        ...(service ? { service } : {}),
      };
      installs.set(id, install);
      const mine = [...installs].filter(([, one]) => one.owner !== null && one.owner === install.owner);
      const made = mine.map(([made, one]) => ({ id: made, service: one.service ?? ("kofi" as const) }));
      for (const old of over(made, service ?? "kofi")) relay.removeInstall(old);
      return send(201, { install: id, readKey: install.readKey, link: linkOf(id, install) });
    }
    if (at === "PUT /v1/webhook-key") {
      const { secret } = JSON.parse((await bodyOf(req)) || "{}") as { secret?: string };
      const install = owner(req)?.[1];
      if (install) install.webhookKey = secret;
      return void res.writeHead(install ? 204 : 401).end();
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
    install.collectedAt = now();
    const tooOld = install.held.filter((e) => e.receivedAt < now() - RELAY_LIMITS.heldMs).length;
    install.held.splice(0, tooOld);
    socket.send(
      JSON.stringify({
        type: "hello",
        protocol: relay.protocol,
        held: install.held.length,
        missed: install.missed + tooOld,
        ...(install.turnedAway ? { turnedAway: install.turnedAway } : {}),
        ...(relay.quietClock ? {} : { at: now() }),
      }),
    );
    install.missed = 0;
    install.turnedAway = null;
    for (const event of install.held) socket.send(eventText(install, event));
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
      if (install.socket !== socket) return;
      install.socket = install.line = null;
      install.collectedAt = now();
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
      if (!relay.feedDown && options.alsoConnects?.(req, socket, (taken) => sockets.handleUpgrade(req, socket, head, taken))) return;
      if (relay.feedDown || new URL(req.url ?? "/", origin()).pathname !== "/v1/events") return void socket.destroy();
      removeUnused();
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
    installs: (service) => [...installs].filter(([, i]) => service === undefined || service === (i.service ?? "kofi")).map(([id]) => id),
    held: () => [...installs.values()].reduce((sum, i) => sum + i.held.length, 0),
    stored: () => JSON.stringify([...installs.values()].map(({ held, publicKey, sender }) => ({ held, publicKey, sender }))),
    trusting: false,
    connected: (service) => [...installs.values()].some((i) => i.socket !== null && (service === undefined || service === (i.service ?? "kofi"))),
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
    async fromService(link, body, signed = {}) {
      const response = await fetch(link, { method: "POST", headers: { "content-type": "application/json", ...signed }, body });
      await response.arrayBuffer();
      return response.status;
    },
    belongsTo(id, account) {
      installs.get(id)!.sender = accountOf(id, account);
    },
    deaf: false,
    feedDown: false,
    turnedAway: 0,
    leavesLineOpen: false,
    protocol: RELAY_PROTOCOL,
    quietClock: false,
    busy: false,
    twitch: "fine",
    loseSome(count) {
      for (const install of installs.values()) install.missed += count;
    },
    loses(service) {
      for (const install of installs.values()) if (install.service === service) install.held = [];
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
