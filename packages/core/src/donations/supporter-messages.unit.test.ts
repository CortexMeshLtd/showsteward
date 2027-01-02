import { SUPPORTER_EVENTS, type FourthwallMessage, type PatreonMessage } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { fourthwallKind, FOURTHWALL_CAUGHT_UP } from "./fourthwall.js";
import { readFourthwall, readPatreon, type ReadContext } from "./supporter-messages.js";
import { supportersArea, type SupporterRow } from "./supporters.js";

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
  ended: false,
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
  it("keeps somebody who joined without paying, with no alert, and tells a change with its tier and real amount", () => {
    const free = readPatreon(patreon({ willPayCents: 0, entitledCents: 0, tiers: [{ id: "tier_gold", title: null, amountCents: null }] }), ctx());
    expect(free).toMatchObject({ payment: null, supporter: { id: "m1", tier: "Gold" } });
    expect(readPatreon(patreon({ event: "members:pledge:update", willPayCents: 1000 }), ctx({ was: row() })).event?.payload).toMatchObject({
      change: "up",
      amount: { value: 10, currency: "USD" },
    });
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

  it("counts a charge that failed or waited once it goes through, under the same date or another, and a patron who left as new", () => {
    const update = patreon({ event: "members:update" });
    const afterOne = (change: Partial<PatreonMessage>, was = row()): SupporterRow => ({
      ...was,
      ...readPatreon({ ...update, ...change }, ctx({ was })).supporter,
      name: was.name,
      ended: false,
    });
    const failed = afterOne({ status: "declined_patron", lastChargeStatus: "Declined" });
    expect(failed.paying).toBe(false);
    for (const was of [failed, afterOne({ lastChargeStatus: "Pending" })]) {
      expect(readPatreon(update, ctx({ was })).payment).toMatchObject({ first: false });
      expect(readPatreon({ ...update, lastChargeDate: "2026-12-23T18:00:00.000+00:00" }, ctx({ was })).payment).toMatchObject({ first: false });
    }
    // Back after leaving, with the charge told before the pledge: the pledge is the new member, and this is no renewal.
    const gone = afterOne({ event: "members:pledge:delete" });
    expect(readPatreon(update, ctx({ was: gone })).payment).toBeNull();
    expect(readPatreon(update, ctx({ was: afterOne({ status: "former_patron" }, gone) })).payment).toBeNull();
  });

  it("takes a patron who left before this version kept that they had as new when they come back, whichever is told first", () => {
    // As the version before wrote it: the last charge stayed, with nothing to say whether they left or a payment failed.
    const { viewer, ended: _, ...old } = row({ paying: false });
    const was = supportersArea.parse({ patreon: { people: [{ ...old, viewer }] } }).patreon.people[0]!;
    expect(readPatreon(patreon({ event: "members:update" }), ctx({ was })).payment).toBeNull();
    expect(readPatreon(patreon(), ctx({ was })).payment).toMatchObject({ first: true });
    // Somebody who paid then is renewed as ever, and one whose payment failed since goes on where they were.
    for (const now of [old, { ...old, ended: false }].map((one, i) => ({ ...one, paying: i === 0 }))) {
      const kept = supportersArea.parse({ patreon: { people: [now] } }).patreon.people[0]!;
      expect(readPatreon(patreon({ event: "members:update" }), ctx({ was: kept })).payment).toMatchObject({ first: false });
    }
  });

  it("tells a patron who left, known only by the status, once", () => {
    const left = patreon({ event: "members:update", status: "former_patron" });
    expect(readPatreon(left, ctx({ was: row() })).event?.type).toBe(SUPPORTER_EVENTS.ended);
    expect(readPatreon(left, ctx({ was: row({ paying: false }) })).event).toBeNull();
  });
});

describe("reading Fourthwall", () => {
  it("marks a payment made in test mode as a test, and keeps a member who has no id by their name, with what they pay", () => {
    expect(readFourthwall(fourthwall({ testMode: true }), ctx()).payment).toMatchObject({ test: true });
    expect(readFourthwall(fourthwall({ type: "SUBSCRIPTION_PURCHASED", subscription: "ACTIVE" }), ctx()).supporter).toMatchObject({
      id: "name:pat",
      cents: 500,
    });
  });

  it("gives a gift draw's winners the names that may be shown", () => {
    const ended = readFourthwall(
      fourthwall({ type: "GIFT_DRAW_ENDED", item: "Hoodie", count: 3, winners: ["Ann", "Bo", "Cal"] }),
      ctx({ shown: (name) => (name === "Bo" ? "Someone" : (name ?? "")) }),
    );
    expect(ended.event?.payload).toMatchObject({ winners: ["Ann", "Someone", "Cal"], winnersText: "Ann, Someone and Cal" });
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
