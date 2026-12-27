import type { WebSocketConnect } from "../ports/index.js";

/**
 * The real WebSocketConnect: Node's built-in WebSocket. It answers Twitch's pings by itself, which
 * is the only thing a client may send. It never logs message contents.
 */
export function createNodeWebSocketConnect(): WebSocketConnect {
  return (url, events) => {
    let closed = false;
    const finish = (code: number, reason: string): void => {
      if (closed) return;
      closed = true;
      events.onClose(code, reason);
    };
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      queueMicrotask(() => finish(1006, "could not connect"));
      return { close: () => undefined };
    }
    socket.addEventListener("open", () => {
      if (!closed) events.onOpen();
    });
    socket.addEventListener("message", (event: MessageEvent) => {
      if (!closed && typeof event.data === "string") events.onMessage(event.data);
    });
    socket.addEventListener("close", (event: CloseEvent) => finish(event.code, event.reason));
    // An error is always followed by a close event.
    socket.addEventListener("error", () => undefined);
    return {
      close(code = 1000, reason = "") {
        try {
          socket.close(code, reason);
        } catch {
          socket.close();
        }
      },
    };
  };
}
