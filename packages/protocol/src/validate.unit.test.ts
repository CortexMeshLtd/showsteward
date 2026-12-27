import { describe, expect, it } from "vitest";
import { checkSize, decodeJson, utf8ByteLength } from "./validate.js";

describe("raw input guards", () => {
  it("refuses oversize input, counting multi-byte characters as UTF-8", () => {
    expect(checkSize("a".repeat(100), 100).ok).toBe(true);
    // 40 euro signs are 40 UTF-16 units but 120 UTF-8 bytes.
    expect(utf8ByteLength("€".repeat(40))).toBe(120);
    const result = checkSize("€".repeat(40), 100);
    expect(result).toEqual({ ok: false, error: expect.stringContaining("too large") as unknown });
  });

  it("decodes JSON without throwing and reports bad input", () => {
    expect(decodeJson('{"a":1}', 1000)).toEqual({ ok: true, value: { a: 1 } });
    expect(decodeJson("{not json", 1000)).toEqual({ ok: false, error: "message is not valid JSON" });
  });

  it("drops __proto__ keys so a decoded value cannot pollute a prototype", () => {
    const decoded = decodeJson('{"__proto__":{"polluted":true},"a":1}', 1000);
    expect(decoded.ok).toBe(true);
    const merged = Object.assign({}, decoded.ok ? decoded.value : {}) as Record<string, unknown>;
    expect(merged.polluted).toBeUndefined();
  });
});
