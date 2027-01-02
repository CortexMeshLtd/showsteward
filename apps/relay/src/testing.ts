/**
 * The relay with a clock the tests can move, and a look at what is stored. Only src/local loads it;
 * index.ts does not, so none of this is part of what goes online.
 */
import { DonationAccount as RealDonationAccount } from "./account.js";
import type { Env } from "./env.js";
import relay from "./index.js";
import { Install as RealInstall } from "./install.js";
import { ModChannel as RealModChannel } from "./modview/channel.js";
import { ModPerson as RealModPerson } from "./modview/person.js";
import { SoundsPage as RealSoundsPage } from "./sounds.js";

export { TicketKey } from "./modview/ticket-key.js";

/** The moment a test holds the clock at (`now` in local/index.ts), or null for the real clock. local/index.ts writes it in as it bundles this. */
declare const TEST_NOW: number | null;
/** The rate limits of wrangler.jsonc, written in the same way. */
declare const TEST_LIMITS: Record<string, { simple: { limit: number; period: number } }>;
/** A key the tests can sign with in place of Throne's, which only Throne can (local/index.ts), or null for Throne's own. */
declare const TEST_THRONE_KEY: string | null;
const realNow = Date.now.bind(Date);
if (TEST_NOW !== null) Date.now = () => TEST_NOW;

/** A moment of the test's clock as Cloudflare's runtime has it: its alarms go by the computer's own clock. */
const realTime = (at: number): number => (TEST_NOW === null ? at : at - TEST_NOW + realNow());

/** With the clock held, the limits count by it too: Cloudflare's own start afresh with every real minute. */
const counts = new Map<string, number>();
function limited(env: Env): Env {
  if (TEST_NOW === null) return env;
  const limits = Object.entries(TEST_LIMITS).map(([name, { simple }]) => {
    const limit = ({ key }: { key: string }): Promise<{ success: boolean }> => {
      const counted = `${name} ${Math.floor(Date.now() / (simple.period * 1000))} ${key}`;
      const count = (counts.get(counted) ?? 0) + 1;
      counts.set(counted, count);
      return Promise.resolve({ success: count <= simple.limit });
    };
    return [name, { limit }] as const;
  });
  return { ...env, ...Object.fromEntries(limits) };
}

/** In storage, so it outlives the object being put to sleep. Left out of testLook. */
const AHEAD = "test-clock-ahead";

const hex = (_key: string, value: unknown): unknown =>
  value instanceof ArrayBuffer ? [...new Uint8Array(value)].map((byte) => byte.toString(16).padStart(2, "0")).join("") : value;

export class Install extends RealInstall {
  private readonly born = crypto.randomUUID();

  protected override now(): number {
    return Date.now() + this.ahead();
  }
  protected override alarmTime(at: number): number {
    return realTime(at - this.ahead());
  }
  protected override throneKey(): string {
    return TEST_THRONE_KEY ?? super.throneKey();
  }
  private ahead(): number {
    return this.ctx.storage.kv.get<number>(AHEAD) ?? 0;
  }

  /** Moves the clock on. The alarm goes off by itself if its time has come. */
  async testPass(ms: number): Promise<void> {
    this.ctx.storage.kv.put(AHEAD, this.ahead() + ms);
    await this.ctx.storage.deleteAlarm();
    await this.schedule();
  }

  /** Everything this object has stored, as the `Look` in local/index.ts. Hashes are shown as hex. */
  async testLook(): Promise<string> {
    const { kv, sql } = this.ctx.storage;
    const tables = sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map((table) => table.name)
      .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_"));
    return JSON.stringify(
      {
        born: this.born,
        kept: Object.fromEntries([...kv.list()].filter(([key]) => key !== AHEAD)),
        tables,
        held: tables.includes("held") ? sql.exec("SELECT * FROM held ORDER BY seq").toArray() : [],
        alarm: await this.ctx.storage.getAlarm(),
        sockets: this.ctx.getWebSockets().length,
      },
      hex,
    );
  }
}

/** One Twitch account's installs and counts, with a clock the tests can move. */
export class DonationAccount extends RealDonationAccount {
  /** How often it was asked for more messages. */
  private asks = 0;
  override allow(): Promise<number> {
    this.asks++;
    return super.allow();
  }

  protected override now(): number {
    return Date.now() + this.ahead();
  }
  protected override alarmTime(at: number): number {
    return realTime(at - this.ahead());
  }
  private ahead(): number {
    return this.ctx.storage.kv.get<number>(AHEAD) ?? 0;
  }
  async testPass(ms: number): Promise<void> {
    this.ctx.storage.kv.put(AHEAD, this.ahead() + ms);
    await this.ctx.storage.deleteAlarm();
    await this.schedule();
  }
  /** As if this many messages had been stored today. */
  testSpend(messages: number): void {
    const today = this.ctx.storage.kv.get<{ day: number; counts: Record<string, number> }>("today")!;
    this.ctx.storage.kv.put("today", { ...today, counts: { ...today.counts, messages: (today.counts.messages ?? 0) + messages } });
  }
  /** As the `AccountLook` in local/index.ts. */
  async testLook(): Promise<string> {
    const { kv } = this.ctx.storage;
    return JSON.stringify({
      kept: Object.fromEntries([...kv.list()].filter(([key]) => key !== AHEAD)),
      alarm: await this.ctx.storage.getAlarm(),
      asks: this.asks,
    });
  }
}

/** The same for one channel's list page. */
export class SoundsPage extends RealSoundsPage {
  /** How often the list was asked for: a limit that works is one that never gets this far. */
  private reads = 0;
  override read(): ReturnType<RealSoundsPage["read"]> {
    this.reads++;
    return super.read();
  }

  protected override now(): number {
    return Date.now() + this.ahead();
  }
  protected override alarmTime(at: number): number {
    return realTime(at - this.ahead());
  }
  private ahead(): number {
    return this.ctx.storage.kv.get<number>(AHEAD) ?? 0;
  }

  async testPass(ms: number): Promise<void> {
    this.ctx.storage.kv.put(AHEAD, this.ahead() + ms);
    if ((await this.ctx.storage.getAlarm()) === null) return;
    await this.ctx.storage.deleteAlarm();
    await this.schedule();
  }

  /** As the `SoundsLook` in local/index.ts. */
  async testLook(): Promise<string> {
    const { kv } = this.ctx.storage;
    return JSON.stringify(
      { kept: Object.fromEntries([...kv.list()].filter(([key]) => key !== AHEAD)), alarm: await this.ctx.storage.getAlarm(), reads: this.reads },
      hex,
    );
  }
}

/** Every table of a mod view object, whole, with hashes as hex (ModLook in local/index.ts). */
function everything(storage: DurableObjectStorage): Record<string, unknown[]> {
  const tables = storage.sql
    .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .toArray()
    .map((table) => table.name)
    .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_"));
  return Object.fromEntries(tables.map((name) => [name, storage.sql.exec(`SELECT * FROM ${name}`).toArray()]));
}

/** One channel's mod view, with a clock the tests can move. */
export class ModChannel extends RealModChannel {
  protected override now(): number {
    return Date.now() + this.ahead();
  }
  protected override alarmTime(at: number): number {
    return realTime(at - this.ahead());
  }
  private ahead(): number {
    return this.ctx.storage.kv.get<number>(AHEAD) ?? 0;
  }
  async testPass(ms: number): Promise<void> {
    this.ctx.storage.kv.put(AHEAD, this.ahead() + ms);
    await this.ctx.storage.deleteAlarm();
    await this.schedule();
  }
  async testLook(): Promise<string> {
    const { kv } = this.ctx.storage;
    const sockets = (tag: string): number => this.ctx.getWebSockets(tag).filter((socket) => socket.readyState === WebSocket.OPEN).length;
    return JSON.stringify(
      {
        kept: Object.fromEntries([...kv.list()].filter(([key]) => key !== AHEAD)),
        tables: everything(this.ctx.storage),
        alarm: await this.ctx.storage.getAlarm(),
        apps: sockets("app"),
        pages: sockets("page"),
      },
      hex,
    );
  }
}

/** One mod, with a clock the tests can move. */
export class ModPerson extends RealModPerson {
  protected override now(): number {
    return Date.now() + this.ahead();
  }
  protected override alarmTime(at: number): number {
    return realTime(at - this.ahead());
  }
  private ahead(): number {
    return this.ctx.storage.kv.get<number>(AHEAD) ?? 0;
  }
  async testPass(ms: number): Promise<void> {
    this.ctx.storage.kv.put(AHEAD, this.ahead() + ms);
    await this.ctx.storage.deleteAlarm();
    if ([...this.ctx.storage.kv.list()].some(([key]) => key !== AHEAD)) await this.schedule();
  }
  async testLook(): Promise<string> {
    const { kv } = this.ctx.storage;
    return JSON.stringify(
      {
        kept: Object.fromEntries([...kv.list()].filter(([key]) => key !== AHEAD)),
        tables: everything(this.ctx.storage),
        alarm: await this.ctx.storage.getAlarm(),
      },
      hex,
    );
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const [, what, install] = /^\/test\/(look|pass)\/([a-f0-9]{32})$/.exec(url.pathname) ?? [];
    if (what && install) {
      const stub = env.INSTALLS.getByName(install) as unknown as DurableObjectStub<Install>;
      if (what === "pass") await stub.testPass(Number(url.searchParams.get("ms")));
      return new Response(await stub.testLook());
    }
    const [, account, userId] = /^\/test\/account-(look|pass|spend)\/([0-9]{1,20})$/.exec(url.pathname) ?? [];
    if (account && userId) {
      const stub = env.DONATION_ACCOUNTS.getByName(userId) as unknown as DurableObjectStub<DonationAccount>;
      if (account === "pass") await stub.testPass(Number(url.searchParams.get("ms")));
      if (account === "spend") await stub.testSpend(Number(url.searchParams.get("messages")));
      return new Response(await stub.testLook());
    }
    const [, doing, channel] = /^\/test\/sounds-(look|pass)\/([a-z0-9_]{1,25})$/.exec(url.pathname) ?? [];
    if (doing && channel) {
      const stub = env.SOUNDS.getByName(channel) as unknown as DurableObjectStub<SoundsPage>;
      if (doing === "pass") await stub.testPass(Number(url.searchParams.get("ms")));
      return new Response(await stub.testLook());
    }
    const [, mod, kind, name] = /^\/test\/mod-(channel|person)-(look|pass)\/([a-z0-9_]{1,25})$/.exec(url.pathname) ?? [];
    if (mod && kind && name) {
      const stub = (mod === "channel" ? env.MOD_CHANNELS.getByName(name) : env.MOD_PEOPLE.getByName(name)) as unknown as DurableObjectStub<
        ModChannel | ModPerson
      >;
      if (kind === "pass") await stub.testPass(Number(url.searchParams.get("ms")));
      return new Response(await stub.testLook());
    }
    return relay.fetch(request, limited(env));
  },
} satisfies ExportedHandler<Env>;
