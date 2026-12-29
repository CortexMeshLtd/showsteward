import { LOOK_PREVIEW_OVERLAY, type LookFrame, type LookReport, type LookState, type PlayerStateWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPlayer, defaultRegistry } from "../player.js";
import { fakeDraw } from "../testing/drawn.js";
import { fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import type { LookFrames, LookMeasured, OpenLookHandlers } from "./looks.js";
import { lookNow } from "./values.js";

const SECOND = 1_000;
const HASH = "a".repeat(64);
const look = (id: string, more: Partial<LookFrame> = {}): LookFrame => ({ look: id, hash: HASH, at: 1, turn: 0, ...more });
const counter = (value: number | null, lookFrame?: LookFrame, id = "deaths"): PlayerStateWidget => ({
  ...{ id, type: "counter", x: 0, y: 0, width: 400, height: 300, layer: 0, visible: true, props: { fontSize: 192, textAlign: "left" } },
  live: { label: "Deaths", ...(value === null ? {} : { value }) },
  ...(lookFrame ? { lookFrame } : {}),
});

interface FakeLook extends OpenLookHandlers {
  readonly url: string;
  readonly sent: LookState[];
  on: boolean;
  closed: boolean;
  /** Set once it is asked to measure. */
  said: ((part: LookMeasured) => void) | null;
  begin(): void;
}

function page(overlay?: string) {
  const timers = fakeTimers(10_000);
  const surface = fakeDomSurface();
  const drawn = fakeDraw();
  const frames: FakeLook[] = [];
  let fps = () => 60;
  const looks: LookFrames = {
    open(_container, url, first, handlers) {
      const own: FakeLook = { ...handlers, url, sent: [], on: false, closed: false, said: null, begin: () => void own.sent.push(first()) };
      frames.push(own);
      return {
        send: (state) => void own.sent.push(state),
        show: (on) => (own.on = on),
        count: (ms, done) => void timers.set(() => done({ frames: fps(), ms }), ms),
        measure: (done) => (own.said = done),
        ...{
          play: () => undefined,
          seek: () => undefined,
          leave: () => undefined,
          rest: () => undefined,
          tryAs: () => undefined,
          vars: () => undefined,
          place: () => false,
        },
        close: () => ((own.closed = true), (own.on = false)),
      };
    },
    style: (_theme, own, trial) => ({ "--ss-size": String(trial?.size ?? own.size ?? 1), "--ss-align": own.align }),
    countPage: (ms, done) => void timers.set(() => done({ frames: fps(), ms }), ms),
    visible: () => true,
  };
  const player = createPlayer({
    timers,
    frames: fakeFrames(),
    surface,
    stage: { show: () => undefined },
    registry: defaultRegistry(),
    looks,
    draw: drawn.draw,
    ...(overlay ? { feed: { url: "", overlay, openSocket: () => ({ send: () => undefined, close: () => undefined }) } } : {}),
  });
  return {
    timers,
    frames,
    /** What the theme draws of a widget. */
    themed: (id: string) => drawn.of(surface.element(id))?.now?.texts.amount,
    player,
    last: () => frames.at(-1)!,
    fps: (next: () => number) => (fps = next),
    show: (...widgets: PlayerStateWidget[]) => expect(player.applyState({ layout: { canvas: { width: 1920, height: 1080 }, widgets } }).ok).toBe(true),
    reports: (): LookReport[] | undefined => player.status().looks,
  };
}

describe("widgets' own looks on the page", () => {
  it("shows one over the built-in look only once it is drawn, and keeps both up to date", () => {
    const p = page();
    p.show(counter(4, look("neon")));
    const frame = p.last();
    expect([frame.url, frame.on]).toEqual([`/look/neon/${HASH}/`, false]);
    frame.begin();
    frame.ready();
    expect(frame.on).toBe(true);
    p.show(counter(5, look("neon")));
    p.show(counter(5, look("neon")));
    expect(frame.sent).toEqual([
      { texts: { name: "Deaths", amount: "4" }, vars: {}, classes: [], pulse: [], lists: {}, style: { "--ss-size": "2", "--ss-align": "left" } },
      { texts: { name: "Deaths", amount: "5" }, vars: {}, classes: [], pulse: ["new"], lists: {}, style: { "--ss-size": "2", "--ss-align": "left" } },
    ]);
    expect(p.themed("deaths")).toBe("5");
    // The counter was removed: nothing to say, so what the built-in one shows is right, which is nothing.
    p.show(counter(null, look("neon")));
    expect(frame.on).toBe(false);
    p.show(counter(5));
    expect([frame.closed, p.reports()]).toEqual([true, undefined]);
  });

  it("keeps the version on show until the new one is drawn, and goes to the built-in look if it can't be", () => {
    const p = page();
    p.show(counter(4, look("neon")));
    const first = p.last();
    first.ready();
    p.show(counter(4, look("neon", { hash: "b".repeat(64), at: 2 })));
    const second = p.last();
    expect([p.frames.length, first.on, second.on]).toEqual([2, true, false]);
    second.failed("file", "lava.png");
    expect(p.frames.map((f) => f.closed)).toEqual([true, true]);
    expect(p.reports()).toEqual([
      { widget: "deaths", look: "neon", hash: "b".repeat(64), turn: 0, state: "undrawn", why: "file", file: "lava.png", tries: 1, next: 5_000 },
    ]);
  });

  it("tries again after 5 seconds, a minute, then every 5 minutes, and at once when asked", () => {
    const p = page();
    p.show(counter(4, look("neon")));
    // One that never says it is ready.
    const after = (ms: number) => {
      const before = p.frames.length;
      p.timers.advance(ms - 1);
      expect(p.frames.length).toBe(before);
      p.timers.advance(1);
      expect(p.frames.length).toBe(before + 1);
    };
    p.timers.advance(6 * SECOND);
    expect(p.reports()![0]).toMatchObject({ state: "undrawn", why: "time" });
    for (const wait of [5, 60, 300, 300]) {
      after(wait * SECOND);
      p.last().failed("error");
    }
    p.show(counter(4, look("neon", { turn: 1 })));
    expect([p.frames.length, p.reports()![0]!.state]).toEqual([6, "loading"]);
    // The built-in one was there all along.
    expect(p.themed("deaths")).toBe("4");
  });

  it("stops one that slows the page, in every widget that has it, until it is changed or asked for again", () => {
    const p = page();
    const both = (turn: number) => [counter(1, look("slow", { turn }), "a"), counter(2, look("slow", { turn }), "b"), counter(3, look("fine"), "c")];
    p.show(...both(0));
    for (const frame of p.frames) frame.ready();
    p.fps(() => (p.frames.some((f) => f.url.includes("slow") && f.on) ? 12 : 60));
    p.timers.advance(40 * SECOND);
    expect(p.reports()!.map((r) => [r.widget, r.state, r.fps, r.smooth])).toEqual([
      ["a", "slow", 12, 60],
      ["b", "slow", 12, 60],
      ["c", "shown", undefined, undefined],
    ]);
    expect(p.frames.map((f) => [f.closed, f.on])).toEqual([
      [true, false],
      [true, false],
      [false, true],
    ]);
    p.timers.advance(20 * 60 * SECOND);
    expect(p.frames).toHaveLength(3);
    p.show(...both(1));
    expect(p.frames).toHaveLength(5);
  });

  it("stays away for good once it never answers, in every widget that has it, and takes nothing else with it", () => {
    const p = page();
    const both = (turn: number) => [counter(1, look("bad", { turn }), "a"), counter(2, look("bad", { turn }), "b"), counter(3, look("fine"), "c")];
    p.show(...both(0));
    for (const frame of p.frames) frame.ready();
    // It doesn't answer now: the built-in one, which is up to date, meanwhile.
    p.frames[0]!.late(true);
    expect(p.frames[0]!.on).toBe(false);
    p.frames[0]!.late(false);
    expect(p.frames[0]!.on).toBe(true);
    p.frames[0]!.failed("stuck");
    p.frames[2]!.failed("beside");
    expect(p.reports()!.map((r) => [r.widget, r.state, r.why])).toEqual([
      ["a", "stuck", undefined],
      ["b", "stuck", undefined],
      ["c", "undrawn", "beside"],
    ]);
    p.timers.advance(SECOND);
    p.last().ready();
    expect(p.reports()!.at(-1)).toMatchObject({ widget: "c", state: "shown" });
    p.timers.advance(20 * 60 * SECOND);
    expect(p.frames).toHaveLength(4);
    p.show(...both(1));
    expect(p.frames).toHaveLength(6);
  });

  it("in the Studio's preview is measured, tried with other settings, and never turned off for being slow", () => {
    const p = page(LOOK_PREVIEW_OVERLAY);
    p.show(counter(4, look("neon", { measure: true, trial: { size: 1.4 } })));
    const frame = p.last();
    frame.begin();
    frame.ready();
    expect(frame.sent[0]!.style).toMatchObject({ "--ss-size": "1.4" });
    frame.said!({ ms: 14.2 });
    frame.said!({ cut: 12 });
    expect(p.reports()).toEqual([{ widget: "deaths", look: "neon", hash: HASH, turn: 0, state: "shown", ms: 14.2, cut: 12 }]);
    // Another setting tried is the same frame.
    p.show(counter(4, look("neon", { measure: true, trial: { size: 1 } })));
    expect([p.frames.length, frame.sent.at(-1)!.style["--ss-size"]]).toEqual([1, "1"]);
    p.fps(() => 5);
    p.timers.advance(60 * SECOND);
    expect(p.reports()![0]!.state).toBe("shown");
    // On the overlay nothing is asked of it.
    const stream = page();
    stream.show(counter(4, look("neon")));
    stream.last().ready();
    expect(stream.last().said).toBeNull();
  });

  it("does nothing at all on a page with no looks", () => {
    const p = page();
    p.show(counter(4));
    p.timers.advance(60 * SECOND);
    expect([p.frames.length, p.timers.pending(), "looks" in p.player.status()]).toEqual([0, 0, false]);
  });
});

describe("what a look is told", () => {
  it("says what the built-in look says", () => {
    const goal = { label: "Subs", current: 38, target: 50, unit: "subs" };
    expect(lookNow("goal", goal)).toMatchObject({
      texts: { name: "Subs", amount: "38", target: "50 subs", left: "12 subs" },
      vars: { "--percent": 76 },
      classes: [],
    });
    expect(lookNow("goal", { ...goal, current: 60, currency: "GBP", unit: "" })).toMatchObject({
      texts: { amount: "£60", target: "£50", left: "£0" },
      vars: { "--percent": 100 },
      classes: ["reached"],
    });
    expect(lookNow("counter", { value: 1234 })).toMatchObject({ texts: { name: "", amount: "1,234" }, size: null, align: "center" });
    expect(lookNow("latest-donation", { name: "Dee", amount: "£5.00" })).toMatchObject({ texts: { label: "Latest donation", name: "Dee", amount: "£5.00" } });
  });

  it("leaves it to the built-in look when there is nothing to say, and says when no goal is set", () => {
    for (const raw of [{ target: 5, hidden: true }, {}]) expect(lookNow("goal", raw)).toBeNull();
    // Only the theme has a way to draw that: HTML of the streamer's own never hears of it.
    expect(lookNow("goal", { target: 1, noTarget: true })).toMatchObject({ onlyTheme: true, classes: ["no-goal"], texts: { target: "", left: "" } });
    expect([lookNow("counter", {}), lookNow("latest-follower", {}), lookNow("text", {})]).toEqual([null, null, null]);
  });
});
