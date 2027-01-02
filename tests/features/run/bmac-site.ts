/**
 * Buy Me a Coffee in a scenario: what it posts to a link when somebody pays, or when their membership changes. Its shape is the one it
 * publishes (cdn.buymeacoffee.com/assets/integrations/bmc-webhooks-openapi.json), its own oddities too: a yes or no is a word for a
 * payment and not for a membership, and "message" is its own summary, never what the supporter wrote. Every supporter is made up.
 */
import type { Buys, Money } from "./donations-world.js";

/** What it knows of a supporter, and a streamer has no need of. */
export interface BmacBesides {
  email?: string;
  street?: string;
  phone?: string;
}
export interface BmacPays {
  /** What somebody pays for; "monthly support" is a membership without a level. */
  buys: Buys;
  name: string;
  money: Money;
  coffees?: number;
  note?: string;
  noteHidden?: boolean;
  /** On the wishlist: this pays for all that was left. */
  paysForAll?: boolean;
  besides?: BmacBesides;
}
/** A membership, or monthly support, which has no level. */
export interface BmacMember {
  id: number;
  name: string;
  level: string | null;
  money: Money;
  /** Paid by the year, and not by the month. */
  yearly?: boolean;
}
export interface BmacBody {
  type: string;
  live_mode: boolean;
  data: Record<string, unknown>;
  [other: string]: unknown;
}

let made = 1_000;
export const nextId = (): number => ++made;

/** Each delivery has an event_id of its own, another try of the same payment too; a test's is always 1. */
export const envelope = (type: string, data: Record<string, unknown>, at: number, { live = true, attempt = 1 } = {}): BmacBody => ({
  event_id: live ? nextId() : 1,
  type,
  live_mode: live,
  created: Math.floor(at / 1_000),
  attempt,
  data,
});

const supporter = (name: string, { email = "supporter@example.com" }: BmacBesides): Record<string, unknown> => ({
  supporter_name: name,
  supporter_name_type: "default",
  supporter_id: 42,
  supporter_email: email,
});
const yesNo = (yes: boolean): string => (yes ? "true" : "false");

const NAMES: Partial<Record<Buys["kind"], readonly [type: string, called: string]>> = {
  donation: ["donation", "Supporter"],
  "shop-order": ["extra_purchase", "Extra"],
  commission: ["commission_order", "Commission"],
  "wishlist-chip-in": ["wishlist_payment", "Wishlist"],
};
/** Its type without what became of it, and what it is about. */
export function payment({ buys, name, money, coffees = 1, note, noteHidden = false, paysForAll = false, besides = {} }: BmacPays): {
  of: string;
  data: Record<string, unknown>;
} {
  const [of, called] = NAMES[buys.kind] ?? [];
  if (of === undefined) throw new Error(`Nobody pays for a ${buys.kind} on Buy Me a Coffee`);
  const { value, currency } = money;
  const data = {
    id: nextId(),
    object: "payment",
    transaction_id: "pi_3QmadeUpOnly",
    status: "succeeded",
    refunded: "false",
    ...supporter(name, besides),
    support_note: note ?? null,
    note_hidden: yesNo(noteHidden),
    amount: value,
    currency,
    total_amount_charged: value,
    application_fee: 0.25,
    support_type: called,
    message: `${name} gave you something`,
    created_at: 1_719_825_600,
    refunded_at: null,
  };
  const shipping = { name, address_line_1: besides.street ?? null, phone: besides.phone ?? null };
  switch (buys.kind) {
    case "donation":
      return { of, data: { ...data, coffee_count: coffees, coffee_price: value / coffees } };
    case "shop-order": {
      const things = Array.from({ length: buys.count ?? 1 }, () => ({
        id: nextId(),
        object: "extra",
        title: "Sticker",
        description: "",
        amount: value / (buys.count ?? 1),
        quantity: 1,
        currency,
        extra_question: "Where shall I send it?",
        question_answers: besides.street ? [besides.street] : [],
      }));
      return { of, data: { ...data, extras: things } };
    }
    case "commission":
      return {
        of,
        data: {
          ...data,
          commission: {
            id: nextId(),
            object: "commission",
            name: "A portrait",
            description: "",
            shipping_price: 0,
            addons: [],
            amount: value,
            discount_amount: 0,
            total_order_amount: value,
            refund_reason: null,
            additional_info: besides.street ? `Send it to ${besides.street}` : null,
            shipping_address: shipping,
            attachments: [],
          },
        },
      };
    default:
      return {
        of,
        data: {
          ...data,
          wishlist: {
            id: 7,
            object: "wishlist",
            title: buys.item ?? "Camera",
            description: "",
            price: 300,
            total_paid: paysForAll ? 300 : value,
            completed: paysForAll,
          },
        },
      };
  }
}

/** What became of a membership: a new one, another level, on hold, or over. */
export type Becomes = "started" | "updated" | "paused" | "cancelled";
export function membership(
  { id, name, level, money, yearly = false }: BmacMember,
  becomes: Becomes,
  besides: BmacBesides = {},
): { type: string; data: Record<string, unknown> } {
  return {
    // It spells what happened with two Ls, and how it is with one.
    type: `${level === null ? "recurring_donation" : "membership"}.${becomes}`,
    data: {
      id,
      object: level === null ? "recurring_donation" : "membership",
      psp_id: "sub_1MadeUpOnly",
      duration_type: yearly ? "year" : "month",
      status: becomes === "cancelled" ? "canceled" : becomes === "paused" ? "paused" : "active",
      canceled: yesNo(becomes === "cancelled"),
      cancel_at_period_end: "false",
      paused: yesNo(becomes === "paused"),
      paused_by: becomes === "paused" ? "member" : null,
      ...supporter(name, besides),
      supporter_feedback: null,
      support_note: null,
      note_hidden: false,
      amount: money.value,
      currency: money.currency,
      started_at: 1_719_825_600,
      canceled_at: null,
      current_period_start: 1_719_825_600,
      current_period_end: 1_722_504_000,
      ...(level === null ? {} : { membership_level_id: 3, membership_level_name: level }),
    },
  };
}
