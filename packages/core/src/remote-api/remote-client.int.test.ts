/**
 * The typed Remote API client (packages/protocol/src/remote-client.ts), with an app's own key and as the Stream Deck plugin uses it, against a whole Core on any free port: Node's own fetch and WebSocket, the key as a
 * bearer token and as a feed subprotocol, an action and its light on the feed, and a revoked key.
 * The listener's own checks are in remote-api.int.test.ts.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appContract,
  createRemoteApiClient,
  LOCAL_CONNECTION_FILE,
  localAppText,
  parseLocalConnection,
  remoteOrigin,
  type AppContract,
  type RemoteFeedEvent,
  type RemoteHttp,
  type RemoteSocket,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCore, type Core } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";

let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-remote-client-"));
});
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function startCore(): Promise<{ ipc: IpcClient<AppContract>; port: number }> {
  const time = createFakeTime();
  const core: Core = createCore({
    dataRoot: dir,
    app: { version: "2.0.0-test" },
    clock: time.clock,
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(time.clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    remote: { connectionDir: join(dir, "connection") },
    assistants: { port: 0, claudeDesktopConfig: null, appConfigs: { vscode: null, devin: null } },
  });
  cleanup.push(() => core.stop());
  await core.start();
  const ipc = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  cleanup.push(() => ipc.close());
  const state = await ipc.request("remote.get", {});
  return { ipc, port: state.loopback!.port };
}

/** The Stream Deck plugin's way of making requests: Node's fetch, which sends no Origin. */
const http: RemoteHttp = async ({ method, url, headers, body }) => {
  const response = await fetch(url, { method, headers, ...(body === undefined ? {} : { body }) });
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as unknown) : undefined };
};
const socket = (url: string, protocols: string[]): RemoteSocket => new WebSocket(url, protocols) as unknown as RemoteSocket;

function waitFor<T>(events: T[], test: (e: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const look = (): void => {
      const found = events.find(test);
      if (found) return resolve(found);
      if (Date.now() - started > 5_000) return reject(new Error("timed out waiting for the feed"));
      setTimeout(look, 20);
    };
    look();
  });
}

describe("the typed client against the Remote API", () => {
  it("connects as the Stream Deck plugin does: the connection file's key and the app's name, through Node's own fetch and WebSocket", async () => {
    const { ipc } = await startCore();
    const found = parseLocalConnection(await readFile(join(dir, "connection", LOCAL_CONNECTION_FILE), "utf8"))!;
    const app = localAppText({ id: "stream-deck", version: "0.2.0.0" });
    const client = createRemoteApiClient({ origin: remoteOrigin(found.port), token: found.key, app, http, socket });
    await expect(client.whoami()).resolves.toEqual({ name: "Stream Deck", kind: "app", scopes: ["look", "control", "moderate"] });
    const events: RemoteFeedEvent[] = [];
    cleanup.push(client.feed({ onEvent: (e) => events.push(e), onClose: () => undefined }));
    await waitFor(events, (e) => e.type === "state");
    expect((await ipc.request("remote.get", {})).localApps).toMatchObject([{ id: "stream-deck", version: "0.2.0.0", connected: true }]);
    await expect(client.run({ action: "alerts.pause" })).resolves.toMatchObject({ ok: true });
    await waitFor(events, (e) => e.type === "state" && e.state.alerts?.paused === true);
  });

  it("reads, runs an action, sees its light on the feed, and is cut off when revoked", async () => {
    const { ipc, port } = await startCore();
    const added = await ipc.request("remote.addClient", { name: "Stream Deck", kind: "app", scopes: ["look", "control"] });
    const client = createRemoteApiClient({ origin: remoteOrigin(port), token: added.token, http, socket });

    await expect(client.whoami()).resolves.toEqual({ name: "Stream Deck", kind: "app", scopes: ["look", "control"] });
    await expect(client.choices()).resolves.toHaveProperty("counters");
    const before = await client.state();
    expect(before.alerts?.paused).toBe(false);

    const events: RemoteFeedEvent[] = [];
    const closes: number[] = [];
    const close = client.feed({ onEvent: (e) => events.push(e), onClose: (code) => closes.push(code) });
    cleanup.push(close);
    await waitFor(events, (e) => e.type === "state");
    expect(events[0]).toEqual({ type: "hello", client: { name: "Stream Deck", scopes: ["look", "control"] }, version: 1 });

    await expect(client.run({ action: "alerts.pause" })).resolves.toMatchObject({ ok: true });
    await waitFor(events, (e) => e.type === "state" && e.state.alerts?.paused === true);
    // Paused is what the key asked for, so a late second press changes nothing.
    await expect(client.run({ action: "alerts.pause", on: true })).resolves.toEqual({ ok: true, done: "Alerts are already paused" });
    // No "moderate" scope: refused as an error, not run.
    await expect(client.run({ action: "chat.slow" })).rejects.toMatchObject({ code: "forbidden", status: 403 });

    await ipc.request("remote.revoke", { id: added.client.id });
    await waitFor(closes, (code) => code === 4001);
    expect(events.at(-1)).toEqual({ type: "revoked" });
    await expect(client.whoami()).rejects.toMatchObject({ code: "unauthorised" });
  });
});
