/**
 * What was paid for with real money (decision record 70): Clear leaves it in the queue. Bits, Power-ups, subs and gift
 * subs, and everything a donor or a supporter pays for, a wishlist gift included. Channel points and viewer points (Coins) are not money.
 */
import { CATCH_UP_EVENT } from "./catch-up.js";
import { DONOR_EVENTS, SUPPORTER_EVENTS, WISHLIST_EVENTS } from "./donation-services.js";
import { BUILTIN_TWITCH_EVENTS } from "./twitch-builtin-events.js";
import { MORE_TWITCH_EVENTS } from "./twitch-more-events.js";

export const REAL_MONEY_EVENTS: readonly string[] = [
  "twitch.cheer",
  BUILTIN_TWITCH_EVENTS.powerUp,
  "twitch.sub",
  "twitch.resub",
  "twitch.gift.single",
  "twitch.gift.batch",
  MORE_TWITCH_EVENTS.subUpgraded,
  MORE_TWITCH_EVENTS.payItForward,
  ...DONOR_EVENTS,
  ...WISHLIST_EVENTS,
  SUPPORTER_EVENTS.changed,
];

/** Somebody paid real money for this event. A catch-up counts when anything it stands for was paid for. */
export function paidWithRealMoney(event: { type: string; payload: unknown }): boolean {
  if (event.type !== CATCH_UP_EVENT) return REAL_MONEY_EVENTS.includes(event.type);
  const kinds = (event.payload as { kinds?: unknown } | null)?.kinds;
  return Array.isArray(kinds) && kinds.some((k: { kind?: unknown } | null) => k?.kind !== undefined && k.kind !== "followers");
}
