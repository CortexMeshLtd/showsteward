/**
 * Patreon (S-08-patreon, decision record 65), through its API v2: what only Patreon knows. The rest is
 * supporter-service.ts.
 *
 * - Who signed in: /api/oauth2/v2/identity. Their campaign: /api/oauth2/v2/campaigns (one per creator).
 * - The webhook: POST /api/oauth2/v2/webhooks with PATREON_TRIGGERS and the relay link; its `secret`
 *   signs every message (HMAC-MD5), and goes to the relay. Patreon pauses a webhook after failed
 *   deliveries; at each start it is turned back on with PATCH `paused: false`, which sends what waited.
 * - Tiers' names: /api/oauth2/v2/campaigns/<id>?include=tiers, when a message did not carry them.
 * - Every call has a User-Agent, or Patreon may drop it (research 20).
 */
import { PATREON_TRIGGERS, patreonMessageSchema } from "@showsteward/protocol";
import { isRow, rowsOf, textOf } from "./service-http.js";
import { readPatreon } from "./supporter-messages.js";
import { createSupporterService, type SupporterKind, type SupporterService, type SupporterServiceDeps } from "./supporter-service.js";

export const PATREON_API = "https://www.patreon.com";
const V2 = "/api/oauth2/v2";

const dataOf = (answer: unknown): unknown => (isRow(answer) ? answer.data : undefined);
const attributesOf = (row: unknown): Record<string, unknown> => (isRow(row) && isRow(row.attributes) ? row.attributes : {});
const idOf = (row: unknown): string => (isRow(row) ? textOf(row.id, 100) : "");

export const patreonKind: SupporterKind<"patreon"> = {
  provider: "patreon",
  api: PATREON_API,
  headers: { "User-Agent": "ShowSteward" },

  async whoIs(askWith) {
    const me = dataOf(await askWith(`${V2}/identity`, { "fields[user]": "full_name,vanity" }));
    const campaigns = rowsOf(dataOf(await askWith(`${V2}/campaigns`, { "fields[campaign]": "creation_name,vanity,currency" })));
    const campaign = campaigns[0];
    const person = attributesOf(me);
    const own = attributesOf(campaign);
    const currency = textOf(own.currency, 3).toUpperCase();
    return {
      account: { id: idOf(me), name: textOf(person.full_name, 200) || textOf(person.vanity, 200) || "Your Patreon account" },
      // A creator without a campaign has nothing to send: setting up says so.
      pageId: idOf(campaign),
      page: textOf(own.creation_name, 300) || textOf(own.vanity, 300) || (campaign ? "Your Patreon campaign" : ""),
      currency: /^[A-Z]{3}$/.test(currency) ? currency : "",
    };
  },

  async makeWebhook(ask, connection, link) {
    if (connection.pageId === "") throw new Error("no campaign");
    const made = dataOf(
      await ask(`${V2}/webhooks`, {
        method: "POST",
        body: {
          data: {
            type: "webhook",
            attributes: { triggers: [...PATREON_TRIGGERS], uri: link },
            relationships: { campaign: { data: { type: "campaign", id: connection.pageId } } },
          },
        },
      }),
    );
    const id = idOf(made);
    const secret = textOf(attributesOf(made).secret, 500);
    if (id === "" || secret === "") throw new Error("no webhook");
    return { id, secret };
  },

  async checkWebhook(ask, connection) {
    const hooks = rowsOf(dataOf(await ask(`${V2}/webhooks`, { query: { "fields[webhook]": "paused,uri,triggers" } })));
    const ours = hooks.find((h) => idOf(h) === connection.webhookId);
    if (!ours) return "gone";
    if (attributesOf(ours).paused !== true) return "fine";
    await ask(`${V2}/webhooks/${encodeURIComponent(connection.webhookId)}`, {
      method: "PATCH",
      body: { data: { id: connection.webhookId, type: "webhook", attributes: { paused: false } } },
    });
    return "unpaused";
  },

  async removeWebhook(ask, connection) {
    // Not in Patreon's documented list of webhook calls (research 20): when it fails, the relay install is removed anyway, so nothing is kept.
    await ask(`${V2}/webhooks/${encodeURIComponent(connection.webhookId)}`, { method: "DELETE" });
  },

  async tiers(ask, connection) {
    const answer = await ask(`${V2}/campaigns/${encodeURIComponent(connection.pageId)}`, { query: { include: "tiers", "fields[tier]": "title,amount_cents" } });
    const names = new Map<string, string>();
    for (const row of rowsOf(isRow(answer) ? answer.included : undefined))
      if (row.type === "tier" && idOf(row) !== "") names.set(idOf(row), textOf(attributesOf(row).title, 100));
    return names;
  },

  read(message, ctx) {
    const parsed = patreonMessageSchema.safeParse(message);
    return parsed.success ? readPatreon(parsed.data, ctx) : null;
  },

  tierIds: (message) => (isRow(message) && Array.isArray(message.tiers) ? message.tiers.map((t) => (isRow(t) && !t.title ? textOf(t.id, 100) : "")) : []),
};

export type Patreon = SupporterService<"patreon">;
export const createPatreon = (deps: SupporterServiceDeps): Patreon => createSupporterService(patreonKind, deps);
