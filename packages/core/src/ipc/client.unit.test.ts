import { appContract, type AppContract } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IpcChannel } from "./channel.js";
import { createIpcClient, type IpcClientDeps, type IpcRequestError } from "./client.js";
import { createFakeChannel, type FakeChannel } from "./fake-channel.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Each connect() takes the next step: "refused" fails, "open" gives a fresh fake channel, "hang" never settles. */
function fakeTransport(steps: ("refused" | "open" | "hang")[]) {
  const channels: FakeChannel[] = [];
  const connect = vi.fn((): Promise<IpcChannel> => {
    const step = steps.shift() ?? "refused";
    if (step === "hang") return new Promise(() => undefined);
    if (step === "refused") return Promise.reject(Object.assign(new Error("refused"), { code: "ENOENT" }));
    const channel = createFakeChannel();
    channels.push(channel);
    return Promise.resolve(channel);
  });
  return { connect, channels };
}

function client(connect: IpcClientDeps<AppContract>["connect"]) {
  return createIpcClient({ contract: appContract, endpoint: "test", connect, backoff: { initialDelayMs: 100, maxDelayMs: 1000 } });
}

const coreHello = { kind: "hello", protocolVersion: 1 };
const codeOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => "resolved",
    (e: IpcRequestError) => e.code,
  );

describe("IPC client", () => {
  it("retries with backoff, re-subscribes after a reconnect, and fails only requests that were in flight", async () => {
    const { connect, channels } = fakeTransport(["refused", "refused", "open", "open"]);
    const ipc = client(connect);
    const events: unknown[] = [];
    ipc.subscribe("settings.changed", (payload) => events.push(payload));
    const queued = ipc.request("app.ping", {}); // waits for a connection

    await vi.advanceTimersByTimeAsync(0);
    expect(connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100); // first retry after 100 ms
    expect(connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(199); // then 200 ms
    expect(connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(connect).toHaveBeenCalledTimes(3);

    const first = channels[0]!;
    expect(first.sent).toEqual([coreHello]);
    expect(ipc.state).toBe("connecting");
    first.receive(coreHello);
    expect(ipc.state).toBe("connected");
    expect(first.sent.slice(1)).toEqual([
      { kind: "subscribe", id: "2", topic: "settings.changed" },
      { kind: "request", id: "1", method: "app.ping", params: {} },
    ]);
    first.receive({ kind: "response", id: "1", ok: true, result: { time: 5 } });
    await expect(queued).resolves.toEqual({ time: 5 });

    first.receive({ kind: "event", topic: "settings.changed", payload: { area: "app", value: 1 } });
    first.receive({ kind: "event", topic: "settings.changed", payload: { area: "Not valid" } }); // refused
    expect(events).toEqual([{ area: "app", value: 1 }]);

    const lost = codeOf(ipc.request("settings.get", { area: "app" }));
    first.drop();
    expect(await lost).toBe("disconnected"); // never resent: it may have run
    expect(ipc.state).toBe("connecting");

    await vi.advanceTimersByTimeAsync(100); // backoff starts again after a good connection
    const second = channels[1]!;
    second.receive(coreHello);
    expect(second.sent.slice(1)).toEqual([{ kind: "subscribe", id: expect.any(String) as unknown, topic: "settings.changed" }]);
    second.receive({ kind: "event", topic: "settings.changed", payload: { area: "app", value: 2 } });
    expect(events).toEqual([
      { area: "app", value: 1 },
      { area: "app", value: 2 },
    ]);

    ipc.close();
    expect(await codeOf(ipc.request("app.ping", {}))).toBe("closed");
  });

  it("stops for good on a protocol mismatch, and times out requests that get no answer", async () => {
    const { connect, channels } = fakeTransport(["open"]);
    const ipc = client(connect);
    const pending = codeOf(ipc.request("app.ping", {}));
    await vi.advanceTimersByTimeAsync(0);
    channels[0]!.receive({ kind: "hello", protocolVersion: 2 });
    expect(ipc.state).toBe("incompatible");
    expect(await pending).toBe("incompatible_version");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connect).toHaveBeenCalledTimes(1);

    const stuck = client(fakeTransport(["hang"]).connect);
    const late = codeOf(stuck.request("app.ping", {}, { timeoutMs: 50 }));
    await vi.advanceTimersByTimeAsync(50);
    expect(await late).toBe("timeout");
    stuck.close();
  });
});
