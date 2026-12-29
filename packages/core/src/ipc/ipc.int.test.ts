import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type AppContract, type AppMethodHandlers } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { silentLogger, type Logger } from "../ports/index.js";
import { pretendTime, realTime, type PretendTime } from "../ports/testing.js";
import { createStreamChannel, type IpcChannel } from "./channel.js";
import { createIpcClient, createIpcServer, ipcEndpoint, ipcKeyFile, type IpcClient, type IpcClientState, type IpcServer } from "./index.js";

const handlers: AppMethodHandlers = {
  ...unusedHandlers(),
  "app.ping": () => ({ time: 42 }),
  "app.getStatus": () => ({
    protocolVersion: 1,
    versions: { app: "test", node: process.versions.node },
    uptimeSeconds: 0,
    windowsOpen: { dashboard: false, studio: false },
    overlay: null,
  }),
  "app.quit": () => null,
  "app.quitHeard": () => null,
  "app.reportWindows": () => null,
  "settings.get": ({ area }) => ({ area, value: { text: "x".repeat(200_000) } }),
  "settings.set": (doc) => doc,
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

let dir: string;
let endpoint: string;
let keyFile: string;
let time: PretendTime;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-ipc-"));
  endpoint = ipcEndpoint({ dataRoot: dir });
  keyFile = ipcKeyFile(dir);
  time = pretendTime();
});
afterEach(async () => {
  realTime();
  for (const step of cleanup.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

function server(): IpcServer<AppContract> {
  const s = createIpcServer<AppContract>({ contract: appContract, handlers, endpoint, keyFile });
  cleanup.push(() => s.close());
  return s;
}

/** As soon as it is so: what has come over the endpoint by then, and each step of the time between two tries to connect. */
const soon = (check: () => unknown): Promise<void> => time.sees(check, 10);

function nextEvent(client: IpcClient<AppContract>): Promise<unknown> {
  return new Promise((resolve) => {
    const off = client.subscribe("settings.changed", (payload) => {
      off();
      resolve(payload);
    });
  });
}

describe("IPC over the real local endpoint", () => {
  it("round-trips requests and events, keeps the endpoint to one server, and reconnects after a restart", async () => {
    const first = server();
    await first.listen();
    await expect(server().listen()).rejects.toMatchObject({ code: "in-use" });

    const client = createIpcClient({ contract: appContract, endpoint, keyFile, backoff: { initialDelayMs: 20, maxDelayMs: 100 } });
    cleanup.push(() => client.close());
    expect(await client.request("app.ping", {})).toEqual({ time: 42 });
    // A 200 KB answer arrives in many chunks and is reassembled.
    const big = await client.request("settings.get", { area: "app" });
    expect((big.value as { text: string }).text).toHaveLength(200_000);

    const keep = client.subscribe("settings.changed", () => undefined); // stays subscribed across the restart
    cleanup.push(keep);
    await client.request("app.ping", {}); // the server handles messages in order, so the subscription is in place
    let event = nextEvent(client);
    first.publish("settings.changed", { area: "app", value: 1 });
    expect(await event).toEqual({ area: "app", value: 1 });

    await first.close();
    await soon(() => expect(client.state).toBe("connecting"));
    const second = server();
    await second.listen();
    await soon(() => expect(client.state).toBe("connected"));
    await client.request("app.ping", {});
    event = nextEvent(client);
    second.publish("settings.changed", { area: "app", value: 2 });
    expect(await event).toEqual({ area: "app", value: 2 });
  });

  it("gives a listener that joins a state topic later its current state at once, and plain events only as they happen", async () => {
    let current = { area: "app" as const, value: 1 };
    const s = createIpcServer<AppContract>({ contract: appContract, handlers, endpoint, keyFile, snapshots: { "settings.changed": () => current } });
    cleanup.push(() => s.close());
    await s.listen();
    const client = createIpcClient({ contract: appContract, endpoint, keyFile, backoff: { initialDelayMs: 20, maxDelayMs: 100 } });
    cleanup.push(() => client.close());

    const first: unknown[] = [];
    cleanup.push(client.subscribe("settings.changed", (payload, isState) => first.push([payload, isState])));
    await soon(() => expect(first).toEqual([[{ area: "app", value: 1 }, true]]));
    current = { area: "app", value: 2 };
    s.publish("settings.changed", current);
    await soon(() => expect(first).toHaveLength(2));

    // The Core sends the snapshot only on the first subscribe: the second listener gets the latest from the client.
    const second: unknown[] = [];
    cleanup.push(client.subscribe("settings.changed", (payload) => second.push(payload)));
    await soon(() => expect(second).toEqual([{ area: "app", value: 2 }]));
    expect(first).toHaveLength(2); // the first listener is not told twice

    // A topic with no snapshot is events only: a later listener gets nothing until the next one.
    const early: unknown[] = [];
    cleanup.push(client.subscribe("app.stopping", (payload) => early.push(payload)));
    await client.request("app.ping", {}); // the subscription is in place
    s.publish("app.stopping", {});
    await soon(() => expect(early).toHaveLength(1));
    const events: unknown[] = [];
    cleanup.push(client.subscribe("app.stopping", (payload, isState) => events.push([payload, isState])));
    await client.request("app.ping", {});
    expect(events).toEqual([]);
    s.publish("app.stopping", {});
    await soon(() => expect(events).toEqual([[{}, false]]));
  });
});

it("gives a page that opens later the state of a part that started after the first window (the Mixer page behind the dashboard's panel)", async () => {
  const s = createIpcServer<AppContract>({ contract: appContract, handlers, endpoint, keyFile, snapshots: { "settings.changed": () => undefined } });
  cleanup.push(() => s.close());
  await s.listen();
  const client = createIpcClient({ contract: appContract, endpoint, keyFile, backoff: { initialDelayMs: 20, maxDelayMs: 100 } });
  cleanup.push(() => client.close());
  const panel: unknown[] = [];
  cleanup.push(client.subscribe("settings.changed", (payload) => panel.push(payload)));
  await client.request("app.ping", {});
  expect(panel).toEqual([]); // the part hasn't started

  s.publish("settings.changed", { area: "app", value: 1 });
  await soon(() => expect(panel).toEqual([{ area: "app", value: 1 }]));
  const page: unknown[] = [];
  cleanup.push(client.subscribe("settings.changed", (payload) => page.push(payload)));
  await soon(() => expect(page).toEqual([{ area: "app", value: 1 }]));
});

describe("who is at the other end", () => {
  const quick = { initialDelayMs: 20, maxDelayMs: 60 };
  /** One end with nothing of ShowSteward's: what it hears, and what it says. */
  const raw = (channel: IpcChannel): { heard: Record<string, unknown>[]; say(message: unknown): void; closed: Promise<void> } => {
    const heard: Record<string, unknown>[] = [];
    const closed = new Promise<void>((resolve) =>
      channel.start({ message: (text) => void heard.push(JSON.parse(text) as Record<string, unknown>), close: () => resolve() }),
    );
    return { heard, say: (message) => void channel.send(JSON.stringify(message)), closed };
  };
  const knock = async () => {
    const socket = net.createConnection(endpoint);
    await new Promise((resolve, reject) => socket.once("connect", resolve).once("error", reject));
    cleanup.push(() => socket.destroy());
    return raw(createStreamChannel(socket, { maxBytes: 1_000_000 }));
  };
  /** A program that took the Core's address while none was running. */
  const squatter = async (greets: (end: ReturnType<typeof raw>) => void) => {
    const ends: ReturnType<typeof raw>[] = [];
    const taken = net.createServer((socket) => {
      const end = raw(createStreamChannel(socket, { maxBytes: 1_000_000 }));
      ends.push(end);
      greets(end);
    });
    await new Promise<void>((resolve) => taken.listen(endpoint, resolve));
    cleanup.push(() => new Promise((resolve) => taken.close(resolve)));
    return ends;
  };

  it("the Core answers nobody who can't prove they have the data folder's key, and never says it", async () => {
    const s = server();
    await s.listen();
    const key = (await readFile(keyFile, "utf8")).trim();
    expect(key).toHaveLength(43);
    for (const first of [
      { kind: "request", id: "1", method: "app.ping", params: {} },
      { kind: "prove", nonce: "ab".repeat(32), proof: "cd".repeat(32) },
      { kind: "prove", nonce: "short", proof: "" },
      "not a message",
    ]) {
      const end = await knock();
      await soon(() => expect(end.heard).toHaveLength(1));
      expect(end.heard[0]).toEqual({ kind: "prove", nonce: expect.stringMatching(/^[0-9a-f]{64}$/) as string });
      end.say(first);
      await end.closed;
      expect(end.heard).toHaveLength(1);
      expect(JSON.stringify(end.heard)).not.toContain(key);
    }
  });

  it("a window says nothing to a program that took the Core's address, and goes on trying for the real one", async () => {
    await writeFile(keyFile, `${"k".repeat(43)}\n`);
    // It asks for a proof as the Core does, and sends back what it is given.
    const ends = await squatter((end) => end.say({ kind: "prove", nonce: "ab".repeat(32) }));
    const written: string[] = [];
    const logger: Logger = { ...silentLogger, error: (message) => void written.push(message), child: () => logger };
    const client = createIpcClient({ contract: appContract, endpoint, keyFile, backoff: quick, logger });
    cleanup.push(() => client.close());
    const unanswered = expect(client.request("settings.get", { area: "app" }, { timeoutMs: 600 })).rejects.toMatchObject({ code: "timeout" });
    await soon(() => expect(ends[0]?.heard).toHaveLength(1));
    // The window's own proof, made with the key: not the empty one of a window that has none.
    const { proof } = ends[0]!.heard[0]!;
    expect(proof).toMatch(/^[0-9a-f]{64}$/);
    ends[0]!.say({ kind: "proof", proof });
    await soon(() => expect(written[0]).toContain("could not prove that it is ShowSteward"));
    await soon(() => expect(ends[1]?.heard).toHaveLength(1));
    await time.during(unanswered);
    expect(client.state).toBe("connecting");
    for (const { heard } of ends) {
      expect(heard.map((m) => m.kind)).toEqual(heard.length === 0 ? [] : ["prove"]);
      expect(JSON.stringify(heard)).not.toContain("k".repeat(43));
    }
  });

  it("a Core from before the proof is only ever asked to quit, and counts as one of another version", async () => {
    const ends = await squatter((end) => end.say({ kind: "hello", protocolVersion: 1 }));
    const states: IpcClientState[] = [];
    const client = createIpcClient({ contract: appContract, endpoint, keyFile, backoff: quick });
    client.onStateChange((state) => states.push(state));
    cleanup.push(() => client.close());
    await expect(client.request("settings.get", { area: "app" })).rejects.toMatchObject({ code: "incompatible_version" });
    expect(states).toEqual(["incompatible"]);
    expect(ends[0]!.heard).toEqual([]);

    const quitting = createIpcClient({ contract: appContract, endpoint, keyFile, older: true, backoff: quick });
    cleanup.push(() => quitting.close());
    void quitting.request("app.quit", {}).catch(() => undefined);
    await soon(() =>
      expect(ends[1]?.heard).toMatchObject([
        { kind: "hello", protocolVersion: 1 },
        { kind: "request", method: "app.quit" },
      ]),
    );
  });

  it("a window from before the proof is told to start again, not left waiting", async () => {
    await server().listen();
    const old = await knock();
    old.say({ kind: "hello", protocolVersion: 1 });
    await old.closed;
    expect(old.heard).toMatchObject([{ kind: "prove" }, { kind: "hello", protocolVersion: 2 }]);
  });

  it("the key outlives the Core, and one that was deleted or changed while it ran is put back for the next window", async () => {
    const first = server();
    await first.listen();
    const key = await readFile(keyFile, "utf8");
    await first.close();
    const second = server();
    await second.listen();
    expect(await readFile(keyFile, "utf8")).toBe(key);
    for (const spoil of [() => rm(keyFile), () => writeFile(keyFile, "z".repeat(43))]) {
      await spoil();
      const client = createIpcClient({ contract: appContract, endpoint, keyFile, backoff: quick });
      // The key it finds may not be right yet: then it tries again a moment later.
      expect(await time.during(client.request("app.ping", {}), 10)).toEqual({ time: 42 });
      client.close();
      expect(await readFile(keyFile, "utf8")).toBe(key);
    }
  });
});
