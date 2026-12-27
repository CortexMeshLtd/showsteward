import { describe, expect, expectTypeOf, it } from "vitest";
import { appContract } from "./app-contract.js";
import { decodeIpcClientMessage, decodeIpcServerMessage, errorResponseMessage } from "./ipc.js";
import { checkProtocolVersion, PROTOCOL_VERSION } from "./version.js";

const send = (message: unknown) => JSON.stringify(message);

describe("IPC envelope", () => {
  it("decodes a valid request into a typed message", () => {
    const decoded = decodeIpcClientMessage(send({ kind: "request", id: "1", method: "settings.get", params: { area: "obs" } }));
    expect(decoded).toEqual({ ok: true, value: { kind: "request", id: "1", method: "settings.get", params: { area: "obs" } } });
  });

  it("refuses malformed, unknown-kind and Core-only messages from a window, with a reason", () => {
    expect(decodeIpcClientMessage(send({ kind: "request", method: "app.ping" }))).toEqual({
      ok: false,
      error: expect.stringMatching(/^request message: id: /) as unknown,
    });
    expect(decodeIpcClientMessage(send({ kind: "shutdown" }))).toEqual({ ok: false, error: expect.stringContaining('"shutdown"') as unknown });
    const fromWindow = decodeIpcClientMessage(send({ kind: "response", id: "1", ok: true, result: null }));
    expect(fromWindow.ok ? "" : fromWindow.error).toContain("a window may not send");
  });

  it("decodes both ok and error responses on the window side", () => {
    const okReply = decodeIpcServerMessage(send({ kind: "response", id: "7", ok: true, result: { time: 1 } }));
    expect(okReply.ok && okReply.value.kind === "response" && okReply.value.ok).toBe(true);
    const errorReply = decodeIpcServerMessage(send(errorResponseMessage("7", "unknown_method", "no such method")));
    expect(errorReply.ok && errorReply.value.kind === "response" && !errorReply.value.ok && errorReply.value.error.code).toBe("unknown_method");
    expect(decodeIpcServerMessage(send({ kind: "response", id: "7", ok: false, error: { code: "oops", message: "" } })).ok).toBe(false);
  });

  it("refuses a hello from a different protocol version", () => {
    expect(checkProtocolVersion(PROTOCOL_VERSION).ok).toBe(true);
    const mismatch = checkProtocolVersion(PROTOCOL_VERSION + 1);
    expect(mismatch.ok ? "" : mismatch.error).toContain("newer");
  });
});

describe("app contract", () => {
  it("passes valid params and results through typed", () => {
    const params = appContract.parseParams("settings.set", { area: "music", value: { volume: 0.5 } });
    expect(params).toEqual({ ok: true, value: { area: "music", value: { volume: 0.5 } } });
    const ping = appContract.parseResult("app.ping", { time: 123 });
    expect(ping.ok).toBe(true);
    // Checked by `pnpm build`: the registry derives real types, not unknown.
    if (params.ok) expectTypeOf(params.value.area).toEqualTypeOf<string>();
    if (ping.ok) expectTypeOf(ping.value).toEqualTypeOf<{ time: number }>();
  });

  it("rejects a result that does not match its method's schema", () => {
    const result = appContract.parseResult("app.getStatus", { protocolVersion: 1, uptimeSeconds: 3 });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/^result of app\.getStatus: versions: .*\(and 2 more\)$/) as unknown });
  });

  it("rejects bad params, unknown methods and unknown topics", () => {
    expect(appContract.parseParams("settings.get", { area: "../secrets" }).ok).toBe(false);
    expect(appContract.isMethod("app.ping")).toBe(true);
    expect(appContract.isMethod("toString")).toBe(false);
    expect(appContract.parseParams("twitch.ban" as never, {})).toEqual({ ok: false, error: 'unknown method "twitch.ban"' });
    expect(appContract.parsePayload("diagnostics.health", { overall: "fine", checks: [], checkedAt: 0 }).ok).toBe(false);
    // Same states and fields as the diagnostics module's health() entries.
    const fromDiagnostics = { overall: "failed", checks: [{ name: "logs", state: "failed", reason: "disk full" }], checkedAt: 0 };
    expect(appContract.parsePayload("diagnostics.health", fromDiagnostics).ok).toBe(true);
  });
});
