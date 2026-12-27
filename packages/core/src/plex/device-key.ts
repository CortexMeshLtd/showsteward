/**
 * Plex's short-lived sign-in (developer.plex.tv/pms, "Authenticating with Plex", JWT authentication):
 * this copy of ShowSteward has an Ed25519 key pair. The public half goes to plex.tv once (with the sign-in
 * code, or for a sign-in of the older kind, on its own), and the private half signs a short "device JWT"
 * each time a sign-in is asked for or renewed. plex.tv answers with the account's token, a JWT that lasts
 * 7 days and can be renewed at any time, even after it has run out.
 *
 * What the documentation shows, and is all that is used here:
 * - the key as a JWK: kty "OKP", crv "Ed25519", x, kid, alg "EdDSA" (and use "sig" when registered on its own);
 * - the device JWT's header: kid (the key's id as registered), alg "EdDSA", typ "JWT";
 * - its claims: aud "plex.tv", iss (the client identifier), iat and exp; with a nonce from plex.tv and a
 *   scope (comma-separated) when renewing.
 * The documentation leaves the key's id to the app; this uses the key's RFC 7638 thumbprint, which is the
 * same each time for the same key. A device JWT lasts five minutes, as long as a nonce does.
 *
 * The private key never leaves the secret store and this module, and is registered for redaction.
 */
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { isRow, textOf } from "./api.js";

/** The public key as plex.tv takes it. */
export interface PlexJwk {
  kty: "OKP";
  crv: "Ed25519";
  x: string;
  kid: string;
  alg: "EdDSA";
}

export interface DeviceKey {
  jwk: PlexJwk;
  /** The private key's own bytes (JWK "d"), base64url. Secret. */
  d: string;
}

/** What the renewal asks for, as the documentation's example does. */
export const RENEW_SCOPE = "username,email,friendly_name";
/** How long a device JWT may be used. */
export const DEVICE_JWT_SEC = 300;

const B64URL = /^[A-Za-z0-9_-]{43}$/;

const base64url = (data: string | Buffer): string => Buffer.from(data).toString("base64url");

/** RFC 7638: the SHA-256 of the required members, in this order, without spaces. */
export const thumbprint = (x: string): string => base64url(createHash("sha256").update(`{"crv":"Ed25519","kty":"OKP","x":"${x}"}`).digest());

export function makeDeviceKey(): DeviceKey {
  const { privateKey } = generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" });
  const x = textOf(jwk.x, 100);
  const d = textOf(jwk.d, 100);
  if (!B64URL.test(x) || !B64URL.test(d)) throw new Error("The key could not be made.");
  return { jwk: { kty: "OKP", crv: "Ed25519", x, kid: thumbprint(x), alg: "EdDSA" }, d };
}

/** A key read back from the secret store, or null when it is not one. */
export function readDeviceKey(v: unknown): DeviceKey | null {
  if (!isRow(v) || !isRow(v.jwk)) return null;
  const x = textOf(v.jwk.x, 100);
  const d = textOf(v.d, 100);
  if (!B64URL.test(x) || !B64URL.test(d)) return null;
  return { jwk: { kty: "OKP", crv: "Ed25519", x, kid: thumbprint(x), alg: "EdDSA" }, d };
}

/** A device JWT for this client: to collect a sign-in (no nonce) or to renew one (with plex.tv's nonce). */
export function deviceJwt(key: DeviceKey, clientId: string, nowMs: number, renew?: { nonce: string }): string {
  const iat = Math.floor(nowMs / 1000);
  const header = { kid: key.jwk.kid, alg: "EdDSA", typ: "JWT" };
  const claims = {
    ...(renew ? { nonce: renew.nonce, scope: RENEW_SCOPE } : {}),
    aud: "plex.tv",
    iss: clientId,
    iat,
    exp: iat + DEVICE_JWT_SEC,
  };
  const signed = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const privateKey = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", x: key.jwk.x, d: key.d }, format: "jwk" });
  return `${signed}.${base64url(sign(null, Buffer.from(signed), privateKey))}`;
}
