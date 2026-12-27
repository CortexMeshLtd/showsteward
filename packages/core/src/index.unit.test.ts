import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "@showsteward/protocol";

describe("core", () => {
  it("resolves the protocol package from source", () => {
    expect(PROTOCOL_VERSION).toBe(1);
  });
});
