import { describe, expect, it } from "vitest";
import { createDelivery } from "./delivery.js";

describe("sending to an overlay page that may not be there", () => {
  const nobody = { value: 0 };
  const open = new AbortController().signal;

  it("waits for a page once, then not again for a while, unless the clock was put back", async () => {
    let now = 1_000_000;
    let waits = 0;
    const deliver = createDelivery(() => now);
    const wait = (): Promise<boolean> => {
      waits++;
      return Promise.resolve(true);
    };
    expect(await deliver(() => nobody, wait, open)).toBe(false);
    const full = waits;
    expect(full).toBeGreaterThan(0);
    expect(await deliver(() => nobody, wait, open)).toBe(false);
    expect(waits).toBe(full);
    now -= 3_600_000;
    expect(await deliver(() => nobody, wait, open)).toBe(false);
    expect(waits).toBe(full * 2);
    expect(await deliver(() => ({ value: 1 }), wait, open)).toBe(true);
  });
});
