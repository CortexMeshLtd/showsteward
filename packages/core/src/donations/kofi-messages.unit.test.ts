import { kofiMessageSchema } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { kofiSample } from "./fake-relay.js";
import { serviceFrom } from "./service-environment.js";
import { donationFromKofi, kofiAmount, KOFI_TEST_TRANSACTION } from "./kofi-messages.js";

const read = (change: Record<string, unknown>) =>
  donationFromKofi(kofiMessageSchema.parse(kofiSample({ message_id: "m1", kofi_transaction_id: "t1", ...change })), 1000, "seq:1");

describe("a Ko-fi message as a donation", () => {
  it("reads each of the four kinds, and takes one it doesn't know for a donation", () => {
    expect(read({})).toEqual({
      key: "m1",
      kind: "donation",
      at: 1000,
      donorName: "Jo Example",
      amount: 3,
      currency: "GBP",
      message: "Good luck with the stream!",
      test: false,
    });
    expect(read({ type: "Subscription", tier_name: "Gold", is_subscription_payment: true, is_first_subscription_payment: true })).toMatchObject({
      kind: "membership",
      tier: "Gold",
      first: true,
    });
    expect(read({ type: "Subscription", is_first_subscription_payment: false })).toMatchObject({ kind: "membership", tier: "", first: false });
    expect(read({ type: "Shop Order", shop_items: [{ quantity: 2 }, { quantity: 1 }] })).toMatchObject({ kind: "shop-order", items: 3 });
    expect(read({ type: "Shop Order" })).toMatchObject({ items: 1 });
    expect(read({ type: "Commission" })).toMatchObject({ kind: "commission" });
    expect(read({ type: "Something New" })).toMatchObject({ kind: "donation" });
  });

  it("gives no name for a private donor, and knows Ko-fi's test button by its transaction", () => {
    expect(read({ is_public: false })).toMatchObject({ donorName: null });
    expect(read({ from_name: null, message: null })).toMatchObject({ donorName: "", message: "" });
    expect(read({ kofi_transaction_id: KOFI_TEST_TRANSACTION })).toMatchObject({ test: true, key: "m1" });
    // Every test has the same transaction, so it must never be what tells two apart.
    expect(read({ message_id: "", kofi_transaction_id: KOFI_TEST_TRANSACTION })).toMatchObject({ key: "seq:1" });
    expect(read({ message_id: "" })).toMatchObject({ key: "t1" });
  });

  it("reads amounts as Ko-fi writes them and refuses what it would have to guess", () => {
    expect(["3.00", "3", "1,234.50", "0.999", 4.5].map(kofiAmount)).toEqual([3, 3, 1234.5, 1, 4.5]);
    for (const bad of ["", "3,00", "-1", "1e9", "£3", "NaN", "9999999.00", "12,34"]) expect(kofiAmount(bad)).toBeNull();
    expect(read({ amount: "lots" })).toBeNull();
    expect(read({ currency: "pounds" })).toMatchObject({ currency: null });
    expect(read({ currency: "usd" })).toMatchObject({ currency: "USD" });
  });
});

describe("SHOWSTEWARD_RELAY", () => {
  it("takes a fake only on this computer, from a copy with its own data folder and secrets in memory", () => {
    const own = { SHOWSTEWARD_DATA_DIR: "C:/temp/x", SHOWSTEWARD_SECRET_STORE: "memory" };
    const fake = { SHOWSTEWARD_RELAY: "http://127.0.0.1:5000" };
    expect(serviceFrom({}, "SHOWSTEWARD_RELAY")).toBe("on");
    expect(serviceFrom({ SHOWSTEWARD_RELAY: "off" }, "SHOWSTEWARD_RELAY")).toBe("off");
    expect(serviceFrom({ ...own, ...fake }, "SHOWSTEWARD_RELAY")).toEqual({ fake: "http://127.0.0.1:5000" });
    expect(serviceFrom(fake, "SHOWSTEWARD_RELAY")).toBe("on");
    expect(serviceFrom({ ...fake, SHOWSTEWARD_DATA_DIR: "C:/temp/x" }, "SHOWSTEWARD_RELAY")).toBe("on");
    for (const url of ["http://evil.example", "http://127.0.0.1:80@evil.example", "https://127.0.0.1:5000"])
      expect(serviceFrom({ ...own, SHOWSTEWARD_RELAY: url }, "SHOWSTEWARD_RELAY")).toBe("off");
  });
});
