/**
 * Throne (S-08-throne, decision 110): gifts from the streamer's wishlist, by a link to paste into it once (service-link.ts). Throne
 * signs each message and says whose it is, and the relay checks both, so a message that comes here is a real gift of this streamer's.
 * What the relay hands on has no name and no price of a surprise, so neither was ever here.
 */
import { THRONE_HIDDEN, THRONE_WHILE_RELAY_AWAY, throneMessageSchema, type AppMethodHandlers, type ThroneMessage } from "@showsteward/protocol";
import { createServiceLink, type LinkAdapter, type LinkDeps, type LinkedService } from "./service-link.js";
import type { IncomingDonation } from "./types.js";

const KINDS = {
  gift_purchased: "wishlist-gift",
  contribution_purchased: "wishlist-chip-in",
  gift_crowdfunded: "wishlist-funded",
} as const;

/** null when a viewer chipped in an amount that can't be read: how much it was is all there is to say of that one. */
export function giftFromThrone(message: ThroneMessage, at: number): IncomingDonation | null {
  const kind = KINDS[message.type];
  if (kind === "wishlist-chip-in" && message.cents === null) return null;
  const { name, surprise } = message;
  const hidden = name === null || name.trim() === "" || name.trim() === THRONE_HIDDEN;
  return {
    key: message.id,
    kind,
    at,
    donorName: hidden ? null : name,
    // They hid their name, not their message: that is for the streamer's own list.
    ...(hidden ? { nameHidden: "Someone" } : {}),
    // What a viewer chipped in is theirs to say, and no price: a surprise hides only what a gift cost.
    amount: message.cents === null || (surprise && kind !== "wishlist-chip-in") ? null : message.cents / 100,
    currency: message.currency,
    message: message.message ?? "",
    surprise,
    ...(surprise ? {} : { item: message.item ?? "", ...(message.picture === null ? {} : { picture: message.picture }) }),
    test: false,
  };
}

const THRONE: LinkedService<"throne"> = {
  provider: "throne",
  things: "gifts",
  mark: "throneLink",
  whileAway: THRONE_WHILE_RELAY_AWAY,
  read(body, at) {
    const parsed = throneMessageSchema.safeParse(body);
    if (!parsed.success) return { unreadable: parsed.error.issues.map((i) => i.path.join(".")) };
    const gift = giftFromThrone(parsed.data, at);
    return { type: parsed.data.type, donations: gift && [gift] };
  },
  ignored: (count) =>
    `${count === 1 ? "One gift sent to your Throne link was" : `${count} gifts sent to your Throne link were`} for another Throne account and ${count === 1 ? "was" : "were"} ignored. If you have changed your Throne account, make a new link and paste it into Throne.`,
};

export interface Throne extends LinkAdapter<"throne"> {
  readonly handlers: Pick<AppMethodHandlers, "donations.throneLink" | "donations.throneNewLink">;
}

export function createThrone(deps: LinkDeps): Throne {
  const adapter = createServiceLink(THRONE, deps);
  return { ...adapter, handlers: { "donations.throneLink": adapter.link, "donations.throneNewLink": adapter.newLink } };
}
