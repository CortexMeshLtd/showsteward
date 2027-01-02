/**
 * What a Patreon or Fourthwall message means (decision record 65), as the relay passed it on
 * (protocol relay.ts, patreonMessageSchema and fourthwallMessageSchema). Only words and numbers here:
 * the adapters (patreon.ts, fourthwall.ts) keep, publish and play.
 *
 * Patreon:
 * - A new paid pledge is a new member: the Membership alert, with the tier's name.
 * - A charge on a member already seen to have paid is a renewal: listed and counted, and its rules run. One that
 *   failed first is too, once it goes through. Somebody who left and comes back is a new member.
 * - Moving up or down, cancelling, and the membership ending are supporter events: Activity and rules.
 * - Free members, free trials and gifted memberships play nothing (the owner's answer: new paid patrons only).
 *
 * Fourthwall: donations, new memberships, shop orders and gifts to chat are payments; membership changes,
 * cancellations and expiries, and gift draws are supporter events. A disconnection from Fourthwall's side
 * means signing in again.
 */
import {
  DONATION_PROVIDER_WORDS,
  SUPPORTER_EVENTS,
  type FourthwallMessage,
  type PatreonMessage,
  type SupporterNote,
  type SupporterProviderId,
} from "@showsteward/protocol";
import type { HeardSupporter, SupporterRow } from "./supporters.js";
import type { IncomingDonation } from "./types.js";

export interface SupporterEvent {
  type: string;
  payload: Record<string, unknown>;
}

export interface SupporterOutcome {
  supporter: HeardSupporter | null;
  payment: IncomingDonation | null;
  event: SupporterEvent | null;
  note: Omit<SupporterNote, "id"> | null;
  /** Fourthwall: the shop disconnected ShowSteward. */
  disconnected: boolean;
}

export interface ReadContext {
  /** When it reached the relay, by this PC's clock: the same each time the relay hands the same one over. */
  at: number;
  /** The supporter as last seen; null when new. */
  was: SupporterRow | null;
  /** A tier's name by its id; "" when not known. */
  tierName(id: string | null): string;
  /** The campaign's or shop's currency, or the streamer's. */
  currency: string;
  /** A supporter's name as alerts, Activity and chat show it: "Someone" while "Hide supporters' names" is on. */
  shown(name: string | null): string;
}

const NOTHING: SupporterOutcome = { supporter: null, payment: null, event: null, note: null, disconnected: false };

/** "Ada", "Ada and Bea", "Ada, Bea and Cal". */
export function namesInWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
}

const currencyOr = (given: string | null | undefined, fallback: string): string => (given && /^[A-Z]{3}$/i.test(given) ? given.toUpperCase() : fallback);
const changeOf = (before: number, now: number): "up" | "down" | "other" => (before <= 0 || now <= 0 || before === now ? "other" : now > before ? "up" : "down");
const CHANGE_WORDS = { up: "moved up to", down: "moved down to", other: "changed to" } as const;

function changed(provider: SupporterProviderId, ctx: ReadContext, name: string | null, tier: string, cents: number, currency: string): SupporterOutcome {
  const change = changeOf(ctx.was?.cents ?? 0, cents);
  const who = ctx.shown(name);
  return {
    ...NOTHING,
    event: {
      type: SUPPORTER_EVENTS.changed,
      payload: { provider, donorName: who, tier, amount: { value: cents / 100, currency }, change },
    },
    note: { at: ctx.at, icon: change === "down" ? "down" : "up", text: `${who} ${CHANGE_WORDS[change]} ${tier || "another tier"}` },
  };
}

function ended(provider: SupporterProviderId, ctx: ReadContext, name: string | null, tier: string, why: "cancelled" | "expired"): SupporterOutcome {
  const who = ctx.shown(name);
  return {
    ...NOTHING,
    event: { type: SUPPORTER_EVENTS.ended, payload: { provider, donorName: who, tier, why } },
    note: { at: ctx.at, icon: "x", text: why === "cancelled" ? `${who} cancelled their membership` : `${who}'s membership ended` },
  };
}

// ---------------------------------------------------------------- Patreon

export function readPatreon(m: PatreonMessage, ctx: ReadContext): SupporterOutcome {
  const named = m.tiers.find((t) => t.title)?.title ?? "";
  const tier = (named || ctx.tierName(m.tiers[0]?.id ?? null)).slice(0, 100);
  const cents = m.willPayCents || m.entitledCents || m.tiers.find((t) => t.amountCents)?.amountCents || 0;
  const currency = currencyOr(m.currency, ctx.currency);
  const paying = m.status === "active_patron";
  const charge = m.lastChargeDate ?? "";
  const paid = m.lastChargeStatus === "Paid";
  // The last charge that went through. One that failed or still waits may go through later under the same date.
  const paidCharge = paid && paying && charge !== "" ? charge : (ctx.was?.charge ?? "");
  const supporter: HeardSupporter = { id: m.memberId, name: m.name, tier, paying, at: ctx.at, charge: paidCharge, cents };
  const left: HeardSupporter = { ...supporter, paying: false, charge: "", ended: true };
  const payment = (first: boolean, key: string): IncomingDonation => ({
    key,
    kind: "membership",
    at: ctx.at,
    donorName: m.name,
    amount: cents / 100,
    currency,
    message: "",
    tier,
    first,
    test: false,
  });

  switch (m.event) {
    case "members:pledge:create":
      // Free members don't come here; a free trial or a gift has not been paid for (decision record 65: new paid patrons only).
      if (m.freeTrial === true || m.gifted === true || cents <= 0) return { ...NOTHING, supporter };
      return { ...NOTHING, supporter, payment: payment(true, `pledge:${m.memberId}:${charge || String(ctx.at)}`) };
    case "members:pledge:update":
      return { ...changed("patreon", ctx, m.name, tier, cents, currency), supporter };
    case "members:pledge:delete":
      return { ...ended("patreon", ctx, m.name, tier, "cancelled"), supporter: left };
    case "members:update": {
      const was = ctx.was;
      // A charge after one already seen: a renewal. The first charge of a new pledge comes with members:pledge:create.
      if (was && was.charge !== "" && was.charge !== paidCharge) return { ...NOTHING, supporter, payment: payment(false, `charge:${m.memberId}:${charge}`) };
      if (m.status === "former_patron" && was?.paying) return { ...ended("patreon", ctx, m.name, tier, "cancelled"), supporter: left };
      // The amount is left as it was: a change of tier is told by members:pledge:update, which may come after this.
      return { ...NOTHING, supporter: { id: m.memberId, name: m.name, tier: was?.tier || tier, paying, at: ctx.at, charge: paidCharge } };
    }
    case "members:delete":
      return { ...NOTHING, supporter: left };
    default:
      // members:create (a free member, or a new one whose pledge comes on its own), and anything Patreon adds later.
      return { ...NOTHING, supporter };
  }
}

// ---------------------------------------------------------------- Fourthwall

/** Who a member is: the id Fourthwall gives, or their nickname when it gives none (research 20: not documented). */
export const fourthwallMemberId = (m: FourthwallMessage): string | null => m.memberId ?? (m.name ? `name:${m.name.toLowerCase()}` : null);

export function readFourthwall(m: FourthwallMessage, ctx: ReadContext): SupporterOutcome {
  const test = m.testMode;
  const currency = currencyOr(m.amount?.currency, ctx.currency);
  const value = m.amount?.value ?? 0;
  const key = `${m.type}:${m.ref ?? m.id}`;
  const paid = (kind: IncomingDonation["kind"], extra: Partial<IncomingDonation> = {}): IncomingDonation => ({
    key,
    kind,
    at: ctx.at,
    donorName: m.name,
    amount: value,
    currency,
    message: m.message ?? "",
    test,
    ...extra,
  });

  switch (m.type) {
    case "DONATION":
      // Only one that went through: Fourthwall also says when one was started and abandoned.
      return m.status === null || m.status === "COMPLETED" ? { ...NOTHING, payment: paid("donation") } : NOTHING;
    case "ORDER_PLACED":
      // A sample the streamer ordered, or a gift being claimed, is not somebody buying from the shop.
      if (m.source !== null && m.source !== "ORDER") return NOTHING;
      if (m.status === "CANCELLED" || m.status === "FAILED") return NOTHING;
      return { ...NOTHING, payment: paid("shop-order", { items: Math.max(1, m.count ?? 1) }) };
    case "GIFT_PURCHASE":
      return { ...NOTHING, payment: paid("chat-gift", { items: Math.max(1, m.count ?? 1), item: m.item ?? "" }) };
    case "SUBSCRIPTION_PURCHASED":
    case "SUBSCRIPTION_CHANGED":
    case "SUBSCRIPTION_EXPIRED":
      return member(m, ctx, currency, paid);
    case "GIFT_DRAW_STARTED": {
      const item = (m.item ?? "").slice(0, 200);
      const count = m.count ?? 0;
      return {
        ...NOTHING,
        event: { type: SUPPORTER_EVENTS.drawStarted, payload: { provider: "fourthwall", item, count, durationSeconds: m.durationSeconds ?? 0 } },
        note: { at: ctx.at, icon: "gift", text: `A gift draw started for ${item || "gifts"}${count > 1 ? ` × ${count}` : ""}` },
      };
    }
    case "GIFT_DRAW_ENDED": {
      const item = (m.item ?? "").slice(0, 200);
      const winners = (m.winners ?? []).slice(0, 100).map((w) => ctx.shown(w).slice(0, 100));
      const winnersText = namesInWords(winners).slice(0, 1000);
      return {
        ...NOTHING,
        event: { type: SUPPORTER_EVENTS.drawEnded, payload: { provider: "fourthwall", item, count: m.count ?? winners.length, winners, winnersText } },
        note: {
          at: ctx.at,
          icon: "gift",
          text: winners.length > 0 ? `${winnersText} won ${item || "the gift draw"}` : `The gift draw for ${item || "gifts"} ended with no winner`,
        },
      };
    }
    case "PLATFORM_APP_DISCONNECTED":
      return {
        ...NOTHING,
        disconnected: true,
        note: { at: ctx.at, icon: "flag", text: `${DONATION_PROVIDER_WORDS.fourthwall} disconnected ShowSteward from your shop` },
      };
  }
}

function member(
  m: FourthwallMessage,
  ctx: ReadContext,
  currency: string,
  paid: (kind: IncomingDonation["kind"], extra?: Partial<IncomingDonation>) => IncomingDonation,
): SupporterOutcome {
  const id = fourthwallMemberId(m);
  if (!id) return NOTHING;
  const tier = (ctx.tierName(m.tierId) || ctx.was?.tier || "").slice(0, 100);
  const cents = Math.round((m.amount?.value ?? 0) * 100);
  const state = m.subscription;
  const paying = m.type !== "SUBSCRIPTION_EXPIRED" && (state === null || state === "ACTIVE");
  const supporter: HeardSupporter = { id, name: m.name, tier, paying, at: ctx.at, cents };
  if (m.type === "SUBSCRIPTION_EXPIRED") return { ...ended("fourthwall", ctx, m.name, tier, "expired"), supporter: { ...supporter, ended: true } };
  if (m.type === "SUBSCRIPTION_PURCHASED") return { ...NOTHING, supporter, payment: paid("membership", { tier, first: true, message: "" }) };
  // Whether cancelling sends a change is not documented (research 20): when it says so, it is an ending.
  if (state === "CANCELLED") return { ...ended("fourthwall", ctx, m.name, tier, "cancelled"), supporter: { ...supporter, ended: true } };
  if (state === "SUSPENDED" || state === "NONE") return { ...NOTHING, supporter };
  return { ...changed("fourthwall", ctx, m.name, tier, cents, currency), supporter };
}
