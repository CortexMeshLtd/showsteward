/**
 * The ticket a ShowSteward lists its own account's channels with (D-53, decision record 64): the relay's word, signed,
 * for which Twitch account Twitch said it was. Nothing is stored for one, so the relay keeps nothing about somebody no
 * channel chose; what it can't do is take one back, which is why it lasts a week and opens that list and nothing else.
 *
 * "<what it says>.<signature>", both base64url: JSON, and HMAC-SHA-256 over PURPOSE and it. The key is TicketKey's
 * (ticket-key.ts). WebCrypto checks the signature in the same time whatever is wrong with it, and nothing of a ticket
 * is read before that.
 */
import { MODVIEW_LIMITS, type MvAccountTicket } from "@showsteward/protocol/modview";
import { base64Url } from "../keys.js";

/** In what is signed and in what it says, so nothing this key ever signs for another use can pass for one. */
const PURPOSE = "showsteward-relay:mod-channels:v1";

interface Said {
  purpose: string;
  userId: string;
  login: string;
  issued: number;
  expires: number;
}

const signed = (said: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(`${PURPOSE}\n${said}`);

/** The bytes of base64url, or null. */
function bytesOf(letters: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(letters.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The key as WebCrypto uses it: to sign and check, and not to be read again. */
export const ticketKeyOf = (secret: ArrayBuffer): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** For a ShowSteward whose Twitch sign-in Twitch has just vouched for. */
export async function makeTicket(key: CryptoKey, who: { userId: string; login: string }, now: number): Promise<MvAccountTicket> {
  const until = now + MODVIEW_LIMITS.ticketMs;
  const says: Said = { purpose: PURPOSE, userId: who.userId, login: who.login, issued: now, expires: until };
  const said = base64Url(new TextEncoder().encode(JSON.stringify(says)));
  const signature = await crypto.subtle.sign("HMAC", key, signed(said));
  return { ticket: `${said}.${base64Url(new Uint8Array(signature))}`, until };
}

/** Whose a ticket is, or null: not one of this relay's, changed, for something else, or ended. */
export async function readTicket(key: CryptoKey, ticket: string, now: number): Promise<string | null> {
  const [said = "", signature = "", ...more] = ticket.split(".");
  const given = bytesOf(signature);
  if (!given || more.length > 0 || !(await crypto.subtle.verify("HMAC", key, given, signed(said)))) return null;
  // The relay wrote it itself, so it is what `makeTicket` put there.
  const says = JSON.parse(new TextDecoder().decode(bytesOf(said) ?? new Uint8Array())) as Said;
  return says.purpose === PURPOSE && says.expires > now ? says.userId : null;
}
