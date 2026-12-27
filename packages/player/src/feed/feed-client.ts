/**
 * The page's connection to the Core's overlay feed (ws://127.0.0.1:<port>/feed).
 *
 * Protocol (packages/protocol/src/overlay.ts): the server sends `hello`; the page answers
 * `ready` with its overlay name; the server sends that overlay's latest `state`, then `event`s;
 * the page sends `status` reports. A page may send nothing else.
 *
 * Resync: the hub keeps the latest state per overlay name and sends it after every `ready`, so
 * each (re)connect brings a full snapshot. If none arrives soon after `ready` (the Core has no
 * state for this overlay, for example just after it restarted), `onNoState` lets the page clear
 * what it shows instead of keeping stale content. While disconnected the page keeps showing the
 * last state, so a short Core restart does not blank the stream.
 *
 * Every message is decoded and checked with the protocol's schemas; anything that fails is
 * ignored (and noted through `onIgnored`).
 *
 * Timers: while connected and idle the only timer is the status keepalive (one report every
 * `keepaliveMs`); while disconnected, only the reconnect timer.
 */
import {
  decodeOverlayServerMessage,
  PROTOCOL_VERSION,
  type MixerPageLink,
  type OverlayPageMessage,
  type OverlayServerMessage,
  type OverlayStatusReport,
  type Result,
  type StreamEvent,
} from "@showsteward/protocol";
import type { FeedSocket, OpenSocket, TimerHandle, Timers } from "../ports.js";

export type FeedConnection = "connecting" | "ready" | "disconnected" | "stopped";

export type StatusFields = Omit<OverlayStatusReport, "kind">;

export interface FeedClientDeps {
  readonly url: string;
  /** This page's overlay name, sent in `ready` (e.g. "overlay" or "music"). */
  readonly overlay: string;
  readonly openSocket: OpenSocket;
  readonly timers: Timers;
  readonly onState: (state: unknown) => void;
  readonly onEvent: (event: StreamEvent) => void;
  /** With every state, before it, and null when ShowSteward closes: where the page's sound goes (decision 81). */
  readonly onMixer?: (link: MixerPageLink) => void;
  /** Ready, but the server sent no state within `stateWaitMs`. */
  readonly onNoState?: () => void;
  readonly onConnection?: (connection: FeedConnection) => void;
  /** A message was ignored; the reason is short and readable. */
  readonly onIgnored?: (reason: string) => void;
  /** The server speaks another protocol version: this page is out of date. */
  readonly onVersionMismatch?: (serverVersion: number) => void;
  /**
   * Each accepted hello (every connect and reconnect): the overlay page build the Core serves, or
   * null when it names none. page-reload.ts reloads a page whose own build is older.
   */
  readonly onPageBuild?: (build: string | null) => void;
  /** An accepted hello from another run of the Core than the last one: it stopped, or crashed, and is back. */
  readonly onNewRun?: () => void;
  /** The fields of the next status report. */
  readonly status: () => StatusFields;
  readonly protocolVersion?: number;
  readonly decode?: (raw: string) => Result<OverlayServerMessage>;
  readonly backoff?: { readonly initialMs: number; readonly maxMs: number };
  readonly helloTimeoutMs?: number;
  readonly stateWaitMs?: number;
  readonly keepaliveMs?: number;
  /** Least time between two status reports. */
  readonly statusGapMs?: number;
}

export interface FeedClient {
  start(): void;
  stop(): void;
  connection(): FeedConnection;
  /** Send a status report soon (at most one per statusGapMs), or `now`. Does nothing unless ready. */
  reportStatus(now?: boolean): void;
}

export const FEED_DEFAULTS = {
  backoff: { initialMs: 500, maxMs: 5000 },
  helloTimeoutMs: 5000,
  stateWaitMs: 3000,
  keepaliveMs: 30_000,
  statusGapMs: 1000,
} as const;

/** The hub's limits on a status report (it drops a page that breaks them). */
const STATUS_MAX_ERRORS = 20;
const STATUS_MAX_ERROR_LENGTH = 500;
/** ShowSteward closing on purpose. */
const GOING_AWAY = 1001;

export function createFeedClient(deps: FeedClientDeps): FeedClient {
  const { timers } = deps;
  const version = deps.protocolVersion ?? PROTOCOL_VERSION;
  const decode = deps.decode ?? ((raw: string) => decodeOverlayServerMessage(raw));
  const backoff = deps.backoff ?? FEED_DEFAULTS.backoff;
  const helloTimeoutMs = deps.helloTimeoutMs ?? FEED_DEFAULTS.helloTimeoutMs;
  const stateWaitMs = deps.stateWaitMs ?? FEED_DEFAULTS.stateWaitMs;
  const keepaliveMs = deps.keepaliveMs ?? FEED_DEFAULTS.keepaliveMs;
  const statusGapMs = deps.statusGapMs ?? FEED_DEFAULTS.statusGapMs;

  let connection: FeedConnection = "disconnected";
  let socket: FeedSocket | null = null;
  /** Bumped per connection, so late callbacks from an old socket are ignored. */
  let generation = 0;
  let delay = backoff.initialMs;
  let greeted = false;
  let lastStatusAt = -Infinity;
  /** The run of the Core last spoken to (hello). */
  let run: string | null = null;

  const timer = {
    reconnect: null as TimerHandle | null,
    hello: null as TimerHandle | null,
    state: null as TimerHandle | null,
    keepalive: null as TimerHandle | null,
    status: null as TimerHandle | null,
  };
  type TimerName = keyof typeof timer;

  const clear = (name: TimerName) => {
    const handle = timer[name];
    if (handle !== null) timers.clear(handle);
    timer[name] = null;
  };
  const clearAll = () => {
    for (const name of Object.keys(timer) as TimerName[]) clear(name);
  };
  const arm = (name: TimerName, ms: number, run: () => void) => {
    clear(name);
    timer[name] = timers.set(() => {
      timer[name] = null;
      run();
    }, ms);
  };

  const setConnection = (next: FeedConnection) => {
    if (connection === next) return;
    connection = next;
    deps.onConnection?.(next);
  };

  const send = (message: OverlayPageMessage) => {
    try {
      socket?.send(JSON.stringify(message));
    } catch {
      // A send on a closing socket fails; the close handler reconnects.
    }
  };

  const sendStatus = () => {
    if (connection !== "ready") return;
    clear("status");
    lastStatusAt = timers.now();
    const fields = deps.status();
    send({
      kind: "status",
      fps: Math.min(1000, Math.max(0, Math.round(fields.fps))),
      visible: fields.visible,
      errors: fields.errors.slice(-STATUS_MAX_ERRORS).map((e) => e.slice(0, STATUS_MAX_ERROR_LENGTH)),
      ...(fields.looks ? { looks: fields.looks } : {}),
      ...(fields.alertLooks ? { alertLooks: fields.alertLooks } : {}),
    });
    arm("keepalive", keepaliveMs, sendStatus);
  };

  const ignore = (reason: string) => deps.onIgnored?.(reason);

  const dropSocket = () => {
    const old = socket;
    socket = null;
    generation++;
    try {
      old?.close(1000, "reconnecting");
    } catch {
      // already closed
    }
  };

  const scheduleReconnect = () => {
    clearAll();
    greeted = false;
    setConnection("disconnected");
    const wait = delay;
    delay = Math.min(backoff.maxMs, delay * 2);
    arm("reconnect", wait, connect);
  };

  const onMessage = (data: unknown) => {
    if (typeof data !== "string") return ignore("a binary message was ignored");
    const decoded = decode(data);
    if (!decoded.ok) return ignore(`a message was ignored: ${decoded.error}`);
    const message = decoded.value;
    switch (message.kind) {
      case "hello": {
        if (greeted) return ignore("a second hello was ignored");
        clear("hello");
        if (message.protocolVersion !== version) {
          deps.onVersionMismatch?.(message.protocolVersion);
          dropSocket();
          delay = backoff.maxMs; // nothing will change until the page is updated
          scheduleReconnect();
          return;
        }
        greeted = true;
        send({ kind: "ready", protocolVersion: version, overlay: deps.overlay });
        delay = backoff.initialMs;
        setConnection("ready");
        arm("state", stateWaitMs, () => deps.onNoState?.());
        sendStatus();
        if (message.run !== undefined) {
          if (run !== null && run !== message.run) deps.onNewRun?.();
          run = message.run;
        }
        deps.onPageBuild?.(message.pageBuild ?? null);
        return;
      }
      case "state":
        if (connection !== "ready") return ignore("a state before ready was ignored");
        clear("state");
        deps.onMixer?.(message.mixer ?? null);
        deps.onState(message.state);
        return;
      case "event":
        if (connection !== "ready") return ignore("an event before ready was ignored");
        deps.onEvent(message.event);
        return;
    }
  };

  function connect() {
    if (connection === "stopped") return;
    dropSocket();
    const mine = generation;
    greeted = false;
    setConnection("connecting");
    arm("hello", helloTimeoutMs, () => {
      dropSocket();
      scheduleReconnect();
    });
    const handlers = {
      open: () => {},
      message: (data: unknown) => {
        if (mine === generation) onMessage(data);
      },
      close: (code: number) => {
        if (mine !== generation || connection === "stopped") return;
        // The mixer closes with it. The next run says it anew.
        if (code === GOING_AWAY) deps.onMixer?.(null);
        socket = null;
        generation++;
        scheduleReconnect();
      },
    };
    try {
      socket = deps.openSocket(deps.url, handlers);
    } catch {
      handlers.close(0);
    }
  }

  return {
    start() {
      if (connection === "connecting" || connection === "ready") return;
      connection = "disconnected";
      delay = backoff.initialMs;
      connect();
    },
    stop() {
      clearAll();
      dropSocket();
      setConnection("stopped");
    },
    connection: () => connection,
    reportStatus(now = false) {
      if (now) return sendStatus();
      if (connection !== "ready" || timer.status !== null) return;
      const wait = lastStatusAt + statusGapMs - timers.now();
      if (wait <= 0) sendStatus();
      else arm("status", wait, sendStatus);
    },
  };
}
