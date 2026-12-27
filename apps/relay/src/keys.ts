/** The relay's two keys. They are shown once, when made; only their SHA-256 hashes are kept. */
import type { KofiMessage, RelayService } from "@showsteward/protocol/relay";

export const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

export const newInstallId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** 256 random bits, as 43 characters. */
export const newKey = (): string => base64Url(crypto.getRandomValues(new Uint8Array(32)));

export const hashOf = (key: string): Promise<ArrayBuffer> => crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));

/** Takes the same time whatever is wrong, an install that does not exist included. */
export function sameHash(kept: ArrayBuffer | undefined, given: ArrayBuffer): boolean {
  const same = given.byteLength === 32 && crypto.subtle.timingSafeEqual(kept ?? new ArrayBuffer(32), given);
  return same && kept !== undefined;
}

export interface InstallKey {
  install: string;
  key: string;
}

/** "<install>.<key>", or null for anything else. */
export function readInstallKey(value: string): InstallKey | null {
  const match = /^([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(value);
  return match ? { install: match[1]!, key: match[2]! } : null;
}

/** The read key: `Authorization: Bearer <install>.<read key>`. */
export function readBearer(request: Request): InstallKey | null {
  const header = request.headers.get("authorization") ?? "";
  return /^bearer /i.test(header) ? readInstallKey(header.slice(7).trim()) : null;
}

/** For counting by link without giving the key itself to the counter. */
export const hashName = (hash: ArrayBuffer): string => base64Url(new Uint8Array(hash));

/** Who sent a message and which one it is, told apart without keeping Ko-fi's token or its id (protocol relay.ts, "Senders"). */
export async function marksOf(install: string, message: KofiMessage): Promise<{ sender: string; mark: string | null }> {
  const sender = hashName(await hashOf(`${install}.${message.verification_token}`));
  return { sender, mark: message.message_id === "" ? null : hashName(await hashOf(`${sender}.${message.message_id}`)) };
}

/**
 * The same for a service that signs what it sends (Patreon, Fourthwall): the signature says who sent it, so there
 * is one sender for each install and service, and `unique` tells one message from another (Fourthwall: its id;
 * Patreon: a hash of the body, which a repeat delivery has too).
 */
export async function signedMarksOf(install: string, service: Exclude<RelayService, "kofi">, unique: string): Promise<{ sender: string; mark: string }> {
  const sender = hashName(await hashOf(`${install}.${service}`));
  return { sender, mark: hashName(await hashOf(`${sender}.${unique}`)) };
}
