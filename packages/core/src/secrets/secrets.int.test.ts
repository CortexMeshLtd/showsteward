import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createSecretStore } from "./index.js";

/** The one test that touches the real OS keychain. Uses the dev-test service and deletes what it writes. */
describe("secrets in the OS keychain", () => {
  it("stores, reads back and deletes a short and a chunked secret", async () => {
    const store = createSecretStore({ service: "showsteward-dev-test", logger: silentLogger });
    expect(await store.availability()).toMatchObject({ available: true });

    const id = randomBytes(4).toString("hex");
    const short = `test.short.${id}`;
    const long = `test.long.${id}`;
    const longValue = `eyJ${"x😀".repeat(1_500)}`; // over the 1280-character Windows limit, with surrogate pairs
    try {
      await store.set(short, "s3cret");
      await store.set(long, longValue);
      expect(await store.get(short)).toBe("s3cret");
      expect(await store.get(long)).toBe(longValue);
    } finally {
      await store.delete(short);
      await store.delete(long);
    }
    expect(await store.get(short)).toBeNull();
    expect(await store.get(long)).toBeNull();
  });
});
