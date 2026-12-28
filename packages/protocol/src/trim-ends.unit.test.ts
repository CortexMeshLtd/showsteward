import { describe, expect, it } from "vitest";
import { packageFileName } from "./animation-packages.js";
import { donorDid, type DonorPayment } from "./donor-payments.js";
import { withoutEnds, withoutTail } from "./trim-ends.js";

const LONG = 200_000;
/** Each of these took ten seconds or more as a pattern; a slow computer does them in a few hundredths. */
const quickly = <T>(work: () => T): T => {
  const from = Date.now();
  const made = work();
  expect(Date.now() - from).toBeLessThan(1000);
  return made;
};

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
    expect(quickly(() => withoutTail(run, "/"))).toBe(run);
    expect(quickly(() => withoutEnds(run, "/"))).toBe("a");
  });
});

describe("names with long runs of spaces", () => {
  const spaces = " ".repeat(LONG);
  const member = (tier: string): DonorPayment => ({ kind: "membership", service: "Ko-fi", tier, first: true }) as DonorPayment;

  it("still says a tier's own word once", () => {
    for (const tier of ["Gold", "Gold member", "Gold  Membership", "Gold tier"])
      expect(donorDid(member(tier), "£4.00")).toBe("became a Gold member on Ko-fi · £4.00");
    expect(quickly(() => donorDid(member(`Gold${spaces}x`), "£4.00"))).toBe("became a Gold… member on Ko-fi · £4.00");
  });

  it("still leaves (mine) out of a file's name", () => {
    expect(packageFileName("Follow  (copy 2)")).toBe("follow.showsteward-anim");
    expect(quickly(() => packageFileName(`Follow${spaces}x`))).toBe("follow-x.showsteward-anim");
  });
});
