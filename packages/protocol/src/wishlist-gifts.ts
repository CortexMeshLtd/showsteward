/**
 * A gift from the streamer's wishlist (Throne, decision 110), read from its event in one place, with the words every list
 * and notice says about it, as donor-payments.ts does for payments. It is not a payment: the money goes on the item, so
 * whatever counts, adds up or ranks money never asks here. But for Buy Me a Coffee's wishlist, which is paid to the streamer
 * (decision 111): `donatedMoney` is a coffee or one of those, and is what such a counter asks.
 *
 * A surprise has no name for its item and no price, as ShowSteward is never given them. One that is fully paid for has
 * nobody's name: it is never "Someone".
 */
import { DONATION_EVENTS, PRIVATE_DONOR, WISHLIST_KINDS, wishlistPaysStreamer, type WishlistKind, type WishlistWording } from "./donation-services.js";
import { cutWords, donationServiceName, donorPayment } from "./donor-payments.js";
import { wishlistChipInPayloadSchema, wishlistFundedPayloadSchema, wishlistGiftPayloadSchema, type Money } from "./event-catalogue.js";

/** The longest item name an alert or a line says: shops give things names of 100 letters and more. */
export const WISHLIST_ITEM_MAX = 60;

export interface WishlistGift {
  readonly kind: WishlistKind;
  /** Which of the alert's four wordings it has. */
  readonly wording: WishlistWording;
  readonly provider: string;
  /** The service's own name: "Throne". */
  readonly service: string;
  /** "Someone" when they hid it; null for a gift that is fully paid for, which is from nobody in particular. */
  readonly donorName: string | null;
  readonly surprise: boolean;
  /** What it is, cut to what a line can say: "a surprise gift" for a surprise. */
  readonly item: string;
  /** What was paid; null when there is none to say. */
  readonly amount: Money | null;
  /** What they wrote, for the streamer's own screens (WISHLIST_MESSAGES_ON_STREAM). */
  readonly message: string;
  /** The path of the item's picture on the overlay's own address; "" without one. */
  readonly picture: string;
}

const SURPRISE = "a surprise gift";
/** An item as a line says it, which begins otherwise (wishlistItemFirst). */
export const wishlistItem = (item: string, surprise: boolean): string => (surprise ? SURPRISE : cutWords(item.trim(), WISHLIST_ITEM_MAX) || "a gift");

/** The gift in an event, or null when it is not one (or not a good one). */
export function wishlistGift(event: { readonly type: string; readonly payload: unknown }): WishlistGift | null {
  const kind = WISHLIST_KINDS.find((k) => DONATION_EVENTS[k] === event.type);
  switch (kind) {
    case undefined:
      return null;
    case "wishlist-gift": {
      const p = wishlistGiftPayloadSchema.safeParse(event.payload).data;
      if (!p) return null;
      const surprise = p.wording === "surprise";
      return {
        ...p,
        kind,
        service: donationServiceName(p.provider),
        donorName: p.donorName.trim() || PRIVATE_DONOR,
        surprise,
        item: wishlistItem(p.item, surprise),
      };
    }
    case "wishlist-chip-in": {
      const p = wishlistChipInPayloadSchema.safeParse(event.payload).data;
      if (!p) return null;
      return {
        ...p,
        kind,
        service: donationServiceName(p.provider),
        donorName: p.donorName.trim() || PRIVATE_DONOR,
        item: wishlistItem(p.item, p.surprise),
      };
    }
    case "wishlist-funded": {
      const p = wishlistFundedPayloadSchema.safeParse(event.payload).data;
      if (!p) return null;
      return { ...p, kind, service: donationServiceName(p.provider), donorName: null, item: wishlistItem(p.item, p.surprise), amount: null, message: "" };
    }
  }
}

/** The events `donatedMoney` is found in. */
export const DONATED_EVENTS: readonly string[] = [DONATION_EVENTS.donation, DONATION_EVENTS["wishlist-chip-in"]];
/** What somebody gave the streamer: a donation, or what they put towards a wishlist item when that is the streamer's (wishlistPaysStreamer). null otherwise. */
export function donatedMoney(event: { readonly type: string; readonly payload: unknown }): { readonly donorName: string; readonly amount: Money } | null {
  const payment = donorPayment(event);
  if (payment) return payment.kind === "donation" ? payment : null;
  const gift = wishlistGift(event);
  if (gift?.kind !== "wishlist-chip-in" || gift.amount === null || !wishlistPaysStreamer(gift.provider)) return null;
  return { donorName: gift.donorName ?? PRIVATE_DONOR, amount: gift.amount };
}

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
/** The item where it begins a line: "A surprise gift". */
export const wishlistItemFirst = (gift: Pick<WishlistGift, "surprise" | "item">): string => (gift.surprise ? capital(gift.item) : gift.item);

/**
 * The line for the streamer's own screens, in two halves for a list that shows the name apart: "Kettle_Kat" and "bought you
 * Microphone arm, £40.00"; "Rookwood" and "sent a surprise gift"; "SubSam" and "put £5.00 towards Camera"; "Camera" and
 * "is fully funded". `money`: what was paid as it is written, "" without one.
 */
export function wishlistLine(
  gift: Pick<WishlistGift, "wording" | "donorName" | "surprise" | "item">,
  money: string,
): { readonly who: string; readonly did: string } {
  const who = gift.donorName ?? PRIVATE_DONOR;
  switch (gift.wording) {
    case "gift":
      return { who, did: `bought you ${gift.item}${money && `, ${money}`}` };
    case "surprise":
      return { who, did: `sent ${gift.item}` };
    case "chip-in":
      return { who, did: `put ${money} towards ${gift.item}` };
    case "funded":
      return { who: wishlistItemFirst(gift), did: "is fully funded" };
  }
}

/** The same for viewers, as the Recent events widget has it: never what a bought gift cost, and "bought Mug", as it isn't the streamer who says it. */
export const wishlistOnStream = (gift: WishlistGift, money: string): { readonly who: string; readonly did: string } =>
  gift.wording === "gift" ? { who: gift.donorName ?? PRIVATE_DONOR, did: `bought ${gift.item}` } : wishlistLine(gift, money);
