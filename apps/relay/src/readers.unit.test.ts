import { describe, expect, it } from "vitest";
import { readFourthwall } from "./fourthwall.js";
import { readPatreon } from "./patreon.js";

/** What must never come out of a reader. */
const PERSONAL = ["pat@private.example", "1 Private Road", "AB1 2CD", "07700 900000", "private note", "utm_source", "https://claim.example"];
const leaks = (read: unknown): string[] => PERSONAL.filter((secret) => JSON.stringify(read).includes(secret));

const patreonMember = {
  data: {
    id: "member-1",
    type: "member",
    attributes: {
      full_name: "Pat Smith",
      email: "pat@private.example",
      note: "private note",
      patron_status: "active_patron",
      currently_entitled_amount_cents: 500,
      will_pay_amount_cents: 500,
      pledge_cadence: 1,
      last_charge_date: "2026-12-01T00:00:00.000+00:00",
      last_charge_status: "Paid",
      next_charge_date: "2027-01-01T00:00:00.000+00:00",
      is_free_trial: false,
      is_gifted: false,
    },
    relationships: {
      campaign: { data: { id: "campaign-1", type: "campaign" } },
      currently_entitled_tiers: { data: [{ id: "tier-1", type: "tier" }] },
      user: { data: { id: "user-1", type: "user" } },
      address: { data: { id: "address-1", type: "address" } },
    },
  },
  included: [
    { id: "campaign-1", type: "campaign", attributes: { currency: "GBP", creation_name: "Streams" } },
    { id: "tier-1", type: "tier", attributes: { title: "Gold", amount_cents: 500, description: "Lovely" } },
    { id: "user-1", type: "user", attributes: { email: "pat@private.example", full_name: "Pat Smith" } },
    { id: "address-1", type: "address", attributes: { line_1: "1 Private Road", postal_code: "AB1 2CD", phone_number: "07700 900000" } },
  ],
};

describe("reading Patreon", () => {
  it("reads the member's agreed parts, its tiers and the campaign's currency, and nothing else", () => {
    const read = readPatreon(JSON.stringify(patreonMember), "members:pledge:create");
    expect(read).toEqual({
      service: "patreon",
      event: "members:pledge:create",
      memberId: "member-1",
      campaignId: "campaign-1",
      name: "Pat Smith",
      status: "active_patron",
      entitledCents: 500,
      willPayCents: 500,
      cadence: 1,
      lastChargeDate: "2026-12-01T00:00:00.000+00:00",
      lastChargeStatus: "Paid",
      nextChargeDate: "2027-01-01T00:00:00.000+00:00",
      freeTrial: false,
      gifted: false,
      tiers: [{ id: "tier-1", title: "Gold", amountCents: 500 }],
      currency: "GBP",
    });
    expect(leaks(read)).toEqual([]);
  });

  it("leaves out what is missing or odd, and refuses what is not a member", () => {
    const bare = readPatreon(JSON.stringify({ data: { id: "m", attributes: { currently_entitled_amount_cents: -5, pledge_cadence: "1" } } }), "members:delete");
    expect(bare).toMatchObject({ memberId: "m", campaignId: null, name: null, entitledCents: null, cadence: null, tiers: [], currency: null });
    for (const [body, event] of [
      [JSON.stringify(patreonMember), null],
      [JSON.stringify(patreonMember), "Members Create"],
      ["not json", "members:create"],
      [JSON.stringify({ data: { type: "member" } }), "members:create"],
      [JSON.stringify({ data: { id: "c", type: "campaign" } }), "members:create"],
    ] as const)
      expect(readPatreon(body, event)).toBeNull();
  });
});

const envelope = (type: string, data: unknown, more: object = {}) =>
  JSON.stringify({
    id: "weve_1",
    webhookId: "wh_1",
    shopId: "sh_1",
    type,
    apiVersion: "V1",
    createdAt: "2026-12-20T10:00:00Z",
    testMode: false,
    data,
    ...more,
  });

describe("reading Fourthwall", () => {
  it("reads a donation and an order without emails, addresses, telephone numbers or tracking", () => {
    const donation = readFourthwall(
      envelope("DONATION", {
        id: "don_1",
        email: "pat@private.example",
        username: "Pat",
        message: "Go on",
        status: "COMPLETED",
        amounts: { total: { value: 5, currency: "GBP" } },
      }),
    );
    expect(donation).toEqual({
      service: "fourthwall",
      id: "weve_1",
      type: "DONATION",
      ref: "don_1",
      createdAt: "2026-12-20T10:00:00Z",
      testMode: false,
      name: "Pat",
      message: "Go on",
      amount: { value: 5, currency: "GBP" },
      status: "COMPLETED",
      count: null,
      item: null,
      source: null,
      memberId: null,
      subscription: null,
      tierId: null,
      interval: null,
      durationSeconds: null,
      winners: null,
    });

    const order = readFourthwall(
      envelope("ORDER_PLACED", {
        id: "ord_1",
        email: "pat@private.example",
        emailMarketingOptIn: true,
        username: "Pat",
        message: "For the stream",
        status: "CONFIRMED",
        source: { type: "ORDER" },
        offers: [
          { name: "Mug", variant: { quantity: 2 } },
          { name: "Sticker", variant: {} },
        ],
        amounts: { total: { value: 30.5, currency: "GBP" } },
        billing: { address: { address1: "1 Private Road", zip: "AB1 2CD", phone: "07700 900000" } },
        shipping: { address: { address1: "1 Private Road", zip: "AB1 2CD", phone: "07700 900000" } },
        trackingParams: { utm_source: "x" },
        metadata: { note: "private note" },
      }),
    );
    expect(order).toMatchObject({ type: "ORDER_PLACED", ref: "ord_1", name: "Pat", count: 3, source: "ORDER", amount: { value: 30.5, currency: "GBP" } });
    expect(leaks([donation, order])).toEqual([]);
  });

  it("reads memberships, gifts and draws, with winners by name only", () => {
    expect(
      readFourthwall(
        envelope("SUBSCRIPTION_PURCHASED", {
          id: "mem_1",
          email: "pat@private.example",
          nickname: "Pat",
          subscription: { type: "ACTIVE", variant: { tierId: "tier_1", interval: "MONTHLY", amount: { value: 4, currency: "GBP" } } },
        }),
      ),
    ).toMatchObject({ name: "Pat", memberId: "mem_1", subscription: "ACTIVE", tierId: "tier_1", interval: "MONTHLY", amount: { value: 4, currency: "GBP" } });
    expect(
      readFourthwall(
        envelope("GIFT_PURCHASE", { username: "Pat", quantity: 5, offer: { name: "Sub gift" }, amounts: { total: { value: 25, currency: "USD" } } }),
      ),
    ).toMatchObject({
      name: "Pat",
      count: 5,
      item: "Sub gift",
      amount: { value: 25, currency: "USD" },
    });
    const ended = readFourthwall(
      envelope("GIFT_DRAW_ENDED", {
        offer: { name: "Sub gift" },
        durationSeconds: 60,
        gifts: [
          { winner: { username: "Ann", email: "pat@private.example", redeemUri: "https://claim.example/1" } },
          { winner: { username: "Bo", email: "pat@private.example", redeemUri: "https://claim.example/2" } },
        ],
      }),
    );
    expect(ended).toMatchObject({ item: "Sub gift", durationSeconds: 60, count: 2, winners: ["Ann", "Bo"] });
    expect(
      readFourthwall(envelope("GIFT_DRAW_STARTED", { offer: { name: "Sub gift" }, durationSeconds: 60, gifts: [{ winner: { username: "Ann" } }] })),
    ).toMatchObject({
      winners: null,
    });
    expect(leaks(ended)).toEqual([]);
  });

  it("does not take thank-yous, order updates or kinds it does not know, and refuses what is not Fourthwall's", () => {
    for (const type of ["THANK_YOU_SENT", "ORDER_UPDATED", "SOMETHING_NEW"])
      expect(readFourthwall(envelope(type, { email: "pat@private.example" }))).toBe("not-taken");
    for (const body of ["not json", "[]", JSON.stringify({ type: "DONATION" }), JSON.stringify({ id: "x" })]) expect(readFourthwall(body)).toBeNull();
    expect(readFourthwall(envelope("DONATION", {}, { testMode: "yes" }))).toMatchObject({ testMode: false, amount: null });
  });
});
