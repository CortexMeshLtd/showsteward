/**
 * Test helpers: a fake Twitch behind the HttpClient port, and fake time (a clock plus a Schedule
 * that follows it). The fake follows Twitch's documented answers: device codes, one-time refresh
 * tokens that rotate, 401 from validate for a dead token, revoke. Helix answers carry Twitch's
 * rate-limit headers; other modules' fakes (EventSub) add Helix routes with `route`.
 */
import type { Clock, HttpClient, HttpRequest, HttpResponse, Schedule } from "../ports/index.js";

export interface FakeUser {
  id: string;
  login: string;
  displayName: string;
  /** Get Users' broadcaster_type; "" (a normal broadcaster) when left out. */
  broadcasterType?: "affiliate" | "partner" | "";
}

interface DeviceCode {
  userCode: string;
  scopes: string[];
  state: "pending" | "denied" | "used" | { approvedBy: FakeUser; scopes?: string[] };
  /** Answers "slow_down" to this many polls first. */
  slowDowns: number;
}

/** Who a live access token belongs to and what it may do. */
export interface FakeTokenOwner {
  user: FakeUser;
  scopes: string[];
  expiresAt: number;
  valid: boolean;
}

interface RefreshToken {
  user: FakeUser;
  scopes: string[];
  valid: boolean;
}

export interface FakeTwitch extends HttpClient {
  readonly clientId: string;
  /** Every request, in order, without bodies. */
  readonly calls: { method: string; path: string; grant?: string }[];
  /** How long a sign-in code lasts, in seconds: half an hour on Twitch today. */
  codesLast: number;
  /** Reject every request, like a dropped network. */
  offline: boolean;
  /** While set, refresh answers wait for it to resolve (to test single flight). */
  refreshGate: Promise<void> | null;
  /** Approves a device code. `scopes`: grant fewer (or other) permissions than were asked for. */
  approve(userCode: string, user: FakeUser, scopes?: string[]): void;
  deny(userCode: string): void;
  slowDown(userCode: string, times: number): void;
  /** Somebody signed in on a page of their own, and allowed these: their access token. */
  signedIn(user: FakeUser, scopes: string[]): string;
  /** The scopes the last device code asked for. */
  lastScopes(): string[];
  /** Kills an access token, as expiry or a revoke would. */
  killAccess(token: string): void;
  /** The user changed their password or disconnected the app: every token of theirs dies. */
  revokeUser(userId: string): void;
  isLive(token: string): boolean;
  count(path: string, grant?: string): number;
  /**
   * Adds a Helix route, keyed "METHOD /helix/path". The fake checks the Client-Id and bearer token
   * first (401 otherwise) and passes the token's owner.
   */
  route(key: string, handler: (req: HttpRequest, url: URL, owner: FakeTokenOwner) => HttpResponse): void;
  /** The next `times` Helix requests answer 429 with an empty bucket that refills `resetInMs` from now. */
  throttle(times: number, resetInMs: number): void;
  /** Counts the bucket down from `requests`, until it refills a minute from now. Without it the bucket is always full. */
  hasLeft(requests: number): void;
}

/** Twitch's default user-token bucket: 800 points a minute. */
const BUCKET = 800;

const ok = (body: unknown): HttpResponse => ({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const err = (status: number, message: string): HttpResponse => ({ status, headers: {}, body: JSON.stringify({ status, message }) });

/** Letters only, so a token is not caught by the log redactor's "looks random" rule: tests see registerSecret at work. */
function word(n: number): string {
  let out = "";
  do {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  } while (n > 0);
  return out;
}

export function createFakeTwitch(clock: Clock, clientId = "fakeclientid0123456789abcdefgh"): FakeTwitch {
  const devices = new Map<string, DeviceCode>();
  const access = new Map<string, FakeTokenOwner>();
  const refresh = new Map<string, RefreshToken>();
  let serial = 0;
  let lastScopes: string[] = [];
  const routes = new Map<string, (req: HttpRequest, url: URL, owner: FakeTokenOwner) => HttpResponse>();
  let throttled = 0;
  let throttleResetAt = 0;
  let bucket: { left: number; resetAt: number } | null = null;
  const now = (): number => clock.now().getTime();

  const issue = (user: FakeUser, scopes: string[]): HttpResponse => {
    serial++;
    const accessToken = `accesstoken${word(serial + 1000)}plain`;
    const refreshToken = `refreshtoken${word(serial + 5000)}plain`;
    access.set(accessToken, { user, scopes, expiresAt: now() + 4 * 3600_000, valid: true });
    refresh.set(refreshToken, { user, scopes, valid: true });
    return ok({ access_token: accessToken, expires_in: 14400, refresh_token: refreshToken, scope: scopes, token_type: "bearer" });
  };

  const live = (token: string): FakeTokenOwner | null => {
    const entry = access.get(token);
    return entry && entry.valid && entry.expiresAt > now() ? entry : null;
  };

  function answer(req: HttpRequest): HttpResponse {
    const url = new URL(req.url);
    const form = new URLSearchParams(req.body ?? "");
    const bearer = (req.headers?.authorization ?? "").replace(/^(OAuth|Bearer) /, "");
    switch (`${req.method} ${url.host}${url.pathname}`) {
      case "POST id.twitch.tv/oauth2/device": {
        if (form.get("client_id") !== clientId) return err(400, "invalid client");
        serial++;
        // As Twitch writes them: ABCD-EFGH is the first.
        const userCode = `ABCD-EFG${word(serial + 6).toUpperCase()}`;
        lastScopes = (form.get("scopes") ?? "").split(" ").filter(Boolean);
        devices.set(`devicecode${word(serial)}`, { userCode, scopes: lastScopes, state: "pending", slowDowns: 0 });
        return ok({
          device_code: `devicecode${word(serial)}`,
          expires_in: twitch.codesLast,
          interval: 5,
          user_code: userCode,
          verification_uri: `https://www.twitch.tv/activate?public=true&device-code=${userCode}`,
        });
      }
      case "POST id.twitch.tv/oauth2/token": {
        if (form.get("client_id") !== clientId) return err(400, "invalid client");
        if (form.has("client_secret")) return err(400, "a public client sends no secret");
        if (form.get("grant_type") === "urn:ietf:params:oauth:grant-type:device_code") {
          const device = devices.get(form.get("device_code") ?? "");
          if (!device || device.state === "used") return err(400, "invalid device code");
          if (device.slowDowns > 0) {
            device.slowDowns--;
            return err(400, "slow_down");
          }
          if (device.state === "pending") return err(400, "authorization_pending");
          if (device.state === "denied") return err(400, "access_denied");
          const { approvedBy, scopes } = device.state;
          device.state = "used";
          return issue(approvedBy, scopes ?? device.scopes);
        }
        if (form.get("grant_type") === "refresh_token") {
          const entry = refresh.get(form.get("refresh_token") ?? "");
          if (!entry?.valid) return err(400, "Invalid refresh token");
          entry.valid = false; // one-time use: rotated
          return issue(entry.user, entry.scopes);
        }
        return err(400, "unsupported grant");
      }
      case "GET id.twitch.tv/oauth2/validate": {
        const entry = live(bearer);
        if (!entry) return err(401, "invalid access token");
        return ok({
          client_id: clientId,
          login: entry.user.login,
          scopes: entry.scopes,
          user_id: entry.user.id,
          expires_in: Math.round((entry.expiresAt - now()) / 1000),
        });
      }
      case "GET api.twitch.tv/helix/users": {
        const entry = live(bearer);
        if (!entry || req.headers?.["client-id"] !== clientId) return err(401, "Invalid OAuth token");
        // A test may answer lookups by id or login itself; without either, it is the token's own user.
        const lookup = routes.get("GET /helix/users");
        if (lookup && (url.searchParams.has("id") || url.searchParams.has("login"))) return lookup(req, url, entry);
        return ok({
          data: [{ id: entry.user.id, login: entry.user.login, display_name: entry.user.displayName, broadcaster_type: entry.user.broadcasterType ?? "" }],
        });
      }
      case `${req.method} api.twitch.tv${url.pathname}`: {
        const handler = routes.get(`${req.method} ${url.pathname}`);
        if (!handler) return err(404, "not found");
        const entry = live(bearer);
        if (!entry || req.headers?.["client-id"] !== clientId) return err(401, "Invalid OAuth token");
        return handler(req, url, entry);
      }
      case "POST id.twitch.tv/oauth2/revoke": {
        const entry = access.get(form.get("token") ?? "");
        if (!entry) return err(400, "Invalid token");
        entry.valid = false;
        return { status: 200, headers: {}, body: "" };
      }
      default:
        return err(404, "not found");
    }
  }

  const device = (userCode: string): DeviceCode => {
    const found = [...devices.values()].find((d) => d.userCode === userCode);
    if (!found) throw new Error(`no device code ${userCode}`);
    return found;
  };

  const twitch: FakeTwitch = {
    clientId,
    calls: [],
    codesLast: 1_800,
    offline: false,
    refreshGate: null,
    async request(req) {
      const url = new URL(req.url);
      const grant = new URLSearchParams(req.body ?? "").get("grant_type") ?? undefined;
      twitch.calls.push({ method: req.method, path: url.pathname, grant });
      if (twitch.offline) throw new TypeError("fetch failed", { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${url.host}`), { code: "ENOTFOUND" }) });
      if (grant === "refresh_token" && twitch.refreshGate) await twitch.refreshGate;
      if (url.host !== "api.twitch.tv") return answer(req);
      // Helix: every answer carries the rate-limit headers (Ratelimit-Reset in Unix epoch seconds).
      const tooMany = (resetAt: number): HttpResponse => ({
        ...err(429, "Too Many Requests"),
        headers: { "ratelimit-limit": String(BUCKET), "ratelimit-remaining": "0", "ratelimit-reset": String(Math.ceil(resetAt / 1000)) },
      });
      if (throttled > 0) {
        throttled--;
        return tooMany(throttleResetAt);
      }
      if (bucket && now() >= bucket.resetAt) bucket = null;
      if (bucket?.left === 0) return tooMany(bucket.resetAt);
      if (bucket) bucket.left--;
      const response = answer(req);
      response.headers = {
        "ratelimit-limit": String(BUCKET),
        "ratelimit-remaining": String(bucket ? bucket.left : BUCKET - 1),
        "ratelimit-reset": String(bucket ? Math.ceil(bucket.resetAt / 1000) : Math.ceil(now() / 1000) + 60),
        ...response.headers,
      };
      return response;
    },
    approve: (userCode, user, scopes) => void (device(userCode).state = { approvedBy: user, scopes }),
    deny: (userCode) => void (device(userCode).state = "denied"),
    slowDown: (userCode, times) => void (device(userCode).slowDowns = times),
    lastScopes: () => lastScopes,
    signedIn: (user, scopes) => (JSON.parse(issue(user, scopes).body) as { access_token: string }).access_token,
    killAccess(token) {
      const entry = access.get(token);
      if (entry) entry.valid = false;
    },
    revokeUser(userId) {
      for (const entry of [...access.values(), ...refresh.values()]) if (entry.user.id === userId) entry.valid = false;
    },
    isLive: (token) => live(token) !== null,
    count: (path, grant) => twitch.calls.filter((c) => c.path === path && (grant === undefined || c.grant === grant)).length,
    route: (key, handler) => void routes.set(key, handler),
    throttle(times, resetInMs) {
      throttled = times;
      throttleResetAt = now() + resetInMs;
    },
    hasLeft: (requests) => void (bucket = { left: requests, resetAt: now() + 60_000 }),
  };
  return twitch;
}

export interface FakeTime {
  clock: Clock;
  schedule: Schedule;
  /** Moves time forward, running each due timer in order and letting its async work settle. */
  advance(ms: number): Promise<void>;
  /** Lets pending promise work settle without moving time. */
  settle(): Promise<void>;
}

/** Timers that each end a millisecond before the clock says so, as real ones sometimes do. */
export const endingEarly =
  (schedule: Schedule): Schedule =>
  (run, ms) =>
    schedule(run, Math.max(1, ms - 1));

/**
 * `rest`: how what a timer set going is waited for. For a stand-in on a real network, `networkAtRest` (../ports/testing.ts);
 * otherwise everything under it is in memory, and a few turns are enough.
 */
export function createFakeTime(start = Date.UTC(2026, 11, 17, 12), rest?: () => Promise<void>): FakeTime {
  let now = start;
  let order = 0;
  const timers = new Set<{ at: number; order: number; run: () => void }>();
  const settle =
    rest ??
    (async (): Promise<void> => {
      for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
  return {
    clock: { now: () => new Date(now) },
    schedule(run, ms) {
      const timer = { at: now + ms, order: order++, run };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
    async advance(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = [...timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (!due) break;
        timers.delete(due);
        now = due.at;
        due.run();
        await settle();
      }
      now = end;
      await settle();
    },
    settle,
  };
}
