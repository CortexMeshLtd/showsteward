/**
 * What one Twitch account has here for donations: its installs, and how much they may store between them in a day.
 *
 * Anybody can ask for an install and send it pretend donations, and the rows those write come out of what everybody
 * shares (README.md, "Limits"). So an install is made only for somebody Twitch vouches for (index.ts), and all of one
 * account's installs share one allowance: making more of them, or removing them and starting again, gets nobody more.
 *
 * An install asks for its share a block at a time (install.ts), so this is asked once for every BLOCK messages and not
 * for each. One object for each account, named after its Twitch user id. Nothing about donors is ever here.
 */
import { DurableObject } from "cloudflare:workers";
import { RELAY_LIMITS, type RelayService } from "@showsteward/protocol/relay";
import { counted, countOf, dayOf, endOfDay, type Today } from "./budget.js";
import type { Env } from "./env.js";

/** Messages an install may store before it asks again. What it has over at midnight is lost to the day before. */
export const BLOCK = 50;

interface Made {
  id: string;
  service: RelayService;
}

export class DonationAccount extends DurableObject<Env> {
  /** The clock, and a moment of it as Cloudflare's alarm wants it. Tests move both (testing.ts). */
  protected now(): number {
    return Date.now();
  }
  protected alarmTime(at: number): number {
    return at;
  }

  /**
   * One more install, or null when there have been too many today. `over`: the oldest ones this leaves no room for,
   * to be removed. A service sends to the newest link the streamer gave it, so those are the ones out of use.
   */
  async add(id: string, service: RelayService): Promise<{ over: string[] } | null> {
    const today = counted(this.today(), this.now(), "installs", RELAY_LIMITS.installsEachDay);
    if (!today) return null;
    const made = [...this.made(), { id, service }];
    this.ctx.storage.kv.put("today", today);
    this.ctx.storage.kv.put("made", made);
    await this.schedule();
    return {
      over: made
        .filter((one) => one.service === service)
        .slice(0, -RELAY_LIMITS.installsOfAKind)
        .map((one) => one.id),
    };
  }

  /** The install is gone. */
  async forget(id: string): Promise<void> {
    const made = this.made();
    const left = made.filter((one) => one.id !== id);
    if (left.length === made.length) return;
    if (left.length > 0) this.ctx.storage.kv.put("made", left);
    else this.ctx.storage.kv.delete("made");
    await this.schedule();
  }

  /** How many more messages one of its installs may store now: BLOCK, or what is left of the day. */
  async allow(): Promise<number> {
    const left = RELAY_LIMITS.storedEachDay - countOf(this.today(), this.now(), "messages");
    const more = Math.min(BLOCK, left);
    const today = more > 0 ? counted(this.today(), this.now(), "messages", RELAY_LIMITS.storedEachDay, more) : null;
    if (!today) return 0;
    this.ctx.storage.kv.put("today", today);
    await this.schedule();
    return more;
  }

  override async alarm(): Promise<void> {
    if (this.made().length > 0) return;
    if (this.today()?.day === dayOf(this.now())) return this.schedule();
    await this.ctx.storage.deleteAll();
  }

  private made(): Made[] {
    return this.ctx.storage.kv.get<Made[]>("made") ?? [];
  }
  private today(): Today | undefined {
    return this.ctx.storage.kv.get<Today>("today");
  }

  /** With no install left, only the day's counts are here, and they go when the day is over. */
  protected async schedule(): Promise<void> {
    const today = this.today();
    if (this.made().length > 0 || !today || (await this.ctx.storage.getAlarm()) !== null) return;
    await this.ctx.storage.setAlarm(this.alarmTime(endOfDay(today.day)));
  }
}
