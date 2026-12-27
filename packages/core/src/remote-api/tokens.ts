/**
 * Remote API tokens: 32 random bytes, shown once when a client is added. The Core keeps only the
 * SHA-256 digest, in the secret store, and compares digests in constant time.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { REMOTE_TOKEN_PREFIX } from "@showsteward/protocol";

/** "ssr_" and 43 base64url characters (256 bits). */
export const newRemoteToken = (): string => `${REMOTE_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;

/** 16 lower-case hex characters. */
export const newClientId = (): string => randomBytes(8).toString("hex");

export const tokenDigest = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** Whether `token` is the one whose digest is `digest`, in constant time. */
export function tokenMatches(token: string, digest: string): boolean {
  const a = Buffer.from(tokenDigest(token), "hex");
  const b = Buffer.from(digest, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The secret store's name for a client's token digest. */
export const digestSecretName = (id: string): string => `remote-token-digest:${id}`;

/** A token's shape, checked before any digest is worked out. */
export const looksLikeToken = (token: string): boolean =>
  token.startsWith(REMOTE_TOKEN_PREFIX) && /^[A-Za-z0-9_-]{43}$/.test(token.slice(REMOTE_TOKEN_PREFIX.length));
