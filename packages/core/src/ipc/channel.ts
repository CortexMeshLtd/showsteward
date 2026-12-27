/**
 * A message channel: whole text messages in and out, whatever carries them. The server and
 * client work only with this, so tests can hand them a fake; `createStreamChannel` is the
 * real one, over a socket or named pipe (any Duplex stream).
 */
import type { Duplex } from "node:stream";
import { createFrameDecoder, encodeFrame } from "./framing.js";

export interface ChannelHandlers {
  message(text: string): void;
  /** Called once, when the channel is finished for any reason. */
  close(reason: string): void;
}

export interface IpcChannel {
  /** Begin delivering messages. Call once, straight after creating the channel. */
  start(handlers: ChannelHandlers): void;
  /** False if the channel is closed or the text is over the size limit; nothing is sent then. */
  send(text: string): boolean;
  /** `force` drops anything not yet written; otherwise queued messages are flushed first. */
  close(force?: boolean): void;
  /** Bytes queued but not yet taken by the other side. Grows when the reader is slow or stuck. */
  bufferedBytes(): number;
}

export interface StreamChannelOptions {
  maxBytes: number;
  /** After a graceful close, how long the other side gets to finish before the stream is destroyed. */
  closeGraceMs?: number;
}

export function createStreamChannel(stream: Duplex, options: StreamChannelOptions): IpcChannel {
  const { maxBytes } = options;
  let handlers: ChannelHandlers | null = null;
  let finished: string | null = null;

  const finish = (reason: string): void => {
    if (finished !== null) return;
    finished = reason;
    handlers?.close(reason);
  };

  const decoder = createFrameDecoder(maxBytes, {
    message: (text) => {
      if (finished === null) handlers?.message(text);
    },
    error: (reason) => {
      finish(reason);
      stream.destroy();
    },
  });

  // Listen for the end straight away, so an error before start() is never unhandled.
  // Data waits for start(): the stream stays paused until a 'data' listener is added.
  stream.on("error", (err: NodeJS.ErrnoException) => finish(err.code ?? "stream error"));
  stream.on("close", () => finish("closed"));
  stream.on("end", () => stream.end());
  if (stream.destroyed) finish("closed");

  return {
    start(h) {
      if (handlers) throw new Error("channel already started");
      handlers = h;
      if (finished !== null) {
        h.close(finished);
        return;
      }
      stream.on("data", (chunk: Buffer) => decoder.push(chunk));
    },

    send(text) {
      if (finished !== null || stream.destroyed || stream.writableEnded) return false;
      const frame = encodeFrame(text, maxBytes);
      if (!frame) return false;
      stream.write(frame);
      return true;
    },

    close(force = false) {
      if (stream.destroyed) return;
      if (force) {
        stream.destroy();
        return;
      }
      stream.end();
      const timer = setTimeout(() => stream.destroy(), options.closeGraceMs ?? 2_000);
      timer.unref();
      stream.once("close", () => clearTimeout(timer));
    },

    bufferedBytes: () => stream.writableLength,
  };
}
