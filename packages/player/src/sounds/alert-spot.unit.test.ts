/**
 * The small alert of a sound drawn by the theme's own HTML (decision 72, O-30), on the Alerts widget with only the browser's
 * frames made up. The sound and the time the alert shows are held against the same play without any: neither ever waits.
 */
import { LOOK_LIMITS, SOUNDS_FEED_EVENTS, type LookFrame, type LookPlay, type LookState, type SoundsPlayPayload } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { animationStage } from "../animation/stage-widget.js";
import { animationWidgetHarness, fakePages, type FakeAnimElement } from "../animation/testing.js";
import { createAlertCards } from "../looks/alert-cards.js";
import type { LookFrames, OpenLookHandlers } from "../looks/looks.js";

const HASH = "a".repeat(64);
const look = (more: Partial<LookFrame> = {}): LookFrame => ({ look: "mine", hash: HASH, at: 1, turn: 0, ...more });

interface FakeFrame extends OpenLookHandlers {
  readonly url: string;
  readonly align: string[];
  readonly told: ({ play: LookPlay } | { say: LookState } | "rest")[];
  closed: boolean;
}

/** `openFor`: how long it has been open, ms. */
function page({
  auto = true,
  props = {},
  soundLook = look(),
  openFor = 10_000,
}: { auto?: boolean; props?: Record<string, unknown>; soundLook?: LookFrame | null; openFor?: number } = {}) {
  const frames: FakeFrame[] = [];
  /** The page's frames a second while a look plays, and while none does. */
  let slow = false;
  let playing = 0;
  let align = "";
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })], {
    cards: (timers) => {
      const rate = () => (slow && playing > 0 ? 10 : 60);
      const browser: LookFrames = {
        open(_container, url, _first, handlers) {
          const own: FakeFrame = { ...handlers, url, align: [], told: [], closed: false };
          let on = false;
          const put = (now: boolean) => {
            if (now !== on) playing += now ? 1 : -1;
            on = now;
          };
          frames.push(own);
          if (auto) timers.set(() => own.ready(), 20);
          return {
            send: (say) => void own.told.push({ say }),
            show: () => undefined,
            count: (ms, done) => void timers.set(() => done({ frames: rate(), ms }), ms),
            measure: () => undefined,
            play: (play) => (own.align.push(align), own.told.push({ play }), put(true)),
            seek: () => undefined,
            leave: () => undefined,
            tryAs: () => undefined,
            vars: () => undefined,
            place: () => false,
            rest: () => (own.told.push("rest"), put(false)),
            close: () => ((own.closed = true), put(false)),
          };
        },
        style: (_theme, own) => ((align = `${own.part} ${own.align}`), {}),
        countPage: (ms, done) => void timers.set(() => done({ frames: rate(), ms }), ms),
        visible: () => true,
      };
      return createAlertCards({ timers, frames: browser, changed: () => undefined, hidden: () => false });
    },
  });
  const place = (more: Record<string, unknown> = {}) =>
    h.place("stage", "animation-stage", { lane: "alerts", ...(soundLook ? { soundLook } : {}), ...props, ...more });
  place();
  h.timers.advance(openFor);
  const find = (name: string) => h.root("stage").find(name) as FakeAnimElement[];
  return {
    ...h,
    frames,
    place,
    slow: () => (slow = true),
    open: () => frames.filter((f) => !f.closed),
    box: () => find("ss-sound-look")[0],
    alerts: () => find("ss-sound-alert").map((e) => [h.drawn.of(e)?.now?.texts.line, e.dataset.covered === undefined ? "the theme's" : "its own"]),
    media: () => h.doc.created.filter((e) => e.tagName === "audio" && e.parent === null).length,
    played: () => frames.flatMap((f) => f.told.flatMap((t) => (typeof t === "object" && "play" in t ? [t.play] : []))),
    play: (id: string, alert: Partial<NonNullable<SoundsPlayPayload["alert"]>> = {}, more: Partial<SoundsPlayPayload> = {}) =>
      h.emit(SOUNDS_FEED_EVENTS.play, {
        ...{ id, asset: "a1b2c3d4e5f6a7b8", kind: "sound", startMs: 0, durationMs: 2_000, volume: 1, name: "#baa", by: "tin_can_tom", test: false },
        alert: { user: "tin_can_tom", text: "tin_can_tom played #baa", place: "top-left", showMs: 4_000, ...alert },
        ...more,
      }),
  };
}

describe("a sound's small alert with HTML of its own", () => {
  it("is told who, which sound and the line in pieces, in a frame that was ready before, with the theme's out of sight", () => {
    const p = page();
    expect(p.open().map((f) => f.url)).toEqual([`/look/mine/${HASH}/`]);
    p.play("a", { place: "bottom-right" }, { test: true });
    expect(p.played()).toEqual([
      {
        ...{ lengthMs: 4_000, inMs: 300, outMs: 300, stays: false, at: 0, held: false },
        state: {
          texts: { name: "tin_can_tom", sound: "#baa", line: "tin_can_tom played #baa" },
          vars: {},
          classes: ["at-bottom", "test"],
          pulse: [],
          lists: {
            piece: [
              { key: "0", texts: { words: "tin_can_tom" }, vars: {}, classes: ["name"], pulse: [] },
              { key: "1", texts: { words: " played " }, vars: {}, classes: [], pulse: [] },
              { key: "2", texts: { words: "#baa" }, vars: {}, classes: ["sound"], pulse: [] },
            ],
          },
          style: {},
        },
      },
    ]);
    expect([p.box()!.dataset.place, p.frames[0]!.align, p.alerts()]).toEqual(["bottom-right", ["alerts right"], [["tin_can_tom played #baa", "its own"]]]);
    p.timers.advance(3_999);
    expect(p.alerts()).toHaveLength(1);
    p.timers.advance(2);
    expect([p.alerts(), p.frames[0]!.told.at(-1), p.open().length]).toEqual([[], "rest", 1]);
    // It is no alert, so nothing is said of it as one's.
    expect(p.cards!.reports()).toMatchObject({ looks: [{ look: "mine", state: "ready" }], cards: [] });
  });

  it("plays one sound straight after another in the same frame, and each from the top", () => {
    const p = page();
    for (const [i, name] of ["tom", "ann", "bob"].entries()) {
      p.play(`s${i}`, { user: name, text: `${name} played #baa` });
      expect(p.alerts()).toEqual([[`${name} played #baa`, "its own"]]);
      p.timers.advance(200);
    }
    expect([p.played().map((l) => [l.state.texts.name, l.at]), p.frames.length]).toEqual([
      [
        ["tom", 0],
        ["ann", 0],
        ["bob", 0],
      ],
      1,
    ]);
    // Stopped: gone at once, with nobody's name left in it.
    p.emit(SOUNDS_FEED_EVENTS.stop, { id: "s2" });
    expect([p.alerts(), p.frames[0]!.told.at(-1)]).toEqual([[], "rest"]);
  });

  it("never holds the sound up: not ready yet, the theme's shows and the next has it", () => {
    const p = page({ auto: false, openFor: 100 });
    const before = p.doc.created.filter((e) => e.tagName === "audio").length;
    p.play("a");
    expect(p.doc.created.filter((e) => e.tagName === "audio")).toHaveLength(before + 1);
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "the theme's"]]);
    // Not half-way through one that is on show.
    expect(p.open()).toHaveLength(1);
    p.open()[0]!.ready();
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "the theme's"]]);
    p.timers.advance(4_001);
    p.play("b");
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "its own"]]);
  });

  it.each(["error", "gone", "stuck"] as const)("gives way to the theme's in the same moment when its frame fails (%s), for as long as it had left", (why) => {
    const p = page();
    p.play("a");
    p.timers.advance(1_000);
    p.frames[0]!.failed(why);
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "the theme's"]]);
    // It has been going all along, so it is where it would be.
    expect(p.drawn.of(p.root("stage").one("ss-sound-alert"))?.played).toEqual({ times: { lengthMs: 4_000, inMs: 300, outMs: 300, stays: false }, at: 0 });
    p.timers.advance(2_990);
    expect(p.alerts()).toHaveLength(1);
    p.timers.advance(20);
    expect(p.alerts()).toEqual([]);
    p.play("b");
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "the theme's"]]);
    expect(p.cards!.reports()!.looks[0]!.state).toBe(why === "stuck" ? "stuck" : "undrawn");
  });

  it("stays away once it was slow, counted on over sounds that are shorter than it takes to know", () => {
    const p = page();
    p.slow();
    for (let i = 0; i < 4; i++) {
      p.play(`s${i}`, { showMs: 3_000 });
      p.timers.advance(3_500);
    }
    expect(p.cards!.reports()!.looks[0]).toMatchObject({ look: "mine", state: "slow", fps: 10, smooth: 60 });
    p.play("after");
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "the theme's"]]);
    // "Try it again now", or another version.
    p.timers.advance(5_000);
    p.place({ soundLook: look({ turn: 1 }) });
    p.timers.advance(LOOK_LIMITS.readyMs);
    p.play("again");
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "its own"]]);
  });

  it("has no frame in a theme without any", () => {
    const p = page({ soundLook: null });
    p.play("a");
    expect([p.frames, p.box()?.dataset.place, p.alerts()]).toEqual([[], "top-left", [["tin_can_tom played #baa", "the theme's"]]]);
    // The theme gets some, and loses it again.
    p.place({ soundLook: look() });
    p.timers.advance(100);
    p.play("b");
    expect(p.alerts()).toEqual([["tin_can_tom played #baa", "its own"]]);
    p.timers.advance(5_000);
    p.place({ soundLook: undefined });
    p.play("c");
    expect([p.alerts(), p.open()]).toEqual([[["tin_can_tom played #baa", "the theme's"]], []]);
  });

  it("stands in the Studio's preview until another one is tried, and is told again when only the theme has changed", () => {
    const sample = (id: string, user: string) => ({ soundSample: { id, user, text: `${user} played #baa`, name: "#baa", place: "top" }, soundAlone: true });
    const p = page({ props: sample("1", "tom") });
    expect(p.alerts()).toEqual([["tom played #baa", "its own"]]);
    expect(p.played().at(-1)).toMatchObject({ stays: true });
    expect(p.root("stage").classList.contains("ss-sound-alone")).toBe(true);
    p.timers.advance(60_000);
    expect(p.alerts()).toEqual([["tom played #baa", "its own"]]);
    const plays = p.played().length;
    p.place({ ...sample("1", "tom"), themed: "blue" });
    expect([p.played().length, p.frames.at(-1)!.told.at(-1)]).toMatchObject([plays, { say: { texts: { name: "tom" } } }]);
    p.place(sample("2", "ann"));
    expect([p.played().length, p.alerts()]).toEqual([plays + 1, [["ann played #baa", "its own"]]]);
    p.place({ soundSample: null });
    expect(p.alerts()).toEqual([]);
  });
});
