import { appContract, type AppContract, type AppMethodHandlers, type HealthReport } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger, type Logger } from "../ports/index.js";
import { KeptUnsavedError } from "../settings/index.js";
import { IpcMethodError } from "./dispatch.js";
import { createFakeChannel, type FakeChannel } from "./fake-channel.js";
import { createIpcServer, type IpcServerDeps } from "./server.js";

const hello = { kind: "hello", protocolVersion: 1 };
const nextTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const handlers: AppMethodHandlers = {
  ...unusedHandlers(),
  "app.ping": () => ({ time: 42 }),
  "app.getStatus": () => {
    throw new Error("token abc123 was rejected");
  },
  "settings.get": ({ area }) => {
    if (area === "nope") throw new IpcMethodError("bad_request", 'No settings area "nope".');
    return { area, value: { on: true } };
  },
  // Breaks its own contract: the area must be a lower-case word.
  "settings.set": () => ({ area: "Not An Area", value: null }),
  "app.quit": () => null,
  "app.quitHeard": () => null,
  "app.reportWindows": () => null,
};

/** Methods these tests never call: every other contract method (Twitch, OBS, and whatever later modules add). */
function unusedHandlers(): Omit<
  AppMethodHandlers,
  "app.ping" | "app.getStatus" | "app.quit" | "app.quitHeard" | "app.reportWindows" | "settings.get" | "settings.set"
> {
  const unused = (): never => {
    throw new Error("not used in this test");
  };
  return Object.fromEntries(appContract.methodNames.map((name) => [name, unused])) as unknown as AppMethodHandlers;
}

function setup(extra: Partial<IpcServerDeps<AppContract>> = {}) {
  const logged: string[] = [];
  const logger: Logger = { ...silentLogger, error: (message, fields) => logged.push(`${message} ${String(fields?.error)}`), child: () => logger };
  const server = createIpcServer<AppContract>({ contract: appContract, handlers, endpoint: "unused", logger, ...extra });
  const connect = (greet = true): FakeChannel => {
    const channel = createFakeChannel();
    server.accept(channel);
    if (greet) channel.receive(hello);
    return channel;
  };
  return { server, connect, logged };
}

describe("IPC server sessions", () => {
  it("speaks first, then requires a hello of the same protocol version before anything else", async () => {
    const { connect } = setup();

    const early = connect(false);
    expect(early.sent).toEqual([hello]);
    early.receive({ kind: "request", id: "1", method: "app.ping", params: {} });
    expect(early.sent[1]).toMatchObject({ id: "1", ok: false, error: { code: "bad_request" } });
    expect(early.closed).toBe(true);

    const newer = connect(false);
    newer.receive({ kind: "hello", protocolVersion: 2 });
    expect(newer.closed).toBe(true);
    expect(newer.sent).toEqual([hello]);

    const good = connect();
    good.receive({ kind: "request", id: "2", method: "app.ping", params: {} });
    await nextTurn();
    expect(good.sent[1]).toEqual({ kind: "response", id: "2", ok: true, result: { time: 42 } });
    expect(good.closed).toBe(false);
  });

  it("answers bad requests with typed error codes and never sends a handler's own error text", async () => {
    const { connect, logged } = setup();
    const client = connect();
    const ask = (id: string, method: string, params: unknown = {}) => client.receive({ kind: "request", id, method, params });
    ask("1", "app.nothing");
    ask("2", "settings.get", { area: "../secrets" });
    ask("3", "app.getStatus");
    ask("4", "settings.get", { area: "nope" });
    ask("5", "settings.set", { area: "app", value: 1 });
    client.receive({ kind: "request", id: "6", method: 7 }); // malformed, but its id can still be answered
    await nextTurn();

    const errors = Object.fromEntries(
      client.sent.slice(1).map((m) => {
        const r = m as { id: string; error: { code: string; message: string } };
        return [r.id, r.error];
      }),
    );
    expect(errors["1"]?.code).toBe("unknown_method");
    expect(errors["2"]?.code).toBe("bad_request");
    expect(errors["3"]).toEqual({ code: "internal", message: 'The Core could not complete "app.getStatus".' });
    expect(errors["4"]).toEqual({ code: "bad_request", message: 'No settings area "nope".' });
    expect(errors["5"]?.code).toBe("internal"); // result failed the contract
    expect(errors["6"]?.code).toBe("bad_request");
    expect(JSON.stringify(client.sent)).not.toContain("abc123");
    expect(logged.join("\n")).toContain("abc123"); // the real error goes to the (redacting) log only
    expect(client.closed).toBe(false);
  });

  it("says that a change is kept and couldn't be saved, whichever part it is of (decision 108)", async () => {
    const full = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    const fails = (): never => {
      throw new KeptUnsavedError("quotes", full);
    };
    const { connect } = setup({ handlers: { ...handlers, "app.quit": fails } });
    const client = connect();
    client.receive({ kind: "request", id: "1", method: "app.quit", params: {} });
    await nextTurn();
    expect(client.sent.at(-1)).toMatchObject({
      id: "1",
      error: { code: "internal", message: "Not saved: your disk is full. It is kept until you close ShowSteward." },
    });
  });

  it("publishes only to subscribers, sends a snapshot on subscribe, and refuses unknown topics and bad payloads", () => {
    const health: HealthReport = { overall: "ok", checks: [], checkedAt: 1 };
    const { server, connect } = setup({ snapshots: { "diagnostics.health": () => health } });
    const a = connect();
    const b = connect();

    a.receive({ kind: "subscribe", id: "1", topic: "settings.changed" });
    a.receive({ kind: "subscribe", id: "2", topic: "diagnostics.health" });
    a.receive({ kind: "subscribe", id: "3", topic: "twitch.follow" });
    expect(a.sent.slice(1)).toEqual([
      { kind: "response", id: "1", ok: true, result: null },
      { kind: "response", id: "2", ok: true, result: null },
      { kind: "event", topic: "diagnostics.health", payload: health, snapshot: true }, // marked as the current state
      expect.objectContaining({ id: "3", ok: false, error: expect.objectContaining({ code: "unknown_topic" }) as unknown }),
    ]);

    server.publish("settings.changed", { area: "app", value: { x: 1 } });
    server.publish("settings.changed", { area: "Bad Area" as "app", value: null }); // fails the contract: dropped
    expect(a.sent.at(-1)).toEqual({ kind: "event", topic: "settings.changed", payload: { area: "app", value: { x: 1 } } });
    expect(a.sent).toHaveLength(6);
    expect(b.sent).toEqual([hello]);

    a.receive({ kind: "unsubscribe", id: "4", topic: "settings.changed" });
    server.publish("settings.changed", { area: "app", value: { x: 2 } });
    expect(a.sent.at(-1)).toEqual({ kind: "response", id: "4", ok: true, result: null });
  });

  it("sends the states again to those who follow them, so one that asked too early gets its state (lesson early-window-gets-its-states)", () => {
    const health: HealthReport = { overall: "ok", checks: [], checkedAt: 1 };
    let ready = false;
    const { server, connect } = setup({ snapshots: { "diagnostics.health": () => (ready ? health : undefined) } });
    const early = connect();
    const other = connect();
    early.receive({ kind: "subscribe", id: "1", topic: "diagnostics.health" });
    other.receive({ kind: "subscribe", id: "1", topic: "settings.changed" });
    server.sendStates();
    expect(early.sent).toHaveLength(2); // still nothing to say

    ready = true;
    server.sendStates();
    expect(early.sent.slice(2)).toEqual([{ kind: "event", topic: "diagnostics.health", payload: health, snapshot: true }]);
    expect(other.sent).toHaveLength(2);
  });

  it("marks a change of a topic that is state as its state, also when there was none to send before it", () => {
    const health: HealthReport = { overall: "ok", checks: [], checkedAt: 1 };
    const { server, connect } = setup({ snapshots: { "diagnostics.health": () => undefined } });
    const early = connect();
    early.receive({ kind: "subscribe", id: "1", topic: "diagnostics.health" });
    server.publish("diagnostics.health", health);
    expect(early.sent.slice(2)).toEqual([{ kind: "event", topic: "diagnostics.health", payload: health, snapshot: true }]);
  });

  it("disconnects a client that stops reading instead of buffering for it without limit", () => {
    const { server, connect } = setup({ limits: { maxBufferedBytes: 1000 } });
    const slow = connect();
    slow.receive({ kind: "subscribe", id: "1", topic: "settings.changed" });
    expect(server.clientCount()).toBe(1);
    slow.buffered = 1001;
    server.publish("settings.changed", { area: "app", value: {} });
    expect(slow.closed).toBe(true);
    expect(server.clientCount()).toBe(0);
  });
});
