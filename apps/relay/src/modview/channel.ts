/**
 * One channel's mod view (decision record 64), named after the channel's login: a hash of the key the relay gave the
 * streamer's ShowSteward when it claimed the channel, the channel's public key, the list of mods it chose last, the
 * connection of the streamer's ShowSteward and the pages of mods, held changes (MV-09), the copies sealed for each
 * mod's devices, and for a while a note of whose access was taken away and when (MV-02).
 *
 * It reads none of what it carries: frames, held changes and copies are sealed between the mod's device and the
 * streamer's ShowSteward (modview-crypto.ts). It does decide who gets in: a page is let in only when its session,
 * which the Worker checked before asking here (routes.ts, `live`), belongs to a mod on the list. A mod's device is
 * remembered, and the streamer's ShowSteward told of it, only once that mod opens this channel with it.
 *
 * A channel nobody has claimed stores nothing, whatever is asked of it. What one that is claimed stores in a day is
 * counted (budget.ts), and the counts outlive switching the mod view off, or off and on would start them again.
 */
import { DurableObject } from "cloudflare:workers";
import {
  MODVIEW_CLOSE,
  MODVIEW_LIMITS,
  MODVIEW_SOCKET,
  mvAppToRelaySchema,
  mvPageToRelaySchema,
  type ModLevel,
  type ModWho,
  type MvAppToRelay,
  type MvChannel,
  type MvHeldList,
  type MvHeldPut,
  type MvLinkPut,
  type MvRelayToApp,
  type MvRelayToPage,
} from "@showsteward/protocol/modview";
import { RELAY_LIMITS } from "@showsteward/protocol/relay";
import { APP_BUCKET, counted, countOf, dayOf, endOfDay, PAGE_BUCKET, spend, type Bucket, type Today } from "../budget.js";
import type { Env } from "../env.js";
import { text, tooManyToday, wrongReadKey } from "../http.js";
import { hashOf, sameHash } from "../keys.js";
import { addJob, jobsWaiting, OUTBOX_TABLE, runJobs } from "./outbox.js";
import type { DeviceKind, SessionFound } from "./person.js";

/** Letters of base64url for so many bytes. */
export const lettersFor = (bytes: number): number => Math.ceil((bytes * 4) / 3);
/** A sealed live frame or held change, as letters. */
export const FRAME_LETTERS = lettersFor(MODVIEW_LIMITS.frameBytes);
export const COPY_LETTERS = lettersFor(MODVIEW_LIMITS.copyBytes);
/** How long "taken away at 20:51" is remembered for a mod who tries again (MV-02), and for how many at most. */
export const DROPPED_MS = 30 * 24 * 60 * 60 * 1000;
const MOST_DROPPED = 500;
/** "Last here" is written again only when it is this far behind: it is for deleting after 90 days. */
const SEEN_EVERY_MS = 60 * 60 * 1000;
/** The session the Worker checked, on its way here with the connection (`openingRequest`). */
const SESSION_HEADER = "x-showsteward-session";

/** What one channel may store in one day (UTC); chosen mods are MODVIEW_LIMITS.chosenEachDay. README.md, "Limits". */
const EACH_DAY = {
  claims: 50,
  /** Names and levels changed, the channel's own name or key, and going live or not. */
  changes: 2000,
  copies: 1500,
  /** For each mod: 50 waiting at once, and as many again withdrawn and put back twice. */
  holds: 150,
  /** Messages from the streamer's ShowSteward: 50,000 requests' worth. Twenty mods all evening come to about 700,000. */
  messages: 1_000_000,
} as const;
/** Messages are added to the day's count this many at a time: a row for each would be the cost it is there to stop. */
const MESSAGES_AT_ONCE = 1000;

const LONGEST_FROM_PAGE = FRAME_LETTERS + 100;
const LONGEST_FROM_APP = COPY_LETTERS + 400;
/** Held changes sent to the app in one message, by size (Cloudflare's messages are at most 1 MiB). */
const HELD_PER_MESSAGE_LETTERS = 512 * 1024;

interface Link {
  keyHash: ArrayBuffer;
  channel: string;
  /** The channel's Twitch user id, from the claim. A login Twitch gives to someone else starts again. */
  channelId: string;
  /** When Twitch last said whose channel it is: the key works MODVIEW_LIMITS.keyMs from then. */
  provenAt: number;
  name: string;
  publicKey: string;
  live: boolean;
  /** When the streamer's ShowSteward was last here. */
  seenAt: number;
}

type In = {
  kind: "page";
  session: string;
  userId: string;
  publicKey: string;
  device: DeviceKind;
  /** The page's own nonce, from its last "join"; null until ShowSteward and the page have started with each other. */
  nonce: string | null;
  expiresAt: number;
  bucket: Bucket;
};
/** `unsaved`: messages not in the day's count yet. `most`: what its bucket holds, by the devices there were at the start. */
type AppIn = { kind: "app"; bucket: Bucket; most: number; unsaved: number };
type Attachment = AppIn | In;

/** `told`: the mod's object knows of this channel. `holds` of `holds_day`: held changes put that day. */
type ChosenRow = { user_id: string; login: string; name: string; level: ModLevel; told: number; holds_day: number; holds: number };
type HeldRow = { id: string; user_id: string; login: string; name: string; stored_at: number; sealed: string; mine: string };

export type HeldPutOutcome = "stored" | "full" | "taken" | "not-given" | "too-many";
type Job = { type: "chose"; userId: string } | { type: "unchose"; userId: string };

const TABLES = [
  "CREATE TABLE IF NOT EXISTS chosen (user_id TEXT PRIMARY KEY, login TEXT NOT NULL, name TEXT NOT NULL, level TEXT NOT NULL, told INTEGER NOT NULL DEFAULT 0, holds_day INTEGER NOT NULL DEFAULT 0, holds INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS dropped (user_id TEXT PRIMARY KEY, why TEXT NOT NULL, at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS devices (user_id TEXT NOT NULL, public_key TEXT NOT NULL, kind TEXT NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY (user_id, public_key))",
  "CREATE TABLE IF NOT EXISTS copies (user_id TEXT NOT NULL, public_key TEXT NOT NULL, sealed TEXT NOT NULL, stored_at INTEGER NOT NULL, PRIMARY KEY (user_id, public_key))",
  "CREATE TABLE IF NOT EXISTS held (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, login TEXT NOT NULL, name TEXT NOT NULL, stored_at INTEGER NOT NULL, sealed TEXT NOT NULL, mine TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS handled (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, at INTEGER NOT NULL, made INTEGER NOT NULL, expired INTEGER NOT NULL, mine TEXT NOT NULL)",
  OUTBOX_TABLE,
];
/** Everything but the outbox, which still has to tell mods' objects. */
const DATA_TABLES = ["chosen", "dropped", "devices", "copies", "held", "handled"] as const;

const send = (socket: WebSocket, message: MvRelayToApp | MvRelayToPage): void => {
  // Sending to one that is closing throws; what it missed is sent again when it connects.
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};
const close = (socket: WebSocket, code: number, reason = ""): void => {
  try {
    socket.close(code, reason);
  } catch {
    // Already closed.
  }
};
const attachmentOf = (socket: WebSocket): Attachment | null => (socket.deserializeAttachment() as Attachment | null) ?? null;
const parse = (message: string): unknown => {
  try {
    return JSON.parse(message) as unknown;
  } catch {
    return undefined;
  }
};
/** The close code of a mod whose access was taken away. */
const codeFor = (why: string): number => (why === "not-a-mod" ? MODVIEW_CLOSE.notAMod : MODVIEW_CLOSE.takenAway);

/** `Authorization: Bearer <channel>.<key>`, or null. */
export function readChannelKey(request: Request): { channel: string; key: string } | null {
  const header = request.headers.get("authorization") ?? "";
  if (!/^bearer /i.test(header)) return null;
  const match = /^([a-z0-9_]{1,25})\.([A-Za-z0-9_-]{43})$/.exec(header.slice(7).trim());
  return match ? { channel: match[1]!, key: match[2]! } : null;
}

/**
 * The connection of a mod's page, for the channel's object: made from scratch, so nothing a visitor sent gets there
 * but the session the Worker has just checked with the mod's object.
 */
export const openingRequest = (session: SessionFound): Request =>
  new Request("https://relay.showsteward.com/v1/mods/live", { headers: { upgrade: "websocket", [SESSION_HEADER]: JSON.stringify(session) } });

/** A connection opened only to say why it can't be: a browser gives a page no other reason than a close code. */
export function closedSocket(code: number, reason = ""): Response {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": MODVIEW_SOCKET } });
}

export class ModChannel extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Both ends send "ping"; Cloudflare answers without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** The clock, and a moment of it as Cloudflare's alarm wants it. Tests move both (testing.ts). */
  protected now(): number {
    return Date.now();
  }
  protected alarmTime(at: number): number {
    return at;
  }

  // ---------------------------------------------------------------- the streamer's ShowSteward

  /**
   * By a streamer Twitch has vouched for: the old key stops, and a copy of ShowSteward connected with it is closed.
   * Answers the mods not taken today (MODVIEW_LIMITS.chosenEachDay), or null for too many claims today.
   */
  async claim(given: { channel: string; channelId: string; keyHash: ArrayBuffer; put: MvLinkPut }): Promise<string[] | null> {
    if (!this.count("claims", EACH_DAY.claims)) return null;
    const before = this.link();
    // Twitch gave this login to another account: nothing of the old one's carries over.
    if (before && before.channelId !== given.channelId) await this.switchOff();
    for (const table of TABLES) this.ctx.storage.sql.exec(table);
    for (const app of this.ctx.getWebSockets("app")) close(app, MODVIEW_CLOSE.replaced, "replaced");
    const kept = this.link();
    const now = this.now();
    this.keep({
      keyHash: given.keyHash,
      channel: given.channel,
      channelId: given.channelId,
      provenAt: now,
      name: given.put.name,
      publicKey: kept?.publicKey ?? given.put.publicKey,
      live: kept?.live ?? false,
      seenAt: now,
    });
    return this.apply(given.put);
  }

  /** The mods not taken today, or null: a wrong key, not claimed, or a key Twitch has not vouched for in MODVIEW_LIMITS.keyMs. */
  async update(keyHash: ArrayBuffer, put: MvLinkPut): Promise<string[] | null> {
    const link = this.link();
    if (!link || !this.keyWorks(link, keyHash) || link.channel !== put.channel) return null;
    return this.apply(put);
  }

  private keyWorks(link: Link, keyHash: ArrayBuffer): boolean {
    return sameHash(link.keyHash, keyHash) && this.now() - link.provenAt < MODVIEW_LIMITS.keyMs;
  }

  /** The mod view off: everything held for the channel goes and every page closes. With a Twitch sign-in, no key is needed. */
  async off(keyHash: ArrayBuffer | null): Promise<boolean> {
    const link = this.link();
    if (!link) return keyHash === null;
    if (keyHash !== null && !sameHash(link.keyHash, keyHash)) return false;
    await this.switchOff();
    return true;
  }

  /**
   * The list the streamer's ShowSteward sent: who is chosen, at which level, and the channel's key. What it already
   * has is not written again. Answers the user ids there was no room for today; taking somebody off always works.
   */
  private async apply(put: MvLinkPut): Promise<string[]> {
    const link = this.link();
    if (!link) return [];
    const { sql } = this.ctx.storage;
    const at = this.now();
    if ((link.publicKey !== put.publicKey || link.name !== put.name) && this.count("changes", EACH_DAY.changes)) {
      if (link.publicKey !== put.publicKey) {
        // Pages made their live keys with the old one: they connect again and get the new one. The reason "key"
        // tells the page this is not another tab taking over (which is "replaced"), so it connects again by itself.
        for (const page of this.pagesIn()) close(page.socket, MODVIEW_CLOSE.replaced, "key");
      }
      this.keep({ ...link, name: put.name, publicKey: put.publicKey, seenAt: at });
    } else this.seen();

    const before = new Map(
      sql
        .exec<ChosenRow>("SELECT * FROM chosen")
        .toArray()
        .map((row) => [row.user_id, row]),
    );
    const now = new Map(put.chosen.map((mod) => [mod.userId, mod]));
    const why = new Map(put.dropped?.map((each) => [each.userId, each.why]));
    for (const [userId, was] of before) if (!now.has(userId)) this.takeOff(was, why.get(userId) ?? null);
    const fresh = [...now.values()].filter((mod) => !before.has(mod.userId));
    const changed = [...now.values()].filter((mod) => {
      const was = before.get(mod.userId);
      return was && (was.login !== mod.login || was.name !== mod.name || was.level !== mod.level);
    });
    const taken = fresh.slice(0, Math.max(0, MODVIEW_LIMITS.chosenEachDay - countOf(this.today(), at, "chosen")));
    if (taken.length > 0) this.count("chosen", MODVIEW_LIMITS.chosenEachDay, taken.length);
    for (const mod of taken) {
      sql.exec("INSERT INTO chosen (user_id, login, name, level) VALUES (?, ?, ?, ?)", mod.userId, mod.login, mod.name, mod.level);
      // Chosen again: a note of having been dropped goes.
      sql.exec("DELETE FROM dropped WHERE user_id = ?", mod.userId);
      addJob(sql, { type: "chose", userId: mod.userId } satisfies Job);
    }
    // Over the day's count, the old names and levels stay until tomorrow. The streamer's ShowSteward goes by its own.
    if (changed.length > 0 && this.count("changes", EACH_DAY.changes, changed.length))
      for (const mod of changed) sql.exec("UPDATE chosen SET login = ?, name = ?, level = ? WHERE user_id = ?", mod.login, mod.name, mod.level, mod.userId);
    await this.schedule();
    return fresh.slice(taken.length).map((mod) => mod.userId);
  }

  /** Somebody chosen until now: their pages close, and with a reason (MV-02) it is kept for when they try again. */
  private takeOff(chosen: ChosenRow, why: "taken-away" | "not-a-mod" | null): void {
    const { sql } = this.ctx.storage;
    const userId = chosen.user_id;
    const at = this.now();
    this.forgetMod(userId);
    if (why) {
      sql.exec(
        "INSERT INTO dropped (user_id, why, at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET why = excluded.why, at = excluded.at",
        userId,
        why,
        at,
      );
      sql.exec("DELETE FROM dropped WHERE user_id NOT IN (SELECT user_id FROM dropped ORDER BY at DESC, rowid DESC LIMIT ?)", MOST_DROPPED);
    }
    for (const page of this.pagesIn(userId)) close(page.socket, why ? codeFor(why) : MODVIEW_CLOSE.notGiven, why ? String(at) : "");
    if (chosen.told) addJob(sql, { type: "unchose", userId } satisfies Job);
  }

  /** A mod no longer chosen: their devices and copies go. Held changes stay for the streamer's ShowSteward to judge. */
  private forgetMod(userId: string): void {
    const { sql } = this.ctx.storage;
    sql.exec("DELETE FROM chosen WHERE user_id = ?", userId);
    sql.exec("DELETE FROM devices WHERE user_id = ?", userId);
    sql.exec("DELETE FROM copies WHERE user_id = ?", userId);
  }

  private async switchOff(): Promise<void> {
    const at = String(this.now());
    for (const app of this.ctx.getWebSockets("app")) close(app, 1000, "off");
    for (const page of this.ctx.getWebSockets("page")) close(page, MODVIEW_CLOSE.takenAway, at);
    const { sql } = this.ctx.storage;
    if (this.link()) {
      for (const { user_id: userId } of sql.exec<{ user_id: string }>("SELECT user_id FROM chosen WHERE told = 1").toArray())
        addJob(sql, { type: "unchose", userId } satisfies Job);
      for (const table of DATA_TABLES) sql.exec(`DELETE FROM ${table}`);
    }
    this.ctx.storage.kv.delete("link");
    await this.schedule();
  }

  // ---------------------------------------------------------------- connections

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    return url.pathname === "/v1/mods/app" ? this.connectApp(request) : this.connectPage(request);
  }

  private async connectApp(request: Request): Promise<Response> {
    const given = readChannelKey(request);
    const keyHash = given && (await hashOf(given.key));
    const link = this.link();
    if (!given || !keyHash || !link || given.channel !== link.channel || !this.keyWorks(link, keyHash)) return wrongReadKey();
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return text(426, "This address is for ShowSteward itself.", { upgrade: "websocket" });
    if (countOf(this.today(), this.now(), "messages") >= EACH_DAY.messages) return tooManyToday();

    const { sql } = this.ctx.storage;
    for (const old of this.ctx.getWebSockets("app")) close(old, MODVIEW_CLOSE.replaced, "replaced");
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, ["app"]);
    const most = APP_BUCKET.start + APP_BUCKET.perDevice * sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM devices").one().n;
    server.serializeAttachment({ kind: "app", bucket: { left: most, at: this.now() }, most, unsaved: 0 } satisfies Attachment);

    const held = sql.exec<HeldRow>("SELECT * FROM held ORDER BY stored_at, rowid").toArray();
    send(server, { type: "hello", at: this.now(), held: held.length });
    let batch: HeldRow[] = [];
    let letters = 0;
    const flush = (): void => {
      if (batch.length > 0) send(server, { type: "held", items: batch.map((row) => this.heldItem(row)) });
      batch = [];
      letters = 0;
    };
    for (const row of held) {
      if (batch.length >= MODVIEW_LIMITS.heldPerMod * 20 || letters + row.sealed.length > HELD_PER_MESSAGE_LETTERS) flush();
      batch.push(row);
      letters += row.sealed.length;
    }
    flush();
    const devices = sql
      .exec<{ user_id: string; login: string; name: string; public_key: string; kind: DeviceKind }>(
        "SELECT d.user_id, c.login, c.name, d.public_key, d.kind FROM devices d JOIN chosen c ON c.user_id = d.user_id ORDER BY d.seen_at",
      )
      .toArray();
    for (const row of devices)
      send(server, { type: "device", mod: { userId: row.user_id, login: row.login, name: row.name }, device: { publicKey: row.public_key, kind: row.kind } });
    // After the held changes, on purpose: ShowSteward opens those only with devices it already knew.
    // Whatever a page and the last connection had with each other is over: each page starts again with a new nonce.
    for (const page of this.pagesIn()) {
      page.socket.serializeAttachment({ ...page.attachment, nonce: null } satisfies Attachment);
      send(page.socket, { type: "app", on: true });
    }
    this.seen();
    await this.schedule();
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * A mod's page, whose session the Worker checked with the mod's object a moment ago. The mod view being off here and
   * not being chosen look the same, and nothing is stored for either.
   */
  private async connectPage(request: Request): Promise<Response> {
    const session = JSON.parse(request.headers.get(SESSION_HEADER) ?? "null") as SessionFound | null;
    const link = this.link();
    if (!session) return closedSocket(MODVIEW_CLOSE.wrongKey);
    const { userId, sessionId } = session;
    if (!link) return closedSocket(MODVIEW_CLOSE.notGiven);
    const { sql } = this.ctx.storage;
    const chosen = this.chosen(userId);
    if (!chosen) {
      const dropped = sql.exec<{ why: string; at: number }>("SELECT why, at FROM dropped WHERE user_id = ?", userId).toArray()[0];
      return dropped ? closedSocket(codeFor(dropped.why), String(dropped.at)) : closedSocket(MODVIEW_CLOSE.notGiven);
    }
    for (const page of this.pagesIn()) if (page.attachment.session === sessionId) close(page.socket, MODVIEW_CLOSE.replaced, "replaced");
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, ["page"]);
    server.serializeAttachment({
      kind: "page",
      session: sessionId,
      userId,
      publicKey: session.publicKey,
      device: session.kind,
      nonce: null,
      expiresAt: session.expiresAt,
      bucket: { left: PAGE_BUCKET.start, at: this.now() },
    } satisfies Attachment);
    const app = this.app();
    const mod = { userId, login: chosen.login, name: chosen.name };
    const device = { publicKey: session.publicKey, kind: session.kind };
    if (this.keepDevice(userId, device) && app) send(app, { type: "device", mod, device });
    const channel = { userId: link.channelId, login: link.channel, name: link.name };
    send(server, { type: "hello", channel, publicKey: link.publicKey, appOn: app !== null, at: this.now() });
    this.ctx.waitUntil(this.opened(server, userId, sessionId));
    await this.schedule();
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": MODVIEW_SOCKET } });
  }

  /** The mod's object hears where this session is open, so signing out closes it here, and that this channel chose them. */
  private async opened(socket: WebSocket, userId: string, session: string): Promise<void> {
    const channel = this.link()?.channel;
    if (channel === undefined) return;
    try {
      const works = await this.env.MOD_PEOPLE.getByName(userId).opened(session, channel);
      if (!works) return close(socket, MODVIEW_CLOSE.signedOut);
      this.markTold(userId);
    } catch {
      // Not told: the session still ends at its own time, which its page carries.
    }
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const attachment = attachmentOf(socket);
    const now = this.now();
    if (attachment?.kind === "app") {
      if (this.spentByApp(socket, attachment, now)) await this.fromApp(message);
      return;
    }
    if (attachment?.kind !== "page" || typeof message !== "string") return close(socket, MODVIEW_CLOSE.bad);
    if (attachment.expiresAt <= now) return close(socket, MODVIEW_CLOSE.signedOut);
    const bucket = spend(attachment.bucket, now, PAGE_BUCKET.perSecond, PAGE_BUCKET.most);
    if (!bucket) return close(socket, MODVIEW_CLOSE.tooMany, "too many messages");
    if (message.length > LONGEST_FROM_PAGE) return close(socket, MODVIEW_CLOSE.bad);
    const read = mvPageToRelaySchema.safeParse(parse(message));
    if (!read.success || (read.data.type === "frame" && read.data.frame.length > FRAME_LETTERS)) return close(socket, MODVIEW_CLOSE.bad);
    const said = read.data;
    const next: In = { ...attachment, bucket, nonce: said.type === "join" ? said.nonce : attachment.nonce };
    socket.serializeAttachment(next satisfies Attachment);
    const app = this.app();
    if (!app) return;
    if (said.type === "join") {
      const join = this.joinOf(next, said.nonce);
      if (join) send(app, join);
    } else if (next.nonce !== null) send(app, { type: "frame", session: next.session, frame: said.frame });
  }

  /** Counts one message of the streamer's ShowSteward. False: too many for one connection, or for the day, and it is closed. */
  private spentByApp(socket: WebSocket, attachment: AppIn, now: number): boolean {
    const perSecond = Math.min(APP_BUCKET.mostPerSecond, APP_BUCKET.perSecond + APP_BUCKET.perPagePerSecond * this.pagesIn().length);
    const bucket = spend(attachment.bucket, now, perSecond, attachment.most);
    let unsaved = attachment.unsaved + 1;
    let room = true;
    if (unsaved >= MESSAGES_AT_ONCE) {
      room = this.count("messages", EACH_DAY.messages, unsaved);
      if (room) unsaved = 0;
    }
    // What is not saved here is when the connection closes (`closed`).
    socket.serializeAttachment({ ...attachment, bucket: bucket ?? attachment.bucket, unsaved } satisfies Attachment);
    if (bucket && room) return true;
    close(socket, MODVIEW_CLOSE.tooMany, "too many messages");
    return false;
  }

  /** A message from the streamer's ShowSteward. One that isn't right is ignored: it is the channel's own app. */
  private async fromApp(message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || message.length > LONGEST_FROM_APP) return;
    const read = mvAppToRelaySchema.safeParse(parse(message));
    if (read.success) await this.doForApp(read.data);
  }

  private async doForApp(said: MvAppToRelay): Promise<void> {
    const { sql } = this.ctx.storage;
    const link = this.link();
    if (!link) return;
    switch (said.type) {
      case "frame": {
        if (said.frame.length > FRAME_LETTERS) return;
        for (const page of this.pagesIn()) if (page.attachment.session === said.session) send(page.socket, { type: "frame", frame: said.frame });
        return;
      }
      case "ready": {
        // For the page's last "join" only: an answer to one before it would make keys the page doesn't have.
        for (const page of this.pagesIn())
          if (page.attachment.session === said.session && page.attachment.nonce === said.to)
            send(page.socket, { type: "ready", nonce: said.nonce, to: said.to });
        return;
      }
      case "close": {
        const reason = said.code === MODVIEW_CLOSE.takenAway || said.code === MODVIEW_CLOSE.notAMod ? String(this.now()) : "";
        for (const page of this.pagesIn()) if (page.attachment.session === said.session) close(page.socket, said.code, reason);
        return;
      }
      case "drop": {
        // Only somebody chosen now: a note is stored for each, and there is nothing to take from anybody else.
        const chosen = this.chosen(said.userId);
        if (!chosen) return;
        this.takeOff(chosen, said.why);
        await this.schedule();
        return;
      }
      case "handled": {
        const at = this.now();
        for (const item of said.items) {
          const row = sql.exec<HeldRow>("DELETE FROM held WHERE id = ? RETURNING *", item.id).toArray()[0];
          if (!row) continue;
          this.noteHandled(row, at, item.made, false);
        }
        await this.schedule();
        return;
      }
      case "copy": {
        if (said.sealed.length > COPY_LETTERS) return;
        // Only for a device this mod opened the channel with; there are at most MODVIEW_LIMITS.devicesPerMod of them.
        if (!this.chosen(said.userId) || !this.hasDevice(said.userId, said.publicKey)) return;
        // Over the day's count, the copy before stays: it says when it was made.
        if (!this.count("copies", EACH_DAY.copies)) return;
        sql.exec(
          "INSERT INTO copies (user_id, public_key, sealed, stored_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, public_key) DO UPDATE SET sealed = excluded.sealed, stored_at = excluded.stored_at",
          said.userId,
          said.publicKey,
          said.sealed,
          this.now(),
        );
        await this.schedule();
        return;
      }
      case "live": {
        if (link.live !== said.live && this.count("changes", EACH_DAY.changes)) this.keep({ ...link, live: said.live });
        return;
      }
      default:
        said satisfies never;
    }
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    await this.closed(socket);
  }
  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.closed(socket);
  }

  private async closed(socket: WebSocket): Promise<void> {
    const attachment = attachmentOf(socket);
    // Left out, the other end waits for an answer (seen in workerd, 2026-12-20; install.ts).
    close(socket, 1000);
    if (attachment?.kind === "app" && attachment.unsaved > 0 && this.link()) this.count("messages", Number.MAX_SAFE_INTEGER, attachment.unsaved);
    const link = this.link();
    if (!link || !attachment) return;
    if (attachment.kind === "app") {
      if (this.app()) return;
      for (const page of this.pagesIn()) send(page.socket, { type: "app", on: false });
      if (link.live) this.keep({ ...link, live: false, seenAt: this.now() });
      else this.seen();
      await this.schedule();
      return;
    }
    // Another page of the same session may have taken its place already.
    if (this.pagesIn().some((page) => page.attachment.session === attachment.session)) return;
    const app = this.app();
    if (app) send(app, { type: "leave", session: attachment.session });
  }

  // ---------------------------------------------------------------- asked by the Worker and by mods' objects

  /** This channel as one mod's list shows it (MV-17), or null when they aren't chosen here. */
  summaryFor(userId: string): MvChannel | null {
    const link = this.link();
    const chosen = link && this.chosen(userId);
    if (!link || !chosen) return null;
    const held = this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM held WHERE user_id = ?", userId).one().n;
    return { userId: link.channelId, login: link.channel, name: link.name, level: chosen.level, live: link.live, appOn: this.app() !== null, held };
  }

  /** The copy for one device of a chosen mod, or null. */
  copyFor(userId: string, publicKey: string): { sealed: string; storedAt: number } | null {
    if (!this.link() || !this.chosen(userId)) return null;
    const row = this.ctx.storage.sql
      .exec<{ sealed: string; stored_at: number }>("SELECT sealed, stored_at FROM copies WHERE user_id = ? AND public_key = ?", userId, publicKey)
      .toArray()[0];
    return row ? { sealed: row.sealed, storedAt: row.stored_at } : null;
  }

  /** A chosen mod's held changes and what happened to the last ones; null when they aren't chosen here. */
  heldList(userId: string): MvHeldList | null {
    if (!this.link() || !this.chosen(userId)) return null;
    const { sql } = this.ctx.storage;
    return {
      held: sql
        .exec<HeldRow>("SELECT * FROM held WHERE user_id = ? ORDER BY stored_at, rowid", userId)
        .toArray()
        .map((row) => ({ id: row.id, storedAt: row.stored_at, mine: row.mine })),
      handled: sql
        .exec<{ id: string; at: number; made: number; expired: number; mine: string }>(
          "SELECT id, at, made, expired, mine FROM handled WHERE user_id = ? ORDER BY at DESC, rowid DESC LIMIT ?",
          userId,
          MODVIEW_LIMITS.heldPerMod,
        )
        .toArray()
        .map((row) => ({ id: row.id, at: row.at, made: row.made === 1, expired: row.expired === 1, mine: row.mine })),
    };
  }

  async heldPut(userId: string, item: MvHeldPut): Promise<HeldPutOutcome> {
    const chosen = this.link() ? this.chosen(userId) : null;
    if (!chosen) return "not-given";
    const { sql } = this.ctx.storage;
    const day = dayOf(this.now());
    const holds = chosen.holds_day === day ? chosen.holds : 0;
    const same = sql
      .exec<{ user_id: string }>("SELECT user_id FROM held WHERE id = ? UNION SELECT user_id FROM handled WHERE id = ?", item.id, item.id)
      .toArray()[0];
    // Sent again after an answer that was lost: already here.
    if (same) return same.user_id === userId ? "stored" : "taken";
    if (sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM held WHERE user_id = ?", userId).one().n >= MODVIEW_LIMITS.heldPerMod) return "full";
    if (holds >= EACH_DAY.holds) return "too-many";
    sql.exec("UPDATE chosen SET holds_day = ?, holds = ? WHERE user_id = ?", day, holds + 1, userId);
    const row = sql
      .exec<HeldRow>(
        "INSERT INTO held (id, user_id, login, name, stored_at, sealed, mine) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *",
        item.id,
        userId,
        chosen.login,
        chosen.name,
        this.now(),
        item.sealed,
        item.mine,
      )
      .one();
    const app = this.app();
    if (app) send(app, { type: "held", items: [this.heldItem(row)] });
    await this.schedule();
    return "stored";
  }

  /** Withdrawn by the mod who made it. False: there is no such held change of theirs. */
  async heldWithdraw(userId: string, id: string): Promise<boolean> {
    if (!this.link()) return false;
    const gone = this.ctx.storage.sql.exec("DELETE FROM held WHERE id = ? AND user_id = ? RETURNING id", id, userId).toArray().length > 0;
    if (gone) await this.schedule();
    return gone;
  }

  /** Tells the mod's object that this channel chose them, for their list (MV-17, D-53). */
  private async tell(userId: string): Promise<void> {
    const channel = this.link()?.channel;
    if (channel === undefined || !this.chosen(userId)) return;
    const person = this.env.MOD_PEOPLE.getByName(userId);
    if (!(await person.chosenBy(channel))) return;
    // No longer chosen by the time the mod's object has answered (lesson 18): it is told so.
    if (this.link() && this.chosen(userId)) this.markTold(userId);
    else await person.unchosenBy([channel]);
  }
  private markTold(userId: string): void {
    if (this.link()) this.ctx.storage.sql.exec("UPDATE chosen SET told = 1 WHERE user_id = ? AND told = 0", userId);
  }

  /** A session ended (signed out, or replaced by another sign-in): its pages close. */
  endSession(session: string, code: number): void {
    for (const page of this.pagesIn()) if (page.attachment.session === session) close(page.socket, code);
  }

  // ---------------------------------------------------------------- time

  override async alarm(): Promise<void> {
    const link = this.link();
    const { sql } = this.ctx.storage;
    const now = this.now();
    if (link) {
      for (const page of this.pagesIn()) if (page.attachment.expiresAt <= now) close(page.socket, MODVIEW_CLOSE.signedOut);
      for (const row of sql.exec<HeldRow>("DELETE FROM held WHERE stored_at <= ? RETURNING *", now - MODVIEW_LIMITS.heldMs).toArray()) {
        this.noteHandled(row, row.stored_at + MODVIEW_LIMITS.heldMs, false, true);
      }
      sql.exec("DELETE FROM handled WHERE at <= ?", now - MODVIEW_LIMITS.heldMs);
      sql.exec("DELETE FROM dropped WHERE at <= ?", now - DROPPED_MS);
      sql.exec("DELETE FROM devices WHERE seen_at <= ?", now - RELAY_LIMITS.unusedMs);
      sql.exec("DELETE FROM copies WHERE stored_at <= ?", now - RELAY_LIMITS.unusedMs);
      const seenAt = this.app() ? now : link.seenAt;
      if (now - seenAt >= RELAY_LIMITS.unusedMs) await this.switchOff();
      else if (seenAt !== link.seenAt) this.keep({ ...link, seenAt });
    }
    const outbox = this.made() ? await runJobs<Job>(sql, now, (job) => this.runJob(job)) : null;
    await this.schedule(outbox);
  }

  private async runJob(job: Job): Promise<void> {
    if (job.type === "chose") return this.tell(job.userId);
    const channel = this.link()?.channel ?? this.ctx.storage.kv.get<string>("channel");
    // Chosen again since: the list is right as it is.
    if (!channel || (this.link() && this.chosen(job.userId))) return;
    await this.env.MOD_PEOPLE.getByName(job.userId).unchosenBy([channel]);
  }

  /**
   * One alarm for whatever is due first. With nothing claimed and nothing left to tell, everything is deleted, once
   * the day whose counts there are is over. An earlier alarm is left alone and works it out again: each is a row written.
   */
  protected async schedule(outboxDue: number | null = null): Promise<void> {
    const link = this.link();
    const made = this.made();
    const waiting = made && jobsWaiting(this.ctx.storage.sql) > 0;
    const due: number[] = [];
    const now = this.now();
    if (!link && !waiting) {
      const today = this.today();
      if (today?.day !== dayOf(now)) {
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        return;
      }
      due.push(endOfDay(today.day));
    }
    if (waiting) due.push(outboxDue ?? now);
    if (link) {
      const first = (query: string, plus: number): void => {
        const at = this.ctx.storage.sql.exec<{ at: number | null }>(query).one().at;
        if (at !== null) due.push(at + plus);
      };
      first("SELECT MIN(stored_at) AS at FROM held", MODVIEW_LIMITS.heldMs);
      first("SELECT MIN(at) AS at FROM handled", MODVIEW_LIMITS.heldMs);
      first("SELECT MIN(at) AS at FROM dropped", DROPPED_MS);
      first("SELECT MIN(seen_at) AS at FROM devices", RELAY_LIMITS.unusedMs);
      first("SELECT MIN(stored_at) AS at FROM copies", RELAY_LIMITS.unusedMs);
      due.push(this.app() ? now + RELAY_LIMITS.unusedMs / 2 : link.seenAt + RELAY_LIMITS.unusedMs);
      for (const page of this.pagesIn()) due.push(page.attachment.expiresAt);
    }
    const at = this.alarmTime(Math.min(...due));
    const set = await this.ctx.storage.getAlarm();
    if (set === null || at < set) await this.ctx.storage.setAlarm(at);
  }

  // ---------------------------------------------------------------- small parts

  private link(): Link | undefined {
    return this.ctx.storage.kv.get<Link>("link");
  }
  private keep(link: Link): void {
    this.ctx.storage.kv.put("link", link);
    // The outbox outlives the link (switching off still tells mods' objects), so the name is kept beside it.
    if (this.ctx.storage.kv.get<string>("channel") !== link.channel) this.ctx.storage.kv.put("channel", link.channel);
  }
  /** The streamer's ShowSteward is here, or was until now. */
  private seen(): void {
    const link = this.link();
    if (link && this.now() - link.seenAt >= SEEN_EVERY_MS) this.keep({ ...link, seenAt: this.now() });
  }
  private today(): Today | undefined {
    return this.ctx.storage.kv.get<Today>("today");
  }
  /** `by` more of `what` today; false, and nothing counted, when that would be more than `most`. */
  private count(what: string, most: number, by = 1): boolean {
    const today = counted(this.today(), this.now(), what, most, by);
    if (today) this.ctx.storage.kv.put("today", today);
    return today !== null;
  }
  /** Whether the tables were made (by a claim). */
  private made(): boolean {
    return this.ctx.storage.kv.get<string>("channel") !== undefined;
  }
  private chosen(userId: string): ChosenRow | undefined {
    return this.ctx.storage.sql.exec<ChosenRow>("SELECT * FROM chosen WHERE user_id = ?", userId).toArray()[0];
  }
  private app(): WebSocket | null {
    return this.ctx.getWebSockets("app").find((socket) => socket.readyState === WebSocket.OPEN) ?? null;
  }
  /** Pages that are in, of one mod or of all. */
  private pagesIn(userId?: string): { socket: WebSocket; attachment: In }[] {
    const pages: { socket: WebSocket; attachment: In }[] = [];
    for (const socket of this.ctx.getWebSockets("page")) {
      const attachment = attachmentOf(socket);
      if (attachment?.kind === "page" && socket.readyState === WebSocket.OPEN && (userId === undefined || attachment.userId === userId)) {
        pages.push({ socket, attachment });
      }
    }
    return pages;
  }
  private joinOf(attachment: In, nonce: string): MvRelayToApp | null {
    const chosen = this.chosen(attachment.userId);
    if (!chosen) return null;
    return {
      type: "join",
      session: attachment.session,
      mod: { userId: chosen.user_id, login: chosen.login, name: chosen.name },
      device: { publicKey: attachment.publicKey, kind: attachment.device },
      nonce,
    };
  }
  private heldItem(row: HeldRow): { id: string; mod: ModWho; storedAt: number; sealed: string } {
    return { id: row.id, mod: { userId: row.user_id, login: row.login, name: row.name }, storedAt: row.stored_at, sealed: row.sealed };
  }
  private noteHandled(row: HeldRow, at: number, made: boolean, expired: boolean): void {
    const { sql } = this.ctx.storage;
    sql.exec(
      "INSERT OR REPLACE INTO handled (id, user_id, at, made, expired, mine) VALUES (?, ?, ?, ?, ?, ?)",
      row.id,
      row.user_id,
      at,
      made ? 1 : 0,
      expired ? 1 : 0,
      row.mine,
    );
    sql.exec(
      "DELETE FROM handled WHERE user_id = ? AND id NOT IN (SELECT id FROM handled WHERE user_id = ? ORDER BY at DESC, rowid DESC LIMIT ?)",
      row.user_id,
      row.user_id,
      MODVIEW_LIMITS.heldPerMod,
    );
  }
  private hasDevice(userId: string, publicKey: string): boolean {
    return this.ctx.storage.sql.exec("SELECT kind FROM devices WHERE user_id = ? AND public_key = ?", userId, publicKey).toArray().length > 0;
  }
  /** The device a mod opened this channel with. True: not seen here before. "Seen" is written again once a day. */
  private keepDevice(userId: string, device: { publicKey: string; kind: DeviceKind }): boolean {
    const { sql } = this.ctx.storage;
    const now = this.now();
    if (this.hasDevice(userId, device.publicKey)) {
      sql.exec(
        "UPDATE devices SET kind = ?, seen_at = ? WHERE user_id = ? AND public_key = ? AND (kind <> ? OR seen_at <= ?)",
        device.kind,
        now,
        userId,
        device.publicKey,
        device.kind,
        now - 24 * SEEN_EVERY_MS,
      );
      return false;
    }
    sql.exec("INSERT INTO devices (user_id, public_key, kind, seen_at) VALUES (?, ?, ?, ?)", userId, device.publicKey, device.kind, now);
    const gone = sql
      .exec<{ public_key: string }>(
        "DELETE FROM devices WHERE user_id = ? AND public_key NOT IN (SELECT public_key FROM devices WHERE user_id = ? ORDER BY seen_at DESC, rowid DESC LIMIT ?) RETURNING public_key",
        userId,
        userId,
        MODVIEW_LIMITS.devicesPerMod,
      )
      .toArray();
    for (const { public_key: publicKey } of gone) sql.exec("DELETE FROM copies WHERE user_id = ? AND public_key = ?", userId, publicKey);
    return true;
  }
}
