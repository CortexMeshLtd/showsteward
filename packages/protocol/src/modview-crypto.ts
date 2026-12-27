/**
 * The mod view's seals (modview.ts, "keys and seals"), in WebCrypto, so the one implementation runs in the mod's
 * browser (the page), in the Core (Node's globalThis.crypto), and in the relay's tests. Nothing here keeps a key.
 *
 * Every function is async and never throws for a bad input from the other side: opening something that isn't right
 * answers null.
 */
import { MODVIEW_SEAL } from "./modview.js";

/** The parts of WebCrypto used here (protocol is built without the DOM's or Node's types). */
export interface WebCryptoKey {
  readonly type: string;
  readonly extractable: boolean;
}
interface WebKeyPair {
  publicKey: WebCryptoKey;
  privateKey: WebCryptoKey;
}
type Bytes = Uint8Array<ArrayBuffer>;
interface Subtle {
  generateKey(algorithm: { name: "ECDH"; namedCurve: "P-256" }, extractable: boolean, usages: string[]): Promise<WebKeyPair>;
  importKey(format: "raw" | "pkcs8", data: Bytes, algorithm: object | string, extractable: boolean, usages: string[]): Promise<WebCryptoKey>;
  exportKey(format: "raw" | "pkcs8", key: WebCryptoKey): Promise<ArrayBuffer>;
  deriveBits(algorithm: { name: "ECDH"; public: WebCryptoKey }, key: WebCryptoKey, length: number): Promise<ArrayBuffer>;
  deriveKey(algorithm: object, key: WebCryptoKey, derived: { name: "AES-GCM"; length: 256 }, extractable: boolean, usages: string[]): Promise<WebCryptoKey>;
  encrypt(algorithm: { name: "AES-GCM"; iv: Bytes }, key: WebCryptoKey, data: Bytes): Promise<ArrayBuffer>;
  decrypt(algorithm: { name: "AES-GCM"; iv: Bytes }, key: WebCryptoKey, data: Bytes): Promise<ArrayBuffer>;
  digest(algorithm: "SHA-256", data: Bytes): Promise<ArrayBuffer>;
}
interface WebCrypto {
  subtle: Subtle;
  getRandomValues<T extends Bytes>(array: T): T;
}
/** What browsers, Node and Cloudflare's runtime all have, reached through globalThis for the same reason. */
interface Globals {
  crypto: WebCrypto;
  btoa(binary: string): string;
  atob(text: string): string;
  TextEncoder: new () => { encode(text: string): Bytes };
  TextDecoder: new () => { decode(bytes: ArrayBuffer | Uint8Array): string };
}
const globals = globalThis as unknown as Globals;
const webCrypto = (): WebCrypto => globals.crypto;

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const encoder = new globals.TextEncoder();
const decoder = new globals.TextDecoder();

// ---------------------------------------------------------------- base64url

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globals.btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
/** Null for anything that isn't base64url. */
export function fromBase64Url(text: string): Bytes | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = globals.atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}
const randomBytes = (count: number): Bytes => webCrypto().getRandomValues(new Uint8Array(count));

/** 32 random bytes as 43 letters: one end's nonce for the live keys (MODVIEW_SEAL.nonceBytes). */
export const newNonce = (): string => toBase64Url(randomBytes(MODVIEW_SEAL.nonceBytes));

// ---------------------------------------------------------------- key pairs

export interface ModKeyPair {
  /** The point, uncompressed (65 bytes), as base64url: 87 letters. */
  publicKey: string;
  privateKey: WebCryptoKey;
}

/** A new P-256 key pair. A page asks for `extractable: false` and keeps the private key in IndexedDB as it is. */
export async function newKeyPair(extractable: boolean): Promise<ModKeyPair> {
  const pair = await webCrypto().subtle.generateKey(CURVE, extractable, ["deriveBits"]);
  return { publicKey: toBase64Url(new Uint8Array(await webCrypto().subtle.exportKey("raw", pair.publicKey))), privateKey: pair.privateKey };
}

/** For the Core's secret store: the private key as PKCS #8, base64url. Only for a key made extractable. */
export async function exportPrivateKey(key: WebCryptoKey): Promise<string> {
  return toBase64Url(new Uint8Array(await webCrypto().subtle.exportKey("pkcs8", key)));
}

/** A kept private key and its public half; null when it isn't one. */
export async function importKeyPair(privateKey: string, publicKey: string): Promise<ModKeyPair | null> {
  const bytes = fromBase64Url(privateKey);
  if (!bytes || !(await publicKeyOf(publicKey))) return null;
  try {
    return { publicKey, privateKey: await webCrypto().subtle.importKey("pkcs8", bytes, CURVE, false, ["deriveBits"]) };
  } catch {
    return null;
  }
}

/** The other side's public key; null when it is not a point on the curve. */
export async function publicKeyOf(text: string): Promise<WebCryptoKey | null> {
  const bytes = /^[A-Za-z0-9_-]{87}$/.test(text) ? fromBase64Url(text) : null;
  if (!bytes || bytes.length !== MODVIEW_SEAL.publicKeyBytes) return null;
  try {
    return await webCrypto().subtle.importKey("raw", bytes, CURVE, true, []);
  } catch {
    return null;
  }
}

/** A device's short id (modDeviceSchema.id): the first 22 letters of base64url(SHA-256(public key)). */
export async function deviceIdOf(publicKey: string): Promise<string> {
  return toBase64Url(new Uint8Array(await webCrypto().subtle.digest("SHA-256", encoder.encode(publicKey)))).slice(0, 22);
}

async function aesKey(secret: ArrayBuffer, salt: Bytes, info: string): Promise<WebCryptoKey> {
  const material = await webCrypto().subtle.importKey("raw", new Uint8Array(secret), "HKDF", false, ["deriveKey"]);
  return webCrypto().subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: encoder.encode(info) }, material, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

async function encrypt(key: WebCryptoKey, value: unknown): Promise<Bytes> {
  const iv = randomBytes(MODVIEW_SEAL.ivBytes);
  const closed = new Uint8Array(await webCrypto().subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(value))));
  const whole = new Uint8Array(iv.length + closed.length);
  whole.set(iv);
  whole.set(closed, iv.length);
  return whole;
}

async function decrypt(key: WebCryptoKey, bytes: Bytes): Promise<unknown> {
  if (bytes.length < MODVIEW_SEAL.ivBytes + 16) return null;
  try {
    const iv = bytes.slice(0, MODVIEW_SEAL.ivBytes);
    const open = await webCrypto().subtle.decrypt({ name: "AES-GCM", iv }, key, bytes.slice(MODVIEW_SEAL.ivBytes));
    return JSON.parse(decoder.decode(open)) as unknown;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- sealed for one public key (the copy, "mine")

/**
 * Sealed so that only the holder of `publicKey`'s private half can open it: a key pair of its own each time,
 * ECDH with `publicKey`, HKDF-SHA-256 (salt = its public point + `publicKey`'s, info), AES-256-GCM.
 * base64url(its point (65) + iv (12) + ciphertext and tag).
 */
export async function sealFor(publicKey: string, info: string, value: unknown): Promise<string> {
  const recipient = await publicKeyOf(publicKey);
  const recipientBytes = fromBase64Url(publicKey);
  if (!recipient || !recipientBytes) throw new Error("That public key does not work.");
  const own = await webCrypto().subtle.generateKey(CURVE, true, ["deriveBits"]);
  const point = new Uint8Array(await webCrypto().subtle.exportKey("raw", own.publicKey));
  const secret = await webCrypto().subtle.deriveBits({ name: "ECDH", public: recipient }, own.privateKey, 256);
  const salt = new Uint8Array(point.length + recipientBytes.length);
  salt.set(point);
  salt.set(recipientBytes, point.length);
  const body = await encrypt(await aesKey(secret, salt, info), value);
  const whole = new Uint8Array(point.length + body.length);
  whole.set(point);
  whole.set(body, point.length);
  return toBase64Url(whole);
}

/** What `sealFor` sealed for this key pair; null when it can't be opened with it. */
export async function openSealed(own: ModKeyPair, info: string, sealed: string): Promise<unknown> {
  const all = fromBase64Url(sealed);
  const ownBytes = fromBase64Url(own.publicKey);
  if (!all || !ownBytes || all.length < MODVIEW_SEAL.publicKeyBytes + MODVIEW_SEAL.ivBytes + 16) return null;
  const pointBytes = all.slice(0, MODVIEW_SEAL.publicKeyBytes);
  const point = await publicKeyOf(toBase64Url(pointBytes));
  if (!point) return null;
  try {
    const secret = await webCrypto().subtle.deriveBits({ name: "ECDH", public: point }, own.privateKey, 256);
    const salt = new Uint8Array(pointBytes.length + ownBytes.length);
    salt.set(pointBytes);
    salt.set(ownBytes, pointBytes.length);
    return await decrypt(await aesKey(secret, salt, info), all.slice(MODVIEW_SEAL.publicKeyBytes));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- sealed for one public key, by one device (held changes)

const joined = (...parts: Uint8Array[]): Bytes => {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
};

/**
 * As `sealFor`, and only `from`'s private key can have made it: the secret is ECDH(a key pair of its own, `publicKey`)
 * followed by ECDH(`from`, `publicKey`), the salt its public point + `from`'s + `publicKey`'s. It does not say which device made it.
 */
export async function sealFrom(from: ModKeyPair, publicKey: string, info: string, value: unknown): Promise<string> {
  const recipient = await publicKeyOf(publicKey);
  const recipientBytes = fromBase64Url(publicKey);
  const fromBytes = fromBase64Url(from.publicKey);
  if (!recipient || !recipientBytes || !fromBytes) throw new Error("That public key does not work.");
  const { subtle } = webCrypto();
  const own = await subtle.generateKey(CURVE, true, ["deriveBits"]);
  const point = new Uint8Array(await subtle.exportKey("raw", own.publicKey));
  const once = await subtle.deriveBits({ name: "ECDH", public: recipient }, own.privateKey, 256);
  const always = await subtle.deriveBits({ name: "ECDH", public: recipient }, from.privateKey, 256);
  const secret = joined(new Uint8Array(once), new Uint8Array(always)).buffer;
  return toBase64Url(joined(point, await encrypt(await aesKey(secret, joined(point, fromBytes, recipientBytes), info), value)));
}

/** What `sealFrom` sealed for this key pair by one of `devices` (public keys); null when none of them made it. */
export async function openSealedFrom(own: ModKeyPair, devices: readonly string[], info: string, sealed: string): Promise<unknown> {
  const all = fromBase64Url(sealed);
  const ownBytes = fromBase64Url(own.publicKey);
  if (!all || !ownBytes || all.length < MODVIEW_SEAL.publicKeyBytes + MODVIEW_SEAL.ivBytes + 16) return null;
  const pointBytes = all.slice(0, MODVIEW_SEAL.publicKeyBytes);
  const point = await publicKeyOf(toBase64Url(pointBytes));
  if (!point) return null;
  const { subtle } = webCrypto();
  try {
    const once = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: point }, own.privateKey, 256));
    for (const device of devices) {
      const key = await publicKeyOf(device);
      const bytes = fromBase64Url(device);
      if (!key || !bytes) continue;
      const always = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: key }, own.privateKey, 256));
      const open = await decrypt(await aesKey(joined(once, always).buffer, joined(pointBytes, bytes, ownBytes), info), all.slice(MODVIEW_SEAL.publicKeyBytes));
      if (open !== null) return open;
    }
  } catch {
    // Not a key that works: nothing opens.
  }
  return null;
}

// ---------------------------------------------------------------- live frames

/** One direction's key and its count. Made by `liveKeys`; nothing else changes `n` or `turn`. */
export interface FrameKey {
  readonly key: WebCryptoKey;
  n: number;
  /** The frame before: a small one can be ready before a large one given earlier, and is kept back until that is done. */
  turn?: Promise<unknown>;
}

/** What `work` gives, once every frame given before it in this direction is done. */
async function inTurn<T>(key: FrameKey, work: Promise<T>): Promise<T> {
  const before = key.turn;
  const settled = work.then(
    () => undefined,
    () => undefined,
  );
  key.turn = before ? before.then(() => settled) : settled;
  await before;
  return work;
}
export interface LiveKeys {
  send: FrameKey;
  receive: FrameKey;
}

/**
 * The two keys of one live connection (modview.ts, "Live frames"): ECDH of this side's private key and the other's
 * public key, HKDF-SHA-256 with both ends' nonces as salt and the direction in the info. `side` is who this is: the
 * streamer's ShowSteward ("app") or a mod's page ("mod"). Each end makes its own nonce afresh every time, so the keys
 * are new whatever the other nonce is. Null when the other's key or a nonce doesn't work.
 */
export async function liveKeys(
  own: WebCryptoKey,
  otherPublic: string,
  nonces: { page: string; app: string },
  channel: string,
  userId: string,
  side: "app" | "mod",
): Promise<LiveKeys | null> {
  const other = await publicKeyOf(otherPublic);
  const page = fromBase64Url(nonces.page);
  const app = fromBase64Url(nonces.app);
  if (!other || page?.length !== MODVIEW_SEAL.nonceBytes || app?.length !== MODVIEW_SEAL.nonceBytes) return null;
  const salt = joined(page, app);
  try {
    const secret = await webCrypto().subtle.deriveBits({ name: "ECDH", public: other }, own, 256);
    const info = `${MODVIEW_SEAL.live}${channel} ${userId} `;
    const toApp = await aesKey(secret, salt, `${info}to-app`);
    const toMod = await aesKey(secret, salt, `${info}to-mod`);
    return side === "app" ? { send: { key: toMod, n: 0 }, receive: { key: toApp, n: 0 } } : { send: { key: toApp, n: 0 }, receive: { key: toMod, n: 0 } };
  } catch {
    return null;
  }
}

/** The next frame: its count goes up by one before it is sealed. Frames are ready in the order they were asked for. */
export async function sealFrame(keys: LiveKeys, body: unknown): Promise<string> {
  keys.send.n += 1;
  return toBase64Url(await inTurn(keys.send, encrypt(keys.send.key, { n: keys.send.n, body })));
}

/**
 * A frame's body; null when it can't be opened, or its count is not above the last one opened (a replay, or one
 * from another connection). The count moves on only for a frame that opened. Frames given together are opened in order.
 */
export async function openFrame(keys: LiveKeys, frame: string): Promise<unknown> {
  const bytes = fromBase64Url(frame);
  if (!bytes) return null;
  const open = await inTurn(keys.receive, decrypt(keys.receive.key, bytes));
  if (typeof open !== "object" || open === null) return null;
  const { n, body } = open as { n?: unknown; body?: unknown };
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= keys.receive.n) return null;
  keys.receive.n = n;
  return body;
}
