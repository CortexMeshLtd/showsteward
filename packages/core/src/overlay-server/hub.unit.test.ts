import {
  LOOK_CHAT_START,
  LOOK_PREVIEW_OVERLAY,
  OVERLAY_MAX_OUTBOUND_BYTES,
  chatMessagePayloadForOverlaySchema,
  PROTOCOL_VERSION,
  READ_ALOUD_FEED_EVENTS,
  REPLAY_FEED_EVENTS,
  type StreamEvent,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createHub, type PageSocket } from "./hub.js";

class FakeSocket implements PageSocket {
  sent: unknown[] = [];
  bufferedAmount = 0;
  pings = 0;
  closedWith: { code: number; reason: string } | null = null;
  terminated = false;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  ping() {
    this.pings++;
  }
  close(code: number, reason: string) {
    this.closedWith = { code, reason };
  }
  terminate() {
    this.terminated = true;
  }
  get dropped() {
    return this.terminated || this.closedWith !== null;
  }
}

/** A page of ShowSteward's own in OBS. */
const OURS = { obs: true, keyed: true };

function setup() {
  let now = Date.parse("2026-12-17T12:00:00Z");
  const clock = { now: () => new Date(now) };
  const hub = createHub({ clock, logger: silentLogger, maxBufferedBytes: 1000, readyTimeoutMs: 10_000 });
  const connect = (overlay?: string) => {
    const socket = new FakeSocket();
    const handle = hub.attach(socket, OURS);
    if (overlay) handle.message(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay }));
    return { socket, handle };
  };
  return { hub, connect, advance: (ms: number) => (now += ms) };
}

const event: StreamEvent = { id: "e1", type: "twitch.follow", timestamp: 1, source: "twitch", payload: { user: "Alex" } };

describe("overlay hub", () => {
  it("writes each problem a page reports to the log once, however often it says it or reloads (REL-11)", () => {
    const warned: unknown[] = [];
    const logger = { ...silentLogger, warn: (_message: string, fields?: unknown) => void warned.push(fields) };
    const hub = createHub({ clock: { now: () => new Date(0) }, logger, maxBufferedBytes: 1000, readyTimeoutMs: 10_000 });
    const page = () => {
      const handle = hub.attach(new FakeSocket(), OURS);
      handle.message(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "main" }));
      return (...errors: string[]) => handle.message(JSON.stringify({ kind: "status", fps: 60, visible: true, errors }));
    };
    const first = page();
    first("Widget A stopped");
    first("Widget A stopped", "A sound could not play");
    page()("Widget A stopped");
    expect(warned).toEqual([
      { page: 1, overlay: "main", problem: "Widget A stopped" },
      { page: 1, overlay: "main", problem: "A sound could not play" },
    ]);
  });

  it("names the overlay page build it serves in each hello, read again for each page, so a page running old code reloads", () => {
    const clock = { now: () => new Date(0) };
    let build: string | null = "d41239e5f2f0409f";
    const hub = createHub({ clock, logger: silentLogger, maxBufferedBytes: 1000, readyTimeoutMs: 10_000, pageBuild: () => build });
    const hello = () => {
      const socket = new FakeSocket();
      hub.attach(socket, OURS);
      return socket.sent[0];
    };
    expect(hello()).toEqual({ kind: "hello", protocolVersion: PROTOCOL_VERSION, pageBuild: "d41239e5f2f0409f" });
    build = "0a1b2c3d4e5f6789"; // the page was rebuilt while the Core ran
    expect(hello()).toEqual({ kind: "hello", protocolVersion: PROTOCOL_VERSION, pageBuild: "0a1b2c3d4e5f6789" });
    // No build file, or something that is not a build id: no build is named.
    for (const missing of [null, "Not A Build!"]) {
      build = missing;
      expect(hello()).toEqual({ kind: "hello", protocolVersion: PROTOCOL_VERSION });
    }
  });

  it("names its run in each hello, and tells a ready page what stays on screen after its state", () => {
    const clock = { now: () => new Date(0) };
    const asked: string[] = [];
    const hub = createHub({
      clock,
      logger: silentLogger,
      maxBufferedBytes: 1000,
      readyTimeoutMs: 10_000,
      run: "run-1",
      onReady: (overlay) => {
        asked.push(overlay);
        if (overlay === "music") throw new Error("no");
        return [event];
      },
    });
    hub.publishState("overlay", { scene: "live" });
    const ready = (overlay: string) => {
      const socket = new FakeSocket();
      hub.attach(socket, OURS).message(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay }));
      return socket.sent;
    };
    expect(ready("overlay")).toEqual([
      { kind: "hello", protocolVersion: PROTOCOL_VERSION, run: "run-1" },
      { kind: "state", state: { scene: "live" } },
      { kind: "event", event },
    ]);
    expect(ready("music")).toHaveLength(1);
    expect(asked).toEqual(["overlay", "music"]);
  });

  it("tells only the pages in OBS where to send their sound, with their state and at each change, and the log never has it (decision 81)", () => {
    const link = { url: "ws://127.0.0.1:1/sound/in/alerts?key=the-key" };
    let now: typeof link | null = null;
    const logged: unknown[] = [];
    const write = (...what: unknown[]): void => void logged.push(what);
    const logger = { ...silentLogger, debug: write, info: write, warn: write, error: write };
    const hub = createHub({ clock: { now: () => new Date(0) }, logger, maxBufferedBytes: 1000, readyTimeoutMs: 10_000, mixerLink: () => now });
    const ready = (overlay: string, obs: boolean, keyed = true) => {
      const socket = new FakeSocket();
      hub.attach(socket, { obs, keyed }).message(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay }));
      return () => socket.sent.splice(0).filter((m) => (m as { kind: string }).kind === "state");
    };
    const state = { kind: "state", state: { a: 1 } };
    hub.publishState("overlay", { a: 1 });
    const [inObs, browser, stateless] = [ready("overlay", true), ready("overlay", false), ready("layout-2", true)];
    expect([inObs(), browser(), stateless()]).toEqual([[state], [state], []]);
    now = link;
    hub.mixerChanged();
    expect([inObs(), browser(), stateless()]).toEqual([[{ ...state, mixer: link }], [], []]);
    hub.publishState("overlay", { a: 1 });
    hub.publishState("layout-2", { a: 1 });
    expect([inObs(), browser(), stateless()]).toEqual([[{ ...state, mixer: link }], [state], [{ ...state, mixer: link }]]);
    expect(ready("overlay", true)()).toEqual([{ ...state, mixer: link }]);
    // A program that only calls itself OBS, or a source with an old address: the overlay, and never the address (L1).
    const claims = ready("overlay", true, false);
    hub.mixerChanged();
    hub.publishState("overlay", { a: 1 });
    expect(claims()).toEqual([state, state]);
    inObs();
    // No room left for it: the page keeps its state and plays its own sound.
    const big = "x".repeat(OVERLAY_MAX_OUTBOUND_BYTES - 40);
    expect(hub.publishState("overlay", big).ok).toBe(true);
    expect(inObs()).toEqual([{ kind: "state", state: big }]);
    now = null;
    hub.publishState("overlay", { a: 1 });
    expect(inObs()).toEqual([state]);
    expect(JSON.stringify(logged)).not.toContain("the-key");
  });

  it("says hello, gives a ready page its overlay's current state, and fans events out by overlay name", () => {
    const { hub, connect } = setup();
    expect(hub.publishState("overlay", { scene: "live" })).toEqual({ ok: true, value: 0 });

    const overlay = connect("overlay");
    const music = connect("music");
    const waiting = connect(); // connected, no ready yet
    expect(overlay.socket.sent).toEqual([
      { kind: "hello", protocolVersion: PROTOCOL_VERSION },
      { kind: "state", state: { scene: "live" } },
    ]);
    expect(music.socket.sent).toEqual([{ kind: "hello", protocolVersion: PROTOCOL_VERSION }]);

    expect(hub.publishEvent(event, "music")).toEqual({ ok: true, value: 1 });
    expect(hub.publishEvent(event)).toEqual({ ok: true, value: 2 }); // every ready page, not the waiting one
    expect(music.socket.sent.slice(1)).toEqual([
      { kind: "event", event },
      { kind: "event", event },
    ]);
    expect(overlay.socket.sent.slice(2)).toEqual([{ kind: "event", event }]);
    expect(waiting.socket.sent).toHaveLength(1);

    overlay.handle.message(JSON.stringify({ kind: "status", fps: 60, visible: true, errors: [] }));
    expect(hub.pages().map((p) => [p.overlay, p.ready, p.lastStatus?.fps ?? null])).toEqual([
      ["overlay", true, 60],
      ["music", true, null],
      [null, false, null],
    ]);
  });

  it("tells only pages with the page key which replay or reading to load, as its id is all it takes to load it", () => {
    const said = (type: string, asset: string): StreamEvent => ({ ...event, type, payload: { id: "p", asset } });
    const replay = said(REPLAY_FEED_EVENTS.play, "replay-1");
    const reading = said(READ_ALOUD_FEED_EVENTS.play, "tts-1");
    const hub = createHub({
      clock: { now: () => new Date(0) },
      logger: silentLogger,
      maxBufferedBytes: 1000,
      readyTimeoutMs: 10_000,
      onReady: () => [replay, event],
    });
    const join = (keyed: boolean) => {
      const socket = new FakeSocket();
      hub.attach(socket, { obs: true, keyed }).message(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" }));
      return () => socket.sent.splice(0).flatMap((m) => ((m as { kind: string }).kind === "event" ? [(m as { event: StreamEvent }).event] : []));
    };
    const old = join(false);
    expect(old()).toEqual([event]);
    // Nobody who may have it: it counts as shown to nobody.
    expect([replay, reading, event].map((e) => hub.publishEvent(e, "overlay"))).toEqual([0, 0, 1].map((value) => ({ ok: true, value })));
    const ours = join(true);
    expect(ours()).toEqual([replay, event]);
    expect([replay, reading, event].map((e) => hub.publishEvent(e))).toEqual([1, 1, 2].map((value) => ({ ok: true, value })));
    expect([old(), ours()]).toEqual([
      [event, event],
      [replay, reading, event],
    ]);
  });

  it("closes a page that breaks the protocol", () => {
    const { connect } = setup();
    const ready = { kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" };
    const status = { kind: "status", fps: 1, visible: true, errors: [] };
    // As many errors as a page may send, each as long as it may be: only their size, at three bytes a character, is wrong.
    const large = { ...status, errors: Array<string>(20).fill("€".repeat(500)) };
    const cases: [name: string, page: ReturnType<typeof connect>, sends: string | null, reason: string][] = [
      ["not JSON", connect(), "{nope", "invalid message"],
      ["binary", connect(), null, "text messages only"],
      ["server-only kind", connect("overlay"), JSON.stringify({ kind: "hello", protocolVersion: PROTOCOL_VERSION }), "invalid message"],
      ["status before ready", connect(), JSON.stringify(status), "ready first"],
      ["wrong protocol version", connect(), JSON.stringify({ ...ready, protocolVersion: PROTOCOL_VERSION + 1 }), "protocol version mismatch"],
      ["ready twice", connect("overlay"), JSON.stringify(ready), "ready sent twice"],
      ["oversized", connect("overlay"), JSON.stringify(large), "invalid message"],
    ];
    for (const [name, { socket, handle }, sends, reason] of cases) {
      expect(socket.dropped, name).toBe(false);
      handle.message(sends);
      expect(socket.closedWith?.reason, name).toBe(reason);
    }
  });

  it("drops a page whose queue is backing up without holding up the others", () => {
    const { hub, connect } = setup();
    const slow = connect("overlay");
    const fast = connect("overlay");
    slow.socket.bufferedAmount = 5000;
    expect(hub.publishEvent(event)).toEqual({ ok: true, value: 1 });
    expect(slow.socket.terminated).toBe(true);
    expect(fast.socket.sent.at(-1)).toEqual({ kind: "event", event });
    expect(hub.pages()).toHaveLength(1); // the dropped page is no longer listed
  });

  it("keeps the Studio's preview of looks apart from the overlay, and never lets OBS have it", () => {
    const { hub, connect } = setup();
    const overlay = connect("overlay");
    expect(connect(LOOK_PREVIEW_OVERLAY).socket.closedWith?.reason).toBe("not for OBS");
    const socket = new FakeSocket();
    const page = hub.attach(socket, { obs: false, keyed: false });
    page.message(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: LOOK_PREVIEW_OVERLAY }));
    hub.publishState(LOOK_PREVIEW_OVERLAY, { a: 1 });
    expect(hub.publishEvent(event)).toEqual({ ok: true, value: 1 });
    expect(socket.sent.slice(1)).toEqual([{ kind: "state", state: { a: 1 } }]);
    expect(overlay.socket.sent.slice(1)).toEqual([{ kind: "event", event }]);
    expect([hub.pages().map((p) => p.overlay), hub.previews().map((p) => p.overlay)]).toEqual([["overlay"], [LOOK_PREVIEW_OVERLAY]]);
  });

  it("gives that preview made-up chat and nothing else, and the overlay none of it", () => {
    const { hub, connect } = setup();
    const overlay = connect("overlay");
    const preview = () => {
      const socket = new FakeSocket();
      const handle = hub.attach(socket, { obs: false, keyed: false });
      handle.message(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: LOOK_PREVIEW_OVERLAY }));
      return () => socket.sent.slice(1).map((m) => (m as { event: StreamEvent<{ name?: string; id?: string }> }).event);
    };
    const first = preview();
    // Real chat, sent to every page or by the preview's own name.
    const real = { ...event, type: "overlay.chat.message", payload: { id: "m1", userId: "1", name: "ARealViewer", badges: [], action: false, fragments: [] } };
    hub.publishEvent(real);
    expect(hub.publishEvent(real, LOOK_PREVIEW_OVERLAY).ok).toBe(false);
    expect(first()).toEqual([]);

    hub.publishPreviewChat(LOOK_CHAT_START, false);
    expect(first().map((e) => [e.type, e.payload.name])).toEqual([
      ["overlay.chat.clear", undefined],
      ["overlay.chat.message", "PixelWarden"],
      ["overlay.chat.message", "alexplays"],
      ["overlay.chat.message", "DeeDeeBricks"],
    ]);
    for (const { payload } of first().slice(1)) expect(chatMessagePayloadForOverlaySchema.safeParse(payload)).toMatchObject({ success: true });
    // One more, then that one off again: nothing else moves.
    hub.publishPreviewChat([...LOOK_CHAT_START, { n: 4, line: "gg" }], false);
    hub.publishPreviewChat(LOOK_CHAT_START, false);
    const [added, taken] = first().slice(4);
    expect([added?.payload.name, taken?.type, taken?.payload.id]).toEqual(["new_neighbour", "overlay.chat.delete", added?.payload.id]);
    // A page that comes later has what is on show, and settings that change bring them all again.
    expect(preview()().map((e) => e.payload.name)).toEqual([undefined, "PixelWarden", "alexplays", "DeeDeeBricks"]);
    hub.publishPreviewChat(LOOK_CHAT_START, true);
    expect(first()).toHaveLength(10);
    expect(overlay.socket.sent.slice(1)).toEqual([{ kind: "event", event: real }]);
  });

  it("drops pages that miss a heartbeat or never send ready", () => {
    const { hub, connect, advance } = setup();
    const answers = connect("overlay");
    const silent = connect("overlay");
    const neverReady = connect();
    hub.sweep();
    expect([answers.socket.pings, silent.socket.pings]).toEqual([1, 1]);
    answers.handle.pong();
    advance(15_000);
    hub.sweep();
    expect(answers.socket.dropped).toBe(false);
    expect(silent.socket.terminated).toBe(true);
    expect(neverReady.socket.closedWith?.reason).toBe("no ready message");
  });

  it("refuses to publish oversized or unserialisable messages and bad overlay names", () => {
    const { hub } = setup();
    expect(hub.publishState("overlay", "x".repeat(OVERLAY_MAX_OUTBOUND_BYTES)).ok).toBe(false);
    expect(hub.publishState("overlay", { big: 1n }).ok).toBe(false);
    expect(hub.publishEvent(event, "Not A Name").ok).toBe(false);
  });
});
