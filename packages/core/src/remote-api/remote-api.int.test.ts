/**
 * The Remote API's security, against a whole Core on any free port (docs/v2/12-remote-api.md):
 * no token, a wrong token, a wrong Host (DNS rebinding), another web page's Origin, a revoked token
 * (and its open feed), scopes, the LAN listener's device-only rule, and the body checks. Raw
 * node:http requests, so the test sets every header itself. The LAN listener is kept on 127.0.0.1
 * here, so nothing is opened to the network. Then ShowSteward's own plugins (decision 44): the
 * connection file's life, and the local key, good on the loopback listener only and for one run.
 * Then pairing a phone (K-01) and its deck (K-02): a
 * fresh single-use code, the PC's Allow, the key handed over once, presses only of the deck's own
 * buttons, and the web deck's page with its CSP on the LAN listener only.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appContract,
  LOCAL_CONNECTION_FILE,
  parseLocalConnection,
  REMOTE_ENDPOINT_FILE,
  type AppContract,
  type LocalConnection,
  type RemoteScope,
  type RemoteState,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createCore, type Core } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { silentLogger, type SecretStore } from "../ports/index.js";
import { patient, pretendTime, type PretendTime, until } from "../ports/testing.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createListener, MAX_LAN_CONNECTIONS_EACH, type ListenerApi, type ListenerClient } from "./listener.js";

let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-remote-"));
});
/** Where what is sent after a while counts: the test's own clock and timers, in place of the system's. */
let time: PretendTime | null = null;
afterEach(async () => {
  time?.restore();
  time = null;
  for (const step of cleanup.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function startCore(
  options: { deckPageDir?: string; connectionDir?: string; dataRoot?: string; secrets?: SecretStore } = {},
): Promise<{ ipc: IpcClient<AppContract>; port: number; core: Core }> {
  const { clock } = time ?? createFakeTime();
  const core: Core = createCore({
    dataRoot: options.dataRoot ?? dir,
    app: { version: "2.0.0-test" },
    clock,
    secrets: options.secrets ?? createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    ...(options.deckPageDir ? { deckPageDir: options.deckPageDir } : {}),
    ...(options.connectionDir ? { remote: { connectionDir: options.connectionDir } } : {}),
    assistants: { port: 0, claudeDesktopConfig: null, appConfigs: { vscode: null, devin: null } },
  });
  cleanup.push(() => core.stop());
  await (time ? time.during(core.start()) : core.start());
  const ipc = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => ipc.close());
  const state = await ipc.request("remote.get", {});
  return { ipc, port: state.loopback!.port, core };
}

async function token(ipc: IpcClient<AppContract>, scopes: RemoteScope[], kind: "app" | "device" = "app"): Promise<{ id: string; token: string }> {
  const added = await ipc.request("remote.addClient", { name: `Test ${scopes.join(" ")}`, kind, scopes });
  return { id: added.client.id, token: added.token };
}

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: { error?: { code: string; message: string } } & Record<string, unknown>;
}

function call(port: number, path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return raw(port, `/api/v1${path}`, opts).then((r) => ({ ...r, body: r.text ? (JSON.parse(r.text) as Reply["body"]) : {} }));
}

/** Any path on a listener, as text. */
function raw(
  port: number,
  path: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; headers: Reply["headers"]; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, method: opts.method ?? "GET", headers: { Host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on("error", reject);
    req.end(opts.body);
  });
}

const PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const post = (port: number, path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(port, path, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": PHONE, ...headers }, body: JSON.stringify(body) });

const auth = (t: string): Record<string, string> => ({ Authorization: `Bearer ${t}` });
const run = (port: number, t: string, body: unknown, headers: Record<string, string> = {}) =>
  call(port, "/actions/run", { method: "POST", headers: { ...auth(t), "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

/** Opens the feed; resolves with the socket and its first messages, or the HTTP status it was refused with. */
function feed(
  port: number,
  headers: Record<string, string>,
  protocols: string[] = ["showsteward.v1"],
): Promise<{ ws: WebSocket; messages: unknown[] } | { refused: number }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/v1/feed`, protocols, { headers });
    const messages: unknown[] = [];
    ws.on("message", (data: Buffer) => {
      messages.push(JSON.parse(data.toString("utf8")));
      if (messages.length === 2) resolve({ ws, messages });
    });
    ws.on("unexpected-response", (_req, res) => {
      resolve({ refused: res.statusCode ?? 0 });
      ws.terminate();
    });
    ws.on("error", () => undefined);
    cleanup.push(() => ws.terminate());
  });
}

describe("the state feed's life", () => {
  it("says something at a regular interval, and closes a feed whose other end has gone", async () => {
    time = pretendTime();
    const client: ListenerClient = { id: "phone", name: "Phone", kind: "device", scopes: ["look"] };
    const listener = createListener({
      kind: "loopback",
      port: 0,
      beatMs: 60,
      hostNames: () => ["127.0.0.1"],
      authenticate: () => client,
      api: { state: () => Promise.resolve({}) } as unknown as ListenerApi,
      logger: silentLogger,
    });
    const port = await listener.start();
    cleanup.push(() => listener.stop());
    const alive = await feed(port, auth("x"));
    if (!("ws" in alive)) throw new Error("refused");
    await time.advance(4 * 60);
    expect(alive.messages.filter((m) => (m as { type: string }).type === "beat").length).toBeGreaterThan(2);
    // A phone that left the Wi-Fi never closes its feed: it only stops answering.
    const gone = new WebSocket(`ws://127.0.0.1:${port}/api/v1/feed`, ["showsteward.v1"], { headers: auth("x"), autoPong: false });
    cleanup.push(() => gone.terminate());
    gone.on("error", () => undefined);
    const closed = new Promise((resolve) => gone.on("close", resolve));
    await time.during(closed, 60);
    expect(listener.feeds()).toBe(1);
    expect(alive.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("sends a feed that comes back every change after it, also back to what the feed before it last heard", async () => {
    const now = (time = pretendTime());
    const { ipc, port } = await startCore();
    const { id, token: look } = await token(ipc, ["look"]);
    const open = async () => {
      const opened = await feed(port, auth(look));
      if (!("ws" in opened)) throw new Error("refused");
      const states = () =>
        opened.messages.filter((m) => (m as { type: string }).type === "state").map((m) => (m as { state: RemoteState }).state.alerts.paused);
      return { ws: opened.ws, states };
    };
    const first = await open();
    await ipc.request("queues.pause", { lane: "alerts" });
    await now.sees(() => expect(first.states().at(-1)).toBe(true));
    await ipc.request("queues.resume", { lane: "alerts" });
    await now.sees(() => expect(first.states().at(-1)).toBe(false));
    // The phone sleeps, and the alerts are paused meanwhile.
    first.ws.terminate();
    await now.sees(async () => expect((await ipc.request("remote.get", {})).clients.find((c) => c.id === id)?.connected).toBe(0));
    await ipc.request("queues.pause", { lane: "alerts" });
    await now.advance(10_000);
    const second = await open();
    expect(second.states()).toEqual([true]);
    await ipc.request("queues.resume", { lane: "alerts" });
    await now.sees(() => expect(second.states().at(-1)).toBe(false));
  });

  it("ends what a client holds when its last feed closes", async () => {
    const { ipc, port } = await startCore();
    const { token: control } = await token(ipc, ["look", "control"]);
    const opened = await feed(port, auth(control));
    if (!("ws" in opened)) throw new Error("refused");
    expect((await run(port, control, { action: "music.lower", down: true })).body).toEqual({ ok: true, done: "Music lowered" });
    const lowered = async () => ((await call(port, "/state", { headers: auth(control) })).body.music as { lowered: boolean }).lowered;
    expect(await lowered()).toBe(true);
    opened.ws.terminate();
    await until(async () => expect(await lowered()).toBe(false));
  });
});

describe("the Remote API", () => {
  it("refuses requests without a good token, with the wrong Host, or from another web page", async () => {
    const { ipc, port } = await startCore();
    const { token: look } = await token(ipc, ["look"]);

    const none = await call(port, "/state");
    expect(none.status).toBe(401);
    expect(none.body.error?.code).toBe("unauthorised");
    expect(none.headers["www-authenticate"]).toBe('Bearer realm="ShowSteward"');
    expect((await call(port, "/state", { headers: auth("ssr_not-a-real-key") })).status).toBe(401);

    // DNS rebinding: a page on evil.example whose name now points at 127.0.0.1.
    const rebound = await call(port, "/state", { headers: { ...auth(look), Host: `evil.example:${port}` } });
    expect(rebound.status).toBe(403);
    expect((await call(port, "/state", { headers: { ...auth(look), Host: "127.0.0.1" } })).status).toBe(403);

    const crossOrigin = await call(port, "/state", { headers: { ...auth(look), Origin: "http://evil.example" } });
    expect(crossOrigin.status).toBe(403);
    expect((await call(port, "/state", { headers: { ...auth(look), Origin: "null" } })).status).toBe(403);
    // A CORS preflight is refused too, and nothing ever says other pages may read the answers.
    const preflight = await call(port, "/actions/run", {
      method: "OPTIONS",
      headers: { Origin: "http://evil.example", "Access-Control-Request-Method": "POST" },
    });
    expect(preflight.status).toBe(403);
    expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();

    const ok = await call(port, "/state", { headers: { ...auth(look), Origin: `http://127.0.0.1:${port}` } });
    expect(ok.status).toBe(200);
    expect(ok.headers["access-control-allow-origin"]).toBeUndefined();
    expect(ok.headers["cache-control"]).toBe("no-store");
    expect(ok.body).toHaveProperty("alerts");

    // The endpoint file says where the API is, and never holds a key.
    const endpoint = await readFile(join(dir, REMOTE_ENDPOINT_FILE), "utf8");
    expect(JSON.parse(endpoint)).toMatchObject({ port, url: `http://127.0.0.1:${port}/api/v1` });
    expect(endpoint).not.toContain("ssr_");
  });

  it("lets a right key in whatever other callers send: no key costs nothing, and only wrong keys are slowed down", async () => {
    const { ipc, port } = await startCore();
    const { token: look } = await token(ipc, ["look"]);
    // A web page's <img src="http://127.0.0.1:…/whoami">: no Origin, no key. It is never counted.
    for (let i = 0; i < 25; i++) expect((await call(port, "/whoami")).status).toBe(401);
    expect((await call(port, "/whoami", { headers: auth(look) })).status).toBe(200);
    // Companion with a key revoked long ago, polling.
    for (let i = 0; i < 20; i++) expect((await call(port, "/whoami", { headers: auth("ssr_revoked-long-ago") })).status).toBe(401);
    expect((await call(port, "/whoami", { headers: auth("ssr_revoked-long-ago") })).status).toBe(429);
    expect((await run(port, look, { action: "alerts.pause" })).status).toBe(403); // its own scopes, not the limit
    expect("ws" in (await feed(port, auth(look)))).toBe(true);
    // Nor does it stop the same address pairing: codes have a count of their own.
    const lanPort = (await ipc.request("remote.setLan", { enabled: true })).lan.port!;
    for (let i = 0; i < 21; i++) await call(lanPort, "/whoami", { headers: auth("ssr_an-old-tab") });
    expect((await call(lanPort, "/whoami", { headers: auth("ssr_an-old-tab") })).status).toBe(429);
    const { code } = await ipc.request("remote.pairStart", {});
    expect((await post(lanPort, "/pair/open", { code })).status).toBe(200);
  });

  it("gives an open feed its new permissions: taking look away closes it, and it can't come back", async () => {
    const { ipc, port } = await startCore();
    const { id, token: key } = await token(ipc, ["look", "control"]);
    const opened = await feed(port, auth(key));
    if (!("ws" in opened)) throw new Error(`feed refused: ${opened.refused}`);
    const closed = new Promise<number>((resolve) => opened.ws.on("close", resolve));
    await ipc.request("remote.updateClient", { id, scopes: ["control"] });
    expect(await closed).toBe(1012); // not 4001: it was not revoked
    expect(await feed(port, auth(key))).toEqual({ refused: 403 });
  });

  it("starts with a key the password store won't give, says so, and keeps a revoked key off when its delete fails", async () => {
    const memory = createMemorySecretStore();
    const secrets: SecretStore = { ...memory };
    const first = await startCore({ secrets });
    const kept = await token(first.ipc, ["look"]);
    const lost = await token(first.ipc, ["look"]);
    // The delete fails: the key is off now, and after a restart too.
    secrets.delete = () => Promise.reject(new Error("the password store is locked"));
    await first.ipc.request("remote.revoke", { id: lost.id });
    secrets.delete = (name) => memory.delete(name);
    await first.core.stop();

    const unreadable = await token((await startCore({ secrets })).ipc, ["look"]);
    await cleanup.pop()!(); // its windows' connection
    await cleanup.pop()!(); // the second copy
    secrets.get = (name) => (name.includes(unreadable.id) ? Promise.reject(new Error("damaged entry")) : memory.get(name));
    const { ipc, port } = await startCore({ secrets });
    expect((await call(port, "/whoami", { headers: auth(kept.token) })).status).toBe(200);
    expect((await call(port, "/whoami", { headers: auth(lost.token) })).status).toBe(401);
    expect((await call(port, "/whoami", { headers: auth(unreadable.token) })).status).toBe(401);
    expect((await ipc.request("remote.get", {})).problem).toContain("One phone, tablet or app can't connect");
  });

  it("keeps each key to its scopes, asks before an ad, and checks the body", async () => {
    const { ipc, port } = await startCore();
    const { token: look } = await token(ipc, ["look"]);
    const { token: control } = await token(ipc, ["look", "control"]);
    const { token: moderate } = await token(ipc, ["moderate"]);

    expect((await run(port, look, { action: "alerts.pause" })).status).toBe(403);
    expect((await run(port, control, { action: "chat.slow" })).body.error?.message).toBe("This key may not moderate.");
    expect((await call(port, "/state", { headers: auth(moderate) })).status).toBe(403);
    expect((await call(port, "/whoami", { headers: auth(moderate) })).body).toEqual({ client: { name: "Test moderate", kind: "app", scopes: ["moderate"] } });

    const paused = await run(port, control, { action: "alerts.pause" });
    expect(paused.status).toBe(200);
    expect(paused.body).toEqual({ ok: true, done: "Alerts paused" });
    const ad = await run(port, moderate, { action: "twitch.ad", input: { value: 60 } });
    expect(ad.status).toBe(409);
    expect(ad.body.error?.code).toBe("needs-confirm");

    expect((await run(port, control, { action: "no.such-thing" })).status).toBe(400);
    expect((await run(port, control, { action: "alerts.pause", input: { extra: 1 } })).status).toBe(400);
    expect((await run(port, control, { action: "obs.scene" })).status).toBe(422);
    expect((await run(port, control, { action: "alerts.pause" }, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await run(port, control, { action: "alerts.pause", input: { target: "x".repeat(70_000) } })).status).toBe(413);
    expect((await call(port, "/actions/run", { headers: auth(control) })).status).toBe(405);
    expect((await call(port, "/nowhere", { headers: auth(control) })).status).toBe(404);
  });

  it("opens the state feed only with a good token and the right Origin, and closes it when the key is revoked", async () => {
    const { ipc, port } = await startCore();
    const { id, token: look } = await token(ipc, ["look"]);
    const { token: control } = await token(ipc, ["control"]);
    const host = { Host: `127.0.0.1:${port}` };

    expect(await feed(port, host)).toEqual({ refused: 401 });
    expect(await feed(port, { ...host, Origin: "http://evil.example" }, ["showsteward.v1", `showsteward-token.${look}`])).toEqual({ refused: 403 });
    expect(await feed(port, { ...host, ...auth(control) })).toEqual({ refused: 403 });

    // A browser can't set Authorization on a WebSocket, so the key may come as a subprotocol.
    const opened = await feed(port, host, ["showsteward.v1", `showsteward-token.${look}`]);
    if (!("ws" in opened)) throw new Error(`feed refused: ${opened.refused}`);
    expect(opened.ws.protocol).toBe("showsteward.v1");
    expect(opened.messages[0]).toEqual({ type: "hello", client: { name: "Test look", scopes: ["look"] }, version: 1 });
    expect(opened.messages[1]).toMatchObject({ type: "state" });
    expect((await ipc.request("remote.get", {})).clients.find((c) => c.id === id)?.connected).toBe(1);

    const closed = new Promise<{ code: number; last: unknown }>((resolve) => {
      let last: unknown = null;
      opened.ws.on("message", (data: Buffer) => {
        last = JSON.parse(data.toString("utf8")) as unknown;
      });
      opened.ws.on("close", (code) => resolve({ code, last }));
    });
    await ipc.request("remote.revoke", { id });
    expect(await closed).toEqual({ code: 4001, last: { type: "revoked" } });
    expect((await call(port, "/state", { headers: auth(look) })).status).toBe(401);
  });

  it("serves the web deck's port only to paired devices, and only once switched on", async () => {
    const { ipc, port } = await startCore();
    const { token: app } = await token(ipc, ["look", "control"]);
    const { token: device } = await token(ipc, ["look", "control"], "device");
    expect((await ipc.request("remote.get", {})).lan).toMatchObject({ enabled: false, port: null });

    const on = await ipc.request("remote.setLan", { enabled: true });
    const lanPort = on.lan.port!;
    expect(lanPort).not.toBe(port);
    expect((await call(lanPort, "/state", { headers: auth(app) })).status).toBe(403);
    expect((await call(lanPort, "/state", { headers: auth(device) })).status).toBe(200);
    // A device's key works on this PC too.
    expect((await call(port, "/state", { headers: auth(device) })).status).toBe(200);

    await ipc.request("remote.setLan", { enabled: false });
    await expect(call(lanPort, "/state", { headers: auth(device) })).rejects.toThrow();
  });
});

describe("ShowSteward's own plugins", () => {
  const readFileIn = async (folder: string): Promise<LocalConnection | null> =>
    parseLocalConnection(await readFile(join(folder, LOCAL_CONNECTION_FILE), "utf8").catch(() => ""));
  const loupedeck = { "ShowSteward-App": "loupedeck.1.1.0" };

  it("connect with the file's key, say who they are, and may look, control and moderate", async () => {
    const folder = join(dir, "place");
    const { ipc, port } = await startCore({ connectionDir: folder });
    const connection = (await readFileIn(folder))!;
    expect(connection).toEqual({ pid: process.pid, port, key: expect.stringMatching(/^ssr_[A-Za-z0-9_-]{43}$/) as unknown });
    // Nothing half-written is left beside it, and only this account may read it.
    expect(await readdir(folder)).toEqual([LOCAL_CONNECTION_FILE]);
    if (process.platform !== "win32") expect((await stat(join(folder, LOCAL_CONNECTION_FILE))).mode & 0o777).toBe(0o600);
    expect((await ipc.request("remote.get", {})).localApps).toEqual([]);

    const who = await call(port, "/whoami", { headers: { ...auth(connection.key), ...loupedeck } });
    expect(who.body).toEqual({ client: { name: "Loupedeck", kind: "app", scopes: ["look", "control", "moderate"] } });
    expect((await run(port, connection.key, { action: "alerts.pause" }, loupedeck)).body).toEqual({ ok: true, done: "Alerts paused" });
    expect((await run(port, connection.key, { action: "twitch.ad", input: { value: 60 } })).status).toBe(409);

    // Node's WebSocket can't set headers, so the key and the name come as subprotocols there; neither is echoed.
    const opened = await feed(port, { Host: `127.0.0.1:${port}` }, [
      "showsteward.v1",
      `showsteward-token.${connection.key}`,
      "showsteward-app.stream-deck.0.2.0.0",
    ]);
    if (!("ws" in opened)) throw new Error(`feed refused: ${opened.refused}`);
    expect(opened.ws.protocol).toBe("showsteward.v1");
    expect(opened.messages[0]).toMatchObject({ type: "hello", client: { name: "Stream Deck" } });
    const state = await ipc.request("remote.get", {});
    expect(state.localApps).toMatchObject([
      { id: "loupedeck", version: "1.1.0", connected: false },
      { id: "stream-deck", version: "0.2.0.0", connected: true },
    ]);
    // Never a client to keep or revoke, and the key is in nothing a window is sent, the settings or the logs.
    expect(state.clients).toEqual([]);
    expect(JSON.stringify(state)).not.toContain(connection.key);

    // S-21: the Stream Deck plugin says what is plugged in; another app with the key can't, nor a list ShowSteward doesn't know.
    const hardware = (body: unknown, headers: Record<string, string>) =>
      call(port, "/app/hardware", {
        method: "POST",
        headers: { ...auth(connection.key), "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    const streamDeck = { "ShowSteward-App": "stream-deck.0.2.0.0" };
    expect((await hardware({ devices: [{ model: "Stream Deck +", keys: 14 }] }, streamDeck)).status).toBe(200);
    expect((await hardware({ devices: [{ model: "x", keys: 1 }] }, {})).status).toBe(403);
    expect((await hardware({ devices: [{ model: "", keys: -1 }] }, streamDeck)).status).toBe(400);
    expect((await ipc.request("remote.get", {})).localApps.find((a) => a.id === "stream-deck")?.devices).toEqual([{ model: "Stream Deck +", keys: 14 }]);
    opened.ws.close();
    await until(async () => expect((await ipc.request("remote.get", {})).localApps.some((a) => a.connected)).toBe(false));
    expect((await ipc.request("remote.get", {})).localApps.find((a) => a.id === "stream-deck")?.devices).toEqual([]);
    await ipc.request("diagnostics.saveBundle", { path: join(dir, "bundle.json") });
    for (const name of (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && e.name !== LOCAL_CONNECTION_FILE))
      expect(await readFile(join(name.parentPath, name.name), "utf8"), name.name).not.toContain(connection.key);
  });

  it("keeps web pages out, and the key off the web deck's listener", async () => {
    const folder = join(dir, "place");
    const { ipc, port } = await startCore({ connectionDir: folder });
    const { key } = (await readFileIn(folder))!;
    expect((await call(port, "/state", { headers: { ...auth(key), Origin: "http://evil.example" } })).status).toBe(403);
    expect((await call(port, "/state", { headers: { ...auth(key), Host: `evil.example:${port}` } })).status).toBe(403);
    expect(await feed(port, { Origin: "http://evil.example" }, ["showsteward.v1", `showsteward-token.${key}`])).toEqual({ refused: 403 });
    // Saying which app it is opens nothing without the key.
    expect((await call(port, "/state", { headers: loupedeck })).status).toBe(401);

    const lanPort = (await ipc.request("remote.setLan", { enabled: true })).lan.port!;
    expect((await call(lanPort, "/state", { headers: { ...auth(key), ...loupedeck } })).status).toBe(401);
    expect(await feed(lanPort, {}, ["showsteward.v1", `showsteward-token.${key}`])).toEqual({ refused: 401 });
  });

  it("get a new key at each start; a stale file is replaced, and each copy removes only its own", async () => {
    const folder = join(dir, "place");
    await mkdir(folder);
    const stale = { pid: 999_999_999, port: 8318, key: `ssr_${"s".repeat(43)}` };
    await writeFile(join(folder, LOCAL_CONNECTION_FILE), JSON.stringify(stale));
    const first = await startCore({ connectionDir: folder, dataRoot: join(dir, "one") });
    const one = (await readFileIn(folder))!;
    expect(one.port).toBe(first.port);

    // A second copy with its own data folder: the last started wins.
    const second = await startCore({ connectionDir: folder, dataRoot: join(dir, "two") });
    const two = (await readFileIn(folder))!;
    expect(two.port).toBe(second.port);
    expect(two.key).not.toBe(one.key);
    expect((await call(second.port, "/whoami", { headers: auth(one.key) })).status).toBe(401);
    await first.core.stop();
    expect(await readFileIn(folder)).toEqual(two);
    await second.core.stop();
    expect(await readdir(folder)).toEqual([]);

    const again = await startCore({ connectionDir: folder, dataRoot: join(dir, "two") });
    expect((await call(again.port, "/whoami", { headers: auth(two.key) })).status).toBe(401);
    expect((await call(again.port, "/whoami", { headers: auth((await readFileIn(folder))!.key) })).status).toBe(200);
  });

  it("says so on Decks when the file can't be written", async () => {
    const blocked = join(dir, "a-file");
    await writeFile(blocked, "");
    const { ipc } = await startCore({ connectionDir: blocked });
    expect((await ipc.request("remote.get", {})).problem).toContain("Stream Deck and Loupedeck plugins can't find ShowSteward");
  });
});

describe("pairing a phone and its deck", () => {
  async function lanOn(): Promise<{ ipc: IpcClient<AppContract>; port: number; lanPort: number }> {
    const page = join(dir, "deck-page");
    await mkdir(join(page, "assets"), { recursive: true });
    await writeFile(join(page, "index.html"), "<!doctype html><title>ShowSteward deck</title>");
    await writeFile(join(page, "assets", "deck-1.js"), "console.log('deck')");
    await writeFile(join(dir, "secret.txt"), "not for phones");
    const { ipc, port } = await startCore({ deckPageDir: page });
    const on = await ipc.request("remote.setLan", { enabled: true });
    return { ipc, port, lanPort: on.lan.port! };
  }

  it("pairs only with a fresh, single-use code and the PC's Allow, and hands the key over once", async () => {
    const { ipc, port, lanPort } = await lanOn();
    const started = await ipc.request("remote.pairStart", {});
    expect(started.url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${lanPort}/pair#[A-Za-z0-9_-]{43}$`));
    expect(started.code).toMatch(/^\d{6}$/);
    const secret = started.url.split("#")[1]!;

    // Pairing is on the web deck's address only, from this network's pages only.
    expect((await post(port, "/pair/open", { code: secret })).status).toBe(401);
    expect((await post(lanPort, "/pair/open", { code: secret }, { Host: `evil.example:${lanPort}` })).status).toBe(403);
    expect((await post(lanPort, "/pair/open", { code: secret }, { Origin: "http://evil.example" })).status).toBe(403);
    expect((await call(lanPort, "/pair/open", { headers: { "User-Agent": PHONE } })).status).toBe(405);

    const opened = await post(lanPort, "/pair/open", { code: secret }, { Origin: `http://127.0.0.1:${lanPort}` });
    expect(opened.status).toBe(200);
    expect(opened.body.leftMs).toBeGreaterThan(100_000);
    expect(opened.body).toMatchObject({ check: expect.stringMatching(/^\d{4}$/) as unknown, name: "Pixel 8 · Chrome" });
    const request = opened.body.request as string;
    // Used once: neither the link nor the typed digits work again.
    expect((await post(lanPort, "/pair/open", { code: secret })).status).toBe(403);
    expect((await post(lanPort, "/pair/open", { code: started.code })).status).toBe(403);
    expect((await ipc.request("remote.get", {})).pairing.codeUsed).toBe(true);

    expect((await post(lanPort, "/pair/ask", { request })).body).toMatchObject({ status: "waiting" });
    const asking = (await ipc.request("remote.get", {})).pairing.asking;
    expect(asking).toEqual([
      { id: expect.stringMatching(/^[0-9a-f]{16}$/) as unknown, name: "Pixel 8 · Chrome", check: opened.body.check, expiresAt: expect.any(Number) as unknown },
    ]);
    const waiting = await post(lanPort, "/pair/status", { request });
    expect(waiting.body).toMatchObject({ status: "waiting" });
    expect(waiting.body).not.toHaveProperty("token");

    const after = await ipc.request("remote.pairAnswer", { id: asking[0]!.id, allow: true });
    expect(after.clients.find((c) => c.kind === "device")).toMatchObject({ name: "Pixel 8 · Chrome", scopes: ["look", "control", "moderate"] });
    const allowed = await post(lanPort, "/pair/status", { request });
    expect(allowed.body).toMatchObject({ status: "allowed", name: "Pixel 8 · Chrome", token: expect.stringMatching(/^ssr_/) as unknown });
    expect((await post(lanPort, "/pair/status", { request })).body).toMatchObject({ status: "expired" });
    expect((await post(lanPort, "/pair/status", { request })).body).not.toHaveProperty("token");
    expect((await call(lanPort, "/deck", { headers: auth(allowed.body.token as string) })).status).toBe(200);
  });

  it("lets one address hold only so many connections open, and take calls again when they close", async () => {
    const { lanPort } = await lanOn();
    const open = async () => {
      const socket = connect(lanPort, "127.0.0.1");
      cleanup.push(() => socket.destroy());
      socket.on("error", () => undefined);
      await new Promise<void>((resolve) => socket.once("connect", resolve));
      return socket;
    };
    const held = [];
    for (let i = 0; i < MAX_LAN_CONNECTIONS_EACH; i++) held.push(await open());
    const over = await open();
    await new Promise<void>((resolve) => over.once("close", () => resolve()));
    expect(held.every((s) => !s.destroyed)).toBe(true);
    for (const socket of held) socket.destroy();
    await until(async () => expect((await call(lanPort, "/state").catch(() => null))?.status).toBe(401));
  });

  it("refuses a device after five wrong codes, and slows down an address that keeps guessing", async () => {
    const { ipc, lanPort } = await lanOn();
    const { code } = await ipc.request("remote.pairStart", {});
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await post(lanPort, "/pair/open", { code: wrong })).status).toBe(403);
    expect((await post(lanPort, "/pair/open", { code })).status).toBe(403);
    // Another device could still pair with it.
    expect((await ipc.request("remote.get", {})).pairing.codeExpiresAt).not.toBeNull();
    for (let i = 0; i < 14; i++) await post(lanPort, "/pair/open", { code: wrong });
    const slowed = await post(lanPort, "/pair/open", { code: wrong });
    expect(slowed.status).toBe(429);
  });

  it("lets a paired device press only the buttons on its deck, and its page's own controls", async () => {
    const { ipc, lanPort } = await lanOn();
    const { token: device } = await token(ipc, ["look", "control", "moderate"], "device");
    const { token: look } = await token(ipc, ["look"], "device");
    const press = (t: string, body: unknown) => post(lanPort, "/deck/press", body, auth(t));
    const pause = { action: "alerts.pause", input: {} };

    const deck = await call(lanPort, "/deck", { headers: auth(device) });
    expect(deck.body).toMatchObject({ device: "Test look control moderate", layouts: { phone: { columns: 3 }, tablet: { columns: 6 } } });
    expect((await call(lanPort, "/recent", { headers: auth(device) })).body).toMatchObject({ chat: [], events: [] });

    const paused = await press(device, { form: "phone", page: "main", slot: 0, shown: pause, on: true });
    expect(paused.status).toBe(200);
    expect(paused.body).toEqual({ ok: true, done: "Alerts paused" });
    // The same press again (a tap that seemed not to work) leaves them paused.
    expect((await press(device, { form: "phone", page: "main", slot: 0, shown: pause, on: true })).body).toEqual({
      ok: true,
      done: "Alerts are already paused",
    });
    // Nothing else: not an action by name, not a place with no button, not another page's controls.
    const direct = await run(lanPort, device, { action: "alerts.pause" });
    expect(direct.status).toBe(403);
    expect(direct.body.error?.message).toBe("A paired device presses the buttons on its deck, and nothing else.");
    expect((await press(device, { form: "phone", page: "main", slot: 40 })).status).toBe(422);
    expect((await press(device, { form: "phone", page: "main", control: "music.stream-volume", value: 90 })).status).toBe(422);
    expect((await press(device, { form: "phone", page: "main", slot: 0, input: { target: "x" } })).status).toBe(400);
    // The key's scopes still count: a look-only device can't press, and an ad asks first.
    expect((await press(look, { form: "phone", page: "main", slot: 0, shown: pause })).status).toBe(403);
    expect((await press(device, { form: "phone", page: "main", slot: 3, shown: { action: "twitch.ad", input: { value: 90 } } })).status).toBe(409);
    // A changed layout is the new truth at once.
    await ipc.request("deck.reset", { form: "phone" });
    const settings = await ipc.request("deck.get", {});
    const main = settings.phone.pages[0]!;
    await ipc.request("deck.set", {
      form: "phone",
      layout: { ...settings.phone, pages: [{ ...main, buttons: main.buttons.slice(1) }, ...settings.phone.pages.slice(1)] },
    });
    const moved = await press(device, { form: "phone", page: "main", slot: 0, shown: pause });
    expect(moved.status).toBe(422);
    expect(moved.body.error?.message).toContain("The deck has changed");
    expect((await press(device, { form: "phone", page: "main", slot: 0, shown: { action: "alerts.skip", input: {} } })).body).toEqual({
      ok: true,
      done: "No alert was playing",
    });
    await expect(ipc.request("deck.set", { form: "phone", layout: { ...settings.phone, columns: 6 } })).rejects.toThrow(
      "A phone deck has 2, 3 or 4 buttons across.",
    );
  });

  it("sets the panic button off, drops what is held and undoes it, only from a device that may moderate and has its panic key on", async () => {
    const { ipc, lanPort } = await lanOn();
    const { id, token: device } = await token(ipc, ["look", "control", "moderate"], "device");
    const { token: control } = await token(ipc, ["look", "control"], "device");
    const panic = (t: string, body: unknown) => post(lanPort, "/deck/panic", body, auth(t));
    const onDeck = async () =>
      (await call(lanPort, "/state", { headers: auth(device) })).body.panic as { phase: string; since: number | null; dropHeld: boolean; held: number | null };
    const hasKey = async () => (await call(lanPort, "/deck", { headers: auth(device) })).body.panicKey;
    const { settings } = await ipc.request("panic.get", {});
    // The steps ShowSteward does itself: there is no OBS and no Twitch here.
    await ipc.request("panic.saveSettings", {
      settings: { ...settings, steps: settings.steps.map((s) => ({ ...s, on: s.kind === "stop-alerts" || s.kind === "hide-overlay" })) },
    });

    // Refused, and nothing happens: no scope, nothing it knows, the key switched off.
    const unscoped = await panic(control, { do: "press" });
    expect(unscoped.status).toBe(403);
    expect(unscoped.body.error?.message).toBe("This key may not moderate.");
    expect((await panic(device, { do: "press", extra: 1 })).status).toBe(400);
    expect((await call(lanPort, "/deck/panic", { headers: auth(device) })).status).toBe(405);
    await ipc.request("remote.updateClient", { id, panicKey: false });
    expect(await hasKey()).toBe(false);
    const off = await panic(device, { do: "press" });
    expect(off.status).toBe(403);
    expect(off.body.error?.message).toContain("switched off for this device");
    expect((await onDeck()).phase).toBe("off");
    await ipc.request("remote.updateClient", { id, panicKey: true });
    expect(await hasKey()).toBe(true);

    expect((await panic(device, { do: "press" })).body).toEqual({ ok: true, done: "Panic is on" });
    await until(async () => expect(await onDeck()).toMatchObject({ phase: "on", since: expect.any(Number) as unknown, dropHeld: false, held: 0 }));
    expect((await ipc.request("panic.get", {})).from).toBe("deck");
    await panic(device, { do: "drop", on: true });
    expect((await onDeck()).dropHeld).toBe(true);
    await panic(device, { do: "drop", on: false });
    expect((await onDeck()).dropHeld).toBe(false);
    // Switched off while panic is on: that device can't undo it either.
    await ipc.request("remote.updateClient", { id, panicKey: false });
    expect((await panic(device, { do: "undo" })).status).toBe(403);
    expect((await onDeck()).phase).toBe("on");
    await ipc.request("remote.updateClient", { id, panicKey: true });
    expect((await panic(device, { do: "undo" })).body).toEqual({ ok: true, done: "Panic undone" });
    await until(async () => expect((await onDeck()).phase).toBe("undone"));
  });

  it("serves the web deck's page on the LAN listener only, with its CSP, and nothing outside its folder", async () => {
    const { port, lanPort } = await lanOn();
    const page = await raw(lanPort, "/pair");
    expect(page.status).toBe(200);
    expect(page.text).toContain("ShowSteward deck");
    expect(page.headers["content-security-policy"]).toBe(
      `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws://127.0.0.1:${lanPort}; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    );
    expect(page.headers["x-frame-options"]).toBe("DENY");
    expect(page.headers["referrer-policy"]).toBe("no-referrer");
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    expect((await raw(lanPort, "/assets/deck-1.js")).headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect((await raw(lanPort, "/assets/..%2F..%2Fsecret.txt")).status).toBe(404);
    expect((await raw(lanPort, "/assets/..")).status).toBe(404);
    expect((await raw(lanPort, "/assets/../../secret.txt")).text).not.toContain("not for phones");
    expect((await raw(lanPort, "/", { headers: { Host: `evil.example:${lanPort}` } })).status).toBe(403);
    expect((await raw(lanPort, "/", { method: "POST" })).status).toBe(405);
    expect((await raw(port, "/")).status).toBe(404);
    expect((await raw(port, "/pair")).status).toBe(404);
  });

  it("closes a paired device's feed on the LAN listener the moment it is revoked", async () => {
    const { ipc, lanPort } = await lanOn();
    const { id, token: device } = await token(ipc, ["look", "control"], "device");
    const opened = await feed(lanPort, { Host: `127.0.0.1:${lanPort}` }, ["showsteward.v1", `showsteward-token.${device}`]);
    if (!("ws" in opened)) throw new Error(`feed refused: ${opened.refused}`);
    const closed = new Promise<number>((resolve) => opened.ws.on("close", (code) => resolve(code)));
    await ipc.request("remote.revoke", { id });
    expect(await closed).toBe(4001);
    expect((await call(lanPort, "/deck", { headers: auth(device) })).status).toBe(401);
  });
});
