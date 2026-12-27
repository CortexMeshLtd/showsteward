/**
 * Twitch's OAuth endpoints for a public client, as plain outcomes. Checked against the Twitch
 * developer docs (December 2026):
 *   https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/#device-code-grant-flow
 *   https://dev.twitch.tv/docs/authentication/refresh-tokens/
 *   https://dev.twitch.tv/docs/authentication/validate-tokens/
 *   https://dev.twitch.tv/docs/authentication/revoke-tokens/
 *   https://dev.twitch.tv/docs/api/reference/users#get-users
 * No client secret is ever sent. Network failures reject (from the HttpClient); every answer from
 * Twitch, good or bad, resolves to an outcome.
 */
import type { HttpClient, HttpResponse } from "../ports/index.js";

export const TWITCH_OAUTH_BASE = "https://id.twitch.tv/oauth2";
export const TWITCH_HELIX_BASE = "https://api.twitch.tv/helix";
export const DEVICE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";

const FORM = { "content-type": "application/x-www-form-urlencoded" };

export interface ReceivedTokens {
  accessToken: string;
  /** Twitch rotates refresh tokens: the answer to a refresh carries a new one to store. */
  refreshToken: string;
  /** Seconds the access token lasts, when Twitch said. */
  expiresIn: number | null;
  scopes: string[];
}

function json(response: HttpResponse): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(response.body);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
/** Twitch errors look like {"status":400,"message":"..."}; some also carry "error". Never holds a token. */
const errorText = (body: Record<string, unknown>): string => (str(body.message) || str(body.error)).slice(0, 200);

function tokensFrom(body: Record<string, unknown>, previousRefresh = ""): ReceivedTokens | null {
  const accessToken = str(body.access_token);
  const refreshToken = str(body.refresh_token) || previousRefresh;
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken, expiresIn: num(body.expires_in), scopes: strings(body.scope) };
}

const form = (fields: Record<string, string>): string => new URLSearchParams(fields).toString();

// ---------------------------------------------------------------- device code flow

export type DeviceStart =
  | { kind: "started"; deviceCode: string; userCode: string; verificationUri: string; expiresIn: number; interval: number }
  | { kind: "rejected"; status: number; message: string };

/** POST /oauth2/device with client_id and space-separated scopes. */
export async function startDeviceFlow(http: HttpClient, clientId: string, scopes: readonly string[]): Promise<DeviceStart> {
  const response = await http.request({
    method: "POST",
    url: `${TWITCH_OAUTH_BASE}/device`,
    headers: FORM,
    body: form({ client_id: clientId, scopes: scopes.join(" ") }),
  });
  const body = json(response);
  const deviceCode = str(body.device_code);
  const userCode = str(body.user_code);
  if (response.status !== 200 || !deviceCode || !userCode) return { kind: "rejected", status: response.status, message: errorText(body) };
  return {
    kind: "started",
    deviceCode,
    userCode,
    verificationUri: str(body.verification_uri),
    expiresIn: num(body.expires_in) ?? 1800,
    interval: num(body.interval) ?? 5,
  };
}

export type DevicePoll =
  | { kind: "tokens"; tokens: ReceivedTokens }
  /** The user has not approved yet. Documented: 400 "authorization_pending". */
  | { kind: "pending" }
  /** Polling too fast. Not in Twitch's docs; RFC 8628 says to add 5 seconds to the interval. */
  | { kind: "slow-down" }
  /** The user declined. Not in Twitch's DCF docs; RFC 8628's "access_denied". */
  | { kind: "denied" }
  /** The code is spent or has run out. Documented: 400 "invalid device code". */
  | { kind: "expired" }
  | { kind: "rejected"; status: number; message: string };

/** POST /oauth2/token with the device code grant. */
export async function pollDeviceFlow(http: HttpClient, clientId: string, scopes: readonly string[], deviceCode: string): Promise<DevicePoll> {
  const response = await http.request({
    method: "POST",
    url: `${TWITCH_OAUTH_BASE}/token`,
    headers: FORM,
    body: form({ client_id: clientId, scopes: scopes.join(" "), device_code: deviceCode, grant_type: DEVICE_GRANT_TYPE }),
  });
  const body = json(response);
  if (response.status === 200) {
    const tokens = tokensFrom(body);
    return tokens ? { kind: "tokens", tokens } : { kind: "rejected", status: 200, message: "the answer had no tokens" };
  }
  const message = errorText(body);
  const lower = message.toLowerCase();
  if (lower === "authorization_pending") return { kind: "pending" };
  if (lower === "slow_down") return { kind: "slow-down" };
  if (/access_denied|denied|declined/.test(lower)) return { kind: "denied" };
  if (/invalid device code|expired_token|expired/.test(lower)) return { kind: "expired" };
  return { kind: "rejected", status: response.status, message };
}

// ---------------------------------------------------------------- refresh, validate, revoke

export type RefreshResult =
  | { kind: "tokens"; tokens: ReceivedTokens }
  /** 400 "Invalid refresh token" (spent, expired after 30 days, password changed, app disconnected) or 401. Sign in again. */
  | { kind: "invalid"; message: string }
  /** Twitch had a problem (5xx and the like). Try again later; the session is not over. */
  | { kind: "error"; status: number };

/** POST /oauth2/token with grant_type=refresh_token. A public client sends no secret. */
export async function refreshTokens(http: HttpClient, clientId: string, refreshToken: string): Promise<RefreshResult> {
  const response = await http.request({
    method: "POST",
    url: `${TWITCH_OAUTH_BASE}/token`,
    headers: FORM,
    body: form({ client_id: clientId, grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  const body = json(response);
  if (response.status === 200) {
    const tokens = tokensFrom(body, refreshToken);
    return tokens ? { kind: "tokens", tokens } : { kind: "error", status: 200 };
  }
  if (response.status === 400 || response.status === 401) return { kind: "invalid", message: errorText(body) };
  return { kind: "error", status: response.status };
}

export type ValidateResult =
  | { kind: "valid"; clientId: string; userId: string; login: string; scopes: string[]; expiresIn: number | null }
  /** 401 "invalid access token". */
  | { kind: "invalid" }
  | { kind: "error"; status: number };

/** GET /oauth2/validate. Twitch requires this at start and hourly. */
export async function validateToken(http: HttpClient, accessToken: string): Promise<ValidateResult> {
  const response = await http.request({ method: "GET", url: `${TWITCH_OAUTH_BASE}/validate`, headers: { authorization: `OAuth ${accessToken}` } });
  if (response.status === 401) return { kind: "invalid" };
  const body = json(response);
  if (response.status !== 200 || !str(body.user_id)) return { kind: "error", status: response.status };
  return {
    kind: "valid",
    clientId: str(body.client_id),
    userId: str(body.user_id),
    login: str(body.login),
    scopes: strings(body.scopes),
    expiresIn: num(body.expires_in),
  };
}

/** POST /oauth2/revoke. Best effort: the tokens are forgotten locally whatever Twitch answers. */
export async function revokeToken(http: HttpClient, clientId: string, accessToken: string): Promise<void> {
  await http.request({ method: "POST", url: `${TWITCH_OAUTH_BASE}/revoke`, headers: FORM, body: form({ client_id: clientId, token: accessToken }) });
}

/**
 * Get Users for the token's own user (no scope needed: https://dev.twitch.tv/docs/api/reference/users#get-users).
 * broadcaster_type is "affiliate", "partner" or "" (a normal broadcaster). null when Twitch did not answer.
 */
export async function fetchUserInfo(
  http: HttpClient,
  clientId: string,
  accessToken: string,
): Promise<{ displayName: string | null; broadcasterType: "affiliate" | "partner" | "" | null } | null> {
  const response = await http.request({
    method: "GET",
    url: `${TWITCH_HELIX_BASE}/users`,
    headers: { "client-id": clientId, authorization: `Bearer ${accessToken}` },
  });
  if (response.status !== 200) return null;
  const data = json(response).data;
  const first: unknown = Array.isArray(data) ? data[0] : null;
  const user = first !== null && typeof first === "object" ? (first as Record<string, unknown>) : {};
  const type = user.broadcaster_type;
  return {
    displayName: str(user.display_name) || null,
    broadcasterType: type === "affiliate" || type === "partner" || type === "" ? type : null,
  };
}
