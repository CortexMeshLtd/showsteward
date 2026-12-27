import { PROTOCOL_VERSION, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { fakeSockets, fakeTimers } from "../testing/fakes.js";
import { createFeedClient, type StatusFields } from "./feed-client.js";

const hello = { kind: "hello", protocolVersion: PROTOCOL_VERSION };
const follow = { id: "e1", type: "twitch.follow", timestamp: 1, source: "twitch", payload: { user: "sam" } };

function setup(status: StatusFields = { fps: 0, visible: true, errors: [] }) {
  const timers = fakeTimers();
  const sockets = fakeSockets();
  const log = { states: [] as unknown[], events: [] as StreamEvent[], ignored: [] as string[], noState: 0, mismatch: [] as number[] };
  const client = createFeedClient({
    url: "ws://127.0.0.1:7420/feed",
    overlay: "overlay",
    openSocket: sockets.open,
    timers,
    onState: (s) => log.states.push(s),
    onEvent: (e) => log.events.push(e),
    onNoState: () => log.noState++,
    onIgnored: (r) => log.ignored.push(r),
    onVersionMismatch: (v) => log.mismatch.push(v),
    status: () => status,
  });
  client.start();
  return { timers, sockets, client, log };
}

const kinds = (sent: unknown[]) => sent.map((m) => (m as { kind: string }).kind);

describe("feed client", () => {
  it("answers hello with ready, then passes on state and events; idle, only the keepalive timer runs", () => {
    const { timers, sockets, client, log } = setup();
    const socket = sockets.last();
    socket.receive(hello);
    expect(socket.sent[0]).toEqual({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" });
    expect(client.connection()).toBe("ready");
    socket.receive({ kind: "state", state: { layout: 1 } });
    socket.receive({ kind: "event", event: follow });
    expect(log.states).toEqual([{ layout: 1 }]);
    expect(log.events.map((e) => e.type)).toEqual(["twitch.follow"]);

    expect(timers.pending()).toBe(1);
    timers.advance(30_000);
    expect(kinds(socket.sent)).toEqual(["ready", "status", "status"]);
    expect(timers.pending()).toBe(1);
  });

  it("says where the page's sound goes with every state, before it, and nowhere once ShowSteward closes; a crash changes nothing (decision 81)", () => {
    const sockets = fakeSockets();
    const timers = fakeTimers();
    const said: unknown[] = [];
    const client = createFeedClient({
      url: "ws://x/feed",
      overlay: "overlay",
      openSocket: sockets.open,
      timers,
      onState: (state) => said.push(state),
      onEvent: () => undefined,
      onMixer: (link) => said.push(link),
      status: () => ({ fps: 0, visible: true, errors: [] }),
    });
    client.start();
    const link = { url: "ws://127.0.0.1:1/sound/in/alerts?key=k" };
    sockets.last().receive(hello);
    sockets.last().receive({ kind: "state", state: "a", mixer: link });
    sockets.last().receive({ kind: "state", state: "b" }); // a Core that has no mixer, or it is off
    sockets.last().receive({ kind: "state", state: "c", mixer: link });
    expect(said.splice(0)).toEqual([link, "a", null, "b", link, "c"]);
    sockets.last().drop();
    expect(said).toEqual([]);
    timers.advance(500);
    sockets.last().receive(hello);
    sockets.last().drop(1001);
    expect(said).toEqual([null]);
    client.stop();
  });

  it("reconnects with growing back-off after the feed drops, and resyncs from the state sent after ready", () => {
    const { timers, sockets, client, log } = setup();
    sockets.last().receive(hello);
    sockets.last().receive({ kind: "state", state: "before" });

    sockets.last().drop();
    expect(client.connection()).toBe("disconnected");
    timers.advance(499);
    expect(sockets.all).toHaveLength(1);
    timers.advance(1);
    expect(sockets.all).toHaveLength(2);

    sockets.last().drop(); // Core still down
    timers.advance(999);
    expect(sockets.all).toHaveLength(2);
    timers.advance(1);
    expect(sockets.all).toHaveLength(3);

    const socket = sockets.last();
    socket.receive(hello);
    expect(kinds(socket.sent)[0]).toBe("ready");
    socket.receive({ kind: "state", state: "after" });
    expect(log.states).toEqual(["before", "after"]);

    // Back-off starts again from the bottom once connected.
    socket.drop();
    timers.advance(500);
    expect(sockets.all).toHaveLength(4);
  });

  it("reports no state when none follows ready, so the page can clear stale content", () => {
    const { timers, sockets, log } = setup();
    sockets.last().receive(hello);
    timers.advance(2_999);
    expect(log.noState).toBe(0);
    timers.advance(1);
    expect(log.noState).toBe(1);
  });

  it("ignores malformed, unknown and binary messages, and anything before ready, without dropping the feed", () => {
    const { sockets, client, log } = setup();
    const socket = sockets.last();
    socket.receive({ kind: "state", state: "too early" });
    socket.receive(hello);
    socket.receive("{not json");
    socket.receive({ kind: "command", run: "rm -rf" });
    socket.receive({ kind: "event", event: { type: "no id" } });
    socket.receive(hello);
    socket.receiveRaw(new Uint8Array([1, 2, 3]));
    expect(log.states).toEqual([]);
    expect(log.events).toEqual([]);
    expect(log.ignored).toHaveLength(6);
    expect(socket.closed).toBe(false);
    expect(client.connection()).toBe("ready");
  });

  it("keeps status reports within the hub's limits and at most one a second", () => {
    const errors = Array.from({ length: 30 }, (_, i) => `${i}`.padEnd(900, "x"));
    const { timers, sockets, client } = setup({ fps: 2000.4, visible: false, errors });
    const socket = sockets.last();
    socket.receive(hello);
    client.reportStatus();
    client.reportStatus();
    expect(kinds(socket.sent)).toEqual(["ready", "status"]);
    timers.advance(1000);
    expect(kinds(socket.sent)).toEqual(["ready", "status", "status"]);
    const status = socket.sent[1] as StatusFields;
    expect(status.fps).toBe(1000);
    expect(status.errors).toHaveLength(20);
    expect(status.errors[0]).toHaveLength(500);
    expect(status.errors[19]?.startsWith("29")).toBe(true);
  });

  it("does not send ready to a server on another protocol version, and retries slowly", () => {
    const { timers, sockets, log } = setup();
    sockets.last().receive({ kind: "hello", protocolVersion: PROTOCOL_VERSION + 1 });
    expect(sockets.last().sent).toEqual([]);
    expect(log.mismatch).toEqual([PROTOCOL_VERSION + 1]);
    timers.advance(4_999);
    expect(sockets.all).toHaveLength(1);
    timers.advance(1);
    expect(sockets.all).toHaveLength(2);
  });

  it("gives up on a connection that never says hello, and stops cleanly", () => {
    const { timers, sockets, client } = setup();
    timers.advance(5_000);
    expect(sockets.all[0]?.closed).toBe(true);
    timers.advance(500);
    expect(sockets.all).toHaveLength(2);
    client.stop();
    expect(sockets.last().closed).toBe(true);
    expect(timers.pending()).toBe(0);
    timers.advance(60_000);
    expect(sockets.all).toHaveLength(2);
  });
});
