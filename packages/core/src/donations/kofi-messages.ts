/**
 * A Ko-fi message as a donation: the mapping Intermission V1 had (src/kofi.js), with a kind
 * of its own for each (decision record 51). The fields, and what Ko-fi's test button sends, were read
 * from real messages (docs/v2/archive/research/15-spike-kofi.md).
 */
import { DONATION_LIMITS, type KofiMessage } from "@showsteward/protocol";
import type { IncomingDonation } from "./types.js";

/** Every message from Ko-fi's "Send test" carries this one. Its verification token is the real one. */
export const KOFI_TEST_TRANSACTION = "00000000-1111-2222-3333-444444444444";

const MAX_ITEMS = 100_000;

/**
 * Ko-fi sends amounts as text: "3.00". Commas are taken only where they can't mean anything but
 * thousands ("1,234.50"); "3,00" could be either, so it is not guessed at. null: not an amount.
 */
export function kofiAmount(amount: string | number): number | null {
  const text = String(amount).trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(text)) return null;
  const value = Number(text.replaceAll(",", ""));
  return Number.isFinite(value) && value <= DONATION_LIMITS.maxAmount ? Math.round(value * 100) / 100 : null;
}

/** null when its amount can't be read. `fallbackKey` is for a message without any id of its own. */
export function donationFromKofi(message: KofiMessage, at: number, fallbackKey: string): IncomingDonation | null {
  const amount = kofiAmount(message.amount);
  if (amount === null) return null;
  const transaction = message.kofi_transaction_id?.trim() ?? "";
  const test = transaction === KOFI_TEST_TRANSACTION;
  const currency = message.currency?.trim().toUpperCase() ?? "";
  const base = {
    // Never the transaction: every test has the same one.
    key: message.message_id.trim() || (test ? "" : transaction) || fallbackKey,
    at,
    donorName: message.is_public === false ? null : (message.from_name ?? ""),
    amount,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
    message: message.message ?? "",
    test,
  };
  switch (message.type.trim().toLowerCase()) {
    case "subscription":
      return { ...base, kind: "membership", tier: message.tier_name ?? "", first: message.is_first_subscription_payment !== false };
    case "shop order": {
      const items = (message.shop_items ?? []).reduce((sum, item) => sum + item.quantity, 0);
      return { ...base, kind: "shop-order", items: Math.min(Math.max(1, items), MAX_ITEMS) };
    }
    case "commission":
      return { ...base, kind: "commission" };
    default:
      return { ...base, kind: "donation" };
  }
}
