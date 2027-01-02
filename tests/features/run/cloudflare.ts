/**
 * What the relay's own code (apps/relay) runs on at Cloudflare, as far as the mod view uses it, in this process and on the scenario's
 * clock: its objects, with their storage, their one alarm and their connections. Cloudflare's own workerd (apps/relay/src/local) is
 * another program with a clock of its own, which no scenario could move or wait for. vitest.config.ts gives this for "cloudflare:workers".
 */
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Clock, Schedule } from "../../../packages/core/src/ports/index.js";

const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;
/** No reason given, and a line that just went dead. */
const NO_CODE = 1005;
export const LOST = 1006;

export interface Hears {
  message(text: string): void;
  closed(code: number, reason: string): void;
}
/** One end of a connection. What is said on it is heard a turn later, in order, and what came before anybody listened is kept. */
export class End {
  readyState = OPEN;
  tags: readonly string[] = [];
  private other: End | null = null;
  private hears: Hears | null = null;
  private readonly early: ((hears: Hears) => void)[] = [];
  private attachment: unknown = null;

  static pair(): [End, End] {
    const [one, two] = [new End(), new End()];
    one.other = two;
    two.other = one;
    return [one, two];
  }
  /** Cloudflare wants this before an end is used; here it can be used as it is. */
  accept(): void {}
  listen(hears: Hears): void {
    this.hears = hears;
    for (const each of this.early.splice(0)) each(hears);
  }
  private gives(what: (hears: Hears) => void): void {
    if (this.hears) what(this.hears);
    else this.early.push(what);
  }
  send(text: string): void {
    if (this.readyState !== OPEN) throw new TypeError("Can't call WebSocket send() after close().");
    const { other } = this;
    setImmediate(() => {
      if (other && other.readyState < CLOSED) other.gives((hears) => hears.message(text));
    });
  }
  close(code = NO_CODE, reason = ""): void {
    if (this.readyState >= CLOSING) return;
    this.readyState = CLOSING;
    const { other } = this;
    setImmediate(() => other?.ends(code, reason));
  }
  private ends(code: number, reason: string): void {
    if (this.readyState === CLOSED) return;
    const answers = this.readyState === OPEN;
    this.readyState = CLOSED;
    this.gives((hears) => hears.closed(code, reason));
    const { other } = this;
    if (answers) setImmediate(() => other?.ends(code, reason));
  }
  /** The line goes dead, with no word to either end. */
  drop(): void {
    this.ends(LOST, "");
    this.other?.ends(LOST, "");
  }
  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }
  deserializeAttachment(): unknown {
    return structuredClone(this.attachment);
  }
}

type Row = Record<string, unknown>;
/** Bytes are an ArrayBuffer at Cloudflare. */
const asThere = (value: unknown): unknown => (value instanceof Uint8Array ? value.slice().buffer : value);
const asHere = (value: unknown): never => (value instanceof ArrayBuffer ? new Uint8Array(value) : value) as never;

class Storage {
  private db = new DatabaseSync(":memory:");
  private readonly values = new Map<string, unknown>();
  private alarm: { at: number; cancel: () => void } | null = null;
  constructor(
    private readonly time: { clock: Clock; schedule: Schedule },
    private readonly rings: () => void,
  ) {}

  readonly kv = {
    get: (key: string): unknown => structuredClone(this.values.get(key)),
    put: (key: string, value: unknown): void => void this.values.set(key, structuredClone(value)),
    delete: (key: string): boolean => this.values.delete(key),
  };
  readonly sql = {
    exec: (query: string, ...given: unknown[]) => {
      const rows = this.db
        .prepare(query)
        .all(...given.map(asHere))
        .map((row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, asThere(value)])));
      return {
        toArray: (): Row[] => rows,
        one: (): Row => {
          if (rows.length !== 1) throw new Error(`Expected exactly one result from SQL query, but got ${rows.length}`);
          return rows[0]!;
        },
        [Symbol.iterator]: () => rows[Symbol.iterator](),
      };
    },
  };
  getAlarm(): Promise<number | null> {
    return Promise.resolve(this.alarm?.at ?? null);
  }
  setAlarm(at: number): Promise<void> {
    this.alarm?.cancel();
    const cancel = this.time.schedule(
      () => {
        this.alarm = null;
        this.rings();
      },
      Math.max(0, at - this.time.clock.now().getTime()),
    );
    this.alarm = { at, cancel };
    return Promise.resolve();
  }
  deleteAlarm(): Promise<void> {
    this.alarm?.cancel();
    this.alarm = null;
    return Promise.resolve();
  }
  deleteAll(): Promise<void> {
    this.values.clear();
    this.db.close();
    this.db = new DatabaseSync(":memory:");
    return Promise.resolve();
  }
  /** Everything there is in it now: its values, and each table that has a row. */
  all(): Record<string, unknown> {
    const names = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
    const tables = names.map(({ name }) => [name, this.db.prepare(`SELECT * FROM "${name}"`).all()] as const);
    return { ...Object.fromEntries(this.values), ...Object.fromEntries(tables.filter(([, rows]) => rows.length > 0)) };
  }
}

interface Runs {
  fetch(request: Request): Promise<Response>;
  alarm?(): Promise<void>;
  webSocketMessage?(socket: End, message: string): Promise<void>;
  webSocketClose?(socket: End): Promise<void>;
}
class State {
  readonly storage: Storage;
  object: Runs | null = null;
  private readonly sockets = new Set<End>();
  private answersItself: { request: string; response: string } | null = null;
  constructor(time: { clock: Clock; schedule: Schedule }) {
    this.storage = new Storage(time, () => void this.object?.alarm?.());
  }
  acceptWebSocket(socket: End, tags: readonly string[] = []): void {
    socket.tags = tags;
    this.sockets.add(socket);
    socket.listen({
      message: (text) => {
        if (text === this.answersItself?.request) socket.send(this.answersItself.response);
        else void this.object?.webSocketMessage?.(socket, text);
      },
      closed: () => {
        this.sockets.delete(socket);
        void this.object?.webSocketClose?.(socket);
      },
    });
  }
  getWebSockets(tag?: string): End[] {
    return [...this.sockets].filter(({ tags }) => tag === undefined || tags.includes(tag));
  }
  setWebSocketAutoResponse(pair: { request: string; response: string }): void {
    this.answersItself = pair;
  }
  waitUntil(work: Promise<unknown>): void {
    void work;
  }
}

/** What the relay's classes extend. */
export class DurableObject<Env = unknown> {
  constructor(
    protected readonly ctx: State,
    protected readonly env: Env,
  ) {}
}

/** One kind of object, each by its name, as `env.MOD_CHANNELS` is: asked from outside, everything goes as a copy and takes a turn. */
export class Objects {
  private readonly made = new Map<string, State>();
  constructor(
    private readonly kind: new (ctx: never, env: never) => unknown,
    private readonly env: () => unknown,
    private readonly time: { clock: Clock; schedule: Schedule },
  ) {}
  private state(name: string): State {
    let state = this.made.get(name);
    if (!state) {
      this.made.set(name, (state = new State(this.time)));
      state.object = new this.kind(state as never, this.env() as never) as Runs;
    }
    return state;
  }
  getByName(name: string): unknown {
    const object = this.state(name).object as unknown as Record<string, (...args: unknown[]) => unknown>;
    return new Proxy(object, {
      get:
        (_, method: string) =>
        async (...args: unknown[]): Promise<unknown> => {
          try {
            return method === "fetch" ? await object.fetch!(...args) : structuredClone(await object[method]!(...structuredClone(args)));
          } catch (err) {
            // The relay answers "cannot do that just now" and nothing more: what went wrong is said here.
            console.error(`In the relay's ${this.kind.name}, ${method}:`, err);
            throw err;
          }
        },
    });
  }
  /** What one of them keeps: nothing at all for one that was never asked. */
  keeps(name: string): Record<string, unknown> {
    return this.made.get(name)?.storage.all() ?? {};
  }
  /** Written in there by whoever runs it, past its own code. */
  puts(name: string, table: string, row: Record<string, unknown>): void {
    const columns = Object.keys(row);
    this.state(name).storage.sql.exec(`INSERT INTO "${table}" (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...Object.values(row));
  }
  /** How many connections of one of them are open. */
  lines(name: string, tag: string): number {
    return this.made.get(name)?.getWebSockets(tag).length ?? 0;
  }
  get names(): string[] {
    return [...this.made.keys()];
  }
  /** Every connection goes dead, as when nobody can reach it. */
  drop(tag: string): void {
    for (const state of this.made.values()) for (const socket of state.getWebSockets(tag)) socket.drop();
  }
}

/** What the relay's code finds in a Worker and not here. Gives back how it was. */
export function asInAWorker(): () => void {
  const here = globalThis as unknown as Record<string, unknown>;
  const was = { Response, WebSocketPair: here.WebSocketPair, WebSocketRequestResponsePair: here.WebSocketRequestResponsePair };
  here.WebSocketPair = function WebSocketPair() {
    const [client, server] = End.pair();
    return { 0: client, 1: server };
  };
  here.WebSocketRequestResponsePair = class {
    constructor(
      readonly request: string,
      readonly response: string,
    ) {}
  };
  // Cloudflare's own, beside the rest of crypto.subtle.
  Object.assign(crypto.subtle, { timingSafeEqual });
  // Node's own refuses 101, which only a Worker answers with.
  here.Response = new Proxy(Response, {
    construct(of, [body, init]: [ConstructorParameters<typeof Response>[0], (ResponseInit & { webSocket?: End }) | undefined], made) {
      if (init?.status !== 101) return Reflect.construct(of, [body, init], made) as object;
      const answer = Reflect.construct(of, [null, { ...init, status: 200 }], made) as object;
      return Object.defineProperties(answer, { status: { value: 101 }, webSocket: { value: init.webSocket } });
    },
  });
  return () => void Object.assign(here, was);
}
