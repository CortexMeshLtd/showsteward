/**
 * One window's connection, server side: handshake, requests, subscriptions, and the rules for
 * misbehaving or slow clients. Works on an IpcChannel, so tests drive it without sockets.
 */
import {
  checkProtocolVersion,
  decodeIpcClientMessage,
  decodeJson,
  errorResponseMessage,
  helloMessage,
  okResponseMessage,
  type IpcErrorCode,
  type IpcServerMessage,
} from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import type { IpcChannel } from "./channel.js";
import type { Dispatcher } from "./dispatch.js";

export interface SessionLimits {
  /** Largest message either way, in bytes. */
  maxMessageBytes: number;
  /** A client that has not sent a valid hello by then is disconnected. */
  helloTimeoutMs: number;
  /** Requests a client may have running at once; more are refused with `unavailable`. */
  maxInFlight: number;
  /** A client whose unread output passes this is too slow (or hung) and is disconnected. */
  maxBufferedBytes: number;
}

export interface SessionDeps {
  id: number;
  channel: IpcChannel;
  dispatch: Dispatcher;
  isTopic(topic: string): boolean;
  /** Current state for a topic, sent to a client right after it subscribes. Undefined: none. */
  snapshot(topic: string): string | undefined;
  protocolVersion: number;
  limits: SessionLimits;
  logger: Logger;
  onClose(session: ServerSession): void;
  /** It started or stopped following a topic. */
  onTopics?(): void;
}

export interface ServerSession {
  readonly id: number;
  readonly closed: boolean;
  isSubscribed(topic: string): boolean;
  /** Sends an already-encoded event message. */
  deliver(eventText: string): void;
  close(force?: boolean): void;
}

/** Best effort: the id of a message that failed validation, so the error can still be answered. */
function salvageId(text: string, maxBytes: number): string | null {
  const json = decodeJson(text, maxBytes);
  if (!json.ok || typeof json.value !== "object" || json.value === null) return null;
  const id = (json.value as { id?: unknown }).id;
  return typeof id === "string" && id.length > 0 && id.length <= 64 ? id : null;
}

export function createServerSession(deps: SessionDeps): ServerSession {
  const { channel, limits, logger } = deps;
  const topics = new Set<string>();
  let greeted = false;
  let closed = false;
  let inFlight = 0;

  const close = (force = false): void => {
    if (closed) return;
    closed = true;
    clearTimeout(helloTimer);
    channel.close(force);
  };

  const tooSlow = (): boolean => {
    if (channel.bufferedBytes() <= limits.maxBufferedBytes) return false;
    logger.warn("IPC client is not reading its messages; disconnecting it", { client: deps.id, bufferedBytes: channel.bufferedBytes() });
    close(true);
    return true;
  };

  const send = (message: IpcServerMessage): void => {
    if (closed || tooSlow()) return;
    let text = JSON.stringify(message);
    if (Buffer.byteLength(text, "utf8") > limits.maxMessageBytes && message.kind === "response") {
      logger.error("IPC response too large to send", { client: deps.id, id: message.id });
      text = JSON.stringify(errorResponseMessage(message.id, "internal", "The answer was too large to send."));
    }
    if (!channel.send(text)) logger.warn("IPC message not sent", { client: deps.id, kind: message.kind });
  };

  const fail = (id: string, code: IpcErrorCode, message: string): void => send(errorResponseMessage(id, code, message));

  const refuse = (reason: string, id: string | null): void => {
    logger.warn("IPC client refused", { client: deps.id, reason });
    if (id) fail(id, "bad_request", reason);
    close();
  };

  const onMessage = (text: string): void => {
    if (closed) return;
    const decoded = decodeIpcClientMessage(text, limits.maxMessageBytes);
    if (!decoded.ok) {
      const id = greeted ? salvageId(text, limits.maxMessageBytes) : null;
      // An answerable mistake keeps the connection; anything else means the client is broken.
      if (id) fail(id, "bad_request", decoded.error);
      else refuse(decoded.error, null);
      return;
    }
    const message = decoded.value;

    if (!greeted) {
      if (message.kind !== "hello") return refuse("the first message must be hello", "id" in message ? message.id : null);
      const version = checkProtocolVersion(message.protocolVersion, deps.protocolVersion);
      if (!version.ok) return refuse(version.error, null);
      greeted = true;
      clearTimeout(helloTimer);
      return;
    }

    switch (message.kind) {
      case "hello":
        return refuse("hello sent twice", null);
      case "request": {
        if (inFlight >= limits.maxInFlight) return fail(message.id, "unavailable", "Too many requests at once; try again.");
        inFlight++;
        void deps.dispatch(message.method, message.params).then((outcome) => {
          inFlight--;
          send(outcome.ok ? okResponseMessage(message.id, outcome.result) : errorResponseMessage(message.id, outcome.error.code, outcome.error.message));
        });
        return;
      }
      case "subscribe": {
        if (!deps.isTopic(message.topic)) return fail(message.id, "unknown_topic", `unknown topic "${message.topic}"`);
        topics.add(message.topic);
        deps.onTopics?.();
        send(okResponseMessage(message.id, null));
        const snapshot = deps.snapshot(message.topic);
        if (snapshot !== undefined && !closed && !tooSlow()) channel.send(snapshot);
        return;
      }
      case "unsubscribe":
        topics.delete(message.topic);
        deps.onTopics?.();
        return send(okResponseMessage(message.id, null));
    }
  };

  const helloTimer = setTimeout(() => {
    if (!greeted) refuse("no hello in time", null);
  }, limits.helloTimeoutMs);
  helloTimer.unref?.();

  const session: ServerSession = {
    id: deps.id,
    get closed() {
      return closed;
    },
    isSubscribed: (topic) => topics.has(topic),
    deliver(eventText) {
      if (closed || !greeted || tooSlow()) return;
      channel.send(eventText);
    },
    close,
  };

  channel.start({
    message: onMessage,
    close: (reason) => {
      closed = true;
      clearTimeout(helloTimer);
      logger.debug("IPC client disconnected", { client: deps.id, reason });
      deps.onClose(session);
    },
  });
  send(helloMessage(deps.protocolVersion));
  return session;
}
