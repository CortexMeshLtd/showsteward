/**
 * Assistant keys (decision record 19: "Each assistant gets its own token, which can be revoked").
 * A key is 32 random bytes, shown to the streamer once. The Core keeps only its SHA-256 digest, in
 * the secret store, and compares digests in constant time.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ASSISTANT_KEY_PREFIX } from "@showsteward/protocol";

/** "ssk_" and 43 base64url characters (256 bits). */
export function newAssistantKey(): string {
  return `${ASSISTANT_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
}

/** A short lower-case id for a new assistant. */
export function newAssistantId(): string {
  return randomBytes(8).toString("hex");
}

/** Hex SHA-256 of the key. */
export function keyDigest(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

/** Whether `key` is the one whose digest is `digest`, in constant time. */
export function keyMatches(key: string, digest: string): boolean {
  const a = Buffer.from(keyDigest(key), "hex");
  const b = Buffer.from(digest, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The secret store's name for an assistant's key digest. */
export function digestSecretName(id: string): string {
  return `assistant-key-digest:${id}`;
}

/** The last four characters, for telling keys apart on screen. */
export function keyEnd(key: string): string {
  return key.slice(-4);
}
