/**
 * The Core's IPC server: listens on the local endpoint, runs one session per window, and
 * publishes topic events to subscribed sessions. Generic over a contract.
 */
import { lstat, mkdir, rm, chmod } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import {
  eventMessage,
  IPC_MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  type Contract,
  type ContractSpec,
  type MethodHandlers,
  type TopicName,
  type TopicPayload,
} from "@showsteward/protocol";
import { silentLogger, type Logger } from "../ports/index.js";
import { createStreamChannel, type IpcChannel } from "./channel.js";
import { createDispatcher } from "./dispatch.js";
import { isNamedPipe } from "./endpoint.js";
import { keepIpcKey } from "./key.js";
import { proveWindow } from "./proof.js";
import { createServerSession, type ServerSession, type SessionLimits } from "./session.js";

export type IpcServerErrorCode =
  | "in-use" // another process is already listening on this endpoint (another Core on the same data root)
  | "unsafe-endpoint" // Unix: the socket folder is not private to this user
  | "listen-failed";

export class IpcServerError extends Error {
  readonly code: IpcServerErrorCode;
  constructor(code: IpcServerErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "IpcServerError";
    this.code = code;
  }
}

export type TopicSnapshots<C extends ContractSpec> = {
  readonly [T in TopicName<C>]?: () => TopicPayload<C, T> | undefined;
};

export interface IpcServerDeps<C extends ContractSpec> {
  contract: Contract<C>;
  handlers: MethodHandlers<C>;
  /** From `ipcEndpoint()`. */
  endpoint: string;
  /** ipcKeyFile(dataRoot). `listen` makes it when it isn't there, and lets nobody in who can't prove they have it (proof.ts). */
  keyFile?: string;
  logger?: Logger;
  /** Per topic, the current state to send a client as soon as it subscribes. */
  snapshots?: TopicSnapshots<C>;
  limits?: Partial<SessionLimits>;
  /** What a request waits for before it is answered, while there is nothing yet to answer it from; null: answered at once. */
  answerAfter?: (method: string) => Promise<unknown> | null;
  /** Tests only. */
  protocolVersion?: number;
  /** Told the name of every topic published, whether or not a window listens (the Remote API's feed follows them). */
  onPublish?: (topic: string) => void;
  /** Topics that cost something to publish: told when the first client follows one, and when the last has stopped or gone. */
  onFollowed?: { readonly [T in TopicName<C>]?: (followed: boolean) => void };
}

export interface IpcServer<C extends ContractSpec> {
  /** Starts listening. Rejects with IpcServerError "in-use" if another server has the endpoint. */
  listen(): Promise<void>;
  /** Sends an event to every client subscribed to the topic. The payload is checked against the contract first. */
  publish<T extends TopicName<C>>(topic: T, payload: TopicPayload<C, T>): void;
  /** Sends every client the current state of each topic it follows, as if it had just subscribed: for those that asked before there was one. */
  sendStates(): void;
  clientCount(): number;
  /** Runs a session on an existing channel. `listen` uses it for each connection, once it is proved; tests call it directly. */
  accept(channel: IpcChannel): void;
  /** Stops listening and disconnects every client, letting queued messages through first. */
  close(): Promise<void>;
}

const DEFAULT_LIMITS: SessionLimits = {
  maxMessageBytes: IPC_MAX_MESSAGE_BYTES,
  helloTimeoutMs: 5_000,
  maxInFlight: 64,
  maxBufferedBytes: 4 * IPC_MAX_MESSAGE_BYTES,
};

const errno = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;

/** Unix: create the socket folder 0700 and make sure nobody else owns or can open it. */
async function prepareSocketDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const info = await lstat(dir);
  const uid = process.getuid?.();
  if (!info.isDirectory() || (uid !== undefined && info.uid !== uid) || (info.mode & 0o077) !== 0) {
    throw new IpcServerError("unsafe-endpoint", `The IPC folder ${dir} is not private to this user; refusing to listen there.`);
  }
}

/** Unix: is something answering on this socket path? A file left by a crashed Core does not answer. */
function answers(endpoint: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createConnection(endpoint);
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => resolve(false));
  });
}

export function createIpcServer<C extends ContractSpec>(deps: IpcServerDeps<C>): IpcServer<C> {
  const { contract, endpoint } = deps;
  const logger = (deps.logger ?? silentLogger).child("ipc");
  const limits: SessionLimits = { ...DEFAULT_LIMITS, ...deps.limits };
  const protocolVersion = deps.protocolVersion ?? PROTOCOL_VERSION;
  const answer = createDispatcher({ contract, handlers: deps.handlers, logger });
  const dispatch: typeof answer = async (method, params) => {
    const wait = deps.answerAfter?.(method);
    if (wait) await wait;
    return answer(method, params);
  };
  const sessions = new Set<ServerSession>();
  const pipe = isNamedPipe(endpoint);
  let nextId = 1;
  let server: net.Server | null = null;
  let closing = false;

  /** Encodes an event after checking its payload; undefined if the payload is invalid or too large. */
  const encodeEvent = (topic: string, payload: unknown, isSnapshot = false): string | undefined => {
    if (!contract.isTopic(topic)) {
      logger.error("IPC publish to an unknown topic", { topic });
      return undefined;
    }
    const checked = contract.parsePayload(topic, payload);
    if (!checked.ok) {
      logger.error("IPC event payload does not match the contract; not sent", { topic, reason: checked.error });
      return undefined;
    }
    const text = JSON.stringify(eventMessage(topic, checked.value, isSnapshot));
    if (Buffer.byteLength(text, "utf8") > limits.maxMessageBytes) {
      logger.error("IPC event too large; not sent", { topic });
      return undefined;
    }
    return text;
  };

  const snapshot = (topic: string): string | undefined => {
    const take = (deps.snapshots as Record<string, (() => unknown) | undefined> | undefined)?.[topic];
    if (!take) return undefined;
    try {
      const payload = take();
      return payload === undefined ? undefined : encodeEvent(topic, payload, true);
    } catch (err) {
      logger.error("IPC topic snapshot failed", { topic, error: err });
      return undefined;
    }
  };

  const followed = new Set<string>();
  const tellFollowed = (): void => {
    for (const [topic, tell] of Object.entries<((followed: boolean) => void) | undefined>(deps.onFollowed ?? {})) {
      const is = [...sessions].some((session) => !session.closed && session.isSubscribed(topic));
      if (is === followed.has(topic)) continue;
      if (is) followed.add(topic);
      else followed.delete(topic);
      tell?.(is);
    }
  };

  const accept = (channel: IpcChannel): void => {
    if (closing) {
      channel.close(true);
      return;
    }
    const session = createServerSession({
      id: nextId++,
      channel,
      dispatch,
      isTopic: (topic) => contract.isTopic(topic),
      snapshot,
      protocolVersion,
      limits,
      logger,
      onClose: (s) => {
        sessions.delete(s);
        tellFollowed();
      },
      onTopics: tellFollowed,
    });
    if (session.closed) return; // the connection was gone before it started
    sessions.add(session);
    logger.debug("IPC client connected", { client: session.id });
  };

  const bind = (srv: net.Server): Promise<void> =>
    new Promise((resolve, reject) => {
      const onError = (err: Error): void => reject(err);
      srv.once("error", onError);
      srv.listen(endpoint, () => {
        srv.off("error", onError);
        resolve();
      });
    });

  return {
    async listen() {
      const { keyFile } = deps;
      if (server) throw new Error("IPC server already listening");
      if (keyFile === undefined) throw new Error("the IPC server needs the file of its key");
      if (!pipe) await prepareSocketDir(path.dirname(endpoint));
      let haveKey!: (key: string | null) => void;
      const key = new Promise<string | null>((resolve) => (haveKey = resolve));
      const srv = net.createServer((socket) => {
        const channel = createStreamChannel(socket, { maxBytes: limits.maxMessageBytes });
        void key.then((key) => {
          if (key === null) return channel.close(true);
          // The file may have gone, or come from another copy of the folder: the window that is refused reads it again as it tries again.
          const onRefused = (): void =>
            void keepIpcKey(keyFile, key).catch((err: unknown) => logger.warn("The IPC key could not be written again", { error: err }));
          accept(proveWindow(channel, { key, endpoint, logger, onRefused }));
        });
      });
      try {
        await bind(srv);
      } catch (err) {
        if (errno(err) !== "EADDRINUSE") throw new IpcServerError("listen-failed", `Could not listen on ${endpoint}.`, { cause: err });
        // A named pipe in use is always a live server. A socket file may be left over from a crash.
        if (pipe || (await answers(endpoint))) throw new IpcServerError("in-use", "Another ShowSteward Core is already running for this data folder.");
        await rm(endpoint, { force: true });
        try {
          await bind(srv);
        } catch (again) {
          const code = errno(again) === "EADDRINUSE" ? "in-use" : "listen-failed";
          throw new IpcServerError(code, `Could not listen on ${endpoint}.`, { cause: again });
        }
      }
      if (!pipe) await chmod(endpoint, 0o600);
      // Only now: whoever has the endpoint is the only Core, and nobody else writes it.
      try {
        haveKey(await keepIpcKey(keyFile));
      } catch (err) {
        haveKey(null);
        srv.close();
        throw new IpcServerError("listen-failed", "The key for ShowSteward's own connections could not be kept in the data folder.", { cause: err });
      }
      srv.on("error", (err) => logger.error("IPC server error", { error: err }));
      server = srv;
      logger.info("IPC listening", { endpoint });
    },

    publish(topic, payload) {
      deps.onPublish?.(topic);
      // A change of a topic that is state is its state from now on, also for a window that had none yet: said as an event, the
      // window process wouldn't keep it, and the next page to follow the topic would wait for another change.
      const isState = (deps.snapshots as Record<string, unknown> | undefined)?.[topic] !== undefined;
      let text: string | undefined;
      for (const session of sessions) {
        if (!session.isSubscribed(topic)) continue;
        text ??= encodeEvent(topic, payload, isState);
        if (text === undefined) return;
        session.deliver(text);
      }
    },

    sendStates() {
      for (const topic of Object.keys(deps.snapshots ?? {})) {
        const following = [...sessions].filter((session) => session.isSubscribed(topic));
        const text = following.length > 0 ? snapshot(topic) : undefined;
        if (text !== undefined) for (const session of following) session.deliver(text);
      }
    },

    clientCount: () => sessions.size,
    accept,

    async close() {
      closing = true;
      const srv = server;
      server = null;
      const stopped = srv ? new Promise<void>((resolve) => srv.close(() => resolve())) : Promise.resolve();
      // Graceful: answers already written (an app.quit reply, say) still reach the client. A client
      // that does not hang up in turn is cut off after the channel's grace period.
      for (const session of sessions) session.close();
      sessions.clear();
      await stopped;
      if (srv && !pipe) await rm(endpoint, { force: true }).catch(() => undefined);
    },
  };
}
