/**
 * The tokens of a service signed in to through ShowSteward's relay (Tiltify, Streamlabs, Patreon and Fourthwall;
 * decision record 65), and questions asked with them. One copy for all four, as the rules are easy to get wrong:
 *
 * - One entry in the secret store, never anywhere else; everything read or saved is registered for
 *   redaction first.
 * - A refresh, through ShowSteward's relay, may give a new refresh token and end the old one (Patreon's
 *   are single use). So there is one at a time, nothing stops it half-way, and closing the app waits for
 *   the new one to be saved: losing it would mean signing in again.
 * - Fourthwall's access tokens last minutes (research 20), so one is refreshed shortly before it runs out
 *   rather than a fixed five minutes before, which would be every time.
 */
import type { Logger, SecretStore } from "../ports/index.js";
import { callService, isRow, retryAfterMs, ServiceCallError, type ServiceAnswer, type ServiceCall, type ServiceFetch } from "./service-http.js";

export interface ServiceTokens {
  access: string;
  /** "" when the service gave none: the sign-in ends when the access token does. */
  refresh: string;
  expiresAt: number;
  /** Something made with this sign-in that is kept with it: Streamlabs' socket token. A refresh drops it. */
  socket?: string;
}

/** For a service that doesn't say how long its token lasts: refreshed only when it is refused. */
export const NO_END = Number.MAX_SAFE_INTEGER;

/** One token of an answer; "" when it isn't one. */
export const tokenOf = (v: unknown): string => (typeof v === "string" && v.length <= 5000 ? v : "");

/** A service's answer to a sign-in or a refresh. `before`: the refresh token to keep if it gives no new one. */
export function readServiceTokens(answer: unknown, now: number, before = ""): ServiceTokens | null {
  if (!isRow(answer)) return null;
  const access = tokenOf(answer.access_token);
  const refresh = tokenOf(answer.refresh_token) || before;
  const seconds = typeof answer.expires_in === "number" && answer.expires_in > 0 ? Math.min(answer.expires_in, 30 * 86_400) : 7_200;
  return access && refresh ? { access, refresh, expiresAt: now + seconds * 1000 } : null;
}

const BUSY_MS = 60_000;
const CLOSING_MS = 3_000;
/** The relay itself waits 15 seconds for the service. Giving up before it does could lose a new refresh token. */
const RELAY_MS = 25_000;

export type SessionFailure =
  /** The sign-in has ended. */
  | "signed-out"
  /** Told to wait: `waitMs`. */
  | "busy"
  /** There is no such thing, or not for this account. */
  | "missing"
  /** Not allowed with this sign-in. */
  | "refused"
  /** Not reached, or an answer that was no use. */
  | "down"
  /** The password store could not be read. */
  | "unreadable"
  | "stopped";

export class SessionError extends Error {
  readonly failure: SessionFailure;
  readonly waitMs: number;
  constructor(failure: SessionFailure, waitMs = 0) {
    super(`sign-in: ${failure}`);
    this.name = "SessionError";
    this.failure = failure;
    this.waitMs = waitMs;
  }
}

export const sessionFailureOf = (err: unknown): SessionFailure => (err instanceof SessionError ? err.failure : "down");

export interface AskOptions {
  method?: ServiceCall["method"];
  query?: Record<string, string>;
  body?: unknown;
}

export interface ServiceSession {
  /** True once the sign-in is known to have ended, until the next one. */
  readonly ended: boolean;
  /** A question to the service as the streamer. Throws SessionError. A 204 answers null. */
  ask(path: string, options: AskOptions, signal: AbortSignal): Promise<unknown>;
  /** The same, with the service's own time when it answered (null: it didn't say). */
  askTimed(path: string, options: AskOptions, signal: AbortSignal): Promise<{ body: unknown; serverTime: number | null }>;
  /** What is kept with the sign-in (`socket`), null when nothing is. Throws SessionError. */
  kept(): Promise<string | null>;
  /** Keeps it, until the next refresh or sign-in. */
  keepWith(socket: string): Promise<void>;
  /** Trades a code for tokens, without keeping them. null: refused. */
  trade(code: string, signal: AbortSignal): Promise<ServiceTokens | null>;
  /** A question with tokens that are not kept yet: who signed in. */
  askWith(tokens: ServiceTokens, path: string, query: Record<string, string>, signal: AbortSignal): Promise<unknown>;
  /** Keeps a new sign-in in place of the one before. false: something else ended it meanwhile. Throws when it can't be saved. */
  begin(tokens: ServiceTokens): Promise<boolean>;
  /** Signs out. Throws when the saved sign-in can't be removed. */
  forget(): Promise<void>;
  /** Before closing: waits a moment for a refresh under way. */
  settle(): Promise<void>;
}

export interface ServiceSessionDeps {
  /** The service: its secret store entry is `<id>.session`, and the relay's token route `/oauth/<id>/token`. */
  id: "tiltify" | "streamlabs" | "patreon" | "fourthwall";
  /** "Patreon", for the log. */
  name: string;
  secrets: SecretStore;
  registerSecret: (value: string) => void;
  fetch: ServiceFetch;
  now: () => number;
  logger: Logger;
  apiBase: string;
  /** ShowSteward's relay. */
  relay: string;
  /** A token is refreshed this long before it runs out. Left out: when a fifth of its life is left, at most five minutes. */
  refreshBeforeMs?: number;
  /** Its answer to a sign-in or a refresh, when that isn't as the others'. */
  read?: typeof readServiceTokens;
  /** Sent with every question: Patreon may drop a call without a User-Agent (research 20). */
  headers?: Record<string, string>;
}

export function createServiceSession(deps: ServiceSessionDeps): ServiceSession {
  const { now, logger: log } = deps;
  const read = deps.read ?? readServiceTokens;
  const secret = `${deps.id}.session`;
  /** Errors that say nothing about the streamer's sign-in: the relay's own, and the service refusing the relay rather than the streamer. */
  const notTheSignIn = new RegExp(`^(?:bad_request|${deps.id}_\\w+|invalid_client|unauthorized_client)$`);
  let tokens: ServiceTokens | null = null;
  /** How long the last tokens were given for: they are refreshed when a fifth of that, at most five minutes, is left. */
  let lifetime = 0;
  let ended = false;
  /** What is in memory is not in the password store yet. */
  let unsaved = false;
  /** Goes up when the sign-in is another one or gone: what a refresh of the one before brings is not kept (lesson 18). */
  let run = 0;
  let refreshing: Promise<void> | null = null;

  const refreshBefore = (): number => deps.refreshBeforeMs ?? Math.min(5 * 60_000, Math.max(10_000, lifetime / 5));

  const register = (t: ServiceTokens, text = ""): void => {
    for (const each of [t.access, t.refresh, t.socket ?? "", text]) if (each) deps.registerSecret(each);
  };

  async function keep(next: ServiceTokens): Promise<void> {
    const text = JSON.stringify({ v: 1, ...next });
    register(next, text);
    await deps.secrets.set(secret, text);
  }

  function hold(next: ServiceTokens): void {
    tokens = next;
    lifetime = Math.max(0, next.expiresAt - now());
  }

  async function load(): Promise<void> {
    const mine = run;
    const text = await deps.secrets.get(secret).catch(() => {
      throw new SessionError("unreadable");
    });
    if (mine !== run) throw new SessionError("stopped");
    const found = text === null ? null : parse(text);
    if (!found) {
      ended = true;
      throw new SessionError("signed-out");
    }
    register(found, text ?? "");
    hold(found);
  }

  async function end(): Promise<never> {
    run++;
    tokens = null;
    unsaved = false;
    ended = true;
    log.info(`The ${deps.name} sign-in has ended`);
    await deps.secrets.delete(secret).catch(() => log.warn(`Could not remove the ${deps.name} sign-in that ended`));
    throw new SessionError("signed-out");
  }

  const atRelay = (body: object, signal: AbortSignal): Promise<ServiceAnswer> =>
    callService(deps.fetch, `${deps.relay}/oauth/${deps.id}/token`, { method: "POST", body, signal, maxBytes: 64 * 1024, timeoutMs: RELAY_MS });

  function refresh(): Promise<void> {
    refreshing ??= doRefresh().finally(() => (refreshing = null));
    return refreshing;
  }

  async function doRefresh(): Promise<void> {
    const before = tokens;
    if (!before) throw new SessionError("signed-out");
    if (!before.refresh) return end();
    const mine = run;
    let answer: ServiceAnswer;
    let body: unknown;
    try {
      answer = await atRelay({ refreshToken: before.refresh }, new AbortController().signal);
      body = answer.status === 429 ? null : answer.json();
    } catch {
      throw new SessionError("down");
    }
    if (mine !== run) throw new SessionError("stopped");
    if (answer.status === 429) throw new SessionError("busy", retryAfterMs(answer.header("retry-after"), now(), BUSY_MS));
    // The service's own "no": the refresh token is too old, used, or taken back. Anything else may pass.
    if ((answer.status === 400 || answer.status === 401) && isRow(body) && !notTheSignIn.test(String(body.error))) await end();
    const next = answer.status === 200 ? read(body, now(), before.refresh) : null;
    if (!next) throw new SessionError("down");
    hold(next);
    unsaved = true;
    await saveIfNeeded();
  }

  async function saveIfNeeded(): Promise<void> {
    if (!unsaved || !tokens) return;
    try {
      await keep(tokens);
      unsaved = false;
    } catch {
      log.warn(`Could not save the new ${deps.name} sign-in. It is tried again`);
    }
  }

  async function call(path: string, options: AskOptions, access: string, signal: AbortSignal): Promise<{ answer: ServiceAnswer; body: unknown }> {
    const url = new URL(path, deps.apiBase);
    for (const [name, value] of Object.entries(options.query ?? {})) url.searchParams.set(name, value);
    try {
      const answer = await callService(deps.fetch, url.href, {
        signal,
        method: options.method ?? "GET",
        headers: { ...deps.headers, Authorization: `Bearer ${access}` },
        ...(options.body === undefined ? {} : { body: options.body }),
      });
      const ok = answer.status >= 200 && answer.status < 300 && answer.status !== 204;
      // A removal may answer with nothing at all; what a question needs is checked by whoever asked it.
      let body: unknown = null;
      try {
        body = ok ? answer.json() : null;
      } catch {
        body = null;
      }
      return { answer, body };
    } catch (err) {
      throw new SessionError(err instanceof ServiceCallError && err.failure === "stopped" ? "stopped" : "down");
    }
  }

  async function ready(): Promise<void> {
    if (ended) throw new SessionError("signed-out");
    if (!tokens) await load();
    else await saveIfNeeded();
  }

  async function askTimed(path: string, options: AskOptions, signal: AbortSignal): Promise<{ body: unknown; serverTime: number | null }> {
    await ready();
    for (let again = false; ; again = true) {
      if (tokens && tokens.expiresAt - now() < refreshBefore()) await refresh();
      if (signal.aborted) throw new SessionError("stopped");
      const used = tokens;
      if (!used) throw new SessionError(ended ? "signed-out" : "stopped");
      const { answer, body } = await call(path, options, used.access, signal);
      const { status } = answer;
      if (status >= 200 && status < 300) return { body, serverTime: answer.serverTime };
      if (status === 401 && !again) {
        // Another question may have had it refreshed already.
        if (tokens === used) await refresh();
        continue;
      }
      if (status === 401) {
        // Another sign-in took its place while this was on its way.
        if (tokens !== used) throw new SessionError("stopped");
        // Not accepted straight after a refresh either.
        return end();
      }
      if (status === 429) throw new SessionError("busy", retryAfterMs(answer.header("retry-after"), now(), BUSY_MS));
      if (status === 403) throw new SessionError("refused");
      throw new SessionError(status === 404 || status === 410 ? "missing" : "down");
    }
  }

  return {
    get ended() {
      return ended;
    },

    ask: async (path, options, signal) => (await askTimed(path, options, signal)).body,
    askTimed,

    async kept() {
      await ready();
      return tokens?.socket ?? null;
    },

    async keepWith(socket) {
      if (!tokens) return;
      tokens = { ...tokens, socket };
      unsaved = true;
      await saveIfNeeded();
    },

    async trade(code, signal) {
      try {
        const answer = await atRelay({ code }, signal);
        if (answer.status === 429 || answer.status >= 500) throw new SessionError("down");
        const body = answer.json();
        if (isRow(body) && notTheSignIn.test(String(body.error))) throw new SessionError("down");
        const next = answer.status === 200 ? read(body, now()) : null;
        if (next) register(next);
        else log.warn(`${deps.name} did not accept a sign-in`, { step: "code", status: answer.status, ...reasonIn(body) });
        return next;
      } catch (err) {
        // The relay's or the service's own trouble, or no answer that could be read: not a "no" to the streamer.
        if (!signal.aborted)
          log.warn(`${deps.name}'s sign-in could not be finished`, { step: "code", failure: err instanceof ServiceCallError ? err.failure : "down" });
        throw err instanceof SessionError ? err : new SessionError("down");
      }
    },

    async askWith(next, path, query, signal) {
      const { answer, body } = await call(path, { query }, next.access, signal);
      if (answer.status !== 200) log.warn(`${deps.name} did not accept a sign-in`, { step: path, status: answer.status });
      if (answer.status !== 200) throw new SessionError(answer.status === 401 ? "refused" : answer.status === 429 ? "busy" : "down");
      return body;
    },

    async begin(next) {
      const mine = ++run;
      // Nobody asks with the old one while the new one is being saved, and a refresh of the old one ends first.
      tokens = null;
      await refreshing?.catch(() => undefined);
      await keep(next);
      if (mine !== run) {
        await deps.secrets.delete(secret).catch(() => undefined);
        return false;
      }
      hold(next);
      unsaved = false;
      ended = false;
      return true;
    },

    async forget() {
      run++;
      tokens = null;
      unsaved = false;
      ended = false;
      await refreshing?.catch(() => undefined);
      await deps.secrets.delete(secret);
    },

    async settle() {
      if (!refreshing) return;
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([refreshing.catch(() => undefined), new Promise((resolve) => (timer = setTimeout(resolve, CLOSING_MS)))]);
      clearTimeout(timer);
    },
  };
}

/**
 * Why a sign-in was refused, for the log (lesson 65): the service's own short code, or the names and kinds of what it
 * sent in place of tokens. Never a value: an answer that could not be read may still hold a token.
 */
function reasonIn(body: unknown): Record<string, string> {
  if (!isRow(body)) return { answer: Array.isArray(body) ? "list" : typeof body };
  if (typeof body.error === "string" && /^[a-z_]{1,64}$/.test(body.error)) return { error: body.error };
  const kind = (v: unknown): string => (typeof v === "string" ? `text of ${v.length}` : v === null ? "null" : typeof v);
  return {
    answer: Object.entries(body)
      .filter(([name]) => /^[A-Za-z_]{1,40}$/.test(name))
      .slice(0, 12)
      .map(([name, v]) => `${name}: ${kind(v)}`)
      .join(", "),
  };
}

function parse(text: string): ServiceTokens | null {
  try {
    const v = JSON.parse(text) as unknown;
    if (!isRow(v) || v.v !== 1 || typeof v.access !== "string" || v.access === "" || typeof v.refresh !== "string") return null;
    const expiresAt = typeof v.expiresAt === "number" ? v.expiresAt : NO_END;
    return { access: v.access, refresh: v.refresh, expiresAt, ...(typeof v.socket === "string" && v.socket ? { socket: v.socket } : {}) };
  } catch {
    return null;
  }
}
