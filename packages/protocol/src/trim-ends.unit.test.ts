import { describe, expect, it } from "vitest";
import { packageFileName } from "./animation-packages.js";
import { donorDid, type DonorPayment } from "./donor-payments.js";
import { withoutEnds, withoutTail } from "./trim-ends.js";

/**
 * A tenth of this took ten seconds or more as a pattern, so this would take a quarter of an hour, which a test's own limit ends.
 * Looked at once each, they are a few hundredths of a second.
 */
const LONG = 2_000_000;

describe("characters taken off the ends", () => {
  it("takes every one of them, and none from the middle", () => {
    expect(withoutTail("http://a/b//", "/")).toBe("http://a/b");
    expect(withoutTail("C:\\Music\\/", "\\/")).toBe("C:\\Music");
    expect(withoutTail("//a", "/")).toBe("//a");
    expect(withoutEnds("__a__b__", "_")).toBe("a__b");
    for (const none of ["", "///"]) {
      expect(withoutTail(none, "/")).toBe("");
      expect(withoutEnds(none, "/")).toBe("");
    }
  });

  it("is quick on a long run that isn't at the end", () => {
    const run = `${"/".repeat(LONG)}a`;
    expect(withoutTail(run, "/") === run).toBe(true);
    expect(withoutEnds(run, "/")).toBe("a");
  });
});

describe("names with long runs of spaces", () => {
  const spaces = " ".repeat(LONG);
  const member = (tier: string): DonorPayment => ({ kind: "membership", service: "Ko-fi", tier, first: true }) as DonorPayment;

  it("still says a tier's own word once", () => {
    for (const tier of ["Gold", "Gold member", "Gold  Membership", "Gold tier"])
      expect(donorDid(member(tier), "£4.00")).toBe("became a Gold member on Ko-fi · £4.00");
    expect(donorDid(member(`Gold${spaces}x`), "£4.00")).toBe("became a Gold… member on Ko-fi · £4.00");
  });

  it("still leaves (mine) out of a file's name", () => {
    expect(packageFileName("Follow  (copy 2)")).toBe("follow.showsteward-anim");
    expect(packageFileName(`Follow${spaces}x`)).toBe("follow-x.showsteward-anim");
  });
});
