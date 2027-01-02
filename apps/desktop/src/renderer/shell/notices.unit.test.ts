import { describe, expect, it } from "vitest";
import { showsToast } from "./notices.js";

describe("which notices show as toasts", () => {
  it("leaves out one that is only for Windows or only a sound", () => {
    expect(showsToast({ app: false }, false)).toBe(false);
  });
});
