/** Holds what a look is told of an alert (S-O68) to the alerts themselves, and its own few sums. */
import { describe, expect, it } from "vitest";
import { ALERT_LOOK_KINDS, ALERT_LOOK_VALUES, ALERT_TYPES, alertCardNow, alertCardValues, LOOK_KINDS, numberIn, ownWayIn, type AnyAlertKey } from "./index.js";

const lines = { title: "", main: "", second: "" };

describe("what an alert gives its look", () => {
  it("is what each kind of alert has: its variables, a class of its own, and a number among them", () => {
    expect(Object.keys(ALERT_LOOK_KINDS)).toEqual(ALERT_TYPES.map((t) => t.key));
    for (const { key, label, variables } of ALERT_TYPES) {
      const kind = ALERT_LOOK_KINDS[key];
      expect(kind.label, key).toBe(label);
      // The address of a wishlist gift's picture is for a look's HTML alone: nobody writes it in an alert's words.
      const given: readonly string[] = key === "wishlist-gift" ? [...variables, "picture"] : variables;
      expect(
        kind.values.filter((v) => !given.includes(v)),
        `${key} has no such variable`,
      ).toEqual([]);
      if (kind.number) expect(kind.values).toContain(kind.number);
      for (const value of kind.values) expect(ALERT_LOOK_VALUES, key).toHaveProperty(value);
    }
    expect(new Set(Object.values(ALERT_LOOK_KINDS).map((k) => k.className)).size).toBe(ALERT_TYPES.length);
    for (const [name] of Object.entries(ALERT_LOOK_VALUES)) expect(LOOK_KINDS.alert.texts, name).toHaveProperty(name);
  });

  it("sends nothing of an event but that, and empty words for what another alert has", () => {
    const values = alertCardValues("cheer", { user: "Wren", bits: "500", amount: "500 bits", message: "gg", userId: "123", email: "a@b.c" });
    expect(values).toEqual({ user: "Wren", bits: "500", amount: "500 bits", message: "gg" });
    expect(alertCardValues("raid", { constructor: "x", user: "W".repeat(900) })).toEqual({ user: "W".repeat(500), viewers: "" });
    expect(alertCardValues(null, { user: "Wren" })).toEqual({});
  });

  it("says its number, its tier, its variation, a message and a long name as S-O68's classes", () => {
    const now = (alert: AnyAlertKey | null, values: Record<string, string>, more: object = {}) => alertCardNow({ alert, values }, { ...lines, ...more });
    expect(now("donation", { amount: "£1,204.50" }, { title: "Wren", main: "Donated £1,204.50", second: "for the cats", variation: 4 })).toEqual({
      texts: { amount: "£1,204.50", title: "Wren", main: "Donated £1,204.50", second: "for the cats", alert: "Donation", number: "£1,204.50" },
      vars: { "--number": 1204.5 },
      classes: ["donation", "has-message", "variation-4"],
      lists: { missed: [] },
    });
    expect(now("subscription", { tier: "Tier 3" }, { title: "Fifteen letters", second: "  " })).toMatchObject({
      texts: { number: "" },
      vars: { "--number": 0 },
      classes: ["sub", "long-name", "tier-3"],
    });
    // The Catch-up's card has columns where the others have their big line.
    const missed = now("catch-up", { summary: "1 follow and 1,250 bits", total: "2", followers: "1", subs: "", bits: "1,250" });
    expect(missed.texts).toMatchObject({ title: "1 follow and 1,250 bits", number: "2" });
    expect(missed.lists.missed.map((m) => [m.texts, m.vars])).toEqual([
      [{ amount: "1", what: "follower" }, { "--from-middle": 1 }],
      [{ amount: "1,250", what: "bits" }, { "--from-middle": 1 }],
    ]);
    // Letters, not the halves some are kept as.
    expect(now(null, {}, { title: "🎩".repeat(14) }).classes).toEqual([]);
    expect([numberIn("12 months"), numberIn("no number"), numberIn("9".repeat(400))]).toEqual([12, 0, 0]);
  });

  it("has room for a look's own way in and out in the shortest alert", () => {
    expect(ownWayIn({ inMs: 600, outMs: 600 }, 6000)).toEqual({ inMs: 600, outMs: 600 });
    expect(ownWayIn({ inMs: 3000, outMs: 1000 }, 2000)).toEqual({ inMs: 1500, outMs: 500 });
  });
});
