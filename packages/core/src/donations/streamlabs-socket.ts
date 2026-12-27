/**
 * Streamlabs' Socket API (research 20): Socket.IO, at sockets.streamlabs.com with `?token=<socket token>`,
 * over WebSocket only, and each donation as an `event`. Streamlabs' own example loads Socket.IO's client
 * 2.0.3, so its server speaks what that client speaks: Engine.IO protocol 3 under Socket.IO protocol 4.
 *
 * There is no Socket.IO client in ShowSteward, so this speaks that protocol itself over the WebSocket
 * client the Core already has (`ws`), as Socket.IO's own protocol documents describe it:
 *
 * - The address is /socket.io/?EIO=3&transport=websocket, with the token.
 * - Each WebSocket message is one packet: its type as one digit, then its data. Engine.IO: 0 open (JSON
 *   with `pingInterval` and `pingTimeout`), 1 close, 2 ping, 3 pong, 4 message, 6 noop. In protocol 3 the
 *   client pings every `pingInterval` and the server answers; no answer within `pingTimeout` means the
 *   line is gone.
 * - A message carries a Socket.IO packet: 0 connect, 1 disconnect, 2 event, 4 error. "40" says the
 *   default namespace is joined; "42" + a JSON list is an event, its name first; "44" refuses.
 *
 * Only text is read; a packet it does not know is passed over. It says once how the line ended:
 * "refused" when Streamlabs would not take the token (an HTTP refusal, an error packet, or a close before
 * the namespace was joined), "lost" otherwise.
 */
import WebSocket from "ws";
import type { Schedule } from "../ports/index.js";

/** Streamlabs' own socket address. */
export const STREAMLABS_SOCKET = "https://sockets.streamlabs.com";

const HANDSHAKE_MS = 15_000;
/** `ws` would wait 30 seconds for a close that may never come (lesson 66). */
const CLOSE_MS = 1_000;
/** One donation event is a few hundred bytes. */
const MAX_MESSAGE_BYTES = 256 * 1024;
/** The open packet and the namespace's "40" both come at once. */
const JOIN_MS = 15_000;
/** What the open packet may say, within reason; Socket.IO 2's own defaults when it says nothing. */
const PING = { interval: { min: 1_000, max: 5 * 60_000, usual: 25_000 }, timeout: { min: 1_000, max: 5 * 60_000, usual: 60_000 } } as const;

export type SocketEnd = "refused" | "lost";

export interface StreamlabsSocketOptions {
  /** STREAMLABS_SOCKET, or a fake's address on this computer. */
  base: string;
  token: string;
  schedule: Schedule;
  /** The namespace is joined: events arrive from now on. */
  onJoined: () => void;
  /** The second item of each `event`. */
  onEvent: (data: unknown) => void;
  /** Called once, when the line has ended for whatever reason, unless `close` ended it. `why` is for the log, without the token. */
  onEnded: (end: SocketEnd, why: string) => void;
}

export interface StreamlabsSocket {
  /** Ends it without telling `onEnded`. */
  close(): void;
}

/** `closeTimeout` is missing from the types of `ws`. */
type SocketOptions = WebSocket.ClientOptions & { closeTimeout: number };

const within = (value: unknown, range: { min: number; max: number; usual: number }): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : range.usual;

export function socketAddress(base: string, token: string): string {
  const url = new URL("/socket.io/", base.replace(/^http/, "ws"));
  url.search = new URLSearchParams({ token, EIO: "3", transport: "websocket" }).toString();
  return url.href;
}

export function openStreamlabsSocket(options: StreamlabsSocketOptions): StreamlabsSocket {
  const { schedule } = options;
  const socketOptions: SocketOptions = { handshakeTimeout: HANDSHAKE_MS, closeTimeout: CLOSE_MS, perMessageDeflate: false, maxPayload: MAX_MESSAGE_BYTES };
  const ws = new WebSocket(socketAddress(options.base, options.token), socketOptions);
  let done = false;
  let joined = false;
  const timers = new Map<string, () => void>();
  const later = (name: string, ms: number, run: () => void): void => {
    timers.get(name)?.();
    timers.set(
      name,
      schedule(() => {
        timers.delete(name);
        run();
      }, ms),
    );
  };
  const cancel = (name: string): void => {
    timers.get(name)?.();
    timers.delete(name);
  };

  function stop(): void {
    done = true;
    for (const cancelTimer of timers.values()) cancelTimer();
    timers.clear();
    ws.removeAllListeners();
    // A late error from the closing line must not be thrown.
    ws.on("error", () => undefined);
    if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) ws.terminate();
  }

  function end(how: SocketEnd, why: string): void {
    if (done) return;
    stop();
    options.onEnded(how, why);
  }

  /** Refused while the namespace was not joined yet: the token was not taken. Once it was, a close is a lost line. */
  const closed = (why: string): void => end(joined ? "lost" : "refused", why);

  let pingInterval: number = PING.interval.usual;
  let pingTimeout: number = PING.timeout.usual;
  function nextPing(): void {
    later("ping", pingInterval, () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send("2");
      later("pong", pingTimeout, () => end("lost", "it stopped answering"));
    });
  }

  function packet(text: string): void {
    const type = text.charAt(0);
    const data = text.slice(1);
    switch (type) {
      case "0": {
        let open: unknown = null;
        try {
          open = JSON.parse(data);
        } catch {
          // The usual times, then.
        }
        const said = typeof open === "object" && open !== null ? (open as Record<string, unknown>) : {};
        pingInterval = within(said.pingInterval, PING.interval);
        pingTimeout = within(said.pingTimeout, PING.timeout);
        nextPing();
        return;
      }
      case "1":
        return closed("it closed the line");
      case "2":
        // Protocol 3 servers do not ping; one that does is answered.
        ws.send("3");
        return;
      case "3":
        cancel("pong");
        nextPing();
        return;
      case "4":
        return message(data);
      default:
        // 5 upgrade and 6 noop: nothing to do.
        return;
    }
  }

  function message(data: string): void {
    const type = data.charAt(0);
    // Only the default namespace: a packet for another starts with "/".
    if (data.charAt(1) === "/") return;
    switch (type) {
      case "0":
        if (joined) return;
        joined = true;
        cancel("join");
        options.onJoined();
        return;
      case "1":
        return closed("it left the namespace");
      case "4":
        return end("refused", "it refused the connection");
      case "2": {
        // An ack id may come between the type and the list.
        const list = /^2\d*(\[[\s\S]*\])$/.exec(data)?.[1];
        if (list === undefined || !joined) return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(list);
        } catch {
          return;
        }
        if (Array.isArray(parsed) && parsed[0] === "event" && parsed.length >= 2) options.onEvent(parsed[1]);
        return;
      }
      default:
        return;
    }
  }

  ws.on("open", () => {
    if (!done) later("join", JOIN_MS, () => end("refused", "it did not let ShowSteward in"));
  });
  ws.on("message", (raw, binary) => {
    if (done || binary) return;
    const text = (Array.isArray(raw) ? Buffer.concat(raw) : Buffer.isBuffer(raw) ? raw : Buffer.from(raw)).toString("utf8");
    packet(text);
  });
  ws.on("unexpected-response", (_request, response) => {
    const status = response.statusCode ?? 0;
    response.destroy();
    end(status === 400 || status === 401 || status === 403 ? "refused" : "lost", `it answered ${status}`);
  });
  ws.on("close", (code) => closed(`the line closed (${code})`));
  ws.on("error", (err) => end("lost", (err as NodeJS.ErrnoException).code ?? "the connection failed"));

  return { close: stop };
}
