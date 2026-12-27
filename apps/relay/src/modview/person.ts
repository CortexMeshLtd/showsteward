/**
 * One mod, named after their Twitch user id (decision record 64): the hashes of their session keys, each bound to the
 * device that signed in (its public key and kind) and the channels it is open in, the channels that chose them (MV-17,
 * D-53), and the nonces of ID tokens already used.
 *
 * It stores nothing about somebody no channel chose and who never signed in, whatever is asked of it. For somebody
 * chosen who never signed in it stores one value, the logins of the channels that chose them: without it their own
 * ShowSteward couldn't find those (D-53). What a channel says of them never changes their name here. A streamer hears
 * of a mod's device only when the mod opens that streamer's channel with it (channel.ts).
 *
 * It never decides whether a mod may open a channel: the channel's own object does, from the list the streamer's
 * ShowSteward left there. This one only says who holds a key.
 *
 * A mod nobody has chosen, with no session and no nonce still to remember, is deleted, once the day whose counts there
 * are (budget.ts) is over.
 */
import { DurableObject } from "cloudflare:workers";
import { MODVIEW_CLOSE, MODVIEW_LIMITS, modLoginSchema, type ModWho } from "@showsteward/protocol/modview";
import { counted, dayOf, endOfDay, type Today } from "../budget.js";
import type { Env } from "../env.js";
import { base64Url, sameHash } from "../keys.js";
import { addJob, jobsWaiting, OUTBOX_TABLE, runJobs } from "./outbox.js";

export type DeviceKind = "phone" | "computer" | "showsteward";
export interface DeviceGiven {
  publicKey: string;
  kind: DeviceKind;
}

/** A session key that works, and whose it is. */
export interface SessionFound {
  sessionId: string;
  userId: string;
  publicKey: string;
  kind: DeviceKind;
  expiresAt: number;
}

export interface SignedIn {
  sessionId: string;
  expiresAt: number;
  user: ModWho;
}

export interface SignInGiven {
  userId: string;
  keyHash: ArrayBuffer;
  /** From Twitch's validate (MV-18), which knows it; null from an ID token, which gives only the display name. */
  login: string | null;
  name: string | null;
  device: DeviceGiven;
  /** A hash of the ID token's nonce, refused if it was used before, remembered until the token's expiry. Null for MV-18. */
  once: { hash: string; until: number } | null;
}

interface Who {
  userId: string;
  login: string | null;
  name: string | null;
}

type Job = { type: "end"; channel: string; session: string; code: number };

/** What one person may do in one day (UTC). README.md, "Limits". */
const EACH_DAY = {
  /** A session lasts 12 hours, on up to 5 devices. */
  signIns: 60,

  /** Pages of the list of channels, each asking up to MODVIEW_LIMITS.channelsPage channels. ShowSteward reads it hourly. */
  lists: 500,
} as const;

type SessionRow = { id: string; key_hash: ArrayBuffer; public_key: string; kind: DeviceKind; created_at: number; expires_at: number };

const TABLES = [
  "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, key_hash BLOB NOT NULL, public_key TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS opened (session TEXT NOT NULL, channel TEXT NOT NULL, PRIMARY KEY (session, channel))",

  "CREATE TABLE IF NOT EXISTS used (hash TEXT PRIMARY KEY, until INTEGER NOT NULL)",
  OUTBOX_TABLE,
];

/** 22 letters, as modSessionIdSchema. */
const newSessionId = (): string => base64Url(crypto.getRandomValues(new Uint8Array(16)));

export class ModPerson extends DurableObject<Env> {
  /** The clock, and a moment of it as Cloudflare's alarm wants it. Tests move both (testing.ts). */
  protected now(): number {
    return Date.now();
  }
  protected alarmTime(at: number): number {
    return at;
  }

  private who(): Who | undefined {
    return this.ctx.storage.kv.get<Who>("who");
  }
  /** The channels that chose this mod, by login, as they last said: one value, so choosing somebody writes one row. */
  private chosenIn(): string[] {
    return this.ctx.storage.kv.get<string[]>("channels") ?? [];
  }
  private keepChosenIn(logins: string[]): void {
    if (logins.length > 0) this.ctx.storage.kv.put("channels", logins);
    else this.ctx.storage.kv.delete("channels");
  }
  /** Tables are made only for somebody who signs in. */
  private make(userId: string): Who {
    const who = this.who();
    if (who) return who;
    for (const table of TABLES) this.ctx.storage.sql.exec(table);
    const made = { userId, login: null, name: null };
    this.ctx.storage.kv.put("who", made);
    return made;
  }

  /**
   * The mod as the page shows them. The login comes from Twitch's validate; an ID token has only the display name,
   * which is the login in other letters for most people. When neither gives one (a display name in another alphabet),
   * the login is "id" and the user id. It is only shown: who they are is their user id. What a channel calls them is
   * never taken, as it is only that streamer's word for it.
   */
  private userOf(who: Who): ModWho {
    const guess = who.name?.toLowerCase() ?? "";
    const login = who.login ?? (modLoginSchema.safeParse(guess).success ? guess : `id${who.userId}`.slice(0, 25));
    return { userId: who.userId, login, name: who.name ?? login };
  }

  async signIn(given: SignInGiven): Promise<SignedIn | "replayed" | "too-many"> {
    const before = this.make(given.userId);
    const { sql } = this.ctx.storage;
    const now = this.now();
    if (given.once) {
      if (sql.exec("SELECT hash FROM used WHERE hash = ?", given.once.hash).toArray().length > 0) return "replayed";
    }
    if (!this.count("signIns", EACH_DAY.signIns)) return "too-many";
    if (given.once) sql.exec("INSERT INTO used (hash, until) VALUES (?, ?)", given.once.hash, given.once.until);
    const who: Who = { userId: given.userId, login: given.login ?? before.login, name: given.name ?? before.name };
    if (who.login !== before.login || who.name !== before.name) this.ctx.storage.kv.put("who", who);

    this.endExpired(now);
    // The same device signing in again: its old session goes.
    const replaced = sql.exec<{ id: string }>("DELETE FROM sessions WHERE public_key = ? RETURNING id", given.device.publicKey).toArray();
    for (const old of replaced) this.endEverywhere(old.id, MODVIEW_CLOSE.replaced);
    const sessionId = newSessionId();
    const expiresAt = now + MODVIEW_LIMITS.sessionMs;
    sql.exec(
      "INSERT INTO sessions (id, key_hash, public_key, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
      sessionId,
      given.keyHash,
      given.device.publicKey,
      given.device.kind,
      now,
      expiresAt,
    );
    // The oldest go past MODVIEW_LIMITS.devicesPerMod.
    const extra = sql
      .exec<{ id: string }>("SELECT id FROM sessions ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?", MODVIEW_LIMITS.devicesPerMod)
      .toArray();
    for (const { id } of extra) {
      sql.exec("DELETE FROM sessions WHERE id = ?", id);
      this.endEverywhere(id, MODVIEW_CLOSE.signedOut);
    }
    await this.schedule();
    return { sessionId, expiresAt, user: this.userOf(who) };
  }

  /** The session a key belongs to, if it works now. Takes the same time for each kept session. */
  check(keyHash: ArrayBuffer): SessionFound | null {
    const who = this.who();
    if (!who) return null;
    const now = this.now();
    let found: SessionRow | null = null;
    for (const row of this.ctx.storage.sql.exec<SessionRow>("SELECT * FROM sessions")) if (sameHash(row.key_hash, keyHash) && row.expires_at > now) found = row;
    return found && { sessionId: found.id, userId: who.userId, publicKey: found.public_key, kind: found.kind, expiresAt: found.expires_at };
  }

  /**
   * A channel let this session in: it is told when the session ends, and it chose this mod, so it is on their list.
   * False: the session ended while the channel was asked, so the page closes again.
   */
  opened(session: string, channel: string): boolean {
    if (!this.who()) return false;
    const { sql } = this.ctx.storage;
    if (sql.exec("SELECT id FROM sessions WHERE id = ? AND expires_at > ?", session, this.now()).toArray().length === 0) return false;
    sql.exec("INSERT OR IGNORE INTO opened (session, channel) VALUES (?, ?)", session, channel);
    this.chosenBy(channel);
    return true;
  }

  /** Signed out on one device: its pages close everywhere. False: no such session. */
  async signOut(keyHash: ArrayBuffer): Promise<boolean> {
    const found = this.check(keyHash);
    if (!found) return false;
    this.ctx.storage.sql.exec("DELETE FROM sessions WHERE id = ?", found.sessionId);
    this.endEverywhere(found.sessionId, MODVIEW_CLOSE.signedOut);
    await this.schedule();
    return true;
  }

  /**
   * A channel chose this mod: the channel's object says so, whether or not they ever signed in. False: the mod is in
   * too many channels already (MODVIEW_LIMITS.channelsPerMod).
   */
  chosenBy(channel: string): boolean {
    const logins = this.chosenIn();
    if (logins.includes(channel)) return true;
    if (logins.length >= MODVIEW_LIMITS.channelsPerMod) return false;
    this.keepChosenIn([...logins, channel].sort());
    return true;
  }

  /** Channels that no longer choose this mod, or have the mod view off: each says so, or it was found while listing them. */
  async unchosenBy(channels: readonly string[]): Promise<void> {
    const before = this.chosenIn();
    const after = before.filter((login) => !channels.includes(login));
    if (after.length === before.length) return;
    this.keepChosenIn(after);
    await this.schedule();
  }

  /**
   * One page of the channels that chose this mod, as last told, by login after `after` (MODVIEW_LIMITS.channelsPage).
   * Each is asked what is true now (routes.ts). `next`: where the next page starts, or null for the last. By login,
   * not by when, so a channel dropped from one page doesn't move the next. Null: too many today; the page that comes
   * with a sign-in (`counts` false) is counted as the sign-in. With no channel, asking stores nothing, not even a count.
   */
  channels(after: string | null, counts: boolean): { logins: string[]; next: string | null } | null {
    const all = this.chosenIn();
    if (all.length === 0) return { logins: [], next: null };
    if (counts && !this.count("lists", EACH_DAY.lists)) return null;
    const page = MODVIEW_LIMITS.channelsPage;
    const logins = all.filter((login) => login > (after ?? "")).slice(0, page + 1);
    return logins.length > page ? { logins: logins.slice(0, page), next: logins[page - 1]! } : { logins, next: null };
  }

  override async alarm(): Promise<void> {
    if (!this.who()) return this.schedule();
    const { sql } = this.ctx.storage;
    const now = this.now();
    this.endExpired(now);
    sql.exec("DELETE FROM used WHERE until <= ?", now);

    const next = await runJobs<Job>(sql, now, async (job) => {
      await this.env.MOD_CHANNELS.getByName(job.channel).endSession(job.session, job.code);
    });
    await this.schedule(next);
  }

  private today(): Today | undefined {
    return this.ctx.storage.kv.get<Today>("today");
  }
  /** One more of `what` today; false when there have been `most`. */
  private count(what: string, most: number): boolean {
    const today = counted(this.today(), this.now(), what, most);
    if (today) this.ctx.storage.kv.put("today", today);
    return today !== null;
  }

  /** Sessions past their time are deleted. Their pages close at their own time (ModChannel keeps it). */
  private endExpired(now: number): void {
    const { sql } = this.ctx.storage;
    if (sql.exec("DELETE FROM sessions WHERE expires_at <= ? RETURNING id", now).toArray().length > 0)
      sql.exec("DELETE FROM opened WHERE session NOT IN (SELECT id FROM sessions)");
  }

  /** Every page of this session closes, in each channel it was opened in. */
  private endEverywhere(session: string, code: number): void {
    const { sql } = this.ctx.storage;
    for (const { channel } of sql.exec<{ channel: string }>("DELETE FROM opened WHERE session = ? RETURNING channel", session).toArray())
      addJob(sql, { type: "end", channel, session, code } satisfies Job);
  }

  /** The next thing due, or everything deleted when nothing is left to keep. */
  protected async schedule(outboxDue: number | null = null): Promise<void> {
    const { sql } = this.ctx.storage;
    // Without a sign-in there are no tables, only the channels and the day's counts.
    const signedIn = this.who() !== undefined;
    const first = (query: string): number | null => (signedIn ? sql.exec<{ at: number | null }>(query).one().at : null);
    const waiting = signedIn && jobsWaiting(sql) > 0;
    const now = this.now();
    const today = this.today();
    const sessionsEnd = first("SELECT MIN(expires_at) AS at FROM sessions");
    const usedEnd = first("SELECT MIN(until) AS at FROM used");
    const empty = this.chosenIn().length === 0 && sessionsEnd === null && usedEnd === null && !waiting;
    if (empty && today?.day !== dayOf(now)) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    const due = [outboxDue ?? (waiting ? now : null), empty && today ? endOfDay(today.day) : null, sessionsEnd, usedEnd].filter(
      (at): at is number => at !== null,
    );
    if (due.length === 0) return;
    // An earlier alarm is left alone and works it out again: each one set is a row written.
    const at = this.alarmTime(Math.min(...due));
    const set = await this.ctx.storage.getAlarm();
    if (set === null || at < set) await this.ctx.storage.setAlarm(at);
  }
}
