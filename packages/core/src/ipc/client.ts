/**
 * The window side of IPC: typed requests and subscriptions to the Core, with handshake,
 * timeouts, and reconnect with backoff. Imports only node built-ins, the protocol package and
 * the other files of this folder that carry no Core state, so the window process can load it
 * through `@showsteward/core/ipc-client` without the keychain, settings or diagnostics.
 */
import net from "node:net";
import {
  checkProtocolVersion,
  decodeIpcServerMessage,
  helloMessage,
  IPC_MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  type Contract,
  type ContractSpec,
  type IpcErrorCode,
  type MethodName,
  type MethodParamsInput,
  type MethodResult,
  type TopicName,
  type TopicPayload,
} from "@showsteward/protocol";
import { silentLogger, type Logger } from "../ports/index.js";
import { createStreamChannel, type IpcChannel } from "./channel.js";
import { readIpcKey } from "./key.js";
import { proveCore } from "./proof.js";

/** Protocol error codes from the Core, plus what can go wrong on this side. */
export type IpcClientErrorCode = IpcErrorCode | "timeout" | "disconnected" | "closed";

export class IpcRequestError extends Error {
  readonly code: IpcClientErrorCode;
  constructor(code: IpcClientErrorCode, message: string) {
    super(message);
    this.name = "IpcRequestError";
    this.code = code;
  }
}

/**
 * connecting:   no connection yet, or lost; retrying with backoff. Requests wait (up to their timeout).
 * connected:    handshake done. After a reconnect the client has re-subscribed, but events sent
 *               while it was away are gone: refetch any state the window shows.
 * incompatible: the Core speaks another protocol version. Final; nothing is retried.
 * closed:       close() was called. Final.
 */
export type IpcClientState = "connecting" | "connected" | "incompatible" | "closed";

export interface IpcClientDeps<C extends ContractSpec> {
  contract: Contract<C>;
  /** From `ipcEndpoint()`, or handed over by the Core when it starts the window process. */
  endpoint: string;
  /** ipcKeyFile(dataRoot): with it both ends prove who they are. Without it only a channel of `connect`'s own can be used. */
  keyFile?: string;
  /** Only to ask a Core from before the proof to quit: it is spoken to all the same. */
  older?: boolean;
  /** Opens a channel to the endpoint. Default: a local socket or named pipe, proved (proof.ts). Tests pass a fake. */
  connect?: (endpoint: string) => Promise<IpcChannel>;
  logger?: Logger;
  /** Per request, unless the call says otherwise. Default 10 s. Counts time spent waiting for a connection. */
  requestTimeoutMs?: number;
  /** How long the Core has to answer the hello. Default 5 s. */
  helloTimeoutMs?: number;
  /** Delay before the first retry, doubling up to maxDelayMs. Defaults 100 ms and 5 s. */
  backoff?: { initialDelayMs?: number; maxDelayMs?: number };
  maxMessageBytes?: number;
  /** Tests only. */
  protocolVersion?: number;
}

export interface IpcClient<C extends ContractSpec> {
  readonly state: IpcClientState;
  /** Called on every state change. Returns an unsubscribe function. */
  onStateChange(listener: (state: IpcClientState) => void): () => void;
  /** Sends a request once connected. Rejects with IpcRequestError. Never resent after a disconnect. */
  request<M extends MethodName<C>>(method: M, params: MethodParamsInput<C, M>, options?: { timeoutMs?: number }): Promise<MethodResult<C, M>>;
  /**
   * Listens to a topic; the subscription is renewed after every reconnect. Returns an unsubscribe function.
   * For a topic that is state (the Core sent its current state on subscribe), a listener that joins
   * later gets the latest state at once, and `isState` is true on every call.
   */
  subscribe<T extends TopicName<C>>(topic: T, listener: (payload: TopicPayload<C, T>, isState: boolean) => void): () => void;
  /** Stops reconnecting, fails anything pending with "closed" and drops the connection at once. */
  close(): void;
}

interface Pending {
  id: string;
  /** null for subscribe and unsubscribe acknowledgements. */
  method: string | null;
  text: string;
  resolve(value: unknown): void;
  reject(error: IpcRequestError): void;
  timer: ReturnType<typeof setTimeout> | null;
}

/** The default transport: a local socket or named pipe, framed. Whose it is isn't known yet. */
function connectLocal(endpoint: string, maxBytes = IPC_MAX_MESSAGE_BYTES): Promise<IpcChannel> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(endpoint);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(createStreamChannel(socket, { maxBytes }));
    });
    socket.once("error", reject);
  });
}

export function createIpcClient<C extends ContractSpec>(deps: IpcClientDeps<C>): IpcClient<C> {
  const { contract, endpoint } = deps;
  const logger = (deps.logger ?? silentLogger).child("ipc-client");
  const maxBytes = deps.maxMessageBytes ?? IPC_MAX_MESSAGE_BYTES;
  const { keyFile, older } = deps;
  if (!deps.connect && keyFile === undefined) throw new Error("an IPC client needs the file of the Core's key");
  const connect =
    deps.connect ??
    ((path: string) => connectLocal(path, maxBytes).then((ch) => proveCore(ch, { key: () => readIpcKey(keyFile!), endpoint: path, logger, older })));
  const requestTimeoutMs = deps.requestTimeoutMs ?? 10_000;
  const helloTimeoutMs = deps.helloTimeoutMs ?? 5_000;
  const initialDelay = deps.backoff?.initialDelayMs ?? 100;
  const maxDelay = deps.backoff?.maxDelayMs ?? 5_000;
  const protocolVersion = deps.protocolVersion ?? PROTOCOL_VERSION;

  let state: IpcClientState = "connecting";
  const stateListeners = new Set<(state: IpcClientState) => void>();
  const topics = new Map<string, Set<(payload: never, isState: boolean) => void>>();
  /** The latest payload of each subscribed topic that is state (one the Core sent a snapshot of). */
  const latest = new Map<string, unknown>();
  /** Waiting for a connection. */
  const queued: Pending[] = [];
  /** Sent, waiting for the response. */
  const inFlight = new Map<string, Pending>();
  let channel: IpcChannel | null = null;
  let greeted = false;
  let failures = 0;
  let nextId = 1;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let helloTimer: ReturnType<typeof setTimeout> | null = null;

  const setState = (next: IpcClientState): void => {
    if (state === next) return;
    state = next;
    for (const listener of stateListeners) {
      try {
        listener(next);
      } catch (err) {
        logger.warn("IPC state listener threw", { error: err });
      }
    }
  };

  const settle = (p: Pending): void => {
    if (p.timer) clearTimeout(p.timer);
    inFlight.delete(p.id);
    const at = queued.indexOf(p);
    if (at >= 0) queued.splice(at, 1);
  };

  const failAll = (code: IpcClientErrorCode, message: string, which: "all" | "sent"): void => {
    const victims = which === "all" ? [...queued, ...inFlight.values()] : [...inFlight.values()];
    for (const p of victims) {
      settle(p);
      p.reject(new IpcRequestError(code, message));
    }
  };

  const transmit = (p: Pending): void => {
    inFlight.set(p.id, p);
    if (!channel?.send(p.text)) {
      settle(p);
      p.reject(new IpcRequestError("bad_request", "The message could not be sent (too large or connection closing)."));
    }
  };

  /** Subscribe and unsubscribe go out only while connected; reconnect renews them all. */
  const control = (kind: "subscribe" | "unsubscribe", topic: string): void => {
    if (state !== "connected") return;
    const id = String(nextId++);
    transmit({
      id,
      method: null,
      text: JSON.stringify({ kind, id, topic }),
      resolve: () => undefined,
      reject: (err) => {
        if (err.code !== "disconnected" && err.code !== "closed") logger.warn(`IPC ${kind} failed`, { topic, code: err.code });
      },
      timer: null,
    });
  };

  const onMessage = (text: string): void => {
    const decoded = decodeIpcServerMessage(text, maxBytes);
    if (!decoded.ok) {
      logger.warn("IPC message from the Core refused", { reason: decoded.error });
      return;
    }
    const message = decoded.value;
    if (!greeted) {
      if (message.kind !== "hello") return;
      if (helloTimer) clearTimeout(helloTimer);
      const version = checkProtocolVersion(message.protocolVersion, protocolVersion);
      if (!version.ok) {
        logger.error("IPC protocol version mismatch", { reason: version.error });
        setState("incompatible");
        failAll("incompatible_version", version.error, "all");
        channel?.close(true);
        return;
      }
      greeted = true;
      failures = 0;
      setState("connected");
      for (const topic of topics.keys()) control("subscribe", topic);
      for (const p of queued.splice(0)) transmit(p);
      return;
    }
    if (message.kind === "response") {
      const p = inFlight.get(message.id);
      if (!p) return; // timed out already
      settle(p);
      if (!message.ok) return p.reject(new IpcRequestError(message.error.code, message.error.message));
      if (p.method === null) return p.resolve(null);
      const result = contract.parseResult(p.method as MethodName<C>, message.result);
      if (result.ok) p.resolve(result.value);
      else p.reject(new IpcRequestError("internal", result.error));
      return;
    }
    if (message.kind === "event") {
      const listeners = topics.get(message.topic);
      if (!listeners || !contract.isTopic(message.topic)) return;
      const payload = contract.parsePayload(message.topic, message.payload);
      if (!payload.ok) {
        logger.warn("IPC event refused", { topic: message.topic, reason: payload.error });
        return;
      }
      if (message.snapshot === true || latest.has(message.topic)) latest.set(message.topic, payload.value);
      const isState = latest.has(message.topic);
      for (const listener of [...listeners]) {
        try {
          listener(payload.value as never, isState);
        } catch (err) {
          logger.warn("IPC event listener threw", { topic: message.topic, error: err });
        }
      }
    }
  };

  const scheduleRetry = (): void => {
    if (state === "closed" || state === "incompatible" || retryTimer) return;
    const delay = Math.min(maxDelay, initialDelay * 2 ** failures);
    failures++;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      open();
    }, delay);
  };

  const onChannelClose = (from: IpcChannel, reason: string): void => {
    if (channel !== from) return;
    channel = null;
    if (helloTimer) clearTimeout(helloTimer);
    const wasConnected = greeted;
    greeted = false;
    if (state === "closed" || state === "incompatible") return;
    if (wasConnected) logger.info("IPC connection to the Core lost; reconnecting", { reason });
    failAll("disconnected", "The connection to the Core was lost before it answered.", "sent");
    setState("connecting");
    scheduleRetry();
  };

  function open(): void {
    if (state === "closed" || state === "incompatible") return;
    connect(endpoint).then(
      (ch) => {
        if (state === "closed" || state === "incompatible") {
          ch.close(true);
          return;
        }
        channel = ch;
        ch.start({ message: onMessage, close: (reason) => onChannelClose(ch, reason) });
        if (!ch.send(JSON.stringify(helloMessage(protocolVersion)))) return;
        helloTimer = setTimeout(() => {
          logger.warn("IPC: the Core did not answer the hello in time");
          ch.close(true);
        }, helloTimeoutMs);
      },
      (err: unknown) => {
        logger.debug("IPC connect failed", { code: (err as NodeJS.ErrnoException | null)?.code });
        scheduleRetry();
      },
    );
  }

  const finalError = (): IpcRequestError | null =>
    state === "closed"
      ? new IpcRequestError("closed", "The IPC client is closed.")
      : state === "incompatible"
        ? new IpcRequestError("incompatible_version", "The Core speaks a different protocol version.")
        : null;

  open();

  return {
    get state() {
      return state;
    },

    onStateChange(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },

    request(method, params, options) {
      const final = finalError();
      if (final) return Promise.reject(final);
      if (!contract.isMethod(method)) return Promise.reject(new IpcRequestError("unknown_method", `unknown method "${String(method)}"`));
      const checked = contract.parseParams(method, params);
      if (!checked.ok) return Promise.reject(new IpcRequestError("bad_request", checked.error));
      return new Promise((resolve, reject) => {
        const id = String(nextId++);
        const p: Pending = {
          id,
          method,
          text: JSON.stringify({ kind: "request", id, method, params }),
          resolve,
          reject,
          timer: null,
        };
        p.timer = setTimeout(() => {
          settle(p);
          reject(new IpcRequestError("timeout", `No answer to "${method}" in time.`));
        }, options?.timeoutMs ?? requestTimeoutMs);
        if (state === "connected") transmit(p);
        else queued.push(p);
      });
    },

    subscribe(topic, listener) {
      if (!contract.isTopic(topic)) throw new IpcRequestError("unknown_topic", `unknown topic "${String(topic)}"`);
      let listeners = topics.get(topic);
      if (!listeners) {
        listeners = new Set();
        topics.set(topic, listeners);
        control("subscribe", topic);
      }
      const entry = listener as (payload: never, isState: boolean) => void;
      const joining = listeners.size > 0;
      listeners.add(entry);
      // A later listener of a state topic gets the current state now: the Core sends it only on the first subscribe.
      if (joining && latest.has(topic)) {
        queueMicrotask(() => {
          if (!listeners.has(entry) || !latest.has(topic)) return;
          try {
            entry(latest.get(topic) as never, true);
          } catch (err) {
            logger.warn("IPC event listener threw", { topic, error: err });
          }
        });
      }
      return () => {
        if (!listeners.delete(entry) || listeners.size > 0 || topics.get(topic) !== listeners) return;
        topics.delete(topic);
        latest.delete(topic);
        control("unsubscribe", topic);
      };
    },

    close() {
      if (state === "closed") return;
      setState("closed");
      if (retryTimer) clearTimeout(retryTimer);
      if (helloTimer) clearTimeout(helloTimer);
      failAll("closed", "The IPC client is closed.", "all");
      // Destroyed, not ended: everything pending has just been failed, so there is nothing to flush,
      // and on Windows a graceful end leaves a pipe shutdown pending that can keep an exiting
      // Electron process alive until the Core goes away (measured in task 1.8).
      channel?.close(true);
      channel = null;
    },
  };
}
