/**
 * Patreon's webhook (decision record 65), after its signature has been checked (signatures.ts): only the parts in
 * patreonMessageSchema are read out of it. Patreon sends a member resource in JSON:API, with only what the
 * sign-in's scopes allow; whatever else comes (an email, a postal address, the creator's note, pictures, other
 * accounts, the user resource) is never read, so it never reaches the object that stores things.
 */
import { patreonMessageSchema, type PatreonMessage } from "@showsteward/protocol/relay";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const field = (from: unknown, name: string): unknown => (isRecord(from) && Object.hasOwn(from, name) ? from[name] : undefined);

/** Text cut to what may be kept; null when it is not text. */
const textOf = (value: unknown, longest: number): string | null => (typeof value === "string" ? value.slice(0, longest) : null);
const idOf = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value.slice(0, 100) : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : null;
const centsOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000_000 ? value : null;
const flagOf = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const MOST_TIERS = 50;

/** The X-Patreon-Event header: "members:pledge:create" and the like. */
const EVENT = /^[a-z][a-z:._-]{0,63}$/;

/** The message, or null when it is not a Patreon member (or the event is not named). */
export function readPatreon(body: string, event: string | null): PatreonMessage | null {
  if (event === null || !EVENT.test(event.trim())) return null;
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  const data = field(sent, "data");
  const memberId = idOf(field(data, "id"));
  if (!isRecord(data) || memberId === null || (data.type !== undefined && data.type !== "member")) return null;
  const attributes = field(data, "attributes");
  const relationships = field(data, "relationships");
  const included = field(sent, "included");
  const others = Array.isArray(included) ? included.filter(isRecord) : [];
  const find = (type: string, id: string): unknown => others.find((one) => one.type === type && idOf(one.id) === id);

  const campaignId = idOf(field(field(field(relationships, "campaign"), "data"), "id"));
  const tierRefs = field(field(relationships, "currently_entitled_tiers"), "data");
  const tiers = (Array.isArray(tierRefs) ? tierRefs : [])
    .map((ref) => idOf(field(ref, "id")))
    .filter((id): id is string => id !== null)
    .slice(0, MOST_TIERS)
    .map((id) => {
      const tier = field(find("tier", id), "attributes");
      return { id, title: textOf(field(tier, "title"), 400), amountCents: centsOf(field(tier, "amount_cents")) };
    });
  const currency = campaignId === null ? null : textOf(field(field(find("campaign", campaignId), "attributes"), "currency"), 8);

  const message = {
    service: "patreon" as const,
    event: event.trim(),
    memberId,
    campaignId,
    name: textOf(field(attributes, "full_name"), 400),
    status: textOf(field(attributes, "patron_status"), 40),
    entitledCents: centsOf(field(attributes, "currently_entitled_amount_cents")),
    willPayCents: centsOf(field(attributes, "will_pay_amount_cents")),
    cadence: (() => {
      const cadence = field(attributes, "pledge_cadence");
      return typeof cadence === "number" && Number.isInteger(cadence) && cadence >= 0 && cadence <= 1200 ? cadence : null;
    })(),
    lastChargeDate: textOf(field(attributes, "last_charge_date"), 64),
    lastChargeStatus: textOf(field(attributes, "last_charge_status"), 40),
    nextChargeDate: textOf(field(attributes, "next_charge_date"), 64),
    freeTrial: flagOf(field(attributes, "is_free_trial")),
    gifted: flagOf(field(attributes, "is_gifted")),
    tiers,
    currency,
  } satisfies PatreonMessage;
  return patreonMessageSchema.safeParse(message).data ?? null;
}
