/**
 * One install of ShowSteward: hashes of its two keys, its public key, the messages waiting for it,
 * sealed so that only the app can read them, and its connection. It sleeps unless something arrives;
 * Cloudflare keeps the connection open and answers "ping" meanwhile.
 *
 * Cloudflare can put a whole object back to how it was at any moment of the last 30 days, so nothing
 * a person could read is ever stored, not even for a moment.
 *
 * An install that does not exist writes nothing, so guessing addresses fills no storage. One that does writes as
 * little as it can, as the rows it writes come out of what everybody shares (README.md, "Limits"). Each belongs to the Twitch
 * account it was made for, which all its installs' messages are counted against (account.ts).
 */
import { DurableObject } from "cloudflare:workers";
import {
  RELAY_CLOSE,
  RELAY_LIMITS,
  RELAY_PROTOCOL,
  relayAckSchema,
  relaySenderSchema,
  type RelayMessage,
  type RelayService,
  type SealedMessage,
} from "@showsteward/protocol/relay";
import { counted, dayOf, type Today } from "./budget.js";
import type { Env } from "./env.js";
import { readFourthwall } from "./fourthwall.js";
import { text, wrongReadKey } from "./http.js";
import { hashName, hashOf, readBearer, sameHash, signedMarksOf } from "./keys.js";
import { readPatreon } from "./patreon.js";
import { seal } from "./seal.js";
import { fourthwallSigned, patreonSigned, THRONE_PUBLIC_KEY, throneSigned, type ThroneSignature } from "./signatures.js";
import { readThrone } from "./throne.js";

/** A service whose messages only the link lets in: Ko-fi's, and Buy Me a Coffee's (decision 111). */
export type LinkService = "kofi" | "bmac";
/** A service that signs what it sends (decision records 65 and 110). */
export type SignedService = Exclude<RelayService, LinkService>;

/** The headers a signed webhook came with, as the Worker read them. */
export interface Signed {
  /** X-Patreon-Signature. */
  patreon: string | null;
  /** X-Patreon-Event. */
  patreonEvent: string | null;
  /** X-Fourthwall-Hmac-Apps-SHA256, then X-Fourthwall-Hmac-SHA256. */
  fourthwall: (string | null)[];
  throne: ThroneSignature;
}

interface Kept {
  /** Its own id, and the Twitch user id of the account it was made for. */
  id: string;
  owner: string;
  writeHash: ArrayBuffer;
  readHash: ArrayBuffer;
  /** When the app was last known to be connected. */
  collectedAt: number;
  /** Dropped unread since the last hello. */
  missed: number;
  /** What messages are sealed with. */
  publicKey: string;
  /** The real sender, once the app has said so (Throne's: once a message has been taken); null before that, and again after the link is changed. */
  sender: string | null;
  /** Refused since the app last heard, as they were not from `sender` (or, from Patreon and Fourthwall, not signed). */
  turnedAway: { count: number; at: number } | null;
  /** What it collects for, when not Ko-fi (decision record 65). Absent: Ko-fi, as every install made before. */
  service?: Exclude<RelayService, "kofi">;
  /** The key the service signs this install's webhook with, as the app passed it on. Patreon and Fourthwall only. */
  webhookKey?: string;
  /** The day a message was last stored, and the number it may store up to before it asks its account for more: no row for each message. */
  today?: { day: number; upTo: number };
  /** The day's changes (RELAY_LIMITS.changesEachDay). */
  changes?: Today;
}

/** `collectedAt` is written again only when it is this far behind: it is for deleting after 90 days. */
const COLLECTED_EVERY_MS = 60 * 60 * 1000;
/** Messages turned away are counted in memory, and written for the first few and then each this many. */
const TURNED_AWAY_EACH = 10;
const TURNED_AWAY_EVERY = 100;

/**
 * What the app may say on one connection: one "handled up to here" for each event it was sent, and which sender is
 * the real one now and then. So the allowance is three for each event and a few to begin with, and it does not grow
 * with time: a connection that is sent nothing has nothing to say.
 */
const SAYS_AT_FIRST = 40;
const SAYS_FOR_EACH_EVENT = 3;
interface Attachment {
  sent: number;
  said: number;
}
const attachmentOf = (socket: WebSocket): Attachment => (socket.deserializeAttachment() as Attachment | null) ?? { sent: 0, said: 0 };

const serviceOf = (kept: Kept): RelayService => kept.service ?? "kofi";

/** A message as the Worker has read it: cut down to what may be passed on, and who sent it (marksOf). */
export interface Arrived {
  message: SealedMessage;
  sender: string;
  mark: string | null;
}

/** What a signed service's message is once it has been read: which one it is, and for Throne whose wishlist it is for. */
interface Read {
  message: SealedMessage;
  unique: string;
  account: string | null;
}

type HeldRow = { seq: number; received_at: number; sealed: string };

/** An acknowledgement is about 30 characters, and a sender about 75. */
const LONGEST_MESSAGE = 200;

const send = (socket: WebSocket, message: RelayMessage): void => {
  // Sending to one that is closing throws. What it did not get stays held for the next connection.
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};
const eventOf = (row: HeldRow, provider: RelayService): RelayMessage => ({
  type: "event",
  seq: row.seq,
  provider,
  receivedAt: row.received_at,
  sealed: row.sealed,
});

export class Install extends DurableObject<Env> {
  /** The count of messages turned away, ahead of what is stored (turnAway). */
  private turnedAway: Kept["turnedAway"] = null;
  /** The day its account had no more for it, so that a flood asks the account once. */
  private spentOn: number | null = null;
  /** The question on its way to the account: messages that come together wait for one answer. */
  private asking: Promise<boolean> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** The clock, and a moment of it as Cloudflare's alarm wants it. Tests move both (testing.ts). */
  protected now(): number {
    return Date.now();
  }
  protected alarmTime(at: number): number {
    return at;
  }
  /** The key Throne's signature is checked with. Tests have one they can sign with (testing.ts). */
  protected throneKey(): string {
    return THRONE_PUBLIC_KEY;
  }

  /** False when there is already one here. */
  async register(made: Pick<Kept, "id" | "owner" | "writeHash" | "readHash" | "publicKey"> & { service: RelayService }): Promise<boolean> {
    if (this.kept()) return false;
    const { service, ...rest } = made;
    this.keep({ ...rest, collectedAt: this.now(), missed: 0, sender: null, turnedAway: null, ...(service !== "kofi" && { service }) });
    await this.schedule();
    return true;
  }

  /**
   * The old link stops at once, and whoever sends to the new one first is asked about again: the new
   * link may be for another Ko-fi page. Answers the last number the old link used, and what the install collects
   * for, which its link names; null: wrong read key. A signed service keeps the key its webhook is signed with.
   */
  changeLink(readHash: ArrayBuffer, writeHash: ArrayBuffer): { lastSeq: number; service: RelayService } | "too-many" | null {
    const kept = this.kept();
    if (!kept || !sameHash(kept.readHash, readHash)) return null;
    const changes = this.change(kept);
    if (!changes) return "too-many";
    this.turnedAway = null;
    this.keep({ ...kept, changes, writeHash, sender: null, turnedAway: null });
    return { lastSeq: this.lastSeq(), service: serviceOf(kept) };
  }

  /** One more change today, or null when there have been too many. */
  private change(kept: Kept): Today | null {
    return counted(kept.changes, this.now(), "changes", RELAY_LIMITS.changesEachDay);
  }

  /** The table is made by the first message, so an install nobody sends to costs little. */
  private hasTable(): boolean {
    return this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'held'").toArray().length > 0;
  }
  /** The last number used; 0 when none was. */
  private lastSeq(): number {
    if (!this.hasTable()) return 0;
    return this.ctx.storage.sql.exec<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'held'").toArray()[0]?.seq ?? 0;
  }

  /** PUT /v1/webhook-key: the key Patreon or Fourthwall signs this install's webhook with, in place of any before. */
  setWebhookKey(readHash: ArrayBuffer, secret: string): "set" | "wrong-key" | "not-signed" | "too-many" {
    const kept = this.kept();
    if (!kept || !sameHash(kept.readHash, readHash)) return "wrong-key";
    if (kept.service !== "patreon" && kept.service !== "fourthwall") return "not-signed";
    if (kept.webhookKey === secret) return "set";
    const changes = this.change(kept);
    if (!changes) return "too-many";
    this.keep({ ...kept, changes, webhookKey: secret });
    return "set";
  }

  /** A message from Ko-fi or Buy Me a Coffee; null when it could not be read. */
  async receive(
    writeHash: ArrayBuffer,
    install: string,
    service: LinkService,
    arrived: Arrived | null,
  ): Promise<"taken" | "unreadable" | "unknown" | "too-many"> {
    const before = this.kept();
    if (!sameHash(before?.writeHash, writeHash) || !before || serviceOf(before) !== service) return "unknown";
    if (!arrived) return "unreadable";
    return this.hold(writeHash, install, arrived, before);
  }

  /**
   * A message from a service that signs what it sends (decision records 65 and 110); `body` null when it was too large.
   * The signature is checked before anything is read: one that can't be checked is not stored, only counted, as a message
   * from the wrong sender is. Not Throne's: there the app says that gifts are for another account, and this is no gift.
   * "dropped": signed, but of a kind ShowSteward does not use.
   */
  async receiveSigned(
    writeHash: ArrayBuffer,
    install: string,
    service: SignedService,
    body: ArrayBuffer | null,
    signed: Signed,
  ): Promise<"taken" | "dropped" | "unsigned" | "unreadable" | "unknown" | "too-many"> {
    const before = this.kept();
    if (!sameHash(before?.writeHash, writeHash) || !before || serviceOf(before) !== service) return "unknown";
    if (body === null) return "unreadable";
    const bytes = new Uint8Array(body);
    if (!(await this.isSigned(service, bytes, signed, before))) {
      // Read again: while it was checked, the link may have been changed or the install removed.
      const now = this.kept();
      if (!sameHash(now?.writeHash, writeHash) || !now) return "unknown";
      if (service !== "throne") this.turnAway(now);
      return "unsigned";
    }
    const read = await this.read(service, bytes, signed);
    if (read === null) return "unreadable";
    if (read === "not-taken") return "dropped";
    const marks = await signedMarksOf(install, service, read.unique, read.account);
    // The link may have been changed, or the install removed, while that was done.
    const now = this.kept();
    if (!sameHash(now?.writeHash, writeHash) || !now) return "unknown";
    return this.hold(writeHash, install, { message: read.message, ...marks }, now);
  }

  private isSigned(service: SignedService, bytes: Uint8Array<ArrayBuffer>, signed: Signed, { webhookKey }: Kept): boolean | Promise<boolean> {
    switch (service) {
      case "patreon":
        return patreonSigned(bytes, signed.patreon, webhookKey);
      case "fourthwall":
        return fourthwallSigned(bytes, signed.fourthwall, [webhookKey, this.env.FOURTHWALL_WEBHOOK_KEY]);
      case "throne":
        return throneSigned(bytes, signed.throne, this.now(), this.throneKey());
    }
  }

  /** "not-taken": a kind ShowSteward does not use. null: not that service's message. */
  private async read(service: SignedService, bytes: Uint8Array<ArrayBuffer>, signed: Signed): Promise<Read | "not-taken" | null> {
    const said = new TextDecoder().decode(bytes);
    switch (service) {
      case "patreon": {
        const message = readPatreon(said, signed.patreonEvent);
        // A delivery Patreon tries again is the same body.
        return message && { message, unique: hashName(await crypto.subtle.digest("SHA-256", bytes)), account: null };
      }
      case "fourthwall": {
        const message = readFourthwall(said);
        return message === null || message === "not-taken" ? message : { message, unique: message.id, account: null };
      }
      case "throne": {
        const read = readThrone(said);
        return read === null || read === "not-taken" ? read : { message: read.message, unique: read.message.id, account: read.creator };
      }
    }
  }

  /** Seals and stores what has been read, unless it is a repeat or not from the real sender. */
  private async hold(writeHash: ArrayBuffer, install: string, arrived: Arrived, before: Kept): Promise<"taken" | "unknown" | "too-many"> {
    const { message, sender, mark } = arrived;
    if (before.sender !== null && before.sender !== sender) return this.turnAway(before);
    const sealed = await seal(install, before.publicKey, message);

    // Looked at again after each wait: the link may have been changed, or the install removed, meanwhile.
    let kept = this.roomFor(writeHash, sender, mark);
    while (kept === "ask") {
      if (!(await this.askForMore(before.owner))) return "too-many";
      kept = this.roomFor(writeHash, sender, mark);
    }
    if (typeof kept === "string") return kept;
    // Throne's link belongs to the account of the first gift that is taken, from that moment: nobody has to say which is the real one.
    if (kept.service === "throne" && kept.sender === null) {
      kept = { ...kept, sender };
      this.keep(kept);
    }
    const { sql } = this.ctx.storage;
    const row = sql
      .exec<HeldRow>(
        "INSERT INTO held (received_at, sender, mark, sealed) VALUES (?, ?, ?, ?) RETURNING seq, received_at, sealed",
        this.now(),
        sender,
        mark,
        sealed,
      )
      .one();
    const dropped = this.dropTooMany() + this.dropOld();
    if (dropped > 0) this.keep({ ...kept, missed: kept.missed + dropped });
    for (const socket of this.ctx.getWebSockets()) this.sendEvents(socket, [row], serviceOf(kept));
    await this.schedule();
    return "taken";
  }

  /**
   * The install, when it may store this message now. Otherwise what to answer, as it is a repeat or not from the real
   * sender; or "ask", when its account has to be asked for more. Never waits, so nothing comes between this and storing it.
   */
  private roomFor(writeHash: ArrayBuffer, sender: string, mark: string | null): Kept | "taken" | "unknown" | "ask" {
    const kept = this.kept();
    if (!sameHash(kept?.writeHash, writeHash) || !kept) return "unknown";
    if (kept.sender !== null && kept.sender !== sender) return this.turnAway(kept);
    const { sql } = this.ctx.storage;
    // AUTOINCREMENT: a number is never used again, even when everything before it has been deleted.
    sql.exec(
      "CREATE TABLE IF NOT EXISTS held (seq INTEGER PRIMARY KEY AUTOINCREMENT, received_at INTEGER NOT NULL, sender TEXT NOT NULL, mark TEXT, sealed TEXT NOT NULL)",
    );
    if (mark !== null && sql.exec("SELECT seq FROM held WHERE mark = ?", mark).toArray().length > 0) return "taken";
    const senders = sql.exec<{ sender: string }>("SELECT DISTINCT sender FROM held").toArray();
    if (senders.length >= RELAY_LIMITS.heldSenders && !senders.some((s) => s.sender === sender)) return this.turnAway(kept);
    return kept.today?.day === dayOf(this.now()) && this.lastSeq() < kept.today.upTo ? kept : "ask";
  }

  /**
   * Another block of the day's messages from the account. False: it has had them all. Asked once for all that wait: forty
   * donations at once, each asking for itself, took the whole day's share, and the next was refused.
   */
  private askForMore(owner: string): Promise<boolean> {
    return (this.asking ??= this.askAccount(owner).finally(() => (this.asking = null)));
  }

  private async askAccount(owner: string): Promise<boolean> {
    const day = dayOf(this.now());
    if (this.spentOn === day) return false;
    const more = await this.env.DONATION_ACCOUNTS.getByName(owner).allow();
    if (more === 0) {
      this.spentOn = day;
      return false;
    }
    const kept = this.kept();
    if (!kept) return true;
    const last = this.lastSeq();
    // What is left of the last block is kept.
    this.keep({ ...kept, today: { day, upTo: (kept.today?.day === day ? Math.max(last, kept.today.upTo) : last) + more } });
    return true;
  }

  /** The more events a connection is sent, the more it may say. */
  private sendEvents(socket: WebSocket, rows: HeldRow[], service: RelayService): void {
    if (rows.length === 0) return;
    const { sent, said } = attachmentOf(socket);
    socket.serializeAttachment({ sent: sent + rows.length, said } satisfies Attachment);
    for (const row of rows) send(socket, eventOf(row, service));
  }

  /** Not the sender the app knows, or one newcomer too many: not stored, and the app hears of it. */
  private turnAway(kept: Kept): "taken" {
    const at = this.now();
    const connected = this.ctx.getWebSockets().filter((socket) => socket.readyState === WebSocket.OPEN);
    for (const socket of connected) send(socket, { type: "turned-away", count: 1, at });
    if (connected.length > 0) return "taken";
    const count = Math.max(this.turnedAway?.count ?? 0, kept.turnedAway?.count ?? 0) + 1;
    this.turnedAway = { count, at };
    // An object that sleeps in between forgets fewer than TURNED_AWAY_EVERY: "hundreds" is what the app needs to say.
    const changes = count <= TURNED_AWAY_EACH || count % TURNED_AWAY_EVERY === 0 ? this.change(kept) : null;
    if (changes) this.keep({ ...kept, changes, turnedAway: this.turnedAway });
    return "taken";
  }

  /** Closes the connection and deletes everything. False: wrong read key. */
  async remove(readHash: ArrayBuffer): Promise<boolean> {
    const kept = this.kept();
    if (!sameHash(kept?.readHash, readHash) || !kept) return false;
    await this.leave(kept);
    return true;
  }

  /** Its account has a newer one in its place (account.ts). An install that isn't there, or is somebody else's, is left as it is. */
  async replace(owner: string): Promise<void> {
    if (this.kept()?.owner === owner) await this.wipe();
  }

  /** The account first: if it can't be told, everything is still here to try again with. */
  private async leave(kept: Kept): Promise<void> {
    await this.env.DONATION_ACCOUNTS.getByName(kept.owner).forget(kept.id);
    await this.wipe();
  }

  /** The app's connection. A wrong key is refused with 401, before there is a connection to close. */
  override async fetch(request: Request): Promise<Response> {
    const given = readBearer(request);
    const readHash = given && (await hashOf(given.key));
    // Nothing waits from here to the end, so a message cannot arrive between the held ones and the live ones.
    const kept = this.kept();
    if (!readHash || !sameHash(kept?.readHash, readHash) || !kept) return wrongReadKey();
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return text(426, "This address is for ShowSteward itself.", { upgrade: "websocket" });

    for (const old of this.ctx.getWebSockets()) old.close(RELAY_CLOSE.replaced, "replaced");
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);

    const missed = kept.missed + this.dropOld();
    const held = this.hasTable() ? this.ctx.storage.sql.exec<HeldRow>("SELECT seq, received_at, sealed FROM held ORDER BY seq").toArray() : [];
    const turnedAway = this.turnedAway ?? kept.turnedAway;
    this.turnedAway = null;
    send(server, { type: "hello", protocol: RELAY_PROTOCOL, held: held.length, missed, at: this.now(), ...(turnedAway && { turnedAway }) });
    this.sendEvents(server, held, serviceOf(kept));
    this.collected({ ...kept, missed: 0, turnedAway: null }, kept.missed > 0 || kept.turnedAway !== null);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** The app is, or was until now, connected. Written only when it says something new. */
  private collected(kept: Kept, changed: boolean): void {
    if (changed || this.now() - kept.collectedAt >= COLLECTED_EVERY_MS) this.keep({ ...kept, collectedAt: this.now() });
  }

  /**
   * "Handled up to here", and which sender is the real one. Anything else is ignored; "ping" never gets this far. A
   * connection that says more than ShowSteward ever does is closed (SAYS_AT_FIRST).
   */
  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    const { sent, said: before } = attachmentOf(socket);
    if (before >= SAYS_AT_FIRST + sent * SAYS_FOR_EACH_EVENT) return socket.close(RELAY_CLOSE.tooMany, "too many messages");
    socket.serializeAttachment({ sent, said: before + 1 } satisfies Attachment);
    if (typeof message !== "string" || message.length > LONGEST_MESSAGE) return;
    let said: unknown;
    try {
      said = JSON.parse(message);
    } catch {
      return;
    }
    const kept = this.kept();
    if (!kept) return;
    const ack = relayAckSchema.safeParse(said);
    if (ack.success && this.hasTable()) this.ctx.storage.sql.exec("DELETE FROM held WHERE seq <= ?", ack.data.seq);
    // Learnt once for each link: a new link (changeLink) asks again. A signed service's isn't the app's to say: the signature does, and for Throne whose gift it is.
    const real = relaySenderSchema.safeParse(said);
    if (real.success && !kept.service && kept.sender === null) this.keep({ ...kept, sender: real.data.sender });
  }

  override webSocketClose(socket: WebSocket): void {
    try {
      // Left out, the other end waits for an answer (seen in workerd, 2026-12-20).
      socket.close();
    } catch {
      // Already closed from this side.
    }
    const kept = this.kept();
    if (kept) this.collected(kept, false);
  }

  override async alarm(): Promise<void> {
    const kept = this.kept();
    if (!kept) return;
    const collectedAt = this.ctx.getWebSockets().length > 0 ? this.now() : kept.collectedAt;
    if (this.now() - collectedAt >= RELAY_LIMITS.unusedMs) return this.leave(kept);
    const dropped = this.dropOld();
    if (dropped > 0 || collectedAt !== kept.collectedAt) this.keep({ ...kept, collectedAt, missed: kept.missed + dropped });
    await this.schedule();
  }

  private kept(): Kept | undefined {
    return this.ctx.storage.kv.get<Kept>("install");
  }
  private keep(kept: Kept): void {
    this.ctx.storage.kv.put("install", kept);
  }

  /** Makes room: the oldest message of the sender with the most held, so that somebody sending pretend ones pushes out their own. */
  private dropTooMany(): number {
    return this.ctx.storage.sql
      .exec(
        `DELETE FROM held WHERE (SELECT COUNT(*) FROM held) > ? AND seq =
          (SELECT MIN(seq) FROM held GROUP BY sender ORDER BY COUNT(*) DESC, MAX(seq) DESC LIMIT 1) RETURNING seq`,
        RELAY_LIMITS.heldEvents,
      )
      .toArray().length;
  }

  /** Deletes what has been held too long, and says how many. */
  private dropOld(): number {
    if (!this.hasTable()) return 0;
    return this.ctx.storage.sql.exec("DELETE FROM held WHERE received_at <= ? RETURNING seq", this.now() - RELAY_LIMITS.heldMs).toArray().length;
  }

  /**
   * One alarm for whatever comes first: the oldest message growing too old, or nobody collecting. An
   * earlier one is left alone and works it out again, which costs less than moving it each time.
   */
  protected async schedule(): Promise<void> {
    const kept = this.kept();
    if (!kept) return;
    const oldest = this.hasTable()
      ? this.ctx.storage.sql.exec<{ at: number }>("SELECT received_at AS at FROM held ORDER BY seq LIMIT 1").toArray()[0]
      : undefined;
    const unused = kept.collectedAt + RELAY_LIMITS.unusedMs;
    const next = this.alarmTime(oldest ? Math.min(oldest.at + RELAY_LIMITS.heldMs, unused) : unused);
    const set = await this.ctx.storage.getAlarm();
    if (set === null || next < set) await this.ctx.storage.setAlarm(next);
  }

  private async wipe(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) socket.close(RELAY_CLOSE.removed, "removed");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
