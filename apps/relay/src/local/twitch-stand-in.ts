/**
 * A stand-in for Twitch on this computer (127.0.0.1), for the relay's tests and the plan suite: the parts of
 * id.twitch.tv and api.twitch.tv the mod view uses (decision record 64). It works things out by itself, as Twitch
 * does (lesson 126), and checks every call against Twitch's documented contract: the token, the Client-Id that made it,
 * the scope each route needs, and the ids (a moderator id must be the token's own user, who must be a mod of the
 * channel or the broadcaster). Every call is recorded, tokens never.
 *
 * id.twitch.tv (dev.twitch.tv/docs/authentication/getting-tokens-oidc):
 *   GET  /oauth2/authorize   the implicit OIDC sign-in, approved at once as the user the test chose (or refused)
 *   GET  /oauth2/keys        the key ID tokens are signed with (RS256, kid "1"), made when the stand-in starts
 *   GET  /oauth2/validate    whose a token is
 * api.twitch.tv (dev.twitch.tv/docs/api/reference), with Twitch's CORS answers, as the page calls them from a browser:
 *   POST   /helix/chat/messages          user:write:chat
 *   DELETE /helix/moderation/chat        moderator:manage:chat_messages
 *   POST   /helix/moderation/bans        moderator:manage:banned_users (a ban, or a time-out with duration)
 *   DELETE /helix/moderation/bans        moderator:manage:banned_users
 *   POST   /helix/moderation/warnings    moderator:manage:warnings
 *   POST   /helix/chat/shoutouts         moderator:manage:shoutouts (the channel live; 2 minutes between, 60 for the same one)
 *   PUT    /helix/moderation/shield_mode moderator:manage:shield_mode
 *   GET    /helix/moderation/channels    user:read:moderated_channels, paged
 *   GET    /helix/moderation/moderators  moderation:read or channel:manage:moderators, the broadcaster's own token, paged
 *   GET    /helix/users                  any token; by id and login, at most 100 together
 *
 * What Twitch does not allow, and the stand-in refuses the same way: a moderator_id or sender_id that is not the
 * token's user; moderating a channel the user doesn't moderate; banning or warning the broadcaster; banning someone
 * banned already, or unbanning someone who isn't; a shout-out to the channel itself or while it is offline; reading
 * another user's moderated channels, or another channel's moderators.
 */
import { createPrivateKey, createSign, generateKeyPairSync, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const TWITCH_ISSUER = "https://id.twitch.tv/oauth2";

export interface StandInUser {
  /** Twitch's user id: digits. */
  id: string;
  login: string;
  /** The display name. */
  name: string;
}

export interface StandInCall {
  method: string;
  /** The path without the query. */
  path: string;
  query: Record<string, string | string[]>;
  body: unknown;
  /** Whose token it was; null when there was none that worked. */
  userId: string | null;
  status: number;
}

export interface IdTokenOptions {
  nonce?: string | null;
  aud?: string;
  iss?: string;
  /** Seconds since 1970; by default 15 minutes from now, as Twitch's examples. */
  exp?: number;
  iat?: number;
  /** Signed with a key that is not in /oauth2/keys. */
  forged?: boolean;
  kid?: string;
  alg?: string;
  preferredUsername?: boolean;
}

export interface TwitchStandIn {
  /** "http://127.0.0.1:<port>": both id.twitch.tv and api.twitch.tv. */
  url: string;
  port: number;
  clientId: string;
  /** Every call, oldest first. */
  calls: StandInCall[];
  addUser(user: StandInUser): void;
  /** Who /oauth2/authorize signs in as from now on; null: the user says no (access_denied). */
  signInAs(userId: string | null): void;
  /** The redirect addresses registered for the client. Empty (at first): any http://127.0.0.1 or localhost address. */
  setRedirectUris(uris: string[]): void;
  /** The channel's moderators, replacing the list. */
  setMods(broadcasterId: string, userIds: string[]): void;
  setLive(broadcasterId: string, live: boolean): void;
  /** A token as Twitch would give it after a sign-in, for a test that skips the browser. */
  token(userId: string, scopes: readonly string[], clientId?: string): string;
  revoke(token: string): void;
  /** An ID token, made as Twitch makes them, or wrong in the ways asked for. */
  idToken(userId: string, options?: IdTokenOptions): string;
  /** Who is banned now, by channel; shield mode by channel; chat messages sent. */
  state(): {
    banned: Record<string, string[]>;
    shield: Record<string, boolean>;
    messages: { broadcasterId: string; senderId: string; message: string; id: string }[];
  };
  stop(): Promise<void>;
}

interface Token {
  userId: string;
  scopes: string[];
  clientId: string;
  expiresAt: number;
}

const base64Url = (bytes: Buffer): string => bytes.toString("base64url");
const TOKEN_MS = 4 * 60 * 60 * 1000;

function makeKey(): { privateKey: KeyObject; jwk: { kty: string; n: string; e: string } } {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as { kty: string; n: string; e: string };
  return { privateKey: createPrivateKey(privateKey.export({ format: "pem", type: "pkcs8" })), jwk };
}

/** Helix's `{ "data": { ... } }` body, or null. */
const dataOf = (body: Record<string, unknown> | null): Record<string, unknown> | null =>
  typeof body?.data === "object" && body.data !== null && !Array.isArray(body.data) ? (body.data as Record<string, unknown>) : null;

const helixError = (status: number, message: string): { status: number; body: unknown } => ({
  status,
  body: {
    error: { 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 409: "Conflict", 429: "Too Many Requests" }[status] ?? "Error",
    status,
    message,
  },
});

/** `clock`: what time it is, for how old its tokens are. Left out: the real time. */
export async function startTwitchStandIn(options: { clientId: string; users?: StandInUser[]; clock?: () => number }): Promise<TwitchStandIn> {
  const { clientId, clock = Date.now } = options;
  const signing = makeKey();
  const forger = makeKey();
  const users = new Map<string, StandInUser>((options.users ?? []).map((user) => [user.id, user]));
  const tokens = new Map<string, Token>();
  const mods = new Map<string, Set<string>>();
  const live = new Map<string, boolean>();
  const banned = new Map<string, Map<string, number | null>>();
  const shield = new Map<string, boolean>();
  const shoutouts: { from: string; to: string; at: number }[] = [];
  const messages: { broadcasterId: string; senderId: string; message: string; id: string }[] = [];
  const calls: StandInCall[] = [];
  let signedIn: string | null = null;
  let redirectUris: string[] = [];

  const issue = (userId: string, scopes: readonly string[], client = clientId): string => {
    const token = randomBytes(15).toString("hex").slice(0, 30);
    tokens.set(token, { userId, scopes: [...scopes], clientId: client, expiresAt: clock() + TOKEN_MS });
    return token;
  };
  const tokenOf = (value: string | undefined): Token | null => {
    const found = value ? tokens.get(value) : undefined;
    return found && found.expiresAt > clock() ? found : null;
  };

  const sign = (header: object, claims: object, key: KeyObject): string => {
    const body = `${base64Url(Buffer.from(JSON.stringify(header)))}.${base64Url(Buffer.from(JSON.stringify(claims)))}`;
    return `${body}.${base64Url(createSign("RSA-SHA256").update(body).sign(key))}`;
  };
  const idToken = (userId: string, given: IdTokenOptions = {}): string => {
    const now = Math.floor(clock() / 1000);
    const user = users.get(userId);
    const claims: Record<string, unknown> = {
      aud: given.aud ?? clientId,
      exp: given.exp ?? now + 900,
      iat: given.iat ?? now,
      iss: given.iss ?? TWITCH_ISSUER,
      sub: userId,
      azp: given.aud ?? clientId,
    };
    if (given.nonce !== null && given.nonce !== undefined) claims.nonce = given.nonce;
    if (given.preferredUsername !== false && user) claims.preferred_username = user.name;
    return sign({ alg: given.alg ?? "RS256", typ: "JWT", kid: given.kid ?? "1" }, claims, given.forged ? forger.privateKey : signing.privateKey);
  };

  const redirectAllowed = (uri: string): boolean => {
    if (redirectUris.length > 0) return redirectUris.includes(uri);
    if (!URL.canParse(uri)) return false;
    const url = new URL(uri);
    return url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
  };

  /** /oauth2/authorize: Twitch shows its own page for a bad client or redirect, and sends anything else back. */
  const authorize = (url: URL): { status: number; headers: Record<string, string>; body: string } => {
    const query = url.searchParams;
    const redirect = query.get("redirect_uri") ?? "";
    if (query.get("client_id") !== clientId) return { status: 400, headers: { "content-type": "text/plain" }, body: "invalid client" };
    if (!redirectAllowed(redirect)) return { status: 400, headers: { "content-type": "text/plain" }, body: "redirect_mismatch" };
    const state = query.get("state");
    const back = (params: Record<string, string>, inFragment: boolean): { status: number; headers: Record<string, string>; body: string } => {
      const withState = state === null ? params : { ...params, state };
      const to = new URL(redirect);
      if (inFragment) to.hash = new URLSearchParams(withState).toString();
      else to.search = new URLSearchParams(withState).toString();
      return { status: 302, headers: { location: to.href }, body: "" };
    };
    const responseType = (query.get("response_type") ?? "").split(" ").sort().join(" ");
    const scopes = (query.get("scope") ?? "").split(" ").filter((scope) => scope !== "");
    if (!["id_token", "id_token token", "token"].includes(responseType)) {
      return back({ error: "unsupported_response_type", error_description: "The response type is not supported." }, false);
    }
    if (responseType.includes("id_token") && !scopes.includes("openid")) {
      return back({ error: "invalid_scope", error_description: "An ID token needs the openid scope." }, false);
    }
    if (signedIn === null) return back({ error: "access_denied", error_description: "The user denied you access" }, false);
    const user = users.get(signedIn);
    if (!user) return back({ error: "server_error", error_description: "No such user." }, false);
    const params: Record<string, string> = { scope: scopes.join(" "), token_type: "bearer" };
    if (responseType.includes("token") && responseType !== "id_token") params.access_token = issue(user.id, scopes);
    if (responseType.includes("id_token")) {
      let wantsName: boolean;
      try {
        const claims = JSON.parse(query.get("claims") ?? "{}") as { id_token?: Record<string, unknown> };
        wantsName = claims.id_token !== undefined && "preferred_username" in claims.id_token;
      } catch {
        return back({ error: "invalid_request", error_description: "claims is not JSON." }, false);
      }
      params.id_token = idToken(user.id, { nonce: query.get("nonce"), preferredUsername: wantsName });
    }
    return back(params, true);
  };

  const userJson = (user: StandInUser): object => ({
    id: user.id,
    login: user.login,
    display_name: user.name,
    type: "",
    broadcaster_type: "",
    description: "",
    profile_image_url: "",
    offline_image_url: "",
    view_count: 0,
    created_at: "2020-01-01T00:00:00Z",
  });
  const canModerate = (userId: string, broadcasterId: string): boolean => userId === broadcasterId || (mods.get(broadcasterId)?.has(userId) ?? false);
  const page = <T>(list: T[], query: URLSearchParams): { data: T[]; pagination: { cursor?: string } } | null => {
    const first = Number(query.get("first") ?? "20");
    const after = Number(query.get("after") ?? "0");
    if (!Number.isInteger(first) || first < 1 || first > 100 || !Number.isInteger(after) || after < 0) return null;
    const data = list.slice(after, after + first);
    return { data, pagination: after + first < list.length ? { cursor: String(after + first) } : {} };
  };

  /** One Helix call, once the token and its Client-Id are known to be right. */
  const helix = (
    method: string,
    path: string,
    query: URLSearchParams,
    body: Record<string, unknown> | null,
    token: Token,
  ): { status: number; body: unknown } => {
    const needs = (...scopes: string[]): boolean => scopes.some((scope) => token.scopes.includes(scope));
    const missing = (scope: string) => helixError(401, `Missing scope: ${scope}`);
    const broadcasterId = query.get("broadcaster_id") ?? "";
    const moderatorId = query.get("moderator_id") ?? "";
    const moderating = (scope: string): { status: number; body: unknown } | null => {
      if (!needs(scope)) return missing(scope);
      if (!/^[0-9]+$/.test(broadcasterId) || !/^[0-9]+$/.test(moderatorId)) return helixError(400, "Missing required parameter");
      if (moderatorId !== token.userId) return helixError(401, "The ID in moderator_id must match the user ID found in the request's OAuth token.");
      if (!users.has(broadcasterId)) return helixError(400, "The broadcaster_id is not valid.");
      if (!canModerate(token.userId, broadcasterId)) return helixError(403, "The user in moderator_id is not one of the broadcaster's moderators.");
      return null;
    };
    const route = `${method} ${path}`;
    switch (route) {
      case "POST /helix/chat/messages": {
        if (!needs("user:write:chat")) return missing("user:write:chat");
        const { broadcaster_id: to, sender_id: from, message } = body ?? {};
        if (typeof to !== "string" || typeof from !== "string" || typeof message !== "string" || message.length === 0)
          return helixError(400, "Missing required parameter");
        if (from !== token.userId) return helixError(403, "The sender must have authorized the app.");
        if (message.length > 500) return helixError(422, "The message is too large.");
        if (!users.has(to)) return helixError(400, "The broadcaster_id is not valid.");
        const id = randomUUID();
        messages.push({ broadcasterId: to, senderId: from, message, id });
        return { status: 200, body: { data: [{ message_id: id, is_sent: true, drop_reason: null }] } };
      }
      case "DELETE /helix/moderation/chat": {
        const refused = moderating("moderator:manage:chat_messages");
        if (refused) return refused;
        const id = query.get("message_id");
        // Chat messages are Twitch's UUIDs; viewers' ones never pass through here, so any of that shape is taken.
        if (id !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
          return helixError(404, "The ID in message_id was not found.");
        return { status: 204, body: null };
      }
      case "POST /helix/moderation/bans": {
        const refused = moderating("moderator:manage:banned_users");
        if (refused) return refused;
        const data = dataOf(body);
        const userId = data?.user_id;
        if (typeof userId !== "string" || !/^[0-9]+$/.test(userId)) return helixError(400, "Missing required parameter user_id");
        const duration = data?.duration;
        if (duration !== undefined && (typeof duration !== "number" || !Number.isInteger(duration) || duration < 1 || duration > 1_209_600)) {
          return helixError(400, "The value in the duration field is not valid.");
        }
        if (data?.reason !== undefined && (typeof data.reason !== "string" || data.reason.length > 500))
          return helixError(400, "The text in the reason field is too long.");
        if (userId === broadcasterId) return helixError(400, "The user specified in the user_id field may not be banned.");
        const channel = banned.get(broadcasterId) ?? new Map<string, number | null>();
        const until = channel.get(userId);
        if (until === null) return helixError(400, "The user specified in the user_id field is already banned.");
        const end = duration === undefined ? null : clock() + duration * 1000;
        channel.set(userId, end);
        banned.set(broadcasterId, channel);
        const at = new Date(clock()).toISOString();
        return {
          status: 200,
          body: {
            data: [
              {
                broadcaster_id: broadcasterId,
                moderator_id: moderatorId,
                user_id: userId,
                created_at: at,
                end_time: end === null ? null : new Date(end).toISOString(),
              },
            ],
          },
        };
      }
      case "DELETE /helix/moderation/bans": {
        const refused = moderating("moderator:manage:banned_users");
        if (refused) return refused;
        const userId = query.get("user_id") ?? "";
        const channel = banned.get(broadcasterId);
        const until = channel?.get(userId);
        if (until === undefined || (until !== null && until <= clock())) return helixError(400, "The user specified in the user_id field is not banned.");
        channel?.delete(userId);
        return { status: 204, body: null };
      }
      case "POST /helix/moderation/warnings": {
        const refused = moderating("moderator:manage:warnings");
        if (refused) return refused;
        const data = dataOf(body);
        if (typeof data?.user_id !== "string" || typeof data.reason !== "string" || data.reason.length === 0)
          return helixError(400, "Missing required parameter");
        if (data.reason.length > 500) return helixError(400, "The text in the reason field is too long.");
        if (data.user_id === broadcasterId) return helixError(400, "The user specified in the user_id field may not be warned.");
        return { status: 200, body: { data: [{ broadcaster_id: broadcasterId, user_id: data.user_id, moderator_id: moderatorId, reason: data.reason }] } };
      }
      case "POST /helix/chat/shoutouts": {
        if (!needs("moderator:manage:shoutouts")) return missing("moderator:manage:shoutouts");
        const from = query.get("from_broadcaster_id") ?? "";
        const to = query.get("to_broadcaster_id") ?? "";
        if (moderatorId !== token.userId) return helixError(401, "The ID in moderator_id must match the user ID found in the request's OAuth token.");
        if (!users.has(from) || !users.has(to)) return helixError(400, "The broadcaster ID is not valid.");
        if (!canModerate(token.userId, from)) return helixError(403, "The user in moderator_id is not one of the broadcaster's moderators.");
        if (from === to) return helixError(400, "The broadcaster may not give themselves a Shoutout.");
        if (!(live.get(from) ?? true)) return helixError(400, "The broadcaster is not streaming live or does not have one or more viewers.");
        const now = clock();
        if (shoutouts.some((one) => one.from === from && (now - one.at < 2 * 60_000 || (one.to === to && now - one.at < 60 * 60_000)))) {
          return helixError(429, "The broadcaster may not send a Shoutout yet.");
        }
        shoutouts.push({ from, to, at: now });
        return { status: 204, body: null };
      }
      case "PUT /helix/moderation/shield_mode": {
        const refused = moderating("moderator:manage:shield_mode");
        if (refused) return refused;
        if (typeof body?.is_active !== "boolean") return helixError(400, "The value in the is_active field is not valid.");
        shield.set(broadcasterId, body.is_active);
        const mod = users.get(moderatorId)!;
        return {
          status: 200,
          body: {
            data: [
              {
                is_active: body.is_active,
                moderator_id: mod.id,
                moderator_login: mod.login,
                moderator_name: mod.name,
                last_activated_at: new Date(clock()).toISOString(),
              },
            ],
          },
        };
      }
      case "GET /helix/moderation/channels": {
        if (!needs("user:read:moderated_channels")) return missing("user:read:moderated_channels");
        if (query.get("user_id") !== token.userId) return helixError(400, "The user_id must match the user ID in the access token.");
        const list = [...mods.entries()]
          .filter(([, set]) => set.has(token.userId))
          .map(([id]) => users.get(id))
          .filter((user): user is StandInUser => user !== undefined)
          .map((user) => ({ broadcaster_id: user.id, broadcaster_login: user.login, broadcaster_name: user.name }));
        const paged = page(list, query);
        return paged ? { status: 200, body: paged } : helixError(400, "The value in first is not valid.");
      }
      case "GET /helix/moderation/moderators": {
        if (!needs("moderation:read", "channel:manage:moderators")) return missing("moderation:read");
        if (broadcasterId !== token.userId) return helixError(400, "The broadcaster_id must match the user ID in the access token.");
        const wanted = query.getAll("user_id");
        if (wanted.length > 100) return helixError(400, "Too many user_id values.");
        const list = [...(mods.get(broadcasterId) ?? [])]
          .filter((id) => wanted.length === 0 || wanted.includes(id))
          .map((id) => users.get(id))
          .filter((user): user is StandInUser => user !== undefined)
          .map((user) => ({ user_id: user.id, user_login: user.login, user_name: user.name }));
        const paged = page(list, query);
        return paged ? { status: 200, body: paged } : helixError(400, "The value in first is not valid.");
      }
      case "GET /helix/users": {
        const ids = query.getAll("id");
        const logins = query.getAll("login").map((login) => login.toLowerCase());
        if (ids.length + logins.length > 100) return helixError(400, "The request exceeded the maximum allowed number of id and/or login query parameters.");
        const found =
          ids.length + logins.length === 0
            ? [users.get(token.userId)]
            : [...users.values()].filter((user) => ids.includes(user.id) || logins.includes(user.login));
        return { status: 200, body: { data: found.filter((user): user is StandInUser => user !== undefined).map(userJson) } };
      }
      default:
        return helixError(404, "Not Found");
    }
  };

  const readBody = async (request: IncomingMessage): Promise<string> => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  };
  const cors = { "access-control-allow-origin": "*" };

  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const method = request.method ?? "GET";
      const text = await readBody(request);
      let body: unknown = null;
      if (text !== "") {
        try {
          body = JSON.parse(text) as unknown;
        } catch {
          body = text;
        }
      }
      const query: Record<string, string | string[]> = {};
      for (const key of new Set(url.searchParams.keys())) {
        const all = url.searchParams.getAll(key);
        query[key] = all.length === 1 ? all[0]! : all;
      }
      const record = (userId: string | null, status: number): void => void calls.push({ method, path: url.pathname, query, body, userId, status });
      const answer = (status: number, value: unknown, headers: Record<string, string> = {}): void => {
        if (value === null) response.writeHead(status, headers).end();
        else response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(value));
      };

      if (method === "OPTIONS") {
        // A browser asks first (CORS), as for Twitch's own API.
        response
          .writeHead(204, {
            ...cors,
            "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
            "access-control-allow-headers": "authorization, client-id, content-type",
            "access-control-max-age": "600",
          })
          .end();
        return;
      }
      if (method === "GET" && url.pathname === "/oauth2/authorize") {
        const result = authorize(url);
        record(signedIn, result.status);
        response.writeHead(result.status, result.headers).end(result.body);
        return;
      }
      if (method === "GET" && url.pathname === "/oauth2/keys") {
        record(null, 200);
        answer(200, { keys: [{ alg: "RS256", e: signing.jwk.e, kid: "1", kty: "RSA", n: signing.jwk.n, use: "sig" }] }, cors);
        return;
      }
      if (method === "GET" && url.pathname === "/oauth2/validate") {
        const given = /^OAuth (.+)$/i.exec(request.headers.authorization ?? "")?.[1];
        const token = tokenOf(given);
        const user = token ? users.get(token.userId) : undefined;
        record(token?.userId ?? null, token && user ? 200 : 401);
        if (!token || !user) return answer(401, { status: 401, message: "invalid access token" }, cors);
        return answer(
          200,
          {
            client_id: token.clientId,
            login: user.login,
            scopes: token.scopes,
            user_id: user.id,
            expires_in: Math.floor((token.expiresAt - clock()) / 1000),
          },
          cors,
        );
      }
      if (url.pathname.startsWith("/helix/")) {
        const given = /^Bearer (.+)$/i.exec(request.headers.authorization ?? "")?.[1];
        const token = tokenOf(given);
        const client = request.headers["client-id"];
        if (!token) {
          record(null, 401);
          return answer(401, helixError(401, "Invalid OAuth token").body, cors);
        }
        if (client !== token.clientId) {
          record(token.userId, 401);
          return answer(401, helixError(401, "Client ID and OAuth token do not match").body, cors);
        }
        const json = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
        if (body !== null && json === null) {
          record(token.userId, 400);
          return answer(400, helixError(400, "The body is not JSON.").body, cors);
        }
        const result = helix(method, url.pathname, url.searchParams, json, token);
        record(token.userId, result.status);
        return answer(result.status, result.body, cors);
      }
      record(null, 404);
      answer(404, { error: "Not Found", status: 404, message: "" });
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    clientId,
    calls,
    addUser: (user) => void users.set(user.id, user),
    signInAs: (userId) => {
      signedIn = userId;
    },
    setRedirectUris: (uris) => {
      redirectUris = [...uris];
    },
    setMods: (broadcasterId, userIds) => void mods.set(broadcasterId, new Set(userIds)),
    setLive: (broadcasterId, isLive) => void live.set(broadcasterId, isLive),
    token: issue,
    revoke: (token) => void tokens.delete(token),
    idToken,
    state: () => ({
      banned: Object.fromEntries(
        [...banned.entries()].map(([channel, map]) => [channel, [...map.entries()].filter(([, until]) => until === null || until > clock()).map(([id]) => id)]),
      ),
      shield: Object.fromEntries(shield),
      messages: [...messages],
    }),
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
