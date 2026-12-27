/**
 * A hand-written obs-websocket v5 client over the socket port: Hello, Identify (with the
 * SHA-256 challenge when OBS asks for a password), Identified; requests matched to responses by
 * ID with a timeout; request batches; events; Reidentify; clean close.
 *
 * It knows nothing about OBS's settings files or retries: obs.ts drives it.
 */
import type { Schedule } from "../ports/index.js";
import { authenticationString, BatchExecution, CloseCode, OpCode, RPC_VERSION } from "./protocol.js";
import type { ObsSocket, ObsSocketFactory, SocketClose } from "./socket.js";

/** What OBS said in its Hello. */
export interface ObsHello {
  obsWebSocketVersion: string;
  /** Sent by newer obs-websocket versions only. GetVersion is the reliable source. */
  obsStudioVersion: string | null;
  rpcVersion: number;
  authRequired: boolean;
}

export type ConnectFailureKind =
  /** Nothing listening on the port. */
  | "refused"
  /** Something answered that is not obs-websocket v5 (another program, or a very old OBS). */
  | "not-obs"
  /** OBS asks for a password and none was given. */
  | "password-needed"
  /** OBS closed the connection with AuthenticationFailed. */
  | "wrong-password"
  /** OBS does not speak RPC version 1. */
  | "rpc-unsupported"
  /** OBS closed the connection during the handshake for another reason (often while starting or closing). */
  | "closed"
  | "other";

export class ObsConnectError extends Error {
  readonly kind: ConnectFailureKind;
  readonly closeCode: number | null;
  constructor(kind: ConnectFailureKind, closeCode: number | null = null) {
    super(`OBS connection failed: ${kind}${closeCode === null ? "" : ` (${closeCode})`}`);
    this.name = "ObsConnectError";
    this.kind = kind;
    this.closeCode = closeCode;
  }
}

/** OBS answered a request with a failure. `comment` is OBS's own English text, not for a streamer as is. */
export class ObsRequestError extends Error {
  readonly requestType: string;
  readonly code: number;
  readonly comment: string | null;
  constructor(requestType: string, code: number, comment: string | null) {
    super(`${requestType} failed with code ${code}${comment ? `: ${comment}` : ""}`);
    this.name = "ObsRequestError";
    this.requestType = requestType;
    this.code = code;
    this.comment = comment;
  }
}

/** The connection ended (or was never open) before OBS answered. */
export class ObsClosedError extends Error {
  constructor(requestType: string) {
    super(`${requestType} was not answered: the connection to OBS is closed`);
    this.name = "ObsClosedError";
  }
}

/** OBS did not answer in time. */
export class ObsTimeoutError extends Error {
  constructor(requestType: string, ms: number) {
    super(`${requestType} was not answered within ${ms} ms`);
    this.name = "ObsTimeoutError";
  }
}

/** Nothing was sent: the session is paused. */
export class ObsPausedError extends Error {
  constructor(requestType: string) {
    super(`${requestType} was not sent: OBS cannot be asked anything just now`);
    this.name = "ObsPausedError";
  }
}

export type ObsData = Record<string, unknown>;

export interface BatchRequest {
  requestType: string;
  requestData?: ObsData;
}

export type BatchResult = { requestType: string; ok: true; data: ObsData } | { requestType: string; ok: false; code: number; comment: string | null };

export interface BatchOptions {
  /** Stop at the first failure; OBS then returns only the requests it processed. */
  haltOnFailure?: boolean;
  executionType?: (typeof BatchExecution)[keyof typeof BatchExecution];
}

export type ObsEventListener = (eventType: string, eventData: ObsData) => void;

export interface ObsSession {
  readonly hello: ObsHello;
  readonly negotiatedRpcVersion: number;
  /** Sends one request. Resolves with `responseData` ({} when there is none). */
  request<T extends ObsData = ObsData>(requestType: string, requestData?: ObsData): Promise<T>;
  /** Sends a RequestBatch. Each result says whether that request worked. */
  batch(requests: readonly BatchRequest[], options?: BatchOptions): Promise<BatchResult[]>;
  onEvent(listener: ObsEventListener): () => void;
  /** Changes the event subscriptions (for example to add volume meters later). */
  reidentify(eventSubscriptions: number): void;
  /** Sends OBS nothing until resume(): requests fail with ObsPausedError, and the last change of subscriptions waits. */
  pause(): void;
  resume(): void;
  /** Closes cleanly. Pending requests fail with ObsClosedError. */
  close(): void;
  /** Settles when the connection has ended, however it ended. */
  readonly closed: Promise<SocketClose>;
}

export interface ConnectOptions {
  socket: ObsSocketFactory;
  url: string;
  /** null: none known. Used only if OBS asks. */
  password: string | null;
  eventSubscriptions: number;
  schedule: Schedule;
  /** Per request, and for each handshake step. */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 5_000;

interface Pending {
  requestType: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  cancelTimer: () => void;
  batch: boolean;
}

const isObject = (value: unknown): value is ObsData => typeof value === "object" && value !== null && !Array.isArray(value);

function parseStatus(value: unknown): { result: boolean; code: number; comment: string | null } {
  const s = isObject(value) ? value : {};
  return {
    result: s.result === true,
    code: typeof s.code === "number" ? s.code : 0,
    comment: typeof s.comment === "string" ? s.comment : null,
  };
}

/** Connects and identifies. Rejects with ObsConnectError. */
export function connectObs(options: ConnectOptions): Promise<ObsSession> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const { schedule } = options;
  let phase: "opening" | "hello" | "identifying" | "identified" | "closed" = "opening";
  let failure: ConnectFailureKind | null = null;
  let hello: ObsHello | null = null;
  let negotiated: number = RPC_VERSION;
  let nextId = 1;
  const pending = new Map<string, Pending>();
  const listeners = new Set<ObsEventListener>();
  let cancelStepTimer: (() => void) | null = null;
  let paused = false;
  let subscriptionsWaiting: number | null = null;
  let resolveClosed!: (info: SocketClose) => void;
  const closed = new Promise<SocketClose>((resolve) => (resolveClosed = resolve));

  return new Promise<ObsSession>((resolveSession, rejectSession) => {
    const stepTimer = (): void => {
      cancelStepTimer?.();
      cancelStepTimer = schedule(() => {
        cancelStepTimer = null;
        if (phase === "hello" || phase === "identifying") {
          // Open but silent (or never identified): not an obs-websocket v5 server.
          failure ??= phase === "hello" ? "not-obs" : "closed";
          socket.close(1000);
        }
      }, timeoutMs);
    };

    const send = (op: number, d: ObsData): void => socket.send(JSON.stringify({ op, d }));

    const settle = (id: string, ok: boolean, value: unknown): void => {
      const item = pending.get(id);
      if (!item) return;
      pending.delete(id);
      item.cancelTimer();
      if (ok) item.resolve(value);
      else item.reject(value as Error);
    };

    function track<T>(requestType: string, batch: boolean, frame: (id: string) => [number, ObsData]): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        if (phase !== "identified") {
          reject(new ObsClosedError(requestType));
          return;
        }
        if (paused) {
          reject(new ObsPausedError(requestType));
          return;
        }
        const id = `ss-${nextId++}`;
        const cancelTimer = schedule(() => settle(id, false, new ObsTimeoutError(requestType, timeoutMs)), timeoutMs);
        pending.set(id, { requestType, resolve: resolve as (value: unknown) => void, reject, cancelTimer, batch });
        const [op, d] = frame(id);
        send(op, d);
      });
    }

    const session: ObsSession = {
      get hello() {
        return hello!;
      },
      get negotiatedRpcVersion() {
        return negotiated;
      },
      request<T extends ObsData = ObsData>(requestType: string, requestData?: ObsData) {
        return track<T>(requestType, false, (requestId) => [
          OpCode.Request,
          requestData ? { requestType, requestId, requestData } : { requestType, requestId },
        ]);
      },
      batch(requests, batchOptions = {}) {
        return track<BatchResult[]>("RequestBatch", true, (requestId) => [
          OpCode.RequestBatch,
          {
            requestId,
            haltOnFailure: batchOptions.haltOnFailure ?? false,
            executionType: batchOptions.executionType ?? BatchExecution.SerialRealtime,
            requests: requests.map((r) => (r.requestData ? { requestType: r.requestType, requestData: r.requestData } : { requestType: r.requestType })),
          },
        ]);
      },
      onEvent(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      reidentify(eventSubscriptions) {
        if (paused) subscriptionsWaiting = eventSubscriptions;
        else if (phase === "identified") send(OpCode.Reidentify, { eventSubscriptions });
      },
      pause() {
        paused = true;
      },
      resume() {
        paused = false;
        const waiting = subscriptionsWaiting;
        subscriptionsWaiting = null;
        if (waiting !== null) session.reidentify(waiting);
      },
      close() {
        if (phase !== "closed") socket.close(1000);
      },
      closed,
    };

    function onMessage(text: string): void {
      let message: unknown;
      try {
        message = JSON.parse(text);
      } catch {
        if (phase === "hello") {
          failure = "not-obs";
          socket.close(1000);
        }
        return;
      }
      if (!isObject(message) || typeof message.op !== "number" || !isObject(message.d)) return;
      const d = message.d;
      switch (message.op) {
        case OpCode.Hello: {
          if (phase !== "hello") return;
          if (typeof d.obsWebSocketVersion !== "string" || typeof d.rpcVersion !== "number") {
            failure = "not-obs";
            socket.close(1000);
            return;
          }
          const auth = isObject(d.authentication) ? d.authentication : null;
          hello = {
            obsWebSocketVersion: d.obsWebSocketVersion,
            obsStudioVersion: typeof d.obsStudioVersion === "string" ? d.obsStudioVersion : null,
            rpcVersion: d.rpcVersion,
            authRequired: auth !== null,
          };
          const identify: ObsData = { rpcVersion: RPC_VERSION, eventSubscriptions: options.eventSubscriptions };
          if (auth) {
            if (options.password === null || options.password === "") {
              failure = "password-needed";
              socket.close(1000);
              return;
            }
            const text = (value: unknown): string => (typeof value === "string" ? value : "");
            identify.authentication = authenticationString(options.password, text(auth.salt), text(auth.challenge));
          }
          phase = "identifying";
          stepTimer();
          send(OpCode.Identify, identify);
          return;
        }
        case OpCode.Identified: {
          if (phase !== "identifying") return;
          cancelStepTimer?.();
          cancelStepTimer = null;
          phase = "identified";
          if (typeof d.negotiatedRpcVersion === "number") negotiated = d.negotiatedRpcVersion;
          resolveSession(session);
          return;
        }
        case OpCode.Event: {
          if (phase !== "identified" || typeof d.eventType !== "string") return;
          const data = isObject(d.eventData) ? d.eventData : {};
          for (const listener of [...listeners]) {
            try {
              listener(d.eventType, data);
            } catch {
              // A listener's fault is its own; the connection carries on.
            }
          }
          return;
        }
        case OpCode.RequestResponse: {
          if (typeof d.requestId !== "string") return;
          const item = pending.get(d.requestId);
          if (!item || item.batch) return;
          const status = parseStatus(d.requestStatus);
          if (status.result) settle(d.requestId, true, isObject(d.responseData) ? d.responseData : {});
          else settle(d.requestId, false, new ObsRequestError(item.requestType, status.code, status.comment));
          return;
        }
        case OpCode.RequestBatchResponse: {
          if (typeof d.requestId !== "string") return;
          const item = pending.get(d.requestId);
          if (!item?.batch) return;
          const results: BatchResult[] = (Array.isArray(d.results) ? d.results : []).filter(isObject).map((r) => {
            const requestType = typeof r.requestType === "string" ? r.requestType : "";
            const status = parseStatus(r.requestStatus);
            return status.result
              ? { requestType, ok: true as const, data: isObject(r.responseData) ? r.responseData : {} }
              : { requestType, ok: false as const, code: status.code, comment: status.comment };
          });
          settle(d.requestId, true, results);
          return;
        }
        default:
          return;
      }
    }

    function onClose(info: SocketClose): void {
      const was = phase;
      phase = "closed";
      cancelStepTimer?.();
      cancelStepTimer = null;
      for (const [id, item] of [...pending]) settle(id, false, new ObsClosedError(item.requestType));
      if (was !== "identified") {
        rejectSession(new ObsConnectError(connectFailure(was, info), info.code));
      }
      resolveClosed(info);
    }

    function connectFailure(was: typeof phase, info: SocketClose): ConnectFailureKind {
      if (failure) return failure;
      if (info.failure) return info.failure;
      if (info.code === CloseCode.AuthenticationFailed) return "wrong-password";
      if (info.code === CloseCode.UnsupportedRpcVersion) return "rpc-unsupported";
      return was === "opening" ? "other" : "closed";
    }

    const socket: ObsSocket = options.socket(options.url, {
      open() {
        if (phase !== "opening") return;
        phase = "hello";
        stepTimer();
      },
      message: onMessage,
      close: onClose,
    });
  });
}
