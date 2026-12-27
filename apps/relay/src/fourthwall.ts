/**
 * Fourthwall's webhook (decision record 65), after its signature has been checked (signatures.ts): only the parts in
 * fourthwallMessageSchema are read out of it, flattened. Fourthwall always sends emails, and orders carry postal
 * addresses, telephone numbers and tracking data; none of that, nor the winners' emails and their links to claim a
 * gift, is ever read, so it never reaches the object that stores things. Thank-yous, order updates and any kind
 * Fourthwall adds later are not taken.
 */
import { FOURTHWALL_TYPES, fourthwallMessageSchema, type FourthwallMessage, type FourthwallType } from "@showsteward/protocol/relay";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const field = (from: unknown, name: string): unknown => (isRecord(from) && Object.hasOwn(from, name) ? from[name] : undefined);

const textOf = (value: unknown, longest: number): string | null => (typeof value === "string" ? value.slice(0, longest) : null);
const idOf = (value: unknown, longest = 200): string | null => (typeof value === "string" && value !== "" ? value.slice(0, longest) : null);
const wholeOf = (value: unknown, most: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= most ? value : null;
const MOST_ITEMS = 100_000;
const MOST_WINNERS = 1000;

/** A number, or a number written as text ("12.50"). */
function valueOf(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 && number <= 10_000_000 ? number : null;
}
/** `{ value, currency }`, or a bare number with its currency given beside it; null when either is missing. */
function moneyOf(value: unknown, currencyBeside?: unknown): FourthwallMessage["amount"] {
  const amount = isRecord(value) ? valueOf(value.value) : valueOf(value);
  const currency = textOf(isRecord(value) ? value.currency : currencyBeside, 8);
  return amount === null || currency === null || currency === "" ? null : { value: amount, currency };
}

/** Each thing ordered counts its quantity, or one when it does not say. */
function itemsOf(offers: unknown): number | null {
  if (!Array.isArray(offers)) return null;
  const total = offers.reduce<number>((sum, offer) => sum + (wholeOf(field(field(offer, "variant"), "quantity"), MOST_ITEMS) ?? 1), 0);
  return Math.min(total, MOST_ITEMS);
}

/** Winners by name only, from either shape a draw may use. */
function winnersOf(data: unknown): string[] | null {
  const named = (one: unknown): string | null => textOf(field(one, "username"), 400);
  const listed = field(data, "winners");
  const gifts = field(data, "gifts");
  const found = Array.isArray(listed) ? listed.map(named) : Array.isArray(gifts) ? gifts.map((gift) => named(field(gift, "winner"))) : null;
  return found ? found.filter((name): name is string => name !== null).slice(0, MOST_WINNERS) : null;
}

const NONE = {
  ref: null,
  name: null,
  message: null,
  amount: null,
  status: null,
  count: null,
  item: null,
  source: null,
  memberId: null,
  subscription: null,
  tierId: null,
  interval: null,
  durationSeconds: null,
  winners: null,
} as const;

function partsOf(type: FourthwallType, data: unknown): Omit<FourthwallMessage, "service" | "id" | "type" | "createdAt" | "testMode"> {
  const paid = { ref: idOf(field(data, "id")), message: textOf(field(data, "message"), 8000), amount: moneyOf(field(field(data, "amounts"), "total")) };
  switch (type) {
    case "DONATION":
      return { ...NONE, ...paid, name: textOf(field(data, "username"), 400), status: textOf(field(data, "status"), 40) };
    case "ORDER_PLACED":
      return {
        ...NONE,
        ...paid,
        name: textOf(field(data, "username"), 400),
        status: textOf(field(data, "status"), 40),
        count: itemsOf(field(data, "offers")),
        source: textOf(field(field(data, "source"), "type"), 64),
      };
    case "GIFT_PURCHASE":
      return {
        ...NONE,
        ...paid,
        name: textOf(field(data, "username"), 400),
        count: wholeOf(field(data, "quantity"), MOST_ITEMS),
        item: textOf(field(field(data, "offer"), "name"), 400),
      };
    case "SUBSCRIPTION_PURCHASED":
    case "SUBSCRIPTION_CHANGED":
    case "SUBSCRIPTION_EXPIRED": {
      const subscription = field(data, "subscription");
      const variant = field(subscription, "variant") ?? field(data, "variant");
      return {
        ...NONE,
        name: textOf(field(data, "nickname"), 400),
        memberId: idOf(field(data, "id")) ?? idOf(field(data, "memberId")),
        subscription: textOf(field(subscription, "type"), 40),
        tierId: idOf(field(variant, "tierId")),
        interval: textOf(field(variant, "interval"), 40),
        amount: moneyOf(field(variant, "amount"), field(variant, "currency") ?? field(data, "currency")),
      };
    }
    case "GIFT_DRAW_STARTED":
    case "GIFT_DRAW_ENDED": {
      const gifts = field(data, "gifts");
      return {
        ...NONE,
        item: textOf(field(field(data, "offer"), "name"), 400),
        durationSeconds: wholeOf(field(data, "durationSeconds"), 7 * 24 * 60 * 60),
        count: Array.isArray(gifts) ? Math.min(gifts.length, MOST_ITEMS) : wholeOf(field(data, "quantity"), MOST_ITEMS),
        winners: type === "GIFT_DRAW_ENDED" ? winnersOf(data) : null,
      };
    }
    case "PLATFORM_APP_DISCONNECTED":
      return NONE;
  }
}

/** The message; "not-taken" for a kind ShowSteward does not use; null when it is not a Fourthwall webhook. */
export function readFourthwall(body: string): FourthwallMessage | "not-taken" | null {
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  const id = idOf(field(sent, "id"));
  const type = field(sent, "type");
  if (!isRecord(sent) || id === null || typeof type !== "string") return null;
  const known = FOURTHWALL_TYPES.find((t) => t === type);
  if (!known) return "not-taken";
  const message = {
    service: "fourthwall" as const,
    id,
    type: known,
    createdAt: textOf(sent.createdAt, 64),
    testMode: sent.testMode === true,
    ...partsOf(known, sent.data),
  } satisfies FourthwallMessage;
  return fourthwallMessageSchema.safeParse(message).data ?? null;
}
