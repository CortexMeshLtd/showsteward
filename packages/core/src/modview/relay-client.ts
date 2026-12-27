/**
 * The mod view's side of ShowSteward's relay (decision record 64; addresses at the top of protocol modview.ts):
 * claiming the channel (PUT /v1/mods/link), letting go of it (DELETE), the sessions of this ShowSteward's own account
 * as a mod elsewhere (POST /v1/mods/sessions, MV-18), the ticket that lists the channels that chose it (/v1/mods/tickets
 * and GET /v1/mods/channels, D-53), and the app's WebSocket
 * (GET /v1/mods/app) with its pings, its waits after a drop and its close codes.
 *
 * - Keys and tokens go only to the relay: redirects are refused, and the address is ShowSteward's own relay or a test's
 *   on this computer, never one from settings (lesson 205).
 * - Every answer and every message is read with zod; one that doesn't pass is refused, not cleaned.
 * - A closed socket says why within CLOSE_MS (lesson 66): `ws` would otherwise wait 30 seconds.
 * - Nothing here logs a key, a token, a session key, a ticket or a sealed body.
 */
import {
  MODVIEW_CLOSE,
  MODVIEW_LIMITS,
  RELAY_URL,
  modChannelsPath,
  mvAccountTicketSchema,
  mvChannelsSchema,
  mvLinkAnswerSchema,
  mvRelayToAppSchema,
  mvSessionSchema,
  readAllModChannels,
  type MvAccountTicket,
  type MvAppToRelay,
  type MvChannel,
  type MvLinkPut,
  type MvRelayToApp,
  type MvSession,
  type MvSignIn,
} from "@showsteward/protocol";
import WebSocket from "ws";
import type { ServiceMode } from "../donations/index.js";
import { steadyNow, type Clock, type Logger, type Schedule } from "../ports/index.js";

const CALL_TIMEOUT_MS = 10_000;
/** A claim's answer is about 60 bytes; a session's with 100 channels about 15 KB. */
const MAX_ANSWER_BYTES = 64 * 1024;

export type ModRelayAnswer = { status: number; body: string } | "no-answer";

/** Where the relay is: ShowSteward's own, a test's own on this computer, or none. */
export const modRelayBase = (mode: ServiceMode): string | null => (mode === "off" ? null : mode === "on" ? RELAY_URL : mode.fake);

export interface ModRelayHttp {
  readonly base: string | null;
  /** PUT /v1/mods/link. 200 (key still good), 201 with a key (claimed with Twitch), 401 (key not taken), 403, 5xx... */
  putLink(authorization: string, body: MvLinkPut): Promise<ModRelayAnswer>;
  deleteLink(authorization: string): Promise<ModRelayAnswer>;
  /** POST /v1/mods/sessions with `Authorization: Twitch` (MV-18, D-53). */
  newSession(twitchToken: string, body: MvSignIn): Promise<MvSession | ModRelayAnswer>;
  channels(sessionKey: string): Promise<MvChannel[] | ModRelayAnswer>;
  /** POST /v1/mods/tickets (D-53): a ticket that lists this account's channels, so the Twitch sign-in isn't sent each hour. */
  newTicket(twitchToken: string): Promise<MvAccountTicket | ModRelayAnswer>;
  /** GET /v1/mods/channels with that ticket: who chose this account. */
  chosen(ticket: string): Promise<MvChannel[] | ModRelayAnswer>;
  /** How many requests were sent, for tests (nothing while off). */
  sent(): number;
}

/** What the relay said to a list it took (200 or 201); null when it isn't an answer this version knows. */
export function linkAnswer(body: string): { key: string | null; notYet: string[] } | null {
  try {
    const read = mvLinkAnswerSchema.safeParse(JSON.parse(body));
    return read.success ? { key: read.data.key ?? null, notYet: read.data.notYet } : null;
  } catch {
    return null;
  }
}

export function createModRelayHttp(mode: ServiceMode, doFetch: typeof fetch = fetch): ModRelayHttp {
  const base = modRelayBase(mode);
  let count = 0;

  async function call(method: "PUT" | "DELETE" | "POST" | "GET", path: string, authorization: string, body?: unknown): Promise<ModRelayAnswer> {
    if (base === null) return "no-answer";
    count++;
    try {
      const response = await doFetch(`${base}${path}`, {
        method,
        headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
      const text = await response.text();
      return { status: response.status, body: text.length > MAX_ANSWER_BYTES ? "" : text };
    } catch {
      return "no-answer";
    }
  }
  const json = (answer: ModRelayAnswer): unknown => {
    if (answer === "no-answer") return null;
    try {
      return JSON.parse(answer.body) as unknown;
    } catch {
      return null;
    }
  };

  return {
    base,
    sent: () => count,
    putLink: (authorization, body) => call("PUT", "/v1/mods/link", authorization, body),
    deleteLink: (authorization) => call("DELETE", "/v1/mods/link", authorization),
    async newSession(twitchToken, body) {
      const answer = await call("POST", "/v1/mods/sessions", `Twitch ${twitchToken}`, body);
      if (answer === "no-answer" || (answer.status !== 200 && answer.status !== 201)) return answer;
      const read = mvSessionSchema.safeParse(json(answer));
      return read.success ? read.data : { status: 502, body: "" };
    },
    channels: (sessionKey) => channelList(`Bearer ${sessionKey}`),
    async newTicket(twitchToken) {
      const answer = await call("POST", "/v1/mods/tickets", `Twitch ${twitchToken}`);
      if (answer === "no-answer" || answer.status !== 201) return answer;
      return mvAccountTicketSchema.safeParse(json(answer)).data ?? { status: 502, body: "" };
    },
    chosen: (ticket) => channelList(`Ticket ${ticket}`),
  };

  /** Every page of the list (MODVIEW_LIMITS.channelsPage each), one after another; a page that fails answers for the whole. */
  async function channelList(authorization: string): Promise<MvChannel[] | ModRelayAnswer> {
    const outcome: { failed: ModRelayAnswer } = { failed: { status: 502, body: "" } };
    const channels = await readAllModChannels(async (after) => {
      const answer = await call("GET", modChannelsPath(after), authorization);
      if (answer === "no-answer" || answer.status !== 200) {
        outcome.failed = answer;
        return null;
      }
      const read = mvChannelsSchema.safeParse(json(answer));
      if (!read.success) outcome.failed = { status: 502, body: "" };
      return read.data ?? null;
    });
    return channels ?? outcome.failed;
  }
}

// ---------------------------------------------------------------- the app's WebSocket

/** Waits before each new try after the line is lost; the last repeats. Each is spread by a third. */
export const MOD_RELAY_WAITS_MS: readonly number[] = [1_000, 2_000, 5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
const STEADY_AFTER_MS = 30_000;
const HANDSHAKE_MS = 10_000;
/** No hello, or no pong to a ping, for this long: the line is dead. */
const SILENCE_MS = 15_000;
/** The relay says why it closes at once, but may leave the line open (lesson 66). */
const CLOSE_MS = 1_000;
/** The largest message from the relay: a held list at its largest. */
const MAX_MESSAGE_BYTES = MODVIEW_LIMITS.heldPerMod * 20 * (Math.ceil((MODVIEW_LIMITS.copyBytes * 4) / 3) + 400);
type SocketOptions = WebSocket.ClientOptions & { closeTimeout: number };

/** Why the line ended for good until something changes. */
export type ModSocketRefusal =
  /** 401 or 4001: the relay doesn't take the channel key. The link claims again with Twitch. */
  | "wrong-key"
  /** 4002: another copy of ShowSteward took the channel. Never tried again by itself: that would take it back. */
  | "replaced";

export interface ModSocketEvents {
  /** The relay said hello: the line is up. */
  onOpen(): void;
  onMessage(message: MvRelayToApp): void;
  /** The line went; a new try is waiting. `everUp`: it had said hello. */
  onLost(): void;
  onRefused(why: ModSocketRefusal): void;
}

export interface ModSocket {
  /** Connects with the channel key; tries again after a drop until `stop`. */
  start(channel: string, key: string): void;
  stop(): void;
  /** At once, also while waiting to try again. */
  retry(): void;
  /** False when the line isn't up. */
  send(message: MvAppToRelay): boolean;
  /** Resolves once everything sent so far has left this computer, or after `ms`. */
  drain(ms: number): Promise<void>;
  up(): boolean;
}

export function createModSocket(deps: {
  base: string | null;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  events: ModSocketEvents;
  random?: () => number;
}): ModSocket {
  const log = deps.logger;
  const random = deps.random ?? Math.random;
  const steady = steadyNow(deps.clock);
  const url = deps.base === null ? null : `${deps.base.replace(/^http/, "ws")}/v1/mods/app`;
  let auth: string | null = null;
  let turn = 0;
  let socket: WebSocket | null = null;
  let greeted = false;
  let tries = 0;
  const timers = new Map<"again" | "ping" | "silence", () => void>();
  const cancel = (name: "again" | "ping" | "silence"): void => {
    timers.get(name)?.();
    timers.delete(name);
  };
  const later = (name: "again" | "ping" | "silence", ms: number, run: () => void): void => {
    cancel(name);
    timers.set(
      name,
      deps.schedule(() => {
        timers.delete(name);
        run();
      }, ms),
    );
  };

  function drop(): void {
    turn++;
    for (const name of ["again", "ping", "silence"] as const) cancel(name);
    const old = socket;
    socket = null;
    greeted = false;
    old?.terminate();
  }

  function again(): void {
    const wait = MOD_RELAY_WAITS_MS[Math.min(tries, MOD_RELAY_WAITS_MS.length - 1)] ?? 300_000;
    tries++;
    later("again", Math.round(wait * (1 + (random() - 0.5) * 0.66)), connect);
  }

  function refuse(why: ModSocketRefusal): void {
    drop();
    log.warn("the relay won't take this ShowSteward's mod view connection", { why });
    deps.events.onRefused(why);
  }

  function connect(): void {
    drop();
    if (auth === null || url === null) return;
    const mine = turn;
    const current = (): boolean => mine === turn;
    const opened = steady();
    const options: SocketOptions = {
      headers: { authorization: auth },
      handshakeTimeout: HANDSHAKE_MS,
      closeTimeout: CLOSE_MS,
      perMessageDeflate: false,
      maxPayload: MAX_MESSAGE_BYTES,
    };
    const ws = new WebSocket(url, options);
    socket = ws;

    const listenFor = (why: string): void => later("silence", SILENCE_MS, () => ws.readyState === WebSocket.OPEN && lost(why));
    const ping = (): void =>
      later("ping", MODVIEW_LIMITS.pingMs, () => {
        if (!current() || ws.readyState !== WebSocket.OPEN) return;
        ws.send("ping");
        listenFor("it stopped answering");
        ping();
      });
    const lost = (why: string): void => {
      if (!current()) return;
      if (greeted && steady() - opened >= STEADY_AFTER_MS) tries = 0;
      drop();
      log.info("the mod view's line to the relay was lost; trying again", { why });
      deps.events.onLost();
      again();
    };

    ws.on("open", () => current() && listenFor("it didn't say hello"));
    ws.on("message", (data, binary) => {
      if (!current() || binary) return;
      cancel("silence");
      const text = (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");
      if (text === "pong") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      const message = mvRelayToAppSchema.safeParse(parsed);
      if (!message.success) {
        log.warn("the relay sent the mod view something this version can't read");
        return;
      }
      if (message.data.type === "hello") {
        greeted = true;
        ping();
        deps.events.onOpen();
      } else if (!greeted) return;
      deps.events.onMessage(message.data);
    });
    ws.on("unexpected-response", (_request, response) => {
      response.destroy();
      if (!current()) return;
      if (response.statusCode === 401 || response.statusCode === 403) refuse("wrong-key");
      else lost(`it answered ${response.statusCode}`);
    });
    ws.on("error", () => undefined);
    ws.on("close", (code) => {
      if (!current()) return;
      if (code === MODVIEW_CLOSE.wrongKey) refuse("wrong-key");
      else if (code === MODVIEW_CLOSE.replaced) refuse("replaced");
      else lost(`closed with ${code}`);
    });
  }

  return {
    start(channel, key) {
      auth = `Bearer ${channel}.${key}`;
      tries = 0;
      connect();
    },
    stop() {
      auth = null;
      drop();
    },
    retry() {
      if (auth === null) return;
      tries = 0;
      connect();
    },
    send(message) {
      if (!greeted || socket?.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    async drain(ms) {
      const until = steady() + ms;
      while (socket && socket.readyState === WebSocket.OPEN && socket.bufferedAmount > 0 && steady() < until)
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
    },
    up: () => greeted && socket?.readyState === WebSocket.OPEN,
  };
}
