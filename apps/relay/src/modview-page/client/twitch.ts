/**
 * Twitch, from the mod's own browser (MV-01, MV-04, MV-15): signing in with OpenID Connect's implicit flow, and
 * moderating on Helix as the mod, so Twitch's own logs show them. The access token stays in this tab's
 * sessionStorage; only the ID token (which proves who they are and can do nothing) goes to the relay.
 *
 * Inside a ShowSteward window (MV-18) the same moderating goes through the window's `call` instead, and the token
 * stays in the streamer's ShowSteward.
 */
import { MODVIEW_TWITCH_SCOPES, type ModViewWindowCallParams } from "@showsteward/protocol/modview";

/** OpenID Connect's implicit flow: an access token and an ID token, straight back to this page. */
export function authorizeUrl(options: {
  authBase: string;
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  /** "Use a different Twitch account": Twitch asks again instead of carrying on as whoever is signed in there. */
  forceVerify: boolean;
}): string {
  const url = new URL("/oauth2/authorize", options.authBase);
  url.searchParams.set("response_type", "token id_token");
  url.searchParams.set("client_id", options.clientId);
  url.searchParams.set("redirect_uri", options.redirectUri);
  url.searchParams.set("scope", MODVIEW_TWITCH_SCOPES.join(" "));
  url.searchParams.set("state", options.state);
  url.searchParams.set("nonce", options.nonce);
  url.searchParams.set("claims", JSON.stringify({ id_token: { preferred_username: null } }));
  if (options.forceVerify) url.searchParams.set("force_verify", "true");
  return url.toString();
}

export type TwitchReturn =
  | { kind: "signed-in"; accessToken: string; idToken: string; state: string; scopes: string[] }
  | { kind: "refused"; state: string | null; error: string }
  | null;

/** What Twitch put on the way back: in the fragment for a sign-in, in the query (or the fragment) for a refusal. Null when neither. */
export function readReturn(hash: string, search: string): TwitchReturn {
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  const query = new URLSearchParams(search.replace(/^\?/, ""));
  const accessToken = fragment.get("access_token");
  const idToken = fragment.get("id_token");
  const state = fragment.get("state") ?? query.get("state");
  if (accessToken !== null && idToken !== null && state !== null) {
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(accessToken) || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(idToken) || idToken.length > 4096) {
      return { kind: "refused", state, error: "bad" };
    }
    return { kind: "signed-in", accessToken, idToken, state, scopes: (fragment.get("scope") ?? "").split(/[ +]/).filter(Boolean) };
  }
  const error = fragment.get("error") ?? query.get("error");
  if (error !== null) return { kind: "refused", state, error: error.slice(0, 80) };
  return null;
}

/** The name in an ID token, for "Signed in as" while the relay checks it (MV-01). Read only; the relay checks the signature. */
export function idTokenName(idToken: string): string | null {
  const payload = idToken.split(".")[1];
  if (payload === undefined) return null;
  try {
    const json = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (char) => char.charCodeAt(0)))) as { preferred_username?: unknown };
    return typeof claims.preferred_username === "string" && claims.preferred_username.length <= 64 ? claims.preferred_username : null;
  } catch {
    return null;
  }
}

/** A moderating call, as the window's `call` takes it (the same list: MODVIEW_WINDOW_CALLS). */
export type ModCall = Omit<ModViewWindowCallParams, "channel">;

export interface HelixRequest {
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** Path and query, from /helix. */
  path: string;
  body: object | null;
}

/** Twitch's reference for each call, with the mod as the moderator (and as the sender of a chat message). */
export function helixRequest(call: ModCall, ids: { broadcasterId: string; moderatorId: string }): HelixRequest {
  const query = (pairs: Record<string, string>): string => new URLSearchParams(pairs).toString();
  const both = { broadcaster_id: ids.broadcasterId, moderator_id: ids.moderatorId };
  const need = (value: string | undefined, what: string): string => {
    if (value === undefined || value === "") throw new Error(`${call.call} needs ${what}.`);
    return value;
  };
  switch (call.call) {
    case "chat.send":
      return {
        method: "POST",
        path: "/helix/chat/messages",
        body: { broadcaster_id: ids.broadcasterId, sender_id: ids.moderatorId, message: need(call.text, "a message") },
      };
    case "message.delete":
      return { method: "DELETE", path: `/helix/moderation/chat?${query({ ...both, message_id: need(call.messageId, "a message") })}`, body: null };
    case "user.timeout":
      return {
        method: "POST",
        path: `/helix/moderation/bans?${query(both)}`,
        body: { data: { user_id: need(call.userId, "a viewer"), duration: call.seconds ?? 600, ...(call.text ? { reason: call.text } : {}) } },
      };
    case "user.ban":
      return {
        method: "POST",
        path: `/helix/moderation/bans?${query(both)}`,
        body: { data: { user_id: need(call.userId, "a viewer"), ...(call.text ? { reason: call.text } : {}) } },
      };
    case "user.unban":
      return { method: "DELETE", path: `/helix/moderation/bans?${query({ ...both, user_id: need(call.userId, "a viewer") })}`, body: null };
    case "user.warn":
      return {
        method: "POST",
        path: `/helix/moderation/warnings?${query(both)}`,
        body: { data: { user_id: need(call.userId, "a viewer"), reason: need(call.text, "a reason") } },
      };
    case "shoutout":
      return {
        method: "POST",
        path: `/helix/chat/shoutouts?${query({ from_broadcaster_id: ids.broadcasterId, to_broadcaster_id: need(call.userId, "a channel"), moderator_id: ids.moderatorId })}`,
        body: null,
      };
    case "shield":
      return { method: "PUT", path: `/helix/moderation/shield_mode?${query(both)}`, body: { is_active: call.on === true } };
  }
}

export type HelixOutcome = { ok: true } | { ok: false; signedOut: boolean; words: string };

/** Twitch's answer, in plain words. 401 means the mod's Twitch sign-in has ended (MV-10). */
export async function readHelix(response: Response, call: ModCall): Promise<HelixOutcome> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const message =
    typeof body === "object" && body !== null && typeof (body as { message?: unknown }).message === "string"
      ? (body as { message: string }).message.slice(0, 200)
      : null;
  if (response.ok) {
    if (call.call === "chat.send") {
      const sent = (body as { data?: { is_sent?: unknown; drop_reason?: { message?: unknown } | null }[] } | null)?.data?.[0];
      if (sent && sent.is_sent === false) {
        const why = typeof sent.drop_reason?.message === "string" ? sent.drop_reason.message.slice(0, 200) : null;
        return { ok: false, signedOut: false, words: why === null ? "Twitch didn't send it." : `Twitch didn't send it: ${why}` };
      }
    }
    return { ok: true };
  }
  if (response.status === 401) return { ok: false, signedOut: true, words: "Your Twitch sign-in has ended." };
  if (response.status === 429) return { ok: false, signedOut: false, words: "Twitch says that's too many at once. Try again in a moment." };
  return { ok: false, signedOut: false, words: message === null ? `Twitch said no (${response.status}).` : `Twitch said no: ${message}` };
}

/**
 * GET /helix/moderation/channels with the mod's own token: every channel Twitch says they mod for, its user id by its
 * login. It tells "not a mod" from "hasn't given you" (MV-02), and which channels may be listed at all: a streamer can
 * put anybody on their own list. Null when Twitch couldn't say it whole.
 */
export async function moddedChannels(apiBase: string, clientId: string, token: string, userId: string): Promise<ReadonlyMap<string, string> | null> {
  const channels = new Map<string, string>();
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const url = new URL("/helix/moderation/channels", apiBase);
    url.searchParams.set("user_id", userId);
    url.searchParams.set("first", "100");
    if (after !== null) url.searchParams.set("after", after);
    let body: { data?: { broadcaster_id?: unknown; broadcaster_login?: unknown }[]; pagination?: { cursor?: unknown } };
    try {
      const response = await fetch(url, { headers: { "Client-Id": clientId, Authorization: `Bearer ${token}` }, credentials: "omit", cache: "no-store" });
      if (!response.ok) return null;
      body = (await response.json()) as typeof body;
    } catch {
      return null;
    }
    if (!Array.isArray(body.data)) return null;
    for (const { broadcaster_id: id, broadcaster_login: login } of body.data) if (typeof id === "string" && typeof login === "string") channels.set(login, id);
    after = typeof body.pagination?.cursor === "string" && body.pagination.cursor !== "" ? body.pagination.cursor : null;
    if (after === null) return channels;
  }
  return null;
}
