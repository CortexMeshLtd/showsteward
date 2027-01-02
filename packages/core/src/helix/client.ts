/**
 * A thin typed request layer over Twitch's Helix API (https://dev.twitch.tv/docs/api/guide/).
 * Adds the Client-Id header and the slot's bearer token, renews the token once on a 401, waits out
 * Twitch's rate limit within a bound, retries a server error once when the request is safe to
 * repeat (GET by default), and turns every failure into a
 * TwitchApiError with plain words. Individual endpoints live with the features that use them.
 */
import type { TwitchFeature, TwitchSlot } from "@showsteward/protocol";
import { systemSchedule, type Clock, type HttpClient, type HttpRequest, type HttpResponse, type Logger, type Schedule } from "../ports/index.js";
import { NO_CLIENT_ID_REASON, TwitchAuthError, type TwitchTokenProvider } from "../twitch-auth/index.js";
import { missingPermissionMessage, TwitchApiError, UNSURE_MESSAGE } from "./errors.js";

export const HELIX_BASE_URL = "https://api.twitch.tv/helix";

/**
 * The longest one request waits for Twitch's rate limit before giving up with "rate-limited".
 * Twitch's bucket refills within a minute; a request that would wait longer than this is better
 * reported than left hanging.
 */
export const DEFAULT_MAX_RATE_WAIT_MS = 15_000;
/** Rate-limit waits are at least this long (clock differences can make Ratelimit-Reset look past). */
const MIN_RATE_WAIT_MS = 250;
/** Twitch's bucket refills within a minute (its reset time is in whole seconds, rounded up). */
const MAX_REFILL_MS = 61_000;
/**
 * Points of Twitch's allowance (800 a minute) that work ShowSteward makes for itself leaves alone, so
 * that shield mode, the panic button, a moderator's press and sending chat go through in a bot flood.
 */
export const RESERVED_POINTS = 200;
/** How many 429s one request may wait out. */
const MAX_RATE_RETRIES = 2;
/** The guide says to retry a 503 once; the same is done for any 5xx of a request safe to repeat, after this pause. */
const SERVER_RETRY_MS = 1_000;

export interface HelixRequest {
  method?: HttpRequest["method"];
  /** The path after /helix/, e.g. "eventsub/subscriptions". */
  path: string;
  /** Query parameters. A list repeats the name (Twitch's way of passing several ids). Undefined values are left out. */
  query?: Readonly<Record<string, string | number | readonly string[] | undefined>>;
  /** Sent as JSON. */
  body?: unknown;
  /**
   * The feature this request belongs to. When the slot's permissions do not cover it, the request
   * fails with "missing-permission" before anything is sent, and errors name it.
   */
  feature?: TwitchFeature;
  /**
   * Repeat the request once after a server error (5xx). Twitch may have acted on it before failing,
   * so only a request that is safe to repeat should. Default: true for GET, false otherwise.
   */
  retryServerError?: boolean;
  /** Work ShowSteward makes for itself, as much as a flood brings: it waits while only RESERVED_POINTS are left. */
  background?: boolean;
}

export interface HelixResponse<T> {
  status: number;
  /** The parsed JSON body; null for an empty body (204). */
  body: T;
  /** The time by Twitch's clock when it answered, to the second. Left out when it didn't say. */
  sentAt?: number;
}

/** A Helix list page. */
export interface HelixPage<T> {
  data: T[];
  pagination?: { cursor?: string };
}

export interface HelixClient {
  /** One request. Resolves for any 2xx; throws TwitchApiError otherwise. */
  request<T = unknown>(slot: TwitchSlot, request: HelixRequest): Promise<HelixResponse<T>>;
  /**
   * Follows the `after` cursor and returns every item, up to `maxPages` pages (default 10). Set
   * the page size with `first` in `query`.
   */
  paginate<T>(slot: TwitchSlot, request: HelixRequest, options?: { maxPages?: number }): Promise<T[]>;
}

export interface HelixDeps {
  tokens: TwitchTokenProvider;
  http: HttpClient;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** Default DEFAULT_MAX_RATE_WAIT_MS. */
  maxRateWaitMs?: number;
  /**
   * Rehearsal (D-47): asked before each request. Null lets it go; otherwise it is not sent, and the caller
   * gets this reason. Whoever answers lists what was held (rehearsal/twitch-writes.ts).
   */
  holdWrite?: (method: string, path: string) => string | null;
}

/** What Twitch's rate-limit headers last said, per slot (limits are per client ID per user). */
interface Bucket {
  remaining: number | null;
  /** Milliseconds since the Unix epoch. */
  resetAt: number | null;
  /** What background work leaves: less when Twitch's whole allowance is small. */
  reserved: number;
}
const NOT_SAID: Bucket = { remaining: null, resetAt: null, reserved: RESERVED_POINTS };

const header = (response: HttpResponse, name: string): string | undefined => response.headers[name];

function twitchMessage(response: HttpResponse): string {
  try {
    const body = JSON.parse(response.body) as { message?: unknown; error?: unknown };
    if (typeof body.message === "string" && body.message) return body.message.slice(0, 300);
    if (typeof body.error === "string") return body.error.slice(0, 300);
  } catch {
    // not JSON
  }
  return "";
}

function buildUrl(path: string, query: HelixRequest["query"]): string {
  const url = new URL(`${HELIX_BASE_URL}/${path.replace(/^\/+/, "")}`);
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value === undefined) continue;
    if (typeof value === "string" || typeof value === "number") url.searchParams.append(name, String(value));
    else for (const item of value) url.searchParams.append(name, item);
  }
  return url.toString();
}

/** What Node says of a request that never got as far as a connection: no internet, or no way to that address. */
const NO_CONNECTION: readonly unknown[] = ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"];
/** The rest ("the network is down") can also break off a connection there was, and what was sent on that may have arrived. */
interface NetworkError {
  code?: unknown;
  syscall?: unknown;
  /** One for each of Twitch's addresses that was tried. */
  errors?: NetworkError[];
}
const connecting = ({ code, syscall, errors }: NetworkError): boolean =>
  NO_CONNECTION.includes(code) || syscall === "connect" || (errors !== undefined && errors.length > 0 && errors.every(connecting));
const neverLeft = (err: unknown): boolean => err instanceof Error && typeof err.cause === "object" && err.cause !== null && connecting(err.cause);

export function createHelixClient(deps: HelixDeps): HelixClient {
  const { tokens, http, clock } = deps;
  const log = deps.logger.child("helix");
  const schedule = deps.schedule ?? systemSchedule;
  const maxRateWaitMs = deps.maxRateWaitMs ?? DEFAULT_MAX_RATE_WAIT_MS;
  const buckets: Record<TwitchSlot, Bucket> = { broadcaster: NOT_SAID, bot: NOT_SAID };
  const now = (): number => clock.now().getTime();
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => void schedule(resolve, ms));

  const notSignedIn = (slot: TwitchSlot, message: string): TwitchApiError => new TwitchApiError("not-signed-in", message, { slot });
  const unavailable = (slot: TwitchSlot, options: { status?: number; unsure?: boolean } = {}): TwitchApiError =>
    new TwitchApiError("twitch-unavailable", options.unsure ? UNSURE_MESSAGE : "ShowSteward could not reach Twitch. Check your internet connection.", {
      slot,
      ...options,
    });
  const rateLimited = (slot: TwitchSlot, waitMs: number): TwitchApiError =>
    new TwitchApiError("rate-limited", `Twitch asked ShowSteward to slow down. Try again in ${Math.ceil(waitMs / 1000)} seconds.`, {
      slot,
      status: 429,
      retryAfterMs: waitMs,
    });

  /**
   * TwitchAuthError from the token provider, as a TwitchApiError. Only a sign-in that has really
   * ended is "not-signed-in": a password store or a Twitch that did not answer just now is worth
   * trying again.
   */
  function fromAuth(slot: TwitchSlot, err: unknown): TwitchApiError {
    if (err instanceof TwitchApiError) return err;
    if (!(err instanceof TwitchAuthError)) return unavailable(slot);
    switch (err.code) {
      case "needs-sign-in":
      case "signed-out":
      case "unavailable":
        return notSignedIn(slot, err.message);
      case "network":
        return unavailable(slot);
      case "twitch-error":
      case "storage":
        return new TwitchApiError("twitch-unavailable", err.message, { slot });
    }
  }

  async function token(slot: TwitchSlot, rejected?: string): Promise<string> {
    try {
      return rejected === undefined ? await tokens.getAccessToken(slot) : await tokens.reportUnauthorized(slot, rejected);
    } catch (err) {
      throw fromAuth(slot, err);
    }
  }

  /** Milliseconds until the bucket refills, from Ratelimit-Reset (Unix epoch seconds). */
  const untilReset = (resetAt: number | null): number => Math.max(MIN_RATE_WAIT_MS, resetAt === null ? 1_000 : resetAt - now());

  function note(slot: TwitchSlot, response: HttpResponse): void {
    const remaining = Number(header(response, "ratelimit-remaining"));
    const reset = Number(header(response, "ratelimit-reset"));
    // Both times are Twitch's, so a wrong PC clock does not turn a short wait into hours.
    const sent = Date.parse(header(response, "date") ?? "");
    const wait = reset * 1000 - (Number.isFinite(sent) ? sent : now());
    const limit = Number(header(response, "ratelimit-limit"));
    buckets[slot] = {
      remaining: Number.isFinite(remaining) && header(response, "ratelimit-remaining") !== undefined ? remaining : null,
      resetAt: Number.isFinite(reset) && reset > 0 ? now() + Math.min(wait, MAX_REFILL_MS) : null,
      reserved: limit > 0 ? Math.min(RESERVED_POINTS, Math.floor(limit / 4)) : RESERVED_POINTS,
    };
  }

  async function send<T>(slot: TwitchSlot, request: HelixRequest): Promise<HelixResponse<T>> {
    const method = request.method ?? "GET";
    // Before anything else, so that what was held is listed also when Twitch isn't connected.
    const held = deps.holdWrite?.(method, request.path) ?? null;
    if (held !== null) {
      log.info("not sent to Twitch: a rehearsal is on", { slot, method, path: request.path, code: "rehearsal" });
      throw new TwitchApiError("request-failed", held, { slot, detail: "rehearsal" });
    }
    const clientId = tokens.clientId;
    if (clientId === null) throw notSignedIn(slot, NO_CLIENT_ID_REASON);
    const feature = request.feature ?? null;
    if (feature && !tokens.hasFeature(slot, feature)) throw new TwitchApiError("missing-permission", missingPermissionMessage(feature), { slot, feature });

    const retryServerError = request.retryServerError ?? method === "GET";
    const url = buildUrl(request.path, request.query);
    const body = request.body === undefined ? undefined : JSON.stringify(request.body);
    let access = await token(slot);
    let renewed = false;
    let rateRetries = 0;
    let waited = 0;
    let serverRetried = false;

    const waitFor = async (ms: number): Promise<void> => {
      if (waited + ms > maxRateWaitMs) throw rateLimited(slot, ms);
      waited += ms;
      log.info("waiting for Twitch's rate limit", { slot, ms });
      await sleep(ms);
    };

    for (;;) {
      // Out of points: wait for the refill rather than spend a request on a certain 429.
      const bucket = buckets[slot];
      const leaves = request.background ? bucket.reserved : 0;
      if (bucket.remaining !== null && bucket.remaining <= leaves && bucket.resetAt !== null && bucket.resetAt > now()) {
        await waitFor(untilReset(bucket.resetAt));
        // What somebody else's answer has said since is newer than this.
        if (buckets[slot] === bucket) buckets[slot] = NOT_SAID;
        continue;
      }

      const headers: Record<string, string> = { "client-id": clientId, authorization: `Bearer ${access}` };
      if (body !== undefined) headers["content-type"] = "application/json";
      let response: HttpResponse;
      try {
        response = await http.request({ method, url, headers, body });
      } catch (err) {
        // It may have arrived all the same, with only the answer lost: unless there was no way to Twitch at all.
        throw unavailable(slot, { unsure: method !== "GET" && !neverLeft(err) });
      }
      note(slot, response);
      const { status } = response;

      if (status === 401) {
        const detail = twitchMessage(response);
        // A missing scope is a permission, not a lapsed session: renewing the token would not help.
        if (/missing scope/i.test(detail)) throw new TwitchApiError("missing-permission", missingPermissionMessage(feature), { slot, status, feature, detail });
        if (renewed) throw new TwitchApiError("not-signed-in", "Twitch did not accept the sign-in. Connect Twitch again.", { slot, status, detail });
        access = await token(slot, access);
        renewed = true;
        continue;
      }
      if (status === 429) {
        // Only an empty bucket is worth waiting for. Other 429s (EventSub subscription limits, a raid
        // limit) say so in the message and will not clear by waiting a moment.
        const bucketEmpty = header(response, "ratelimit-remaining") === undefined || buckets[slot].remaining === 0;
        if (!bucketEmpty)
          throw new TwitchApiError("request-failed", "Twitch said a limit has been reached.", { slot, status, detail: twitchMessage(response) });
        const ms = untilReset(buckets[slot].resetAt);
        if (rateRetries >= MAX_RATE_RETRIES) throw rateLimited(slot, ms);
        rateRetries++;
        await waitFor(ms);
        buckets[slot] = NOT_SAID;
        continue;
      }
      if (status >= 500) {
        if (serverRetried || !retryServerError) throw unavailable(slot, { status, unsure: method !== "GET" });
        serverRetried = true;
        await sleep(SERVER_RETRY_MS);
        continue;
      }
      if (status < 200 || status >= 300) {
        const detail = twitchMessage(response);
        log.warn("Twitch refused a request", { slot, method, path: request.path, status, detail });
        throw new TwitchApiError("request-failed", "Twitch did not accept the request.", { slot, status, detail });
      }
      let parsed: unknown = null;
      if (response.body) {
        try {
          parsed = JSON.parse(response.body);
        } catch {
          throw new TwitchApiError("request-failed", "Twitch sent an answer ShowSteward could not read.", { slot, status });
        }
      }
      const sentAt = Date.parse(header(response, "date") ?? "");
      return { status, body: parsed as T, ...(Number.isFinite(sentAt) ? { sentAt } : {}) };
    }
  }

  return {
    request: send,

    async paginate<T>(slot: TwitchSlot, request: HelixRequest, options: { maxPages?: number } = {}): Promise<T[]> {
      const maxPages = options.maxPages ?? 10;
      const items: T[] = [];
      let after: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const { body } = await send<HelixPage<T> | null>(slot, { ...request, query: { ...request.query, after } });
        items.push(...(body?.data ?? []));
        after = body?.pagination?.cursor || undefined;
        if (!after) break;
      }
      return items;
    },
  };
}
