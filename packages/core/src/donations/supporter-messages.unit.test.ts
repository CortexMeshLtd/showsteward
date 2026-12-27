import { SUPPORTER_EVENTS, type FourthwallMessage, type PatreonMessage } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { fourthwallKind, FOURTHWALL_CAUGHT_UP } from "./fourthwall.js";
import { namesInWords, readFourthwall, readPatreon, type ReadContext } from "./supporter-messages.js";
import type { SupporterRow } from "./supporters.js";

const AT = Date.UTC(2026, 11, 20, 18);

const ctx = (change: Partial<ReadContext> = {}): ReadContext => ({
  at: AT,
  was: null,
  tierName: (id) => (id === "tier_gold" ? "Gold" : ""),
  currency: "GBP",
  shown: (name) => name ?? "Anonymous",
  ...change,
});

const row = (change: Partial<SupporterRow> = {}): SupporterRow => ({
  id: "m1",
  name: "Rookwood",
  tier: "Silver",
  paying: true,
  lastAt: AT - 1000,
  charge: "2026-11-20T18:00:00.000+00:00",
  cents: 500,
  viewer: null,
  ...change,
});

const patreon = (change: Partial<PatreonMessage> = {}): PatreonMessage => ({
  service: "patreon",
  event: "members:pledge:create",
  memberId: "m1",
  campaignId: "c1",
  name: "Rookwood",
  status: "active_patron",
  entitledCents: 500,
  willPayCents: 500,
  cadence: 1,
  lastChargeDate: "2026-12-20T18:00:00.000+00:00",
  lastChargeStatus: "Paid",
  nextChargeDate: "2027-01-20T18:00:00.000+00:00",
  freeTrial: false,
  gifted: false,
  tiers: [{ id: "t1", title: "Silver", amountCents: 500 }],
  currency: "USD",
  ...change,
});

const fourthwall = (change: Partial<FourthwallMessage> = {}): FourthwallMessage => ({
  service: "fourthwall",
  id: "weve_1",
  type: "DONATION",
  ref: "don_1",
  createdAt: "2026-12-20T18:00:00Z",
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
  ...change,
});

describe("reading Patreon", () => {
  it("plays a new paid pledge as a new member with the tier's name, and nothing for a free trial or a gift", () => {
    const read = readPatreon(patreon(), ctx());
    expect(read.payment).toMatchObject({ kind: "membership", first: true, tier: "Silver", amount: 5, currency: "USD", donorName: "Rookwood", message: "" });
    expect(read.supporter).toMatchObject({ id: "m1", paying: true, tier: "Silver", cents: 500 });
    // The tier's name from the campaign's list when the message has none; a hidden patron's name is left for the adapter.
    expect(readPatreon(patreon({ name: null, tiers: [{ id: "tier_gold", title: null, amountCents: null }] }), ctx()).payment).toMatchObject({
      tier: "Gold",
      donorName: null,
    });
    for (const unpaid of [{ freeTrial: true }, { gifted: true }, { willPayCents: 0, entitledCents: 0, tiers: [] }]) {
      const quiet = readPatreon(patreon(unpaid), ctx());
      expect(quiet.payment).toBeNull();
      expect(quiet.supporter).not.toBeNull();
    }
  });

  it("counts a renewal only after a different charge was seen from a paying patron", () => {
    const update = patreon({ event: "members:update" });
    const renewal = readPatreon(update, ctx({ was: row() })).payment;
    expect(renewal).toMatchObject({ first: false, key: "charge:m1:2026-12-20T18:00:00.000+00:00" });
    // The first charge of a new pledge, the same charge again, or a patron never seen: no renewal.
    expect(readPatreon(update, ctx({ was: row({ charge: "" }) })).payment).toBeNull();
    expect(readPatreon(update, ctx({ was: row({ charge: "2026-12-20T18:00:00.000+00:00" }) })).payment).toBeNull();
    expect(readPatreon(update, ctx()).payment).toBeNull();
    expect(readPatreon(patreon({ event: "members:update", lastChargeStatus: "Declined" }), ctx({ was: row() })).payment).toBeNull();
  });

  it("tells moving up or down, cancelling and leaving as supporter events with a note", () => {
    const up = readPatreon(
      patreon({ event: "members:pledge:update", willPayCents: 1000, tiers: [{ id: "t2", title: "Gold", amountCents: 1000 }] }),
      ctx({ was: row() }),
    );
    expect(up.event).toEqual({
      type: SUPPORTER_EVENTS.changed,
      payload: { provider: "patreon", donorName: "Rookwood", tier: "Gold", amount: { value: 10, currency: "USD" }, change: "up" },
    });
    expect(up.note).toMatchObject({ icon: "up", text: "Rookwood moved up to Gold" });
    const down = readPatreon(patreon({ event: "members:pledge:update", willPayCents: 300 }), ctx({ was: row() }));
    expect(down.event?.payload).toMatchObject({ change: "down" });
    expect(down.note?.text).toBe("Rookwood moved down to Silver");

    const gone = readPatreon(patreon({ event: "members:pledge:delete" }), ctx({ was: row() }));
    expect(gone.event).toMatchObject({ type: SUPPORTER_EVENTS.ended, payload: { why: "cancelled", tier: "Silver" } });
    expect(gone.supporter).toMatchObject({ paying: false, ended: true });
    expect(gone.payment).toBeNull();
    // Leaving told only by the status: once, while they were still paying.
    expect(readPatreon(patreon({ event: "members:update", status: "former_patron" }), ctx({ was: row() })).event?.type).toBe(SUPPORTER_EVENTS.ended);
    expect(readPatreon(patreon({ event: "members:update", status: "former_patron" }), ctx({ was: row({ paying: false }) })).event).toBeNull();
  });
});

describe("reading Fourthwall", () => {
  it("takes donations that went through, orders from the shop and gifts to chat, each with a key the catch-up shares", () => {
    expect(readFourthwall(fourthwall(), ctx()).payment).toMatchObject({ key: "DONATION:don_1", kind: "donation", amount: 5, message: "Go on" });
    expect(readFourthwall(fourthwall({ status: "ABANDONED" }), ctx()).payment).toBeNull();
    const order = fourthwall({ type: "ORDER_PLACED", ref: "ord_1", source: "ORDER", status: "CONFIRMED", count: 3, amount: { value: 30.5, currency: "GBP" } });
    expect(readFourthwall(order, ctx()).payment).toMatchObject({ key: "ORDER_PLACED:ord_1", kind: "shop-order", items: 3, amount: 30.5 });
    for (const source of ["SAMPLES_ORDER", "TWITCH_GIFT_REDEMPTION", "GIVEAWAY_LINKS"]) expect(readFourthwall({ ...order, source }, ctx()).payment).toBeNull();
    const gift = readFourthwall(fourthwall({ type: "GIFT_PURCHASE", ref: null, count: 5, item: "Hoodie", testMode: true }), ctx()).payment;
    expect(gift).toMatchObject({ key: "GIFT_PURCHASE:weve_1", kind: "chat-gift", items: 5, item: "Hoodie", test: true });
  });

  it("plays a new member with the tier's name, and tells changes, cancelling and expiry as supporter events", () => {
    const member = fourthwall({ type: "SUBSCRIPTION_PURCHASED", ref: null, memberId: "mem_1", subscription: "ACTIVE", tierId: "tier_gold", message: null });
    const joined = readFourthwall(member, ctx());
    expect(joined.payment).toMatchObject({ kind: "membership", first: true, tier: "Gold", amount: 5 });
    expect(joined.supporter).toMatchObject({ id: "mem_1", paying: true, tier: "Gold", cents: 500 });
    // No id from Fourthwall: the nickname stands in.
    expect(readFourthwall({ ...member, memberId: null }, ctx()).supporter?.id).toBe("name:pat");

    const was = row({ id: "mem_1", tier: "Gold", cents: 500 });
    const changed = readFourthwall({ ...member, type: "SUBSCRIPTION_CHANGED", amount: { value: 10, currency: "GBP" } }, ctx({ was }));
    expect(changed.event).toMatchObject({
      type: SUPPORTER_EVENTS.changed,
      payload: { provider: "fourthwall", change: "up", amount: { value: 10, currency: "GBP" } },
    });
    expect(changed.payment).toBeNull();
    const cancelled = readFourthwall({ ...member, type: "SUBSCRIPTION_CHANGED", subscription: "CANCELLED" }, ctx({ was }));
    expect(cancelled.event).toMatchObject({ type: SUPPORTER_EVENTS.ended, payload: { why: "cancelled" } });
    expect(cancelled.supporter).toMatchObject({ ended: true });
    const expired = readFourthwall({ ...member, type: "SUBSCRIPTION_EXPIRED" }, ctx({ was }));
    expect(expired.event).toMatchObject({ type: SUPPORTER_EVENTS.ended, payload: { why: "expired" } });
    expect(expired.note?.text).toBe("Pat's membership ended");
  });

  it("tells gift draws with the winners as shown, and a disconnection", () => {
    const started = readFourthwall(fourthwall({ type: "GIFT_DRAW_STARTED", item: "Hoodie", count: 5, durationSeconds: 120 }), ctx());
    expect(started.event).toEqual({ type: SUPPORTER_EVENTS.drawStarted, payload: { provider: "fourthwall", item: "Hoodie", count: 5, durationSeconds: 120 } });
    expect(started.note?.text).toBe("A gift draw started for Hoodie × 5");
    const ended = readFourthwall(
      fourthwall({ type: "GIFT_DRAW_ENDED", item: "Hoodie", count: 3, winners: ["Ann", "Bo", "Cal"] }),
      ctx({ shown: (name) => (name === "Bo" ? "Someone" : (name ?? "")) }),
    );
    expect(ended.event?.payload).toMatchObject({ winners: ["Ann", "Someone", "Cal"], winnersText: "Ann, Someone and Cal" });
    expect(readFourthwall(fourthwall({ type: "GIFT_DRAW_ENDED", item: "Hoodie", winners: [] }), ctx()).note?.text).toBe(
      "The gift draw for Hoodie ended with no winner",
    );
    expect(readFourthwall(fourthwall({ type: "PLATFORM_APP_DISCONNECTED" }), ctx()).disconnected).toBe(true);
    expect([namesInWords([]), namesInWords(["Ann"]), namesInWords(["Ann", "Bo"])]).toEqual(["", "Ann", "Ann and Bo"]);
  });

  it("catches up only with donations that went through since it was connected, and have had time to arrive", async () => {
    const now = AT;
    const donation = (id: string, minutesAgo: number, status = "COMPLETED") => ({
      id,
      username: "Pat",
      message: "Hi",
      status,
      createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
      amounts: { total: { value: 5, currency: "GBP" } },
    });
    const ask = () =>
      Promise.resolve({ results: [donation("new", 5), donation("settled", 30), donation("failed", 30, "FAILED"), donation("before", 300), { id: "odd" }] });
    const connection = { account: { id: "s", name: "Shop" }, pageId: "s", page: "Shop", webhookId: "w", currency: "GBP" };
    const found = await fourthwallKind.catchUp!(ask, connection, now - 120 * 60_000, now);
    expect(found).toEqual([
      {
        key: "DONATION:settled",
        kind: "donation",
        at: now - 30 * 60_000,
        donorName: "Pat",
        amount: 5,
        currency: "GBP",
        message: "Hi",
        listOnly: FOURTHWALL_CAUGHT_UP,
        test: false,
      },
    ]);
    // The same key the webhook's message gets.
    expect(readFourthwall(fourthwall({ ref: "settled" }), ctx()).payment?.key).toBe(found[0]?.key);
  });
});
