/**
 * The looks of widgets that tell of the stream (decision 72): what each is told as time goes by, from the real widget in the
 * real player; the frame is a stand-in. What they say word for word is held against the built-in ones in a real browser
 * (packages/core/src/widget-looks/info-looks-browser.int.test.ts).
 */
import { END_CREDITS_LOOP_PAUSE_MS, END_CREDITS_SAMPLE, LOOK_MADE_UP, type LookState, type LookType, type PlayerStateWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPlayer, defaultRegistry } from "../player.js";
import { fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import type { LookFrames, OpenLookHandlers } from "./looks.js";

const NOW = 1_800_000_000_000;
const CARD = { artwork: true, artist: true, requestText: "Requested by {name}" };

function page(type: LookType) {
  const timers = fakeTimers(NOW);
  const surface = fakeDomSurface();
  const frames: (OpenLookHandlers & { sent: LookState[]; on: boolean })[] = [];
  const looks: LookFrames = {
    open(_container, _url, first, handlers) {
      const own = { ...handlers, sent: [first()], on: false };
      frames.push(own);
      return {
        send: (state) => void own.sent.push(state),
        show: (on) => (own.on = on),
        count: (_ms, done) => done(null),
        measure: () => undefined,
        play: () => undefined,
        seek: () => undefined,
        leave: () => undefined,
        tryAs: () => undefined,
        vars: () => undefined,
        place: () => false,
        rest: () => undefined,
        close: () => (own.on = false),
      };
    },
    style: () => ({}),
    countPage: (ms, done) => void timers.set(() => done({ frames: 60, ms }), ms),
    visible: () => true,
  };
  const player = createPlayer({ timers, frames: fakeFrames(), surface, stage: { show: () => undefined }, registry: defaultRegistry(), looks });
  const place = (props: Record<string, unknown>, own = true) => {
    const widget: PlayerStateWidget = {
      ...{ id: "own", type, x: 0, y: 0, width: 600, height: 400, layer: 0, visible: true, props },
      ...(own ? { lookFrame: { look: "mine", hash: "a".repeat(64), at: 1, turn: 0 } } : {}),
    };
    expect(player.applyState({ layout: { canvas: { width: 1920, height: 1080 }, widgets: [widget] } }).ok).toBe(true);
  };
  return {
    timers,
    frames,
    place,
    last: () => frames.at(-1)!.sent.at(-1)!,
    made: (...ids: ("more" | "none")[]) =>
      LOOK_MADE_UP[type]!.live({ props: {}, steps: ids.map((id, i) => ({ n: i + 1, id })), since: timers.now(), now: timers.now(), card: CARD })!,
  };
}

describe("a countdown's look", () => {
  it("is told of the time once a second at most, how much is left as a share, and when it is over", () => {
    const p = page("countdown");
    p.place({ label: "Back in", startedAt: NOW - 30_000, endsAt: NOW + 10_500, doneText: "Now" });
    p.frames[0]!.ready();
    const first = p.last();
    expect([first.texts, first.vars, first.classes]).toEqual([{ label: "Back in", time: "00:11" }, { "--percent": 27.16, "--seconds": 11 }, []]);
    for (let quarter = 1; quarter <= 40; quarter++) {
      p.timers.advance(250);
      expect(p.frames[0]!.sent.length).toBeLessThanOrEqual(2 + Math.ceil(quarter / 4));
    }
    p.timers.advance(5_000);
    expect(p.last()).toMatchObject({ texts: { time: "Now" }, vars: { "--percent": 0, "--seconds": 0 }, classes: ["over"] });
    // Nothing more to say once it is.
    const { length } = p.frames[0]!.sent;
    p.timers.advance(60_000);
    expect([p.frames[0]!.sent.length, p.frames.length]).toEqual([length, 1]);
  });

  it("is full until it is over when it was started before its beginning was kept, and has no look before it is started", () => {
    const p = page("countdown");
    p.place({ endsAt: NOW + 5_000 });
    expect(p.last().vars).toEqual({ "--percent": 100, "--seconds": 5 });
    p.frames[0]!.ready();
    expect(p.frames[0]!.on).toBe(true);
    p.place({ endsAt: null });
    expect(p.frames[0]!.on).toBe(false);
  });
});

describe("the end credits' look", () => {
  const passed = (state: LookState) => [state.start?.run, state.start?.vars["--passed"]];

  it("rolls, ends and goes round again with the built-in ones, and one that comes on late is told how far they are", () => {
    const p = page("end-credits");
    const props = { credits: END_CREDITS_SAMPLE, loop: true, lastCard: "Bye" };
    p.place(props, false);
    p.timers.advance(8_000);
    p.place(props);
    // The first look on a page waits while the page is timed without it.
    let waited = 0;
    for (; p.frames.length === 0 && waited < 10_000; waited += 500) p.timers.advance(500);
    p.frames[0]!.ready();
    const { "--length": length } = p.last().vars;
    expect([p.last().classes, passed(p.last())]).toEqual([["rolling"], [1, 8 + waited / 1000]]);
    p.timers.advance(length! * 1000 - 8_100 - waited);
    expect(p.last().classes).toEqual(["rolling"]);
    p.timers.advance(200);
    expect(p.last()).toMatchObject({ classes: ["over"], texts: { last: "Bye", time: "" } });
    p.timers.advance(END_CREDITS_LOOP_PAUSE_MS);
    expect([p.last().classes, p.last().start?.run]).toEqual([["rolling"], 2]);
    expect(p.frames).toHaveLength(1);
  });

  it("starts part-way in where it is asked to, as the Studio's preview does, and again only when asked again", () => {
    const p = page("end-credits");
    const from = (run: number, seconds: number) => p.place({ credits: END_CREDITS_SAMPLE, run, from: seconds });
    from(1, 10);
    p.frames[0]!.ready();
    const [run, at] = passed(p.last());
    expect(at).toBe(10);
    p.timers.advance(2_000);
    from(1, 10);
    expect(p.last().start?.run).toBe(run);
    from(2, 600);
    expect(p.last().classes).toEqual(["over"]);
  });
});

describe("the other looks", () => {
  it("light the one who moved up for as long as the built-in leaderboard does", () => {
    const p = page("leaderboard");
    p.place({ board: p.made() });
    p.place(p.made());
    p.frames[0]!.ready();
    const lit = () => p.last().lists.viewer!.map((v) => v.classes.includes("up"));
    p.timers.advance(5_000);
    p.place(p.made("more"));
    expect(lit()).toEqual([true, false, false, false, false]);
    p.timers.advance(10_000);
    expect(lit()).toEqual([false, false, false, false, false]);
  });

  it("say that now playing is going, and are out of the way once it has gone", () => {
    const p = page("now-playing");
    const { playing } = p.made() as { playing: Record<string, unknown> };
    p.place({ playing: { ...playing, until: NOW + 4_000 } });
    p.frames[0]!.ready();
    expect(p.last().classes).not.toContain("leaving");
    p.timers.advance(4_000);
    expect([p.last().classes.includes("leaving"), p.frames[0]!.on]).toEqual([true, true]);
    p.timers.advance(2_000);
    expect(p.frames[0]!.on).toBe(false);
  });

  it.each(["event-list", "leaderboard", "stream-tops", "now-playing", "next-stream", "countdown", "text-label", "end-credits"] as const)(
    "%s goes back to the built-in one when it fails, and comes back with what there is by then",
    (type) => {
      const p = page(type);
      const text = type === "text-label" ? { text: "Before" } : {};
      p.place({ ...p.made(), ...text });
      p.frames[0]!.ready();
      expect(p.frames[0]!.on).toBe(true);
      p.frames[0]!.failed("error");
      expect(p.frames[0]!.on).toBe(false);
      p.timers.advance(2_000);
      p.place(type === "text-label" ? { text: "After" } : { ...p.made("more") });
      p.timers.advance(4_000);
      expect(p.frames).toHaveLength(2);
      p.frames[1]!.ready();
      const { texts, lists } = p.last();
      expect([p.frames[1]!.on, JSON.stringify([texts, lists]) === JSON.stringify([p.frames[0]!.sent[0]!.texts, p.frames[0]!.sent[0]!.lists])]).toEqual([
        true,
        type === "end-credits",
      ]);
      if (type === "end-credits") expect(p.last().start?.vars["--passed"]).toBeGreaterThan(5);
    },
  );
});
