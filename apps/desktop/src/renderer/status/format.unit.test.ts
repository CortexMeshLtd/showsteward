import { describe, expect, it } from "vitest";
import type { UpdateState } from "../../bridge/api.js";
import { updateLook } from "./format.js";

const look = (state: UpdateState, extra: { live?: boolean; deferred?: boolean } = {}) =>
  updateLook({ current: "1.0.0", channel: "stable", state, live: extra.live ?? false, deferred: extra.deferred ?? false });

describe("Updates card wording", () => {
  it("has no button at all when updating is off, and doesn't say all is well", () => {
    for (const reason of ["development", "no-feed", "unsigned-mac", "bad-feed"] as const) {
      const off = look({ kind: "off", reason });
      expect(off.action, reason).toBeNull();
      expect(`${off.title} ${off.text}`, reason).not.toMatch(/up to date|checking|ready/i);
    }
  });
});
