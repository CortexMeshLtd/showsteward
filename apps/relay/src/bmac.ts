/**
 * Buy Me a Coffee's webhook (decision 111): only the parts in bmacMessageSchema are read out of it, before the object that
 * stores things has the message. Nothing proves that Buy Me a Coffee sent it, as for Ko-fi's first message: the link is the
 * key, and a new link stops whoever has the old one. Its fields: packages/protocol/src/relay.ts.
 */
import { BMAC_TYPES, bmacMessageSchema, isBmacPayment, type BmacMessage } from "@showsteward/protocol/relay";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const field = (from: unknown, name: string): unknown => (isRecord(from) && Object.hasOwn(from, name) ? from[name] : undefined);
const textOf = (value: unknown, longest: number): string | null => (typeof value === "string" ? value.slice(0, longest) : null);
const wholeOf = (value: unknown, most: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= most ? value : null;
/** Its ids are numbers; nothing says that they stay so. */
const idOf = (value: unknown): string | null => {
  const id = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  return typeof id === "string" && id !== "" ? id.slice(0, 200) : null;
};
const amountOf = (value: unknown): number | null => (typeof value === "number" && value >= 0 && value <= 10_000_000 ? value : null);
/** It writes a yes or no as a word for a payment and not for a membership. Anything else is no answer: a note is then the streamer's alone. */
const isNo = (value: unknown): boolean => value === undefined || value === null || value === false || value === "false";

/** How many things a shop order is for; null for anything else. */
function itemsOf(extras: unknown): number | null {
  if (!Array.isArray(extras)) return null;
  const things = extras.reduce<number>((sum, extra) => sum + (wholeOf(field(extra, "quantity"), 100_000) ?? 1), 0);
  return Math.min(things, 100_000);
}

/** The message, or null for a kind ShowSteward does not use, a payment with no amount, and what is no message of Buy Me a Coffee's. */
export function readBmac(body: string): BmacMessage | null {
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  const called = field(sent, "type");
  const type = BMAC_TYPES.find((t) => t === called);
  const data = field(sent, "data");
  const id = idOf(field(data, "id"));
  const created = wholeOf(field(sent, "created"), 100_000_000_000);
  if (!type || id === null || created === null) return null;
  const amount = amountOf(field(data, "amount"));
  if (amount === null && (isBmacPayment(type) || type === "membership.started" || type === "recurring_donation.started")) return null;
  const wishlist = field(data, "wishlist");
  const every = field(data, "duration_type");
  const read = bmacMessageSchema.safeParse({
    service: "bmac",
    id,
    type,
    created,
    // Only what says it is a test is one.
    test: field(sent, "live_mode") === false,
    name: textOf(field(data, "supporter_name"), 400),
    note: textOf(field(data, "support_note"), 8000),
    noteHidden: !isNo(field(data, "note_hidden")),
    amount,
    currency: textOf(field(data, "currency"), 8),
    coffees: wholeOf(field(data, "coffee_count"), 1_000_000),
    items: itemsOf(field(data, "extras")),
    item: textOf(field(wishlist, "title"), 400),
    funded: field(wishlist, "completed") === true || field(wishlist, "completed") === "true",
    level: textOf(field(data, "membership_level_name"), 400),
    every: every === "month" || every === "year" ? every : null,
  } satisfies BmacMessage);
  return read.data ?? null;
}
