/**
 * The WebSocket port the OBS client talks through, so tests use a fake OBS (fake-obs.ts) and the
 * app uses the `ws` package (already a Core dependency). The real adapter also sorts connection
 * failures into the few kinds the diagnosis needs.
 */
import WebSocket from "ws";
import { SUBPROTOCOL } from "./protocol.js";

/**
 * Why a connection never opened:
 * - `refused`: nothing is listening on the port (OBS closed, or its server is off).
 * - `not-obs`: something answered on the port but did not speak WebSocket (another program).
 * - `other`: anything else (for example the network stack refused the address).
 */
export type SocketFailure = "refused" | "not-obs" | "other";

export interface SocketClose {
  /** The WebSocket close code; 1006 when the connection dropped or never opened. */
  code: number;
  reason: string;
  /** Set when the connection never opened. */
  failure: SocketFailure | null;
}

export interface SocketHandlers {
  open(): void;
  message(text: string): void;
  /** Called exactly once, last. */
  close(info: SocketClose): void;
}

export interface ObsSocket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

/** Opens a connection to `url` and reports through `handlers`. Never throws; failures arrive as `close`. */
export type ObsSocketFactory = (url: string, handlers: SocketHandlers) => ObsSocket;

/** How long the HTTP upgrade may take before the port counts as held by something else. */
const HANDSHAKE_TIMEOUT_MS = 4_000;

export function classifySocketError(err: unknown): SocketFailure {
  const code = typeof err === "object" && err !== null && "code" in err && typeof err.code === "string" ? err.code : "";
  const message = err instanceof Error ? err.message : String(err);
  if (code === "ECONNREFUSED") return "refused";
  if (code === "ECONNRESET" || code.startsWith("HPE_")) return "not-obs";
  if (/unexpected server response|handshake has timed out|subprotocol|sec-websocket|socket hang up|invalid websocket frame/i.test(message)) return "not-obs";
  return "other";
}

/** The real socket, over `ws`. */
export function createWsSocketFactory(): ObsSocketFactory {
  return (url, handlers) => {
    let opened = false;
    let failure: SocketFailure | null = null;
    let done = false;
    const finish = (info: SocketClose): void => {
      if (done) return;
      done = true;
      handlers.close(info);
    };
    let socket: WebSocket;
    try {
      socket = new WebSocket(url, SUBPROTOCOL, { handshakeTimeout: HANDSHAKE_TIMEOUT_MS, perMessageDeflate: false });
    } catch (err) {
      queueMicrotask(() => finish({ code: 1006, reason: "", failure: classifySocketError(err) }));
      return { send() {}, close() {} };
    }
    socket.on("open", () => {
      opened = true;
      if (!done) handlers.open();
    });
    socket.on("message", (data, isBinary) => {
      if (done || isBinary) return;
      const text = Array.isArray(data)
        ? Buffer.concat(data).toString("utf8")
        : Buffer.isBuffer(data)
          ? data.toString("utf8")
          : Buffer.from(data).toString("utf8");
      handlers.message(text);
    });
    socket.on("error", (err) => {
      if (!opened) failure ??= classifySocketError(err);
    });
    socket.on("close", (code, reason) => {
      finish({ code, reason: reason.toString("utf8"), failure: opened ? null : (failure ?? "other") });
    });
    return {
      send(text) {
        if (socket.readyState === WebSocket.OPEN) socket.send(text);
      },
      close(code, reason) {
        try {
          if (socket.readyState === WebSocket.OPEN) socket.close(code ?? 1000, reason);
          else socket.terminate();
        } catch {
          // Already gone.
        }
      },
    };
  };
}
