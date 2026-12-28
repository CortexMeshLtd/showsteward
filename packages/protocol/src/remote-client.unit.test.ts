/**
 * The typed Remote API client (remote-client.ts): what it sends, how it reads answers and refusals,
 * and the state feed. HTTP and the WebSocket are fakes; the Core's side is tested in
 * packages/core/src/remote-api/remote-api.int.test.ts.
 */
import { describe, expect, it } from "vitest";
import { REMOTE_PANIC_OFF } from "./panic.js";
import type { RemoteState } from "./remote-actions.js";
import {
  createRemoteApiClient,
  looksLikeRemoteToken,
  parseRemoteFeedMessage,
  RemoteApiError,
  type RemoteHttpRequest,
  type RemoteHttpResponse,
  type RemoteSocket,
  versionsDiffer,
} from "./remote-client.js";

const TOKEN = `ssr_${"x".repeat(43)}`;

const sampleState: RemoteState = {
  at: 1,
  stream: { live: true, startedAt: 1, viewers: null, nextAdAt: null },
  alerts: { paused: false, held: false, heldCount: 0, soundsMuted: false },
  music: {
    playing: true,
    title: null,
    artist: null,
    streamVolume: 40,
    listenVolume: 60,
    lowered: false,
    positionSec: 0,
    durationSec: 0,
    onStream: true,
    playlist: null,
  },
  obs: null,
  chat: null,
  shield: null,
  panic: REMOTE_PANIC_OFF,
  show: null,
  poll: null,
  prediction: null,
  readingAloud: false,
  readAloudPaused: false,
  overlay: null,
  counters: [],
  warnings: { count: 0, first: null },
  giveaway: null,
  mixer: null,
};

function fakeHttp(answer: (req: RemoteHttpRequest) => RemoteHttpResponse | Promise<RemoteHttpResponse>) {
  const sent: RemoteHttpRequest[] = [];
  return {
    sent,
    http: async (req: RemoteHttpRequest) => {
      sent.push(req);
      return answer(req);
    },
  };
}

const refusal = (status: number, code: string, message: string): RemoteHttpResponse => ({ status, body: { error: { code, message } } });

describe("requests", () => {
  it("sends the key as a bearer token to the loopback API and reads the answer", async () => {
    const { http, sent } = fakeHttp(() => ({ status: 200, body: { client: { name: "Stream Deck", kind: "app", scopes: ["look", "control", "teleport"] } } }));
    const client = createRemoteApiClient({ origin: "http://127.0.0.1:8318/", token: TOKEN, http });
    await expect(client.whoami()).resolves.toEqual({ name: "Stream Deck", kind: "app", scopes: ["look", "control"] });
    expect(sent[0]).toMatchObject({ method: "GET", url: "http://127.0.0.1:8318/api/v1/whoami", headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(sent[0]!.headers.Origin).toBeUndefined();
  });

  it("turns refusals and silence into errors with a code", async () => {
    const wrongKey = createRemoteApiClient({
      origin: "http://127.0.0.1:1",
      token: TOKEN,
      http: fakeHttp(() => refusal(401, "unauthorised", "Who are you?")).http,
    });
    await expect(wrongKey.state()).rejects.toMatchObject({ code: "unauthorised", status: 401 });

    const closed = createRemoteApiClient({ origin: "http://127.0.0.1:1", token: TOKEN, http: () => Promise.reject(new Error("ECONNREFUSED")) });
    await expect(closed.whoami()).rejects.toMatchObject({ code: "unreachable", status: 0 });

    // A late answer is not a lost ShowSteward: the action may still happen.
    const late = createRemoteApiClient({
      origin: "http://127.0.0.1:1",
      token: TOKEN,
      http: () => Promise.reject(Object.assign(new Error("too slow"), { name: "TimeoutError" })),
    });
    await expect(late.run({ action: "twitch.clip" })).rejects.toMatchObject({
      code: "timeout",
      message: expect.stringContaining("may still happen") as string,
    });

    // An answer of the wrong shape is never acted on.
    const odd = createRemoteApiClient({ origin: "http://127.0.0.1:1", token: TOKEN, http: fakeHttp(() => ({ status: 200, body: { music: "loud" } })).http });
    const error = await odd.state().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RemoteApiError);
    expect(error).toMatchObject({ code: "unexpected" });
  });

  it("runs actions: a refusal is an answer, a missing scope is an error, a broken button never leaves the PC", async () => {
    const { http, sent } = fakeHttp((req) => {
      const body = JSON.parse(req.body ?? "{}") as { action: string; confirmed?: boolean };
      if (body.action === "twitch.ad" && !body.confirmed) return refusal(409, "needs-confirm", "Running an ad asks first.");
      if (body.action === "music.playlist") return refusal(422, "failed", "That playlist has been deleted. Choose another.");
      if (body.action === "chat.slow") return refusal(403, "forbidden", 'This key can\'t "Moderate".');
      return { status: 200, body: { ok: true, done: "Done" } };
    });
    const client = createRemoteApiClient({ origin: "http://127.0.0.1:1", token: TOKEN, http });

    await expect(client.run({ action: "alerts.skip" })).resolves.toEqual({ ok: true, done: "Done" });
    expect(sent.at(-1)).toMatchObject({ method: "POST", url: "http://127.0.0.1:1/api/v1/actions/run", headers: { "Content-Type": "application/json" } });
    expect(JSON.parse(sent.at(-1)!.body!)).toEqual({ action: "alerts.skip", input: {} });

    await expect(client.run({ action: "twitch.ad", input: { value: 90 } })).resolves.toEqual({
      ok: false,
      reason: "Running an ad asks first.",
      needsConfirm: true,
    });
    await expect(client.run({ action: "music.playlist", input: { target: "p1" } })).resolves.toEqual({
      ok: false,
      reason: "That playlist has been deleted. Choose another.",
    });
    await expect(client.run({ action: "chat.slow" })).rejects.toMatchObject({ code: "forbidden" });

    const before = sent.length;
    await expect(client.run({ action: "obs.scene", input: { target: "" } })).resolves.toMatchObject({ ok: false });
    expect(sent.length).toBe(before);
  });

  it("knows a key when it sees one", () => {
    expect(looksLikeRemoteToken(TOKEN)).toBe(true);
    expect(looksLikeRemoteToken("https://showsteward.com")).toBe(false);
    expect(looksLikeRemoteToken("ssr_short")).toBe(false);
  });
});

describe("the state feed", () => {
  it("opens the feed with the key as a subprotocol, passes on what it understands, and closes", () => {
    let opened: { url: string; protocols: string[] } | null = null;
    let closedWith: number | undefined;
    const socket: RemoteSocket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      close: (code) => {
        closedWith = code;
      },
    };
    const client = createRemoteApiClient({
      origin: "http://127.0.0.1:8318",
      token: TOKEN,
      http: () => Promise.reject(new Error("unused")),
      socket: (url, protocols) => {
        opened = { url, protocols };
        return socket;
      },
    });
    const events: string[] = [];
    const closes: number[] = [];
    const close = client.feed({ onEvent: (e) => events.push(e.type), onClose: (code) => closes.push(code) });
    expect(opened).toEqual({ url: "ws://127.0.0.1:8318/api/v1/feed", protocols: ["showsteward.v1", `showsteward-token.${TOKEN}`] });

    socket.onmessage!({ data: JSON.stringify({ type: "hello", client: { name: "Stream Deck", scopes: ["look"] }, version: 1 }) });
    socket.onmessage!({ data: JSON.stringify({ type: "state", state: sampleState }) });
    socket.onmessage!({ data: JSON.stringify({ type: "state", state: { at: "soon" } }) });
    socket.onmessage!({ data: "not json" });
    expect(events).toEqual(["hello", "state"]);

    socket.onclose!({ code: 4001, reason: "revoked" });
    expect(closes).toEqual([4001]);
    close();
    expect(closedWith).toBeUndefined();

    // Closed from this end while it is open: nothing that still comes is passed on.
    const closeOpen = client.feed({ onEvent: (e) => events.push(e.type), onClose: (code) => closes.push(code) });
    closeOpen();
    expect(closedWith).toBe(1000);
    socket.onmessage!({ data: JSON.stringify({ type: "state", state: sampleState }) });
    socket.onclose!({ code: 1000, reason: "done" });
    expect([events, closes]).toEqual([["hello", "state"], [4001]]);
  });

  it("reads feed messages, and ignores what it doesn't know", () => {
    expect(parseRemoteFeedMessage(JSON.stringify({ type: "revoked" }))).toEqual({ type: "revoked" });
    expect(parseRemoteFeedMessage(JSON.stringify({ type: "hello", client: { name: "x", scopes: ["look"] }, version: 2 }))).toEqual({
      type: "hello",
      client: { name: "x", scopes: ["look"] },
      version: 2,
    });
    expect([versionsDiffer(1), versionsDiffer(2), versionsDiffer(0)]).toEqual([null, "plugin", "showsteward"]);
    expect(parseRemoteFeedMessage(JSON.stringify({ type: "beat" }))).toEqual({ type: "beat" });
    expect(parseRemoteFeedMessage(JSON.stringify({ type: "confetti" }))).toBeNull();
    expect(parseRemoteFeedMessage(new Uint8Array([1, 2]))).toBeNull();
  });
});
