import { describe, expect, it } from "vitest";
import { nextStep } from "./newer-version.js";

describe("an open editor whose rule, alert or command changed somewhere else", () => {
  const base = { from: 10, saved: 11, same: false, dirty: false };

  it("follows the newer one when nothing is being changed here, and asks when both changed", () => {
    expect(nextStep({ ...base, saved: 10, dirty: true })).toBe("nothing");
    expect(nextStep(base)).toBe("take");
    expect(nextStep({ ...base, dirty: true })).toBe("clash");
    // A restored backup is an older version, and still a different one.
    expect(nextStep({ ...base, saved: 9, dirty: true })).toBe("clash");
  });

  it("carries on when only the switch or the stamp moved, whatever waits here", () => {
    expect(nextStep({ ...base, same: true })).toBe("restamp");
    expect(nextStep({ ...base, same: true, dirty: true })).toBe("restamp");
  });
});
