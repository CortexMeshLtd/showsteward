/**
 * The plugin's connection to ShowSteward (connection.ts) with a fake Remote API: connecting by
 * itself, ShowSteward restarting with a new port and key, a key refused, a newer copy of
 * ShowSteward, and presses. Also the connection file it reads (endpoint.ts).
 */
import {
  PANIC_HOLD_MS,
  REMOTE_LATE_WORDS,
  remoteAction,
  type LocalConnection,
  type RemoteActionCallInput,
  type RemoteHttpRequest,
  type RemoteHttpResponse,
  type RemoteSocket,
  REMOTE_PANIC_OFF,
  type RemoteState,
} from "@showsteward/protocol";
import type { DialAction, KeyAction } from "@elgato/streamdeck";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUSY, BUSY_MS, Connection, MESSAGES, OLD_SHOWSTEWARD, RETRY_MS } from "./connection.js";
import { hardwareReport } from "./hardware.js";
import { Deck, DIAL_SEND_MS, LET_GO_AGAIN_MS, type JsonObject } from "./deck.js";
import { connectionFolder, readConnection } from "./endpoint.js";

const KEY = `ssr_${"k".repeat(43)}`;
const NEW_KEY = `ssr_${"n".repeat(43)}`;
const STATE: RemoteState = {
  at: 1,
  stream: { live: true, startedAt: 1, viewers: null, nextAdAt: null },
  alerts: { paused: true, held: false, heldCount: 0, soundsMuted: false },
  music: {
    playing: false,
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
  counters: [{ id: "deaths", name: "Deaths", value: 7 }],
  warnings: { count: 0, first: null },
  giveaway: null,
  mixer: null,
};

/** A fake ShowSteward: `file` is its connection file, `up` whether it answers, `key` the key it takes. */
function setup() {
  const world = {
    up: true,
    file: { pid: 1, port: 8318, key: KEY } as LocalConnection | null,
    key: KEY,
    busy: false,
    slow: false,
    requests: [] as RemoteHttpRequest[],
    sockets: [] as (RemoteSocket & { url: string; protocols: string[]; closed: boolean })[],
    timers: [] as { fn: () => void; ms: number; done: boolean }[],
  };
  const answer = (req: RemoteHttpRequest): RemoteHttpResponse => {
    world.requests.push(req);
    if (!world.up) throw new Error("ECONNREFUSED");
    if (world.slow) throw Object.assign(new Error("too slow"), { name: "TimeoutError" });
    if (world.busy) return { status: 429, body: { error: { code: "too-many-requests", message: "Wait." } } };
    if (req.headers.Authorization !== `Bearer ${world.key}`) return { status: 401, body: { error: { code: "unauthorised", message: "No." } } };
    if (req.url.endsWith("/whoami")) return { status: 200, body: { client: { name: "Stream Deck", kind: "app", scopes: ["look", "control", "moderate"] } } };
    if (req.url.endsWith("/actions/run")) return { status: 200, body: { ok: true, done: "Alerts paused" } };
    if (req.url.endsWith("/app/hardware")) return { status: 200, body: { ok: true } };
    return { status: 404, body: { error: { code: "not-found", message: "Not found." } } };
  };
  const http = (req: RemoteHttpRequest): Promise<RemoteHttpResponse> => {
    try {
      return Promise.resolve(answer(req));
    } catch (err) {
      return Promise.reject(err as Error);
    }
  };
  const connection = new Connection({
    find: () => Promise.resolve(world.file),
    app: "stream-deck.0.2.0.0",
    http,
    socket: (url, protocols) => {
      const s = { url, protocols, closed: false, onopen: null, onmessage: null, onclose: null, onerror: null, close: () => (s.closed = true) };
      world.sockets.push(s);
      return s;
    },
    setTimer: (fn, ms) => {
      const t = { fn, ms, done: false };
      world.timers.push(t);
      return t;
    },
    clearTimer: (t) => ((t as { done: boolean }).done = true),
    now: () => 0,
  });
  /** Every answer that is ready has been taken in: one turn of the event loop. */
  const settle = () => new Promise((r) => setImmediate(r));
  /** Runs the timers that are due (all of them: time is not modelled beyond their order). */
  const tick = async () => {
    for (const t of world.timers.splice(0)) if (!t.done) t.fn();
    await settle();
  };
  const sendState = (state: RemoteState = STATE) => world.sockets.at(-1)!.onmessage!({ data: JSON.stringify({ type: "state", state }) });
  return { world, connection, settle, tick, sendState };
}

describe("S-21: which Stream Decks are plugged in", () => {
  it("names each connected device by its SDK type and counts the ShowSteward keys it shows", () => {
    expect(
      hardwareReport([
        { id: "a", type: 7, isConnected: true, keys: 14 },
        { id: "b", type: 1, isConnected: false, keys: 3 },
        { id: "c", type: 99, isConnected: true, keys: 0 },
      ]),
    ).toEqual({
      devices: [
        { model: "Stream Deck +", keys: 14 },
        { model: "Stream Deck", keys: 0 },
      ],
    });
  });

  it("tells ShowSteward once a connection is made, and again only when it changes or after a new connection", async () => {
    const { world, connection, settle, tick, sendState } = setup();
    const sent = () => world.requests.filter((r) => r.url.endsWith("/app/hardware")).map((r) => JSON.parse(r.body!) as unknown);
    const report = { devices: [{ model: "Stream Deck +", keys: 14 }] };
    await connection.hardware(report);
    expect(sent()).toEqual([]);
    connection.start();
    await settle();
    sendState();
    await connection.hardware(report);
    await connection.hardware(report);
    expect(sent()).toEqual([report]);
    const none = { devices: [] };
    await connection.hardware(none);
    expect(sent()).toEqual([report, none]);

    // ShowSteward restarts, and knows of none until it is told: the same report goes again, once.
    world.sockets.at(-1)!.onclose!({ code: 1006, reason: "" });
    await tick();
    sendState();
    await connection.hardware(none);
    await connection.hardware(none);
    expect(sent()).toEqual([report, none, none]);
  });
});

describe("connecting", () => {
  it("connects by itself, says which app it is, opens the feed and shows the state", async () => {
    const { world, connection, settle, sendState } = setup();
    let changes = 0;
    connection.onChange(() => changes++);
    connection.start();
    await settle();
    expect(world.requests[0]).toMatchObject({
      url: "http://127.0.0.1:8318/api/v1/whoami",
      headers: { Authorization: `Bearer ${KEY}`, "ShowSteward-App": "stream-deck.0.2.0.0" },
    });
    expect(world.sockets).toHaveLength(1);
    expect(world.sockets[0]!.protocols).toEqual(["showsteward.v1", `showsteward-token.${KEY}`, "showsteward-app.stream-deck.0.2.0.0"]);
    sendState();
    expect(connection.status).toEqual({ kind: "connected", message: MESSAGES.connected });
    expect(connection.state?.counters?.[0]?.value).toBe(7);
    expect(changes).toBeGreaterThan(0);
  });

  it("looks again every 2 seconds while ShowSteward isn't running, and comes back with the new port and key when it restarts", async () => {
    const { world, connection, settle, tick, sendState } = setup();
    world.file = null;
    connection.start();
    await settle();
    expect(connection.status.kind).toBe("offline");
    expect(world.requests).toHaveLength(0);
    expect(world.timers.at(-1)!.ms).toBe(RETRY_MS);

    world.file = { pid: 1, port: 8318, key: KEY };
    await tick();
    sendState();
    expect(connection.status.kind).toBe("connected");

    // ShowSteward restarts: the keys go dark, then it is found where it is now.
    world.sockets.at(-1)!.onclose!({ code: 1006, reason: "" });
    expect(connection.state).toBeNull();
    expect(connection.status.kind).toBe("offline");
    world.file = { pid: 2, port: 8319, key: NEW_KEY };
    world.key = NEW_KEY;
    await tick();
    sendState();
    expect(connection.status.kind).toBe("connected");
    expect(world.sockets.at(-1)!.url).toBe("ws://127.0.0.1:8319/api/v1/feed");
  });

  it("never asks twice with a refused key, so it can't run into the limit on wrong keys; a new file connects", async () => {
    const { world, connection, settle, tick, sendState } = setup();
    world.key = NEW_KEY;
    connection.start();
    await settle();
    await tick();
    await tick();
    expect(world.requests).toHaveLength(1);
    expect(connection.status).toEqual({ kind: "refused", message: MESSAGES.refused });
    await expect(connection.run({ action: "alerts.pause" })).resolves.toEqual({ ok: false, reason: MESSAGES.refused });

    world.file = { pid: 2, port: 8318, key: NEW_KEY };
    await tick();
    sendState();
    expect(connection.status.kind).toBe("connected");
  });

  it("waits a minute when ShowSteward says too many wrong keys", async () => {
    const { world, connection, settle } = setup();
    world.busy = true;
    connection.start();
    await settle();
    expect(connection.status).toEqual({ kind: "refused", message: BUSY });
    expect(world.timers.at(-1)!.ms).toBe(BUSY_MS);
  });

  it("follows a copy of ShowSteward started since, and stays put while the file is the same or gone", async () => {
    const { world, connection, settle, tick, sendState } = setup();
    connection.start();
    await settle();
    sendState();
    await tick();
    world.file = null;
    await tick();
    expect(world.sockets).toHaveLength(1);
    expect(connection.status.kind).toBe("connected");

    world.file = { pid: 2, port: 8319, key: NEW_KEY };
    world.key = NEW_KEY;
    await tick();
    expect(world.sockets[0]!.closed).toBe(true);
    expect(world.sockets.at(-1)!.url).toBe("ws://127.0.0.1:8319/api/v1/feed");
    sendState();
    expect(connection.status.kind).toBe("connected");
  });
});

describe("pressing", () => {
  it("runs actions through the Remote API and says why when it can't", async () => {
    const { world, connection, settle, sendState } = setup();
    connection.start();
    await settle();
    sendState();
    await expect(connection.run({ action: "alerts.pause" })).resolves.toEqual({ ok: true, done: "Alerts paused" });

    // One press that gets no answer is one press: the keys stay lit, and nothing connects again.
    world.slow = true;
    await expect(connection.run({ action: "twitch.clip" })).resolves.toEqual({ ok: false, reason: REMOTE_LATE_WORDS });
    world.up = false;
    await expect(connection.run({ action: "alerts.pause" })).resolves.toMatchObject({ ok: false });
    expect(connection.status.kind).toBe("connected");
    expect(world.sockets).toHaveLength(1);
    // The feed closing is what says ShowSteward has gone.
    world.sockets[0]!.onclose!({ code: 1006, reason: "" });
    expect(connection.status.kind).toBe("offline");
  });

  it("lights what it understands, and says which to update when ShowSteward and the plugin can't work together", async () => {
    const { world, connection, settle, tick, sendState } = setup();
    connection.start();
    await settle();
    sendState({ ...STATE, prediction: { status: "under-review", question: "Win?" } as never });
    expect(connection.state).toMatchObject({ alerts: { paused: true }, prediction: null });

    const hello = (version: number) =>
      world.sockets.at(-1)!.onmessage!({ data: JSON.stringify({ type: "hello", client: { name: "x", scopes: [] }, version }) });
    hello(99);
    expect(connection.status).toEqual({ kind: "update", message: MESSAGES.update });
    await tick();
    // Not asked again until ShowSteward starts again (with a new file).
    expect(world.sockets).toHaveLength(1);
    world.file = { pid: 2, port: 8318, key: KEY };
    world.file.port = 8319;
    await tick();
    hello(0);
    expect(connection.status).toEqual({ kind: "update", message: OLD_SHOWSTEWARD });
  });
});

describe("a key held down", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is let go when the key goes from the deck, after the press has been answered, and tried again if that fails", async () => {
    const calls: RemoteActionCallInput[] = [];
    let answer: (() => void) | null = null;
    let failures = 1;
    const connection = {
      status: { kind: "connected", message: "" },
      state: STATE,
      run: (call: RemoteActionCallInput) => {
        calls.push(call);
        if (call.down) return new Promise((resolve) => (answer = () => resolve({ ok: true, done: "Music lowered" })));
        return Promise.resolve(failures-- > 0 ? { ok: false, reason: "busy" } : { ok: true, done: "Music back up" });
      },
    } as unknown as Connection;
    const deck = new Deck({ connection, inspector: { currentId: () => undefined, send: () => Promise.resolve() }, log: () => undefined });
    const key = {
      id: "k1",
      isKey: () => true,
      isDial: () => false,
      setState: () => Promise.resolve(),
      setImage: () => Promise.resolve(),
      setTitle: () => Promise.resolve(),
      showAlert: () => Promise.resolve(),
      showOk: () => Promise.resolve(),
    } as unknown as KeyAction<JsonObject>;
    deck.appear(remoteAction("music.lower")!, key, {});
    void deck.keyDown(key, { isInMultiAction: false } as never);
    deck.disappear("k1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toEqual([{ action: "music.lower", input: {}, down: true }]);
    answer!();
    await vi.advanceTimersByTimeAsync(LET_GO_AGAIN_MS - 1);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(3);
    expect(calls.slice(1).map((c) => c.down)).toEqual([false, false]);

    // A toggle asks for the other way from what its key shows (alerts are paused).
    deck.appear(remoteAction("alerts.pause")!, key, {});
    await deck.keyDown(key, { isInMultiAction: false } as never);
    expect(calls.at(-1)).toEqual({ action: "alerts.pause", input: {}, on: false });

    // The panic key is held for a second: a tap does nothing, and it goes off while still held.
    const before = calls.length;
    deck.appear(remoteAction("panic.press")!, key, {});
    await deck.keyDown(key, { isInMultiAction: false } as never);
    await deck.keyUp(key);
    await deck.keyDown(key, { isInMultiAction: false } as never);
    await vi.advanceTimersByTimeAsync(PANIC_HOLD_MS - 1);
    expect(calls).toHaveLength(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)).toEqual({ action: "panic.press", input: {}, confirmed: true });
    await deck.keyUp(key);
    expect(calls).toHaveLength(before + 1);
  });
});

describe("a dial for one of the mixer's sounds (decision 81)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("sends the level it was turned to with its sound, and mutes or unmutes that sound when pressed", async () => {
    const calls: RemoteActionCallInput[] = [];
    const alerts: string[] = [];
    const shown: Record<string, unknown>[] = [];
    const mixer = { on: true, channels: [{ id: "game", name: "Game", icon: "monitor", volume: 60, muted: false, ears: { volume: 90, muted: true } }] };
    const connection = {
      status: { kind: "connected", message: "" },
      state: { ...STATE, mixer } as RemoteState,
      run: (call: RemoteActionCallInput) => {
        calls.push(call);
        return Promise.resolve({ ok: true, done: "Game volume 66" });
      },
    };
    const deck = new Deck({
      connection: connection as unknown as Connection,
      inspector: { currentId: () => undefined, send: () => Promise.resolve() },
      log: () => undefined,
    });
    const dial = (id: string) =>
      ({
        id,
        isKey: () => false,
        isDial: () => true,
        setFeedback: (feedback: Record<string, unknown>) => {
          shown.push(feedback);
          return Promise.resolve();
        },
        showAlert: () => {
          alerts.push(id);
          return Promise.resolve();
        },
      }) as unknown as DialAction<JsonObject>;
    const stream = dial("d1");
    deck.appear(remoteAction("mixer.volume")!, stream, { target: "game" });
    expect(shown.at(-1)).toMatchObject({ title: "Game", value: "60%", indicator: { value: 60 } });
    deck.rotate(stream, 1);
    deck.rotate(stream, 2);
    await vi.advanceTimersByTimeAsync(DIAL_SEND_MS);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ action: "mixer.volume", input: { target: "game", value: 66 } });
    await deck.dialPush(stream);
    expect(calls[1]).toEqual({ action: "mixer.mute", input: { target: "game" }, on: true });
    const ears = dial("d2");
    deck.appear(remoteAction("mixer.ears-volume")!, ears, { target: "game" });
    await deck.dialPush(ears);
    expect(calls[2]).toEqual({ action: "mixer.ears-mute", input: { target: "game" }, on: false });

    // Off, it can't be turned, and the dial says so.
    connection.state = { ...STATE, mixer: { ...mixer, on: false } };
    deck.rotate(stream, 1);
    expect(alerts).toEqual(["d1"]);
    deck.disappear("d1");
    deck.disappear("d2");
    expect(calls).toHaveLength(3);
  });
});

describe("finding ShowSteward", () => {
  const deps = (files: Record<string, string>, env: Record<string, string> = {}, platform = "win32") => ({
    env: { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local", ...env },
    platform,
    home: "/home/me",
    readFile: (file: string) => (file in files ? Promise.resolve(files[file]!) : Promise.reject(new Error("ENOENT"))),
    isRunning: (pid: number) => pid === 42,
  });

  it("looks in the user's own folder, whichever data folder ShowSteward uses, or where tests say", () => {
    expect(connectionFolder(deps({})).replace(/\\/g, "/")).toMatch(/AppData\/Local\/ShowSteward$/);
    expect(connectionFolder(deps({}, {}, "darwin")).replace(/\\/g, "/")).toMatch(/\/home\/me\/Library\/Application Support\/ShowSteward$/);
    expect(connectionFolder(deps({}, { SHOWSTEWARD_CONNECTION_DIR: "/tmp/x", SHOWSTEWARD_DATA_DIR: "/data" }))).toBe(path.resolve("/tmp/x"));
  });

  it("reads the port and key, and takes a missing, broken or stale file as not running", async () => {
    const file = path.join(connectionFolder(deps({})), "local-connection.json");
    const connection = { pid: 42, port: 8319, key: KEY };
    await expect(readConnection(deps({ [file]: JSON.stringify(connection) }))).resolves.toEqual(connection);
    await expect(readConnection(deps({ [file]: JSON.stringify({ ...connection, pid: 43 }) }))).resolves.toBeNull();
    await expect(readConnection(deps({ [file]: JSON.stringify({ ...connection, key: "ssr_short" }) }))).resolves.toBeNull();
    await expect(readConnection(deps({ [file]: "{not json" }))).resolves.toBeNull();
    await expect(readConnection(deps({}))).resolves.toBeNull();
  });
});
