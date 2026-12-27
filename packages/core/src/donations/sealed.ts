/**
 * The app's side of the relay's sealed messages (protocol relay.ts, "Sealed messages"): a key pair of
 * which the relay gets only the public half, and opening what it sealed with that.
 */
import { createDecipheriv, createECDH, createHash, hkdfSync } from "node:crypto";
import { RELAY_SEAL } from "@showsteward/protocol";

const CURVE = "prime256v1";
const TAG_BYTES = 16;

/** The private half as base64url, to be kept. */
export function newPrivateKey(): string {
  const pair = createECDH(CURVE);
  pair.generateKeys();
  return pair.getPrivateKey("base64url");
}

function pairOf(privateKey: string) {
  const pair = createECDH(CURVE);
  pair.setPrivateKey(privateKey, "base64url");
  return pair;
}
export const publicKeyOf = (privateKey: string): string => pairOf(privateKey).getPublicKey("base64url");

/** The message; null when it can't be opened with this key. */
export function openSealed(install: string, privateKey: string, sealed: string): unknown {
  try {
    const all = Buffer.from(sealed, "base64url");
    const point = all.subarray(0, RELAY_SEAL.publicKeyBytes);
    const from = RELAY_SEAL.publicKeyBytes + RELAY_SEAL.ivBytes;
    const pair = pairOf(privateKey);
    const key = hkdfSync("sha256", pair.computeSecret(point), Buffer.concat([point, pair.getPublicKey()]), RELAY_SEAL.info + install, 32);
    const cipher = createDecipheriv("aes-256-gcm", Buffer.from(key), all.subarray(RELAY_SEAL.publicKeyBytes, from), { authTagLength: TAG_BYTES });
    cipher.setAuthTag(all.subarray(-TAG_BYTES));
    return JSON.parse(Buffer.concat([cipher.update(all.subarray(from, -TAG_BYTES)), cipher.final()]).toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

/** Which sender is the real one, in a form the relay may keep (protocol relay.ts, "Senders"). */
export const senderOf = (install: string, token: string): string => createHash("sha256").update(`${install}.${token}`).digest("base64url");
