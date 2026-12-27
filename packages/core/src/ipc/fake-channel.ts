/** An in-memory IpcChannel for unit tests. Test support only. */
import type { ChannelHandlers, IpcChannel } from "./channel.js";

export interface FakeChannel extends IpcChannel {
  /** Messages this side sent, parsed. */
  readonly sent: unknown[];
  readonly closed: boolean;
  /** Deliver a message as if it came from the other side. Objects are JSON-encoded. */
  receive(message: unknown): void;
  /** The other side hangs up. */
  drop(): void;
  /** Pretend this many bytes are waiting to be read by the other side. */
  buffered: number;
}

export function createFakeChannel(): FakeChannel {
  let handlers: ChannelHandlers | null = null;
  let closed = false;
  const finish = (reason: string): void => {
    if (closed) return;
    closed = true;
    handlers?.close(reason);
  };
  const channel: FakeChannel = {
    sent: [],
    get closed() {
      return closed;
    },
    buffered: 0,
    start(h) {
      handlers = h;
    },
    send(text) {
      if (closed) return false;
      channel.sent.push(JSON.parse(text));
      return true;
    },
    close: () => finish("closed"),
    bufferedBytes: () => channel.buffered,
    receive(message) {
      if (!closed) handlers?.message(typeof message === "string" ? message : JSON.stringify(message));
    },
    drop: () => finish("dropped"),
  };
  return channel;
}
