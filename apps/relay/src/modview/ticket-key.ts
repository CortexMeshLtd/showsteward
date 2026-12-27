/**
 * The key the relay signs tickets with (ticket.ts): 32 random bytes the relay makes itself the first time one is
 * needed, in one small object of its own. Only the Worker ever asks for it, and it is in no answer. Were the object
 * lost, a new key would be made: the tickets out would stop working, and each ShowSteward would ask for another.
 */
import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { ticketKeyOf } from "./ticket.js";

export class TicketKey extends DurableObject<Env> {
  secret(): ArrayBuffer {
    const { kv } = this.ctx.storage;
    const kept = kv.get<ArrayBuffer>("secret");
    if (kept) return kept;
    const made = crypto.getRandomValues(new Uint8Array(32)).buffer;
    kv.put("secret", made);
    return made;
  }
}

/** Kept while this copy of the Worker runs, so the object is asked once and not for each request. */
let inHand: CryptoKey | null = null;

export async function ticketKey(env: Env): Promise<CryptoKey> {
  return (inHand ??= await ticketKeyOf(await env.TICKET_KEY.getByName("tickets").secret()));
}
