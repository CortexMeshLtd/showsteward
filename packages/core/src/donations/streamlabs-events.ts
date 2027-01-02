/**
 * What Streamlabs' socket sends, read (decision record 65, research 20 "Events on the socket").
 *
 * - Only donations are used: `type: "donation"`, with no `for` or `for: "streamlabs"`. Streamlabs also
 *   sends the streamer's Twitch follows, subs, bits and raids (`for: "twitch_account"`), which
 *   ShowSteward hears from Twitch itself, so they are always left out and nothing plays twice. YouTube's
 *   (`for: "youtube_account"`) are left out in the first release, and so is anything else.
 * - `message` is always a list (Streamlabs' Socket API page). A donation's fields, from that page's
 *   example: `id` (a number), `name`, `amount` (a string such as "13.37"), `currency`, `message`, and
 *   `_id`. There is no time and no test flag: it is taken as made when it arrives.
 * - Text from strangers: anything that is not as documented is left out, never mended.
 *
 * Fourthwall sends its orders, memberships and gifts to Streamlabs as tips too (research 20, finding 6).
 * A Streamlabs tip with the same name and amount as a Fourthwall event within 2 minutes is that same
 * event again, and is dropped (`matchesFourthwall`). Fourthwall's events come from its own part of
 * ShowSteward through `RecentFourthwall`.
 */
import { isRow } from "./service-http.js";
import type { IncomingDonation } from "./types.js";

/** A Fourthwall event as Streamlabs may get it too: who, how much, and when by this PC's clock. */
export interface FourthwallSeen {
  /** As Fourthwall gave it; "" when it gave none. */
  donorName: string;
  amount: number;
  /** null when Fourthwall did not say. */
  currency: string | null;
  at: number;
}
/** What ShowSteward's Fourthwall part heard lately. Anything older than FOURTHWALL_MATCH_MS may be left out. */
export type RecentFourthwall = () => readonly FourthwallSeen[];

/** Decision record 65: "same name and amount within 2 minutes". */
export const FOURTHWALL_MATCH_MS = 2 * 60_000;

const MAX_NAME = 400;
const MAX_MESSAGE = 4000;

const textOf = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);

/** "13.37", "13", 13.37; null for anything else. */
function amountOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== "string" || !/^\d{1,9}(?:\.\d{1,4})?$/.test(v.trim())) return null;
  return Number(v.trim());
}

function idOf(v: unknown): string | null {
  if (typeof v === "number") return Number.isSafeInteger(v) ? String(v) : null;
  return typeof v === "string" && /^[\w.:-]{1,100}$/.test(v) ? v : null;
}

/** Whether an event is one ShowSteward uses: a Streamlabs donation, never another platform's. */
export function isStreamlabsDonation(event: unknown): event is { type: "donation"; message: unknown[] } {
  if (!isRow(event) || event.type !== "donation" || !Array.isArray(event.message)) return false;
  return event.for === undefined || event.for === null || event.for === "streamlabs";
}

/** The donations in one `event` from the socket, as the framework takes them. Anything else gives none. */
export function readStreamlabsEvent(event: unknown, now: number): IncomingDonation[] {
  if (!isStreamlabsDonation(event)) return [];
  const found: IncomingDonation[] = [];
  for (const row of event.message.slice(0, 100)) {
    if (!isRow(row)) continue;
    // The donation's own id; the alert's `_id` only when there is none.
    const id = idOf(row.id) ?? idOf(row._id);
    const amount = amountOf(row.amount);
    if (id === null || amount === null) continue;
    const currency = textOf(row.currency, 8);
    found.push({
      key: `donation:${id}`,
      kind: "donation",
      at: now,
      donorName: textOf(row.name, MAX_NAME) ?? textOf(row.from, MAX_NAME) ?? "",
      amount,
      currency: currency !== null && /^[A-Z]{3}$/.test(currency) ? currency : null,
      message: textOf(row.message, MAX_MESSAGE) ?? "",
      test: false,
    });
  }
  return found;
}

const sameName = (a: string, b: string): boolean => {
  const plain = (name: string): string => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  return plain(a) !== "" && plain(a) === plain(b);
};

/** The Streamlabs tip is a Fourthwall event seen again: same name, same amount and currency, within 2 minutes either way. */
export function matchesFourthwall(tip: Pick<IncomingDonation, "donorName" | "amount" | "currency" | "at">, seen: readonly FourthwallSeen[]): boolean {
  const { amount } = tip;
  if (amount === null) return false;
  return seen.some(
    (one) =>
      Math.abs(one.at - tip.at) <= FOURTHWALL_MATCH_MS &&
      Math.round(one.amount * 100) === Math.round(amount * 100) &&
      (one.currency === null || tip.currency === null || one.currency === tip.currency) &&
      sameName(one.donorName, tip.donorName ?? ""),
  );
}
