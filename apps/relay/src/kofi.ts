import { KOFI_KEPT, kofiMessageSchema, type KofiMessage } from "@showsteward/protocol/relay";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A long message is cut, not refused: the donation was still made. The lengths kofiMessageSchema allows. */
const CUT: Partial<Record<(typeof KOFI_KEPT)[number], number>> = { from_name: 400, message: 8000, tier_name: 400 };
const MOST_ITEMS = 200;

const quantityOf = (item: unknown): number => {
  const quantity = isRecord(item) ? item.quantity : undefined;
  return typeof quantity === "number" && Number.isInteger(quantity) && quantity >= 0 && quantity <= 100_000 ? quantity : 1;
};

/**
 * Ko-fi's message (a form with one field, `data`, holding JSON) with only the parts in KOFI_KEPT, or
 * null when it is not one. The rest, with the email and postal address in it, ends here: it never
 * reaches the object that stores things.
 */
export function readKofi(body: string): KofiMessage | null {
  let sent: unknown;
  try {
    sent = JSON.parse(new URLSearchParams(body).get("data") ?? "");
  } catch {
    return null;
  }
  if (!isRecord(sent)) return null;

  const kept: Record<string, unknown> = {};
  for (const field of KOFI_KEPT) {
    const value = Object.hasOwn(sent, field) ? sent[field] : undefined;
    if (value === undefined || value === null) continue;
    const longest = CUT[field];
    kept[field] = typeof value === "string" && longest ? value.slice(0, longest) : value;
  }
  if (Array.isArray(kept.shop_items)) kept.shop_items = kept.shop_items.slice(0, MOST_ITEMS).map((item) => ({ quantity: quantityOf(item) }));
  // Said in a way the relay does not know: never taken to mean public.
  if (kept.is_public !== undefined && typeof kept.is_public !== "boolean") kept.is_public = false;

  const whole = kofiMessageSchema.safeParse(kept);
  if (whole.success) return whole.data;
  // An odd extra must not lose a donation: without it, the message may still be whole.
  for (const issue of whole.error.issues) delete kept[String(issue.path[0])];
  return kofiMessageSchema.safeParse(kept).data ?? null;
}
