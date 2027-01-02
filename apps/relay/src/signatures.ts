/**
 * Checking that a webhook was signed by the service that says it sent it (decision record 65).
 *
 * - Patreon signs with HMAC-MD5, as hex (research 20, Patreon "Delivery"). MD5 is not part of standard WebCrypto,
 *   so it is written out here, from RFC 1321 and RFC 2104, and runs the same in Cloudflare's runtime and in Node.
 * - Fourthwall signs with HMAC-SHA-256, as base64, which WebCrypto does.
 * - Throne signs with Ed25519, as hex, which WebCrypto does in Cloudflare's runtime and in Node. Its key is its own, for
 *   everybody: there is no secret, and the public half below is the one it publishes (decision 110).
 *
 * Every comparison takes the same time whatever differs. Nothing here logs.
 */
import { RELAY_LIMITS } from "@showsteward/protocol/relay";

const SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16,
  23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const SINES = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

/** The MD5 digest of some bytes (RFC 1321). Only for checking Patreon's signature: never for anything of our own. */
export function md5(input: Uint8Array): Uint8Array {
  const blocks = Math.ceil((input.length + 9) / 64);
  const bytes = new Uint8Array(blocks * 64);
  bytes.set(input);
  bytes[input.length] = 0x80;
  const view = new DataView(bytes.buffer);
  const bits = input.length * 8;
  view.setUint32(bytes.length - 8, bits >>> 0, true);
  view.setUint32(bytes.length - 4, Math.floor(bits / 2 ** 32), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const words = new Uint32Array(16);
  for (let block = 0; block < blocks; block++) {
    for (let j = 0; j < 16; j++) words[j] = view.getUint32(block * 64 + j * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = ((f >>> 0) + a + SINES[i]! + words[g]!) >>> 0;
      const shift = SHIFTS[i]!;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((word, i) => outView.setUint32(i * 4, word, true));
  return out;
}

/** HMAC-MD5 (RFC 2104). */
export function hmacMd5(key: Uint8Array, message: Uint8Array): Uint8Array {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? md5(key) : key);
  const inner = new Uint8Array(64 + message.length);
  const outer = new Uint8Array(64 + 16);
  for (let i = 0; i < 64; i++) {
    inner[i] = block[i]! ^ 0x36;
    outer[i] = block[i]! ^ 0x5c;
  }
  inner.set(message, 64);
  outer.set(md5(inner), 64);
  return md5(outer);
}

export const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

/** Whether two texts are the same, in a time that does not depend on where they differ. */
export function sameText(a: string, b: string): boolean {
  let differ = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) differ |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return differ === 0;
}

/** Patreon's `X-Patreon-Signature`: the hex HMAC-MD5 of the body, with the webhook's own secret. No secret, no header: false. */
export function patreonSigned(body: Uint8Array, signature: string | null, secret: string | undefined): boolean {
  if (!secret || !signature) return false;
  return sameText(hex(hmacMd5(utf8(secret), body)), signature.trim().toLowerCase());
}

/** The base64 HMAC-SHA-256 of the body with a key. */
export async function hmacSha256Base64(key: string, body: Uint8Array<ArrayBuffer>): Promise<string> {
  const imported = await crypto.subtle.importKey("raw", utf8(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = new Uint8Array(await crypto.subtle.sign("HMAC", imported, body));
  return btoa(String.fromCharCode(...signed));
}

/**
 * Fourthwall's signature. Which key signs a webhook an app made is not settled (research 20: a CONFLICT), so every
 * documented candidate is tried: each key there is (the webhook's own secret, the app's key), against each header
 * Fourthwall documents. Only a signature one of them makes is accepted; with no key, or no header, nothing is.
 */
export async function fourthwallSigned(
  body: Uint8Array<ArrayBuffer>,
  signatures: readonly (string | null)[],
  keys: readonly (string | undefined)[],
): Promise<boolean> {
  const given = signatures.map((s) => s?.trim() ?? "").filter((s) => s !== "");
  const usable = keys.filter((k): k is string => typeof k === "string" && k !== "");
  if (given.length === 0 || usable.length === 0) return false;
  let found = false;
  for (const key of usable) {
    const made = await hmacSha256Base64(key, body);
    // Every pair is compared, so how long it takes says nothing about which one matched.
    for (const signature of given) found = sameText(made, signature) || found;
  }
  return found;
}

/** The public half of the key Throne signs every webhook with, as it publishes it (SPKI, base64). Tests can't sign as Throne: they give their own. */
export const THRONE_PUBLIC_KEY = "MCowBQYDK2VwAyEAPXbUfxh7XL4SYUVcfhmYMIbxvtR9E9LDd8gPJ1PwSD8=";

/** `X-Signature-Timestamp` and `X-Signature-Ed25519`, as they came. */
export interface ThroneSignature {
  timestamp: string | null;
  signature: string | null;
}

/**
 * Throne's signature: over "<timestamp>.<the body>", with the moment it was made, in seconds. One that is further from
 * `now` than RELAY_LIMITS.signedForMs, either way, is no good any more, so a message somebody has got hold of can't be sent for ever.
 */
export async function throneSigned(body: Uint8Array, given: ThroneSignature, now: number, publicKey = THRONE_PUBLIC_KEY): Promise<boolean> {
  const timestamp = given.timestamp?.trim() ?? "";
  const signature = given.signature?.trim() ?? "";
  if (!/^\d{1,12}$/.test(timestamp) || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  if (Math.abs(now - Number(timestamp) * 1000) > RELAY_LIMITS.signedForMs) return false;
  const head = utf8(`${timestamp}.`);
  const signed = new Uint8Array(head.length + body.length);
  signed.set(head);
  signed.set(body, head.length);
  const key = await crypto.subtle.importKey(
    "spki",
    Uint8Array.from(atob(publicKey), (c) => c.charCodeAt(0)),
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(signature.match(/../g)!, (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.verify({ name: "Ed25519" }, key, bytes, signed);
}
