import { describe, expect, it } from "vitest";
import { showsToast } from "./notices.js";

describe("which notices show as toasts", () => {
  it("leaves out an approval notice only while the dashboard's waiting list is on screen", () => {
    expect(showsToast({ app: true, approval: true }, true)).toBe(false);
    expect(showsToast({ app: true, approval: true }, false)).toBe(true);
    expect(showsToast({ app: true }, true)).toBe(true);
    expect(showsToast({ app: false }, false)).toBe(false);
  });
});
