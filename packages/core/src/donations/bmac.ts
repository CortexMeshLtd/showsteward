/**
 * Buy Me a Coffee (S-08-bmac, decision 111): coffees, memberships, shop orders, commissions and payments towards a wishlist, by a
 * link to paste into it once (service-link.ts). Nothing but the link says who sends: one that somebody has seen is put right by
 * making a new one.
 *
 * A payment is handed on as any other service's. What becomes of it or of a membership later (given back, another level, on hold,
 * over) is a line of "Recent events" and of Activity, and no alert. It says what a level is now and never what it was, so the last one heard is kept here:
 * an update that isn't to another level has nothing to say.
 */
import {
  BMAC_WHILE_RELAY_AWAY,
  bmacMessageSchema,
  bmacRepeat,
  MONTHLY_SUPPORTER,
  SUPPORTER_EVENTS,
  supportEvery,
  type AppMethodHandlers,
  type BmacMessage,
  type BmacType,
  type DonationKind,
  type SupporterNote,
  YEARLY_SUPPORTER,
} from "@showsteward/protocol";
import { formatMoney } from "../engine/index.js";
import { donationLogArea, MOST_LEVELS } from "./area.js";
import { createServiceLink, type LinkAdapter, type LinkDeps, type LinkedService } from "./service-link.js";
import type { IncomingDonation, IncomingNote } from "./types.js";

/** What each kind of message is: a payment, or what became of one. */
const PAYS: Partial<Readonly<Record<BmacType, DonationKind>>> = {
  "donation.created": "donation",
  "extra_purchase.created": "shop-order",
  "commission_order.created": "commission",
  "wishlist_payment.created": "wishlist-chip-in",
  "membership.started": "membership",
  "recurring_donation.started": "membership",
};

const levelOf = ({ type, level, every }: BmacMessage): string => {
  if (!type.startsWith("recurring_donation.")) return (level ?? "").trim();
  return every === "year" ? YEARLY_SUPPORTER : MONTHLY_SUPPORTER;
};

function paymentsOf(message: BmacMessage, kind: DonationKind, key: string, at: number): IncomingDonation[] | null {
  const { amount, name, coffees } = message;
  if (amount === null) return null;
  const payment: IncomingDonation = {
    key,
    kind,
    at,
    donorName: name,
    // One who gives no name still wrote to the streamer.
    ...(name === null || name.trim() === "" ? { nameHidden: "Someone" } : {}),
    amount,
    currency: message.currency?.toUpperCase() ?? null,
    message: message.note ?? "",
    messageHidden: message.noteHidden,
    test: message.test,
    ...(kind === "donation" && coffees ? { coffees } : {}),
    ...(kind === "membership" ? { tier: levelOf(message), first: true } : {}),
    ...(kind === "shop-order" ? { items: message.items ?? 1 } : {}),
    ...(kind === "wishlist-chip-in" ? { item: message.item ?? "" } : {}),
  };
  // Throne sends a message of its own for this; here it comes with the payment that did it.
  return kind === "wishlist-chip-in" && message.funded ? [payment, { ...payment, key: `${key}:funded`, kind: "wishlist-funded" }] : [payment];
}

/** What is listed of it with no alert; null when it has nothing to say. `was`: the level they had, as far as it was heard. */
function noteOf(message: BmacMessage, key: string, at: number, was: string | undefined): IncomingNote | null {
  const note = (icon: SupporterNote["icon"], says: IncomingNote["says"], event?: IncomingNote["event"]): IncomingNote => ({
    key,
    at,
    donorName: message.name,
    icon,
    says,
    test: message.test,
    ...(event ? { event } : {}),
  });
  const money = { value: message.amount ?? 0, currency: message.currency?.toUpperCase() ?? "" };
  const level = levelOf(message);
  const ended: IncomingNote["event"] = (donorName) => ({
    type: SUPPORTER_EVENTS.ended,
    payload: { provider: "bmac", donorName, tier: level, why: "cancelled" },
  });
  switch (message.type) {
    case "donation.refunded":
    case "extra_purchase.refunded":
    case "commission_order.refunded":
    case "wishlist_payment.refunded":
      return { ...note("info", (who) => `${who}'s ${formatMoney(money.value, money.currency)} was refunded`), inActivity: true };
    case "membership.updated":
      // A test is of somebody who was never heard of.
      if (level === "" || (!message.test && (was === undefined || was === level))) return null;
      return note(
        "up",
        (who) => `${who} changed to ${level}`,
        (donorName) => ({ type: SUPPORTER_EVENTS.changed, payload: { provider: "bmac", donorName, tier: level, amount: money, change: "other" } }),
      );
    case "membership.paused":
      return note("info", (who) => `${who} paused their membership`);
    case "membership.cancelled":
      return note("x", (who) => `${who} cancelled their membership`, ended);
    case "recurring_donation.cancelled":
      return note("x", (who) => `${who} stopped their ${supportEvery(level)} support`, ended);
    default:
      return null;
  }
}

/** The levels after this message, the newest heard first. */
function levelsAfter(levels: readonly BmacLevel[], { id, type, level }: BmacMessage): BmacLevel[] {
  const others = levels.filter((one) => one.id !== id);
  return type === "membership.cancelled" || !level ? others : [{ id, level: level.trim().slice(0, 100) }, ...others].slice(0, MOST_LEVELS);
}
type BmacLevel = { id: string; level: string };

const bmac = ({ settings }: LinkDeps): LinkedService<"bmac"> => ({
  provider: "bmac",
  things: "payments",
  mark: "bmacLink",
  whileAway: BMAC_WHILE_RELAY_AWAY,
  read(body, at, fallbackKey) {
    const parsed = bmacMessageSchema.safeParse(body);
    if (!parsed.success) return { unreadable: parsed.error.issues.map((i) => i.path.join(".")) };
    const message = parsed.data;
    const { type, id, test } = message;
    // Each press of its test button is another message, with the same number.
    const key = bmacRepeat(message) ?? fallbackKey;
    const levels = settings.get(donationLogArea).bmacLevels;
    const kind = PAYS[type];
    const donations = kind ? paymentsOf(message, kind, key, at) : [];
    const note = kind ? null : noteOf(message, key, at, levels.find((one) => one.id === id)?.level);
    const isOfLevel = !test && type.startsWith("membership.");
    return {
      type,
      donations,
      notes: note ? [note] : [],
      // Once it is kept: one that comes again because it wasn't still knows what they had before.
      ...(isOfLevel ? { after: () => settings.update(donationLogArea, (all) => ({ ...all, bmacLevels: levelsAfter(all.bmacLevels, message) })) } : {}),
    };
  },
  ignored: (count) =>
    `${count === 1 ? "One message" : `${count} messages`} to your Buy Me a Coffee link couldn't be taken. Make a new link and paste it into Buy Me a Coffee.`,
});

export interface Bmac extends LinkAdapter<"bmac"> {
  readonly handlers: Pick<AppMethodHandlers, "donations.bmacLink" | "donations.bmacNewLink">;
}

export function createBmac(deps: LinkDeps): Bmac {
  const adapter = createServiceLink(bmac(deps), deps);
  return { ...adapter, handlers: { "donations.bmacLink": adapter.link, "donations.bmacNewLink": adapter.newLink } };
}
