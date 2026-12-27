/**
 * Who a mod is, from the ID token Twitch gave their browser (OpenID Connect, implicit flow): an RS256 JWT checked
 * against Twitch's published keys (`<id.twitch.tv>/oauth2/keys`), its issuer, audience (ShowSteward's client ID),
 * expiry and the nonce the page chose. The mod's access token never comes here. Nothing is kept or logged; the keys
 * are kept in memory for a short while, so most sign-ins do not ask Twitch.
 */
import type { Env } from "../env.js";
import { readText } from "../http.js";
import { twitchIdOrigin } from "../twitch.js";

/** The `iss` of every Twitch ID token (Twitch's discovery document). */
export const TWITCH_ISSUER = "https://id.twitch.tv/oauth2";
/** How long the keys are used before they are asked for again. */
const KEYS_FOR_MS = 10 * 60 * 1000;
/** A token with a key not in the list asks again at most this often, so made-up `kid`s can't make the relay ask Twitch each time. */
const ASK_AGAIN_AFTER_MS = 60 * 1000;
/** Twitch's clock and Cloudflare's may differ a little. */
const LEEWAY_S = 60;
const PATIENCE_MS = 10_000;
/** Twitch's list is about 500 bytes. */
const MOST_ANSWERED = 64 * 1024;
const PART = /^[A-Za-z0-9_-]+$/;
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

export type IdTokenCheck =
  /** `name` is the display name Twitch gave as `preferred_username`, when the page asked for it. */
  | { userId: string; name: string | null; expiresAt: number }
  /** A bad signature, issuer, audience, expiry or nonce, or not a token at all. */
  | "refused"
  /** Twitch's keys could not be read. */
  | "unreachable"
  /** No client ID set, or the tests' stand-in is anywhere but this computer. */
  | "not-set-up";

interface Keys {
  origin: string;
  byKid: Map<string, CryptoKey>;
  at: number;
}
/** In this Worker's memory only: lost whenever Cloudflare starts it afresh, which is harmless. */
let kept: Keys | null = null;

const decode = (part: string): Uint8Array<ArrayBuffer> | null => {
  if (!PART.test(part)) return null;
  try {
    return Uint8Array.from(atob(part.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};
const jsonOf = (part: string): Record<string, unknown> | null => {
  const bytes = decode(part);
  if (!bytes) return null;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

async function readKeys(origin: string, now: number): Promise<Keys | "unreachable"> {
  let answer: Response;
  try {
    answer = await fetch(`${origin}/oauth2/keys`, { redirect: "manual", signal: AbortSignal.timeout(PATIENCE_MS) });
  } catch {
    return "unreachable";
  }
  if (!answer.ok) {
    await answer.body?.cancel().catch(() => undefined);
    return "unreachable";
  }
  const body = await readText(answer, MOST_ANSWERED);
  let said: unknown;
  try {
    said = JSON.parse(body ?? "");
  } catch {
    return "unreachable";
  }
  const list = (said as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(list)) return "unreachable";
  const byKid = new Map<string, CryptoKey>();
  for (const key of list.slice(0, 20) as Record<string, unknown>[]) {
    const { kty, kid, n, e, alg, use } = key ?? {};
    if (kty !== "RSA" || typeof kid !== "string" || typeof n !== "string" || typeof e !== "string") continue;
    if ((alg !== undefined && alg !== "RS256") || (use !== undefined && use !== "sig")) continue;
    try {
      byKid.set(kid, await crypto.subtle.importKey("jwk", { kty: "RSA", n, e, alg: "RS256", ext: true }, RSA, false, ["verify"]));
    } catch {
      // Not a key that works: left out.
    }
  }
  return { origin, byKid, at: now };
}

async function keyFor(origin: string, kid: string, now: number): Promise<CryptoKey | null | "unreachable"> {
  const fresh = kept !== null && kept.origin === origin && now - kept.at < KEYS_FOR_MS;
  const found = fresh ? kept?.byKid.get(kid) : undefined;
  if (found) return found;
  // A key Twitch has just added, or keys too old: ask again, but not for every made-up kid.
  if (fresh && kept && now - kept.at < ASK_AGAIN_AFTER_MS) return null;
  const read = await readKeys(origin, now);
  if (read === "unreachable") return "unreachable";
  kept = read;
  return read.byKid.get(kid) ?? null;
}

/**
 * Checks an ID token as OpenID Connect says: the signature with Twitch's key named in its header (RS256 only,
 * never "none" or a shared secret), `iss`, `aud` (and `azp`) as ShowSteward's client ID, `exp` not passed, `iat`
 * not in the future, and `nonce` the one the page gave Twitch.
 */
export async function checkIdToken(idToken: string, nonce: string, env: Env, now = Date.now()): Promise<IdTokenCheck> {
  const clientId = env.TWITCH_CLIENT_ID;
  const origin = twitchIdOrigin(env);
  if (!clientId || !origin) return "not-set-up";
  const parts = idToken.split(".");
  if (parts.length !== 3) return "refused";
  const [head = "", body = "", signature = ""] = parts;
  const header = jsonOf(head);
  const claims = jsonOf(body);
  const signed = decode(signature);
  if (!header || !claims || !signed) return "refused";
  if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length > 64) return "refused";

  const key = await keyFor(origin, header.kid, now);
  if (key === "unreachable") return "unreachable";
  if (!key) return "refused";
  let good: boolean;
  try {
    good = await crypto.subtle.verify(RSA, key, signed, new TextEncoder().encode(`${head}.${body}`));
  } catch {
    good = false;
  }
  if (!good) return "refused";

  const { iss, aud, azp, exp, iat, sub, preferred_username: name } = claims;
  const seconds = now / 1000;
  const audience = Array.isArray(aud) && aud.length === 1 ? (aud[0] as unknown) : aud;
  if (iss !== TWITCH_ISSUER || audience !== clientId || (azp !== undefined && azp !== clientId)) return "refused";
  if (typeof exp !== "number" || exp + LEEWAY_S <= seconds) return "refused";
  if (typeof iat !== "number" || iat - LEEWAY_S > seconds) return "refused";
  if (claims.nonce !== nonce) return "refused";
  if (typeof sub !== "string" || !/^[0-9]{1,20}$/.test(sub)) return "refused";
  const shown = typeof name === "string" && name.length >= 1 && name.length <= 64 ? name : null;
  return { userId: sub, name: shown, expiresAt: exp * 1000 };
}
