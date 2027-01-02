/**
 * Ports: the small interfaces Core modules take as dependencies, so each module can be tested alone.
 * Types only. Real implementations live in the module that owns them (for example `diagnostics` owns
 * the real Logger and `secrets` owns the real SecretStore); tests pass fakes.
 */
export { atWorkOn } from "./at-work.js";

/** Structured logging. `fields` must never carry tokens or personal data; `diagnostics` also redacts. */
export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
  /** A logger that adds `scope` (a module name such as "settings") to every entry. */
  child(scope: string): Logger;
}

/** Time, so tests can control it. */
export interface Clock {
  now(): Date;
  /** Milliseconds that only ever go forward, for measuring waits. Setting the computer's clock does not move it. */
  steady?(): number;
}

/** Secrets (tokens, keys) by name. Values never go to settings files or logs. */
export interface SecretStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

/** One outgoing HTTP request. `body` is already encoded (form or JSON); set the content type in `headers`. */
export interface HttpRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

/** The answer. Any status is an answer; only a failure to get one (network, timeout) rejects. */
export interface HttpResponse {
  status: number;
  /** Header names in lower case. */
  headers: Record<string, string>;
  body: string;
}

/**
 * HTTP to outside services (Twitch, later others), so tests use a fake service and never the network.
 * Implementations must not log request or response bodies: they carry tokens.
 */
export interface HttpClient {
  request(request: HttpRequest): Promise<HttpResponse>;
}

/** What a client WebSocket reports. Text frames only; binary frames are dropped. */
export interface WebSocketEvents {
  onOpen(): void;
  onMessage(text: string): void;
  /**
   * Fires exactly once, also when the connection never opened, and also after close() was called.
   * `code` is 1006 when the connection dropped without a close frame.
   */
  onClose(code: number, reason: string): void;
}

/** An open (or opening) client WebSocket. Receive-only: Twitch's event service forbids sending. */
export interface WebSocketLink {
  close(code?: number, reason?: string): void;
}

/**
 * Opens a client WebSocket to an outside service (Twitch's event service), so tests use a fake
 * server and never the network. Never throws: a failure to connect arrives as onClose.
 */
export type WebSocketConnect = (url: string, events: WebSocketEvents) => WebSocketLink;

/** Runs `run` once after `ms`. Returns a function that cancels it. Tests pass a fake that follows a fake clock. */
export type Schedule = (run: () => void, ms: number) => () => void;

/** A logger that discards everything. For tests and for modules created without logging. */
export const silentLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return silentLogger;
  },
};

/** The real clock. */
export const systemClock: Clock = { now: () => new Date(), steady: () => performance.timeOrigin + performance.now() };

/**
 * Milliseconds for measuring a wait (a cooldown, the gap between alerts), never for showing a time:
 * setting the computer's clock back does not make a wait longer. A clock with no steady time of its
 * own is followed, and held still while it is behind where it has been.
 */
export function steadyNow(clock: Clock): () => number {
  if (clock.steady) return () => (clock.steady as () => number)();
  let offset = 0;
  let last = -Infinity;
  return () => {
    const wall = clock.now().getTime();
    if (wall + offset < last) offset = last - wall;
    last = wall + offset;
    return last;
  };
}

/** The real timer. Unref'd: a pending timer never keeps the process alive on its own. */
export const systemSchedule: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms);
  timer.unref();
  return () => clearTimeout(timer);
};

/** The longest wait a real timer takes (about 24 days): asked for a longer one, it ends at once. */
const LONGEST_WAIT_MS = 2 ** 31 - 1;

/**
 * Runs `run` once `now()` has reached `at`, for what is looked up by the clock when it runs. A timer can end a
 * millisecond before the clock says so, and more when the PC's clock is corrected meanwhile: what is due then looks as if
 * it isn't yet, and nothing would ask again (lesson 292). So it looks at the clock, and waits for the
 * rest. Returns a function that cancels it.
 */
export function scheduleAt(schedule: Schedule, now: () => number, at: number, run: () => void): () => void {
  let cancel: () => void = () => undefined;
  const wait = (): void => {
    cancel = schedule(() => (now() < at ? wait() : run()), Math.min(Math.max(0, at - now()), LONGEST_WAIT_MS));
  };
  wait();
  return () => cancel();
}
