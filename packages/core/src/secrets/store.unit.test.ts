import { describe, expect, it } from "vitest";
import type { Logger } from "../ports/index.js";
import { createMemoryKeyringBackend, createSecretStore, SecretStoreError } from "./index.js";

/** Collects every log line, with its fields, as text. */
function recordingLogger(lines: string[] = []): Logger & { lines: string[] } {
  const record = (level: string) => (message: string, fields?: Record<string, unknown>) => {
    lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
  };
  const logger = { lines, debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error"), child: () => logger };
  return logger;
}

function setup() {
  const backend = createMemoryKeyringBackend();
  const logger = recordingLogger();
  const store = createSecretStore({ service: "showsteward-dev-test", logger, backend });
  return { backend, logger, store };
}

describe("secrets: store", () => {
  it("stores, reads and deletes secrets; missing ones read as null", async () => {
    const { backend, store } = setup();
    expect(await store.get("twitch.refreshToken")).toBeNull();
    await store.set("twitch.refreshToken", "r-123");
    expect(await store.get("twitch.refreshToken")).toBe("r-123");
    await store.delete("twitch.refreshToken");
    await store.delete("twitch.refreshToken"); // deleting nothing is fine
    expect(await store.get("twitch.refreshToken")).toBeNull();
    expect(backend.entries.size).toBe(0);
  });

  it("splits values longer than the Windows limit into chunks, and cleans old chunks on overwrite and delete", async () => {
    const { backend, store } = setup();
    const jwt = `eyJ${"a😀b".repeat(1_100)}`; // 4,403 UTF-16 units, with surrogate pairs on chunk edges
    await store.set("epidemic.accessToken", jwt);
    expect(await store.get("epidemic.accessToken")).toBe(jwt);
    expect([...backend.entries.values()].every((v) => v.length <= 1_280)).toBe(true);

    const longer = "x".repeat(2_500);
    await store.set("epidemic.accessToken", longer);
    expect(await store.get("epidemic.accessToken")).toBe(longer);
    expect(backend.entries.size).toBe(1 + 3); // header + 3 chunks of the new generation only

    await store.set("epidemic.accessToken", "short");
    expect(await store.get("epidemic.accessToken")).toBe("short");
    expect([...backend.entries.keys()]).toEqual(["epidemic.accessToken"]);
    await store.set("epidemic.accessToken", longer);
    await store.delete("epidemic.accessToken");
    expect(backend.entries.size).toBe(0);
  });

  it("turns library failures into typed errors that never contain the secret, in the error or the log", async () => {
    const { backend, logger, store } = setup();
    const secret = "oauth-super-secret-value";
    backend.failWith = Object.assign(new Error(`Platform secure storage failure: could not write ${secret}`), { code: "PlatformFailure" });

    const err = await store.set("kofi.token", secret).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SecretStoreError);
    expect(err).toMatchObject({ code: "failed", operation: "set", secretName: "kofi.token" });
    expect(JSON.stringify({ ...(err as object), message: (err as Error).message, stack: (err as Error).stack })).not.toContain(secret);
    expect((err as SecretStoreError).detail).toContain("[redacted]");

    backend.failWith = Object.assign(new Error("Couldn't access platform secure storage"), { code: "NoStorageAccess" });
    await expect(store.get("kofi.token")).rejects.toMatchObject({ code: "unavailable" });
    expect(await store.availability()).toMatchObject({ available: false, reason: "unavailable" });

    backend.failWith = null;
    expect(await store.availability()).toEqual({ available: true, backend: "memory" });
    await store.set("kofi.token", secret);
    await expect(store.set("bad name#1", secret)).rejects.toMatchObject({ code: "invalid-name" });
    await expect(store.set("huge", "x".repeat(70_000))).rejects.toMatchObject({ code: "too-large" });

    expect(logger.lines.length).toBeGreaterThan(0);
    expect(logger.lines.join("\n")).not.toContain(secret);
  });
});
