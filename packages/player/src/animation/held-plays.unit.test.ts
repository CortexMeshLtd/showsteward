/**
 * What stays on screen: the leaving point is kept to however late the page's timers are, a sound
 * already playing plays out through the hold, and a lower third is state that a page learns when it
 * connects, with a longest time of its own.
 */
import {
  ANIMATION_FEED_EVENTS,
  ANIMATION_FORMAT,
  ANIMATION_HOLD_MAX_MS,
  ANIMATION_VERSION,
  parseAnimationDocument,
  PROTOCOL_VERSION,
  type AnimationDocument,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { createPlayer } from "../player.js";
import { createWidgetRegistry } from "../widgets/registry.js";
import { fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeSockets, fakeTimers } from "../testing/fakes.js";
import { animationStage } from "./stage-widget.js";
import { animationWidgetHarness, FakeAnimDocument, fakePages, type FakeAnimElement } from "./testing.js";

/** 5 s, its way out from 4 s: a sound that ends at 4.6 s, and one that belongs to the way out. */
function third(untilHidden = true): AnimationDocument {
  const r = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "my-third",
    name: "My third",
    stage: { width: 1920, height: 1080 },
    durationMs: 5000,
    untilHidden,
    leavesAt: 4000,
    kind: "html",
    css: "",
    html: `<p>{user}</p><ss-sound asset="hum.ogg" at="0s" for="4.6s" duck="off"></ss-sound><ss-sound asset="whoosh.ogg" at="4s" duck="off"></ss-sound>`,
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const ids = (root: { find(name: string): { dataset: Record<string, string> }[] }) => root.find("ss-anim").map((e) => e.dataset.play);

function setup() {
  const pages = fakePages();
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: pages.draw })]);
  h.place("alerts", "animation-stage", { lane: "alerts" });
  const sounds = () => (h.doc.created.filter((e) => e.tagName === "audio") as FakeAnimElement[]).filter((e) => !e.paused).map((e) => e.src);
  const emit = (type: string, id: string, document: AnimationDocument, extra: Record<string, unknown> = {}) =>
    h.emit(type, { id, animation: document.id, document, lane: "alerts", ...extra });
  return { h, pages, sounds, emit, shown: () => ids(h.root("alerts")) };
}

describe("an animation held at its leaving point", () => {
  it("stops exactly at where it leaves and leaves on time when the page's timers come late", () => {
    const { h, sounds, emit, shown } = setup();
    // 5 s long, asked to stay for 15: it holds at 4 s for 10 s.
    emit(ANIMATION_FEED_EVENTS.play, "a", third(false), { durationMs: 15_000 });
    h.timers.advance(3999);
    // The PC is busy: the timer for where it leaves comes 1.5 s late, past the animation's own end.
    let late = 1500;
    h.timers.steady = () => h.timers.now() + late;
    h.timers.advance(1);
    expect(shown()).toEqual(["a"]);
    late = 0;
    h.timers.advance(8499);
    expect(sounds()).toEqual([]);
    h.timers.advance(1); // 14 s after it started: the hold made up for the late timer
    expect(sounds()).toEqual(["/assets/whoosh.ogg"]);
    h.timers.advance(1000);
    expect(shown()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
  });

  it("lets a sound already playing finish, does not start it again, and keeps the way out's sound for the way out", () => {
    const { h, sounds, emit } = setup();
    emit(ANIMATION_FEED_EVENTS.play, "a", third());
    h.timers.advance(4000);
    expect(sounds()).toEqual(["/assets/hum.ogg"]);
    h.timers.advance(599);
    expect(sounds()).toEqual(["/assets/hum.ogg"]);
    h.timers.advance(1);
    expect(sounds()).toEqual([]);
    h.timers.advance(60_000);
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "a" });
    expect(sounds()).toEqual(["/assets/whoosh.ogg"]);
    h.timers.advance(1000);
    expect(sounds()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
  });
});

describe("new words for a play the page has (O-23)", () => {
  it("shows them at once on one on screen, its name tag too, and on one that waits when its turn comes", () => {
    const { h, pages } = setup();
    h.place("alerts", "animation-stage", { lane: "effects" });
    const play = (id: string, variables: Record<string, string>, name: string) =>
      h.emit(ANIMATION_FEED_EVENTS.play, { id, animation: "marquee-follow", lane: "effects", variables, tag: { kind: "command", name, what: "!hype" } });
    play("a", { user: "Rook_1" }, "Rook_1");
    play("b", { user: "Rook_2" }, "Rook_2");
    const words = (id: string) =>
      h.emit(ANIMATION_FEED_EVENTS.words, { id, variables: { user: "A viewer" }, tag: { kind: "command", name: "A viewer", what: "!hype" } });
    const seen = () => pages.live().map((p) => p.said.at(-1)!.texts.title);
    expect(seen()).toEqual(["Rook_1"]);
    words("a");
    words("b");
    words("gone");
    expect(seen()).toEqual(["A viewer"]);
    expect(h.drawn.of(h.root("alerts").one("ss-anim-tag"))?.now?.texts.name).toBe("A viewer");
    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "a" });
    expect(seen()).toEqual(["A viewer"]);
  });
});

describe("what stays on screen, as the page connects", () => {
  it("shows a held play it does not have at where it leaves, silently, and one it does only once; a hide plays it out", () => {
    const { h, pages, sounds, emit, shown } = setup();
    for (let connects = 0; connects < 2; connects++) {
      h.emit(ANIMATION_FEED_EVENTS.held, { plays: ["a"] });
      emit(ANIMATION_FEED_EVENTS.resume, "a", third());
    }
    expect(shown()).toEqual(["a"]);
    // What is on it goes on moving while it waits.
    expect(pages.live().map((p) => p.plays.at(-1))).toMatchObject([{ at: 4000, held: false, stays: true }]);
    expect(sounds()).toEqual([]);
    // It does not hold the lane up.
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "f", animation: "marquee-follow", lane: "alerts" });
    expect(shown()).toEqual(["a", "f"]);
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "a" });
    expect([sounds(), pages.all[0]!.left]).toEqual([["/assets/whoosh.ogg"], 1]);
    h.timers.advance(1000);
    expect(shown()).toEqual(["f"]);
  });

  it("takes off a held play that is not named, waiting or still coming in, and leaves timed plays alone", () => {
    const { h, emit, shown } = setup();
    emit(ANIMATION_FEED_EVENTS.play, "a", third());
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "f", animation: "marquee-follow", lane: "alerts" });
    emit(ANIMATION_FEED_EVENTS.play, "b", third());
    h.timers.advance(1000);
    h.emit(ANIMATION_FEED_EVENTS.held, { plays: [] });
    h.timers.advance(1000); // a's way out
    expect(shown()).toEqual(["f"]);
    h.timers.advance(60_000);
    expect(shown()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
  });

  it("leaves by itself after an hour if nobody ever says", () => {
    const { h, emit, shown } = setup();
    emit(ANIMATION_FEED_EVENTS.play, "a", third());
    h.timers.advance(4000 + ANIMATION_HOLD_MAX_MS + 999);
    expect(shown()).toEqual(["a"]);
    h.timers.advance(1);
    expect(shown()).toEqual([]);
  });

  it("leaves when the page meets another run of the Core (it crashed), and stays when the same one comes back", () => {
    const timers = fakeTimers();
    const sockets = fakeSockets();
    const surface = fakeDomSurface(new FakeAnimDocument());
    const registry = createWidgetRegistry();
    registry.register(animationStage({ library: builtInLibrary, drawPage: fakePages().draw }));
    createPlayer({
      timers,
      frames: fakeFrames(),
      surface,
      stage: { show: () => {} },
      registry,
      feed: { url: "ws://127.0.0.1/feed", overlay: "overlay", openSocket: sockets.open, tuning: { backoff: { initialMs: 10, maxMs: 10 } } },
    });
    const widgets = [{ id: "alerts", type: "animation-stage", x: 0, y: 0, width: 1920, height: 1080, props: { lane: "alerts" } }];
    const connect = (run: string) => {
      sockets.last().receive({ kind: "hello", protocolVersion: PROTOCOL_VERSION, run });
      sockets.last().receive({ kind: "state", state: { layout: { canvas: { width: 1920, height: 1080 }, widgets, views: {} } } });
    };
    const shown = () => ids(surface.element("alerts")!);
    connect("one");
    const payload = { id: "a", animation: "my-third", document: third(), lane: "alerts" };
    sockets.last().receive({ kind: "event", event: { id: "e", type: ANIMATION_FEED_EVENTS.play, timestamp: 1, source: "overlay", payload } });
    timers.advance(5000);
    sockets.last().drop();
    timers.advance(10);
    connect("one");
    timers.advance(5000);
    expect(shown()).toEqual(["a"]);
    sockets.last().drop();
    timers.advance(10);
    connect("two");
    timers.advance(1000);
    expect(shown()).toEqual([]);
  });
});

describe("a countdown in an animation's words (decision record 49)", () => {
  it("ticks each second to the moment it was sent with, flies off at zero by itself, and leaves nothing running", () => {
    const { h, pages, shown } = setup();
    const at = h.timers.now() + 12_300;
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "a", animation: "ad-playing", lane: "alerts", variables: { ad_left: "99" }, countdownTo: at });
    const stage = () => pages.last().words();
    expect(stage()).toEqual(["Ad playing · 13s left"]);
    h.timers.advance(299);
    expect(stage()).toEqual(["Ad playing · 13s left"]);
    h.timers.advance(1);
    expect(stage()).toEqual(["Ad playing · 12s left"]);
    h.timers.advance(11_000);
    expect(stage()).toEqual(["Ad playing · 1s left"]);
    h.timers.advance(1_000);
    expect(stage()).toEqual(["Ad playing · 0s left"]);
    h.timers.advance(599); // its way out
    expect(shown()).toEqual(["a"]);
    h.timers.advance(1);
    expect(shown()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
  });

  it("says one second as a word, and a page that connects half way shows what is left now", () => {
    const { h, pages } = setup();
    const at = h.timers.now() + 2_000;
    h.emit(ANIMATION_FEED_EVENTS.held, { plays: ["b"] });
    h.emit(ANIMATION_FEED_EVENTS.resume, { id: "b", animation: "ad-starting", lane: "alerts", variables: { ad_left: "10" }, countdownTo: at });
    expect(pages.last().words()).toEqual(["Ad starting in 2 seconds"]);
    h.timers.advance(1_000);
    expect(pages.last().words()).toEqual(["Ad starting in 1 second"]);
  });
});
