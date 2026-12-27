/**
 * Fourthwall (S-08-fourthwall, decision record 65), through its Platform API: what only Fourthwall knows.
 * The rest is supporter-service.ts.
 *
 * - Who signed in: the shop, /open-api/v1.0/shops/current. Not checked against Fourthwall's reference
 *   (research 20 lists shop_read but not this call): when it is refused, the shop is named "Your
 *   Fourthwall shop" and everything else works.
 * - The webhook: POST /open-api/v1.0/webhooks with the kinds ShowSteward takes and the relay link. Which
 *   key signs it is not settled (research 20, "CONFLICT"): a `secret` in the answer goes to the relay;
 *   otherwise the relay checks with the app-wide key it was given (FOURTHWALL_WEBHOOK_KEY).
 * - Tiers' names: memberships carry only a tier id, so the tiers are read once a run.
 * - Fourthwall says delivery "is not always guaranteed": a while after each start, its recent donations
 *   are read and any that never arrived are listed, without an alert (the owner's answer).
 */
import { DONATION_PROVIDER_WORDS, FOURTHWALL_TYPES, fourthwallMessageSchema } from "@showsteward/protocol";
import { isRow, rowsOf, textOf } from "./service-http.js";
import { readFourthwall } from "./supporter-messages.js";
import { createSupporterService, type SupporterKind, type SupporterService, type SupporterServiceDeps } from "./supporter-service.js";
import type { IncomingDonation } from "./types.js";

export const FOURTHWALL_API = "https://api.fourthwall.com";
const V1 = "/open-api/v1.0";
/** Only donations older than this are caught up with: a newer one may still be on its way through the relay. */
const SETTLED_MS = 15 * 60_000;
/** And none older than this. */
const CATCH_UP_DAYS = 7;
/** The reason a caught-up one is listed with. */
export const FOURTHWALL_CAUGHT_UP = "Fourthwall didn't send it at the time";

/** Fourthwall's lists come as `results`, `data` or a bare array. */
const listOf = (answer: unknown): Record<string, unknown>[] =>
  rowsOf(Array.isArray(answer) ? answer : isRow(answer) ? (answer.results ?? answer.data ?? answer.items) : undefined);
const money = (v: unknown): { value: number; currency: string } | null => {
  if (!isRow(v)) return null;
  const value = typeof v.value === "number" ? v.value : Number(v.value);
  const currency = textOf(v.currency, 3).toUpperCase();
  return Number.isFinite(value) && value >= 0 && /^[A-Z]{3}$/.test(currency) ? { value, currency } : null;
};

export const fourthwallKind: SupporterKind<"fourthwall"> = {
  provider: "fourthwall",
  api: FOURTHWALL_API,

  async whoIs(askWith) {
    const shop: unknown = await askWith(`${V1}/shops/current`).catch(() => null);
    const row = isRow(shop) ? shop : {};
    const id = textOf(row.id, 200) || "shop";
    const currency = textOf(row.currency, 3).toUpperCase();
    const name = textOf(row.name, 300) || `Your ${DONATION_PROVIDER_WORDS.fourthwall} shop`;
    return { account: { id, name }, pageId: id, page: name, currency: /^[A-Z]{3}$/.test(currency) ? currency : "" };
  },

  async makeWebhook(ask, _connection, link) {
    const made = await ask(`${V1}/webhooks`, { method: "POST", body: { url: link, allowedTypes: [...FOURTHWALL_TYPES] } });
    const id = isRow(made) ? textOf(made.id, 200) : "";
    if (id === "") throw new Error("no webhook");
    const secret = isRow(made) ? textOf(made.secret, 500) : "";
    return { id, secret: secret === "" ? null : secret };
  },

  async removeWebhook(ask, connection) {
    await ask(`${V1}/webhooks/${encodeURIComponent(connection.webhookId)}`, { method: "DELETE" });
  },

  async tiers(ask) {
    const names = new Map<string, string>();
    for (const row of listOf(await ask(`${V1}/memberships/tiers`))) {
      const id = textOf(row.id, 200);
      if (id !== "") names.set(id, textOf(row.name, 100) || textOf(row.title, 100));
    }
    return names;
  },

  read(message, ctx) {
    const parsed = fourthwallMessageSchema.safeParse(message);
    return parsed.success ? readFourthwall(parsed.data, ctx) : null;
  },

  tierIds: (message) => (isRow(message) && typeof message.tierId === "string" ? [message.tierId] : []),

  async catchUp(ask, _connection, since, now) {
    const from = Math.max(since, now - CATCH_UP_DAYS * 24 * 60 * 60_000);
    const found: IncomingDonation[] = [];
    for (const row of listOf(await ask(`${V1}/donations`, { query: { page: "0", size: "100" } }))) {
      const id = textOf(row.id, 200);
      const at = Date.parse(textOf(row.createdAt, 64));
      const amount = money(isRow(row.amounts) ? row.amounts.total : undefined);
      if (id === "" || !Number.isFinite(at) || at < from || at > now - SETTLED_MS || !amount) continue;
      if (row.status !== undefined && row.status !== "COMPLETED") continue;
      found.push({
        // The same key as the webhook's (supporter-messages.ts), so one that did arrive is not listed twice.
        key: `DONATION:${id}`,
        kind: "donation",
        at,
        donorName: textOf(row.username, 100) || null,
        amount: amount.value,
        currency: amount.currency,
        message: textOf(row.message, 1000),
        listOnly: FOURTHWALL_CAUGHT_UP,
        test: false,
      });
    }
    return found;
  },
};

export type Fourthwall = SupporterService<"fourthwall">;
export const createFourthwall = (deps: SupporterServiceDeps): Fourthwall => createSupporterService(fourthwallKind, deps);

/**
 * For Streamlabs (decision record 65, "Note and drop matches"): Fourthwall sends its orders, memberships and
 * gifts to Streamlabs as tips too. These are the payments Fourthwall itself sent this run, newest first, with
 * the supporter's own name, so the same one coming by Streamlabs can be noted and dropped.
 */
export const recentFourthwallEvents = (
  fourthwall: Fourthwall,
): readonly { name: string; amount: { value: number; currency: string }; at: number; kind: IncomingDonation["kind"] }[] => fourthwall.recent();
