/**
 * Seals a message so that only the app it is for can read it. How is in packages/protocol/src/relay.ts
 * ("Sealed messages"); the app's side is packages/core/src/donations/sealed.ts.
 */
import { RELAY_SEAL, type SealedMessage } from "@showsteward/protocol/relay";
import { base64Url } from "./keys.js";

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const bytesOf = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** The app's public key; null when it is not a point on the curve. */
export async function publicKeyOf(text: string): Promise<CryptoKey | null> {
  try {
    return await crypto.subtle.importKey("raw", bytesOf(text), CURVE, false, []);
  } catch {
    return null;
  }
}

export async function seal(install: string, publicKey: string, message: SealedMessage): Promise<string> {
  const app = await publicKeyOf(publicKey);
  if (!app) throw new Error("The kept public key does not work.");
  const own = (await crypto.subtle.generateKey(CURVE, true, ["deriveBits"])) as CryptoKeyPair;
  const point = new Uint8Array((await crypto.subtle.exportKey("raw", own.publicKey)) as ArrayBuffer);
  // Cloudflare's types call it "$public"; the runtime takes it by its usual name.
  const agree = { name: "ECDH", public: app } as SubtleCryptoDeriveKeyAlgorithm;
  const secret = await crypto.subtle.deriveBits(agree, own.privateKey, 256);
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array([...point, ...bytesOf(publicKey)]),
      info: new TextEncoder().encode(RELAY_SEAL.info + install),
    },
    await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(RELAY_SEAL.ivBytes));
  const closed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(message))));
  const whole = new Uint8Array(point.length + iv.length + closed.length);
  whole.set(point);
  whole.set(iv, point.length);
  whole.set(closed, point.length + iv.length);
  return base64Url(whole);
}
