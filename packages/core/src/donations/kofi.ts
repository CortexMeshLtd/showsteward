/**
 * Ko-fi (S-08, decision records 8 and 51): a link to paste into it once (service-link.ts). It proves who it is by its verification
 * token, which every message has: whoever has the link can send pretend donations, but does not know the token.
 */
import { kofiMessageSchema, type AppMethodHandlers } from "@showsteward/protocol";
import { donationFromKofi } from "./kofi-messages.js";
import { createServiceLink, type LinkAdapter, type LinkDeps, type LinkedService } from "./service-link.js";
import type { IncomingDonation } from "./types.js";

const listed = (donation: IncomingDonation | null): IncomingDonation[] | null => donation && [donation];

const KOFI: LinkedService<"kofi"> = {
  provider: "kofi",
  things: "donations",
  mark: "kofiLink",
  read(body, at, fallbackKey) {
    const parsed = kofiMessageSchema.safeParse(body);
    if (!parsed.success) return { unreadable: parsed.error.issues.map((i) => i.path.join(".")) };
    const message = parsed.data;
    return { token: message.verification_token, type: message.type, donations: listed(donationFromKofi(message, at, fallbackKey)) };
  },
  ignored: (count) =>
    `${count === 1 ? "One message" : `${count} messages`} to your Ko-fi link had the wrong verification token and ${count === 1 ? "was" : "were"} ignored. If you changed the token on Ko-fi, donations can't get through until you make a new link. If you didn't, nothing was lost and real donations still arrive, but someone else has seen the link, so make a new one.`,
};

export type KofiDeps = LinkDeps;
export interface Kofi extends LinkAdapter<"kofi"> {
  readonly handlers: Pick<AppMethodHandlers, "donations.kofiLink" | "donations.kofiNewLink">;
}

export function createKofi(deps: KofiDeps): Kofi {
  const adapter = createServiceLink(KOFI, deps);
  return { ...adapter, handlers: { "donations.kofiLink": adapter.link, "donations.kofiNewLink": adapter.newLink } };
}
