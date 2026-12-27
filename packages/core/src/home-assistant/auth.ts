/**
 * Signing in with Home Assistant (S-54; decision record 63; research 19): its OAuth2 endpoints, as its own
 * documentation and source describe them (contributors.home-assistant.io, auth API).
 *
 * - `/auth/authorize` is Home Assistant's own sign-in page, opened in the browser with ShowSteward's client_id (a
 *   page on ShowSteward's website, which names the return address), a return address on this computer, a state
 *   and a PKCE challenge (S256). No client secret: there is none for Home Assistant.
 * - `/auth/token` trades the code (with the PKCE verifier) for an access token, which lasts 30 minutes, and a
 *   refresh token, which ends when it goes unused for 90 days. The same endpoint gives new access tokens.
 * - `/auth/revoke` ends the refresh token, and every access token made from it. It always answers 200.
 *
 * Tokens are only ever sent in a form body, never in an address, and never logged.
 */
import { createHash, randomBytes } from "node:crypto";
import { HA_CLIENT_ID, HA_RETURN_PATH } from "@showsteward/protocol";
import { shortAddress } from "./address.js";
import { codeOf, outOfDate, outOfDateReason, pinnedPost, UNTRUSTED_CERTIFICATE, type HaPin, type OutOfDate } from "./certificate.js";

/** How long Home Assistant has to answer one request. */
const HTTP_MS = 10_000;

export interface Pkce {
  verifier: string;
  challenge: string;
}

/** RFC 7636: a verifier of 43 unreserved characters, and its S256 challenge. */
export function makePkce(): Pkce {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

/** Home Assistant's sign-in page for the browser, coming back to `port` on this computer. */
export function authorizeUrl(address: string, port: number, state: string, challenge: string): string {
  const url = new URL("/auth/authorize", address);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: HA_CLIENT_ID,
    redirect_uri: `http://127.0.0.1:${port}${HA_RETURN_PATH}`,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.href;
}

/** "2026.12.1" is at least "2026.10.1". A beta or an unreadable version is not. */
export function versionAtLeast(version: string, wanted: string): boolean {
  const parts = (v: string): number[] | null => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:\.dev\d*)?$/.exec(v.trim());
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const have = parts(version);
  const need = parts(wanted);
  if (!have || !need) return false;
  for (let i = 0; i < 3; i++) if (have[i] !== need[i]) return have[i]! > need[i]!;
  return true;
}

/** What `/auth/token` gave: an access token and when it ends, and the refresh token. */
export interface Tokens {
  access: string;
  /** Milliseconds the access token lasts. */
  lastsMs: number;
  /** Given with a code. A newer Home Assistant also gives the same one back with a refresh; it is never a new one. */
  refresh: string | null;
}

/**
 * Why there are no tokens. `ended`: Home Assistant said the sign-in is over (`invalid_grant`, or the user may not
 * sign in any more: `access_denied`). `unreachable`: nothing that said so, so it is tried again later. `different`:
 * something answered with another certificate than the one trusted there, so nothing was sent. OutOfDate: its
 * certificate has ended or isn't good yet, so nothing was sent.
 */
export type TokenFailure = { kind: "ended" | "unreachable" | "different" | OutOfDate; reason: string };
export type TokenResult = ({ ok: true } & Tokens) | ({ ok: false } & TokenFailure);

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

/**
 * One form POST, and its answer read as JSON (null when it isn't). With a trusted certificate (`pin`), over a
 * connection that trusts only that one (certificate.ts); otherwise as any https site is checked.
 */
async function postForm(address: string, path: string, form: Record<string, string>, pin: HaPin | null): Promise<{ status: number; json: unknown }> {
  const body = new URLSearchParams(form).toString();
  if (pin && address.startsWith("https://")) return pinnedPost(new URL(path, address), body, pin, HTTP_MS);
  const res = await fetch(new URL(path, address), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(HTTP_MS),
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // Not JSON: not Home Assistant's own answer, so nothing is concluded from it.
  }
  return { status: res.status, json };
}

async function tokenCall(address: string, form: Record<string, string>, pin: HaPin | null): Promise<TokenResult> {
  let res: { status: number; json: unknown };
  try {
    res = await postForm(address, "/auth/token", form, pin);
  } catch (err) {
    const dates = await outOfDate(err, address, pin);
    if (dates === "certificate-ended" || dates === "certificate-early") return { ok: false, kind: dates, reason: outOfDateReason(dates, address) };
    if (dates === "different" || (dates === null && pin && UNTRUSTED_CERTIFICATE.test(codeOf(err))))
      return {
        ok: false,
        kind: "different",
        reason: `${shortAddress(address)} answered with another certificate than the one you trusted, so ShowSteward sent nothing.`,
      };
    return { ok: false, kind: "unreachable", reason: `Nothing answered at ${shortAddress(address)}. Check that Home Assistant is running.` };
  }
  const read = res.json;
  const body: Record<string, unknown> = typeof read === "object" && read !== null && !Array.isArray(read) ? (read as Record<string, unknown>) : {};
  if (res.status >= 200 && res.status < 300) {
    const access = text(body.access_token, 8192);
    const seconds = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 1800;
    if (access) return { ok: true, access, lastsMs: seconds * 1000, refresh: text(body.refresh_token, 1024) };
    return { ok: false, kind: "unreachable", reason: `${shortAddress(address)} answered, but not as Home Assistant does.` };
  }
  // Only Home Assistant's own words end a sign-in (lesson 69): a proxy's 403 page does not.
  if ((res.status === 400 && body.error === "invalid_grant") || (res.status === 403 && body.error === "access_denied"))
    return { ok: false, kind: "ended", reason: "Home Assistant ended ShowSteward's sign-in." };
  return { ok: false, kind: "unreachable", reason: `Home Assistant at ${shortAddress(address)} didn't give ShowSteward a sign-in (${res.status}).` };
}

/** Trades the code from the browser, with the PKCE verifier, for tokens. `pin`: the certificate trusted there, if any. */
export function tradeCode(address: string, code: string, verifier: string, pin: HaPin | null = null): Promise<TokenResult> {
  return tokenCall(address, { grant_type: "authorization_code", code, client_id: HA_CLIENT_ID, code_verifier: verifier }, pin);
}

/** A new access token from the refresh token. Each use keeps the sign-in from ending for another 90 days. */
export function refreshAccess(address: string, refresh: string, pin: HaPin | null = null): Promise<TokenResult> {
  return tokenCall(address, { grant_type: "refresh_token", refresh_token: refresh, client_id: HA_CLIENT_ID }, pin);
}

/** Ends the sign-in in Home Assistant. True when Home Assistant answered (it answers 200 even for a token it doesn't know). */
export async function revokeSignIn(address: string, refresh: string, pin: HaPin | null = null): Promise<boolean> {
  try {
    const res = await postForm(address, "/auth/revoke", { token: refresh }, pin);
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}
