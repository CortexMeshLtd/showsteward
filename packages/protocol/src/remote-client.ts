/**
 * A small typed client for the Remote API (remote-api.ts; docs/v2/12-remote-api.md), for apps on
 * this PC: the Stream Deck plugin first, and later Companion or the MCP bridge. It runs anywhere:
 * the caller hands it a way to make HTTP requests and to open a WebSocket (Node 24's own `fetch`
 * and `WebSocket` do), so protocol stays free of Node and browser types.
 *
 * Every answer is checked, part by part: an app is installed on its own and may be older or newer than
 * ShowSteward, so what it doesn't know is left out and the rest still works (readRemoteState). Only a
 * different REMOTE_API_VERSION means it can't work; `versionsDiffer` tells the app to say so.
 *
 * An action that could not run is an answer, not an error: `run` gives `{ ok: false, reason }` (and
 * `needsConfirm` for an ad that wants asking first). Anything else that goes wrong (no ShowSteward, a
 * wrong key, a missing scope) throws a `RemoteApiError` whose `code` says which. "timeout" is not
 * "unreachable": ShowSteward took the request and has not answered, so the action may still happen.
 */
import { z } from "zod";
import {
  readRemoteChoices,
  readRemoteState,
  remoteActionCallSchema,
  remoteActionResultSchema,
  remoteScopeSchema,
  type RemoteActionCallInput,
  type RemoteActionResult,
  type RemoteChoices,
  type RemoteScope,
  type RemoteStateView,
} from "./remote-actions.js";
import {
  LOCAL_HARDWARE_PATH,
  REMOTE_API_BASE,
  REMOTE_API_VERSION,
  REMOTE_APP_HEADER,
  REMOTE_APP_PROTOCOL_PREFIX,
  REMOTE_DEFAULT_PORT,
  REMOTE_ERROR_CODES,
  REMOTE_FEED_PATH,
  REMOTE_FEED_PROTOCOL,
  REMOTE_TOKEN_PREFIX,
  REMOTE_TOKEN_PROTOCOL_PREFIX,
  remoteClientKindSchema,
  type LocalHardware,
  type RemoteErrorCode,
} from "./remote-api.js";
import { withoutTail } from "./trim-ends.js";

// ---------------------------------------------------------------- what the client needs

/** One HTTP request. `body` is already JSON text. */
export interface RemoteHttpRequest {
  method: "GET" | "POST";
  url: string;
  headers: Record<string, string>;
  body?: string;
  /** How long to wait for the answer. */
  timeoutMs: number;
}
/** The answer: its status and its body read as JSON (undefined when it was not JSON). */
export interface RemoteHttpResponse {
  status: number;
  body: unknown;
}
/**
 * Sends one request. Rejects when nothing answered: with an error named "TimeoutError" (as
 * AbortSignal.timeout gives) when `timeoutMs` ran out, with anything else when ShowSteward is not running.
 */
export type RemoteHttp = (request: RemoteHttpRequest) => Promise<RemoteHttpResponse>;

/** The part of a WebSocket the feed uses (the WHATWG WebSocket, as in browsers and Node 24). */
export interface RemoteSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: (() => void) | null;
  close(code?: number, reason?: string): void;
}
export type RemoteSocketFactory = (url: string, protocols: string[]) => RemoteSocket;

// ---------------------------------------------------------------- errors

/** Why a request did not get an answer it could use. */
export type RemoteClientErrorCode = RemoteErrorCode | "unreachable" | "timeout" | "unexpected";

/** How long a client waits for a question's answer, and for a press's: longer than the Core takes to answer a long action. */
export const REMOTE_ASK_TIMEOUT_MS = 5_000;
export const REMOTE_RUN_TIMEOUT_MS = 10_000;
/** What a press says when the answer is late. */
export const REMOTE_LATE_WORDS = "ShowSteward has not answered yet. It may still happen, so look before you press again.";

export class RemoteApiError extends Error {
  constructor(
    readonly code: RemoteClientErrorCode,
    message: string,
    /** The HTTP status, or 0 when nothing answered. */
    readonly status: number,
  ) {
    super(message);
    this.name = "RemoteApiError";
  }
}

// A code this client doesn't know (a newer ShowSteward) is still a refusal with words to show.
const errorBodySchema = z.object({ error: z.object({ code: z.enum(REMOTE_ERROR_CODES).catch("failed"), message: z.string() }) });

// ---------------------------------------------------------------- answers

/** The scopes this client knows; a newer ShowSteward may have others, which it can't use anyway. */
const knownScopes = z.array(z.unknown()).transform((list): RemoteScope[] =>
  list.flatMap((item) => {
    const scope = remoteScopeSchema.safeParse(item);
    return scope.success ? [scope.data] : [];
  }),
);

export const remoteWhoamiSchema = z.object({
  client: z.object({ name: z.string(), kind: remoteClientKindSchema.catch("app"), scopes: knownScopes }),
});
export type RemoteWhoami = z.output<typeof remoteWhoamiSchema>["client"];

/** What the feed sends, checked. Anything the client doesn't know is null and is ignored. */
export type RemoteFeedEvent =
  | { type: "hello"; client: { name: string; scopes: RemoteScope[] }; version: number }
  | { type: "state"; state: RemoteStateView }
  | { type: "revoked" }
  /** The feed is alive, with nothing new to say. */
  | { type: "beat" };

const feedHelloSchema = z.object({
  type: z.literal("hello"),
  client: z.object({ name: z.string(), scopes: knownScopes }),
  version: z.number(),
});
const feedStateSchema = z.object({ type: z.literal("state"), state: z.unknown() });
const feedPlainSchema = z.object({ type: z.enum(["revoked", "beat"]) });

/** Which of the two to update when the feed's hello gives another version than this client's; null when they match. */
export function versionsDiffer(version: number): "plugin" | "showsteward" | null {
  return version === REMOTE_API_VERSION ? null : version > REMOTE_API_VERSION ? "plugin" : "showsteward";
}

/** Reads one feed message. Null for text that is not JSON or a message this client doesn't know. */
export function parseRemoteFeedMessage(data: unknown): RemoteFeedEvent | null {
  if (typeof data !== "string") return null;
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  const hello = feedHelloSchema.safeParse(json);
  if (hello.success) return { type: "hello", client: hello.data.client, version: hello.data.version };
  const message = feedStateSchema.safeParse(json);
  if (message.success) {
    const state = readRemoteState(message.data.state);
    return state ? { type: "state", state } : null;
  }
  const plain = feedPlainSchema.safeParse(json);
  return plain.success ? { type: plain.data.type } : null;
}

// ---------------------------------------------------------------- the client

export interface RemoteApiClientOptions {
  /** `http://127.0.0.1:<port>`, without the /api/v1 (remoteOrigin gives it). */
  origin: string;
  /** The app's key, `ssr_…`. */
  token: string;
  /** Which of ShowSteward's own plugins this is (local-apps.ts localAppText); left out by any other app. */
  app?: string;
  http: RemoteHttp;
  socket?: RemoteSocketFactory;
}

export interface RemoteFeedHandlers {
  onEvent(event: RemoteFeedEvent): void;
  /** The feed closed: `code` is the WebSocket close code (4001: the key was revoked; 1006: it never opened or dropped). */
  onClose(code: number): void;
}

export interface RemoteApiClient {
  /** Who this key belongs to and what it may do. Any key may ask. */
  whoami(): Promise<RemoteWhoami>;
  /** What actions can point at (commands, rules, effects, scenes, mics, counters, playlists). Needs "look". */
  choices(): Promise<RemoteChoices>;
  /** The state for lights and titles. Needs "look". */
  state(): Promise<RemoteStateView>;
  /** Runs an action. A refusal is `{ ok: false }`, never a throw; a missing scope or key throws. */
  run(call: RemoteActionCallInput): Promise<RemoteActionResult>;
  /** Opens the state feed. Needs "look" and a socket factory. Returns a function that closes it. */
  feed(handlers: RemoteFeedHandlers): () => void;
  /** ShowSteward's own plugins: says which decks are plugged in (S-21). Throws when it is refused. */
  hardware(report: LocalHardware): Promise<void>;
}

/** The loopback origin for a port: `http://127.0.0.1:8318`. */
export function remoteOrigin(port: number = REMOTE_DEFAULT_PORT): string {
  return `http://127.0.0.1:${port}`;
}

/** True when text has the shape of a Remote API key. */
export function looksLikeRemoteToken(text: string): boolean {
  return text.startsWith(REMOTE_TOKEN_PREFIX) && /^[A-Za-z0-9_-]{20,100}$/.test(text);
}

const reading =
  <T>(schema: z.ZodType<T>) =>
  (body: unknown): T | null => {
    const parsed = schema.safeParse(body);
    return parsed.success ? parsed.data : null;
  };

export function createRemoteApiClient(options: RemoteApiClientOptions): RemoteApiClient {
  const base = `${withoutTail(options.origin, "/")}${REMOTE_API_BASE}`;
  const auth = { Authorization: `Bearer ${options.token}`, ...(options.app ? { [REMOTE_APP_HEADER]: options.app } : {}) };

  /** `read` gives null for a body it can't use. */
  async function request<T>(method: "GET" | "POST", path: string, read: (body: unknown) => T | null, body?: unknown): Promise<T> {
    let response: RemoteHttpResponse;
    try {
      response = await options.http({
        method,
        url: `${base}${path}`,
        headers: body === undefined ? { ...auth, Accept: "application/json" } : { ...auth, Accept: "application/json", "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        timeoutMs: method === "POST" ? REMOTE_RUN_TIMEOUT_MS : REMOTE_ASK_TIMEOUT_MS,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") throw new RemoteApiError("timeout", REMOTE_LATE_WORDS, 0);
      throw new RemoteApiError("unreachable", "ShowSteward is not answering. Is it running?", 0);
    }
    if (response.status >= 200 && response.status < 300) {
      const data = read(response.body);
      if (data === null) throw new RemoteApiError("unexpected", "ShowSteward sent an answer this version doesn't understand.", response.status);
      return data;
    }
    const error = errorBodySchema.safeParse(response.body);
    if (error.success) throw new RemoteApiError(error.data.error.code, error.data.error.message, response.status);
    throw new RemoteApiError("unexpected", `ShowSteward answered ${response.status}.`, response.status);
  }

  return {
    async whoami() {
      return (await request("GET", "/whoami", reading(remoteWhoamiSchema))).client;
    },
    async choices() {
      return request("GET", "/choices", readRemoteChoices);
    },
    async state() {
      return request("GET", "/state", readRemoteState);
    },
    async run(call) {
      // Checked here first, so a button with a broken setting says so without a round trip.
      const parsed = remoteActionCallSchema.safeParse(call);
      if (!parsed.success) return { ok: false, reason: "This button's settings are not complete." };
      try {
        return await request("POST", "/actions/run", reading(remoteActionResultSchema), parsed.data);
      } catch (err) {
        if (err instanceof RemoteApiError && err.code === "needs-confirm") return { ok: false, reason: err.message, needsConfirm: true };
        if (err instanceof RemoteApiError && (err.code === "failed" || err.code === "bad-request")) return { ok: false, reason: err.message };
        throw err;
      }
    },
    async hardware(report) {
      await request("POST", LOCAL_HARDWARE_PATH.slice(REMOTE_API_BASE.length), reading(z.object({ ok: z.literal(true) })), report);
    },
    feed(handlers) {
      if (!options.socket) throw new Error("This client has no WebSocket to open the feed with.");
      const url = `${base.replace(/^http/, "ws")}${REMOTE_FEED_PATH.slice(REMOTE_API_BASE.length)}`;
      // Node's and a browser's WebSocket can't set Authorization, so the key goes as a second subprotocol.
      const socket = options.socket(url, [
        REMOTE_FEED_PROTOCOL,
        `${REMOTE_TOKEN_PROTOCOL_PREFIX}${options.token}`,
        ...(options.app ? [`${REMOTE_APP_PROTOCOL_PREFIX}${options.app}`] : []),
      ]);
      let closed = false;
      socket.onmessage = (event) => {
        const parsed = parseRemoteFeedMessage(event.data);
        if (parsed && !closed) handlers.onEvent(parsed);
      };
      socket.onclose = (event) => {
        if (closed) return;
        closed = true;
        handlers.onClose(event.code);
      };
      socket.onerror = () => undefined;
      return () => {
        if (closed) return;
        closed = true;
        socket.close(1000, "done");
      };
    },
  };
}
