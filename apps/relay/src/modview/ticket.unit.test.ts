import { MODVIEW_LIMITS, mvAccountTicketSchema } from "@showsteward/protocol/modview";
import { fromBase64Url, toBase64Url } from "@showsteward/protocol/modview-crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { makeTicket, readTicket, ticketKeyOf } from "./ticket.js";

const FINCH = { userId: "2005", login: "goldfinch" };
const NOW = 1_766_700_000_000;
const secret = (fill: number): ArrayBuffer => new Uint8Array(32).fill(fill).buffer;
const letters = (value: string): string => toBase64Url(new TextEncoder().encode(value));

describe("a ticket for a list of channels (D-53)", () => {
  let key: CryptoKey;
  beforeAll(async () => {
    key = await ticketKeyOf(secret(7));
  });

  it("says whose it is for a week, and not a moment longer", async () => {
    const { ticket, until } = mvAccountTicketSchema.parse(await makeTicket(key, FINCH, NOW));
    expect(until).toBe(NOW + 7 * 24 * 60 * 60_000);
    expect(until).toBe(NOW + MODVIEW_LIMITS.ticketMs);
    expect(await readTicket(key, ticket, NOW)).toBe(FINCH.userId);
    expect(await readTicket(key, ticket, until - 1)).toBe(FINCH.userId);
    expect(await readTicket(key, ticket, until)).toBeNull();
  });

  it("is refused with one letter changed, another person's name in it, or signed with another key", async () => {
    const { ticket } = await makeTicket(key, FINCH, NOW);
    const [said = "", signature = ""] = ticket.split(".");
    const says = JSON.parse(new TextDecoder().decode(fromBase64Url(said)!)) as Record<string, unknown>;
    expect(says).toMatchObject({ ...FINCH, issued: NOW });
    const other = await makeTicket(key, { userId: "2001", login: "mossyowl" }, NOW);
    for (const forged of [
      `${letters(JSON.stringify({ ...says, userId: "2001" }))}.${signature}`,
      `${letters(JSON.stringify({ ...says, expires: NOW * 2 }))}.${signature}`,
      `${said}.${other.ticket.split(".")[1]}`,
      `${said}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`,
      `${said}.`,
      `${said}.!!!`,
      `${said}.${signature}.${signature}`,
      said,
      "",
      ".",
      (await makeTicket(await ticketKeyOf(secret(8)), FINCH, NOW)).ticket,
    ])
      expect(await readTicket(key, forged, NOW), forged).toBeNull();
  });

  it("isn't taken for something else this key signed", async () => {
    // The same words, signed as they are: without what the ticket is for in front of them.
    const said = letters(JSON.stringify({ purpose: "something-else", ...FINCH, issued: NOW, expires: NOW + 60_000 }));
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(said));
    expect(await readTicket(key, `${said}.${toBase64Url(new Uint8Array(signature))}`, NOW)).toBeNull();
  });
});
