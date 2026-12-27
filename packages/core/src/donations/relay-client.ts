/**
 * Talking to ShowSteward's relay (protocol relay.ts; decision records 8 and 51): making and removing
 * an install, changing its link, and the feed of what it held and what arrives.
 *
 * - Keys are only ever sent as a header, and only to the relay: redirects are not followed, and a link
 *   that does not point at the relay is refused.
 * - Errors carry what went wrong, never an address or a key.
 * - The feed hands each event over in order and acknowledges it only once `onEvent` has resolved, so
 *   the relay never deletes what is not safely here. One that failed is tried again by itself, and
 *   nothing after it is acknowledged until it has worked (an ack covers everything up to its number).
 */
import {
  RELAY_CLOSE,
  RELAY_LIMITS,
  RELAY_PROTOCOL,
  RELAY_URL,
  relayInstallSchema,
  relayLinkSchema,
  relayMessageSchema,
  type RelayLink,
  type RelayService,
} from "@showsteward/protocol";
import WebSocket from "ws";
import { steadyNow, type Clock, type Logger, type Schedule } from "../ports/index.js";

export interface RelayKeys {
  install: string;
  readKey: string;
}

export type RelayFailure =
  /** This copy of ShowSteward may not contact the relay. */
  | "off"
  /** No answer: no connection, or too slow. Whether it was done is not known. */
  | "no-answer"
  /** 429. */
  | "busy"
  /** 429, and not before tomorrow. */
  | "busy-today"
  /** A new install only: no Twitch sign-in to send, or Twitch doesn't take it as this copy's. */
  | "no-twitch"
  /** A new install only: the relay couldn't ask Twitch. */
  | "twitch-away"
  /** 401, 403, 404 or 410: the relay doesn't know this install, or not with this key. */
  | "unknown-install"
  /** It answered with an error, or with something that is not what was asked for. */
  | "server";

export class RelayError extends Error {
  readonly failure: RelayFailure;
  constructor(failure: RelayFailure) {
    super(`Relay call failed: ${failure}`);
    this.name = "RelayError";
    this.failure = failure;
  }
}

export const relayFailureOf = (err: unknown): RelayFailure => (err instanceof RelayError ? err.failure : "server");

export interface RelayApi {
  /**
   * Throws RelayError. `twitchToken`: the streamer's Twitch access token, which the relay asks Twitch about and forgets; an
   * install belongs to a Twitch account, so nobody can make them by the thousand (decision record 86). The answer holds the whole link for Ko-fi, or for Patreon or Fourthwall when `service`
   * says so (decision record 65). `publicKey`: what messages are sealed with (sealed.ts).
   */
  register(publicKey: string, twitchToken: string, service?: RelayService): Promise<RelayKeys & { link: string }>;
  /** Patreon and Fourthwall: the key their webhook is signed with, so the relay can check it. Throws RelayError. */
  setWebhookKey(keys: RelayKeys, secret: string): Promise<void>;
  newLink(keys: RelayKeys): Promise<RelayLink>;
  /** Resolves once nothing is held for it there, also when the relay did not know it any more. */
  remove(keys: RelayKeys): Promise<void>;
  /** Where the feed connects; null when the relay may not be contacted. */
  readonly feedUrl: string | null;
}

const CALL_TIMEOUT_MS = 10_000;
/** The relay's answers are a few hundred bytes. */
const MAX_ANSWER_BYTES = 16 * 1024;
/** One event: a webhook at its largest, as JSON. */
const MAX_MESSAGE_BYTES = 4 * RELAY_LIMITS.maxBodyBytes;

const bearer = (keys: RelayKeys): Record<string, string> => ({ authorization: `Bearer ${keys.install}.${keys.readKey}` });

async function readAnswer(response: Response): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > MAX_ANSWER_BYTES) throw new RelayError("server");
      parts.push(part);
    }
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
  } catch {
    throw new RelayError("server");
  }
}

export function createRelayApi(relay: "on" | "off" | { fake: string }, doFetch: typeof fetch = fetch): RelayApi {
  const base = relay === "off" ? null : relay === "on" ? RELAY_URL : relay.fake;

  async function call(method: "POST" | "PUT" | "DELETE", path: string, who: RelayKeys | { twitch: string }, body?: object): Promise<Response> {
    if (base === null) throw new RelayError("off");
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, {
        method,
        headers: { ...("twitch" in who ? { authorization: `Twitch ${who.twitch}` } : bearer(who)), ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
    } catch {
      throw new RelayError("no-answer");
    }
    if (response.ok) return response;
    await response.body?.cancel().catch(() => undefined);
    // A minute, or the day's count of something (an hour or more).
    if (response.status === 429) throw new RelayError(Number(response.headers.get("retry-after")) > 600 ? "busy-today" : "busy");
    if ("twitch" in who && [401, 403].includes(response.status)) throw new RelayError("no-twitch");
    if ("twitch" in who && response.status === 502) throw new RelayError("twitch-away");
    throw new RelayError([401, 403, 404, 410].includes(response.status) ? "unknown-install" : "server");
  }

  async function json(path: string, who: RelayKeys | { twitch: string }, body?: object): Promise<unknown> {
    const response = await call("POST", path, who, body);
    try {
      return await readAnswer(response);
    } catch (err) {
      throw err instanceof RelayError ? err : new RelayError("no-answer");
    }
  }

  /** What is shown to be pasted into Ko-fi must be the relay's own address. */
  const onRelay = (link: string): string => {
    if (base === null || new URL(link).origin !== new URL(base).origin) throw new RelayError("server");
    return link;
  };

  return {
    feedUrl: base === null ? null : `${base.replace(/^http/, "ws")}/v1/events`,

    async register(publicKey, twitchToken, service) {
      const made = relayInstallSchema.safeParse(
        await json("/v1/installs", { twitch: twitchToken }, service && service !== "kofi" ? { publicKey, service } : { publicKey }),
      );
      if (!made.success) throw new RelayError("server");
      return { ...made.data, link: onRelay(made.data.link) };
    },

    async newLink(keys) {
      const made = relayLinkSchema.safeParse(await json("/v1/links", keys));
      if (!made.success) throw new RelayError("server");
      return { ...made.data, link: onRelay(made.data.link) };
    },

    async setWebhookKey(keys, secret) {
      const response = await call("PUT", "/v1/webhook-key", keys, { secret });
      await response.body?.cancel().catch(() => undefined);
    },

    async remove(keys) {
      try {
        const response = await call("DELETE", "/v1/installs", keys);
        await response.body?.cancel().catch(() => undefined);
      } catch (err) {
        if (relayFailureOf(err) !== "unknown-install") throw err;
      }
    },
  };
}

// ---------------------------------------------------------------- the feed

/** Waits before each new try after the feed is lost; the last repeats. Each is spread by a third, so a relay that comes back is not met by everyone at once. */
export const RELAY_WAITS_MS: readonly number[] = [1_000, 2_000, 5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
/** The feed has to last this long for the waits to start again from the first. */
const STEADY_AFTER_MS = 30_000;
/** After a refusal that only a new link or an update puts right, it is still asked again this often: a refusal needs an end (lesson 15). */
export const REFUSED_AGAIN_MS = 30 * 60_000;
const HANDSHAKE_MS = 10_000;
/** No hello, or no answer to a ping, for this long: the connection is dead. */
const SILENCE_MS = 15_000;
const KEEP_AGAIN_MS = 15_000;
/** The relay says why it closes at once, but may leave the line open: `ws` would wait 30 s before passing the reason on. */
const CLOSE_MS = 1_000;
/** `closeTimeout` is missing from the types of `ws`. */
type SocketOptions = WebSocket.ClientOptions & { closeTimeout: number };

/** Why the feed stopped. Only "replaced" is never tried again by itself: that would take it back from the other copy. */
export type FeedRefusal = "wrong-key" | "removed" | "replaced" | "too-new";

const REFUSALS: Readonly<Record<number, FeedRefusal>> = {
  [RELAY_CLOSE.wrongKey]: "wrong-key",
  [RELAY_CLOSE.replaced]: "replaced",
  [RELAY_CLOSE.removed]: "removed",
};

export interface RelayEvent {
  seq: number;
  sealed: string;
  /** When the relay received it, by this PC's clock. */
  at: number;
  /** The same by the relay's, to be compared with other times of the relay's. */
  receivedAt: number;
}

export interface FeedState {
  /** The relay's last answer. "idle": not asked yet. */
  relay: "idle" | "online" | "offline";
  refused: FeedRefusal | null;
  /** The last time the relay said anything. */
  heardAt: number | null;
  offlineSince: number | null;
}

export interface RelayFeed {
  start(keys: RelayKeys): void;
  stop(): void;
  /** Tries now, also after a refusal. */
  retry(): void;
  /** The real sender is known from now on: the relay is told, now or when it next connects. */
  tellSender(): void;
  state(): FeedState;
}

export interface RelayFeedDeps {
  url: string | null;
  /** Resolves once the event is dealt with for good; only then may the relay delete it. */
  onEvent(event: RelayEvent): Promise<void>;
  /** The relay dropped this many before they could be collected. */
  onMissed(count: number): void;
  /** The relay refused this many that were not from `sender`; the last one at this time by its clock. */
  onTurnedAway(count: number, at: number): void;
  /** Which sender is the real one (senderOf); null while it is not known. */
  sender(): string | null;
  onChange(): void;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  random?: () => number;
}

/** A time by another clock, as this PC's clock has it. `theirNow` is what the other clock said at `now`. */
export const onThisClock = (theirs: number, theirNow: number, now: number): number => now - (theirNow - theirs);

export function createRelayFeed(deps: RelayFeedDeps): RelayFeed {
  const log = deps.logger;
  const random = deps.random ?? Math.random;
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);

  let keys: RelayKeys | null = null;
  /** Goes up with every connection and every stop: anything from an earlier one is ignored. */
  let turn = 0;
  let socket: WebSocket | null = null;
  let tries = 0;
  let state: FeedState = { relay: "idle", refused: null, heardAt: null, offlineSince: null };
  /** Steady time the relay was last heard, in this run; null until it has been. */
  let lastHeard: number | null = null;
  const timers = new Map<"again" | "ping" | "silence" | "keep", () => void>();

  const cancel = (name: "again" | "ping" | "silence" | "keep"): void => {
    timers.get(name)?.();
    timers.delete(name);
  };
  const later = (name: "again" | "ping" | "silence" | "keep", ms: number, run: () => void): void => {
    cancel(name);
    timers.set(
      name,
      deps.schedule(() => {
        timers.delete(name);
        run();
      }, ms),
    );
  };
  const set = (change: Partial<FeedState>): void => {
    state = { ...state, ...change };
    deps.onChange();
  };

  let greeted = false;
  function tellSender(): void {
    const sender = deps.sender();
    if (sender !== null && greeted && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "sender", sender }));
  }

  /** Lets go of the connection, if any, and everything that belonged to it. */
  function drop(): void {
    turn++;
    for (const name of ["again", "ping", "silence", "keep"] as const) cancel(name);
    const old = socket;
    socket = null;
    greeted = false;
    old?.terminate();
  }

  function again(): void {
    const base = RELAY_WAITS_MS[Math.min(tries, RELAY_WAITS_MS.length - 1)] ?? 300_000;
    tries++;
    later("again", Math.round(base * (1 + (random() - 0.5) * 0.66)), connect);
  }

  function refuse(why: FeedRefusal): void {
    drop();
    log.warn("the relay won't give this copy its donations", { why });
    set({ refused: why, relay: "online", offlineSince: null });
    if (why !== "replaced") later("again", REFUSED_AGAIN_MS, connect);
  }

  function connect(): void {
    drop();
    if (!keys || deps.url === null) return;
    const mine = turn;
    const opened = steady();
    const options: SocketOptions = {
      headers: bearer(keys),
      handshakeTimeout: HANDSHAKE_MS,
      closeTimeout: CLOSE_MS,
      perMessageDeflate: false,
      maxPayload: MAX_MESSAGE_BYTES,
    };
    const ws = new WebSocket(deps.url, options);
    socket = ws;
    const current = (): boolean => mine === turn;
    /** How far the relay's clock is ahead of this one's; null when it does not say. */
    let ahead: number | null = null;
    let heldLeft = 0;
    /** Nothing held now can have arrived before this: the relay was heard in this run, and gave what it had then. */
    const heardBefore = lastHeard;

    let work: Promise<void> = Promise.resolve();
    /** Handed over and not kept yet, by number. */
    const unkept = new Map<number, RelayEvent>();
    let newest = 0;
    let acked = 0;

    const ack = (): void => {
      const upTo = unkept.size === 0 ? newest : Math.min(newest, Math.min(...unkept.keys()) - 1);
      if (upTo <= acked || !current() || ws.readyState !== WebSocket.OPEN) return;
      acked = upTo;
      ws.send(JSON.stringify({ type: "ack", seq: upTo }));
    };

    const keep = async (event: RelayEvent): Promise<void> => {
      if (!current()) return;
      try {
        await deps.onEvent(event);
        unkept.delete(event.seq);
      } catch (err) {
        log.warn("an event from the relay could not be kept; trying again", { reason: err instanceof Error ? err.message : "unknown" });
        unkept.set(event.seq, event);
        if (current())
          later("keep", KEEP_AGAIN_MS, () => {
            for (const left of [...unkept.values()]) work = work.then(() => keep(left));
          });
      }
      newest = Math.max(newest, event.seq);
      ack();
    };

    /** When it was made, by this PC's clock. Only the relay's clock and how long ago it was heard are trusted: the PC's own may be wrong. */
    const madeAt = (receivedAt: number): number => {
      const held = heldLeft > 0;
      if (held) heldLeft--;
      else return now();
      let at = ahead === null ? receivedAt : receivedAt - ahead;
      if (heardBefore !== null) at = Math.max(at, now() - (steady() - heardBefore));
      return Math.max(0, Math.min(at, now()));
    };

    /** One that is closing says why within CLOSE_MS, and that decides what happens next. */
    const listenFor = (silence: string): void => later("silence", SILENCE_MS, () => ws.readyState === WebSocket.OPEN && lost(silence));
    const ping = (): void =>
      later("ping", RELAY_LIMITS.pingMs, () => {
        if (!current() || ws.readyState !== WebSocket.OPEN) return;
        ws.send("ping");
        listenFor("it stopped answering");
        ping();
      });

    const lost = (why: string): void => {
      if (!current()) return;
      const answered = greeted;
      const lasted = answered && steady() - opened >= STEADY_AFTER_MS;
      drop();
      if (lasted) tries = 0;
      log.info("the connection to the relay was lost; trying again", { why });
      // A connection that only dropped is shown as lost when the next try has failed too.
      if (!answered && state.relay !== "offline") set({ relay: "offline", offlineSince: state.heardAt ?? now() });
      again();
    };

    ws.on("open", () => current() && listenFor("it didn't say hello"));

    ws.on("message", (data, binary) => {
      if (!current() || binary) return;
      cancel("silence");
      lastHeard = steady();
      const text = (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");
      if (text === "pong") return set({ heardAt: now() });
      let message;
      try {
        message = relayMessageSchema.safeParse(JSON.parse(text));
      } catch {
        message = null;
      }
      if (!message?.success) {
        log.warn("the relay sent something this version can't read");
        return;
      }
      if (message.data.type === "hello") {
        const hello = message.data;
        if (hello.protocol > RELAY_PROTOCOL) return refuse("too-new");
        greeted = true;
        heldLeft = hello.held;
        ahead = hello.at === undefined ? null : hello.at - now();
        log.info("connected to the relay", { held: hello.held, missed: hello.missed });
        set({ relay: "online", refused: null, heardAt: now(), offlineSince: null });
        if (hello.missed > 0) deps.onMissed(hello.missed);
        if (hello.turnedAway) deps.onTurnedAway(hello.turnedAway.count, hello.turnedAway.at);
        tellSender();
        ping();
        return;
      }
      // Nothing is taken before the hello: it says which events were held.
      if (!greeted) return;
      if (message.data.type === "turned-away") return deps.onTurnedAway(message.data.count, message.data.at);
      const { seq, sealed, receivedAt } = message.data;
      const event = { seq, sealed, at: madeAt(receivedAt), receivedAt };
      work = work.then(() => keep(event));
    });

    // A key the relay doesn't know is refused with 401, before there is a connection to close.
    ws.on("unexpected-response", (_request, response) => {
      response.destroy();
      if (!current()) return;
      if (response.statusCode === 401 || response.statusCode === 403) refuse("wrong-key");
      else if (response.statusCode === 410) refuse("removed");
      else lost(`it answered ${response.statusCode}`);
    });
    // An error is always followed by a close.
    ws.on("error", () => undefined);
    ws.on("close", (code) => {
      if (!current()) return;
      const why = REFUSALS[code];
      if (why) refuse(why);
      else lost(`closed with ${code}`);
    });
  }

  return {
    start(next) {
      keys = next;
      tries = 0;
      lastHeard = null;
      state = { relay: "idle", refused: null, heardAt: null, offlineSince: null };
      connect();
    },
    stop() {
      keys = null;
      drop();
      state = { relay: "idle", refused: null, heardAt: null, offlineSince: null };
    },
    retry() {
      if (!keys || (socket && state.relay === "online" && !state.refused)) return;
      tries = 0;
      connect();
    },
    tellSender,
    state: () => state,
  };
}
