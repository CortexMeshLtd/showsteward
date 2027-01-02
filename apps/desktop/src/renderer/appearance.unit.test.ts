import { describe, expect, it } from "vitest";
import { automaticTextPercent } from "@showsteward/protocol";

describe("S-19 Appearance on a window", () => {
  it("is the usual size until a window is very wide (decision 98)", () => {
    expect([800, 1920, 2400, 2560, 3440, 3840].map(automaticTextPercent)).toEqual([100, 100, 100, 110, 110, 125]);
  });
});
