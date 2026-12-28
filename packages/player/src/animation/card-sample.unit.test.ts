/** S-O67's time line: a made-up alert put at any moment, played from there, and kept there while its look changes. */
import { parseAnimationPlay, type CardSample, type LookFrame, type LookPlay } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { createAlertCards } from "../looks/alert-cards.js";
import type { LookMeasured, OpenLookHandlers } from "../looks/looks.js";
import { animationTime, cardSampleNow } from "./card-sample.js";
import { animationStage } from "./stage-widget.js";
import { animationWidgetHarness, fakeAnimator, type FakeAnimElement } from "./testing.js";

const LENGTH = 9_000;
const look = (hash: string, more: Partial<LookFrame> = {}): LookFrame => ({ look: "ticket", hash: hash.repeat(64), at: 0, turn: 0, measure: true, ...more });
function sample(own: LookFrame | null, more: Partial<CardSample> = {}): CardSample {
  const play = parseAnimationPlay({
    id: "sample",
    animation: "marquee-cheer",
    lane: "alerts",
    variables: { user: "Wren", bits: "500", message: "gg" },
    durationMs: LENGTH,
  });
  if (!play.ok) throw new Error(play.error);
  return {
    play: play.value,
    ...{ alert: "cheer", variation: null, values: { user: "Wren", amount: "500", bits: "500", message: "gg" } },
    ...{ look: own, at: 3_000, playing: false, turn: 1, ...more },
  };
}

type Told = readonly ["play", LookPlay] | readonly ["seek", number, boolean] | readonly ["rest"];
function page() {
  const frames: (OpenLookHandlers & {
    readonly url: string;
    readonly told: Told[];
    readonly tried: LookPlay[];
    measured: ((part: LookMeasured) => void) | null;
    closed: boolean;
  })[] = [];
  /** What comes of trying it as an alert with these classes: nobody sees it, or it never finishes. */
  let how = (_classes: readonly string[]): "seen" | "blank" | "stuck" => "seen";
  const animator = fakeAnimator();
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: animator.animate })], {
    cards: (timers) =>
      createAlertCards({
        timers,
        watch: false,
        changed: () => undefined,
        hidden: () => false,
        frames: {
          open(_container, url, _first, handlers) {
            const own: (typeof frames)[number] = { ...handlers, url, told: [], tried: [], measured: null, closed: false };
            frames.push(own);
            return {
              ...{ send: () => undefined, show: () => undefined, count: () => undefined, leave: () => undefined },
              close: () => void (own.closed = true),
              tryAs(play, done) {
                own.tried.push(play);
                const came = how(play.state.classes);
                if (came !== "stuck") return done(came === "blank");
                // As in a browser: the frame on show is in the same process, and goes with it.
                own.failed("stuck");
                for (const other of frames) if (other !== own && !other.closed) other.failed("beside");
              },
              measure: (done) => (own.measured = done),
              play: (play) => void own.told.push(["play", play]),
              seek: (at, held) => void own.told.push(["seek", at, held]),
              rest: () => void own.told.push(["rest"]),
            };
          },
          style: (_theme, _own, trial) => (trial?.accent ? { "--ss-accent": trial.accent } : {}),
          countPage: () => undefined,
          visible: () => true,
        },
      }),
  });
  const show = (cardSample: CardSample | undefined) => h.place("stage", "animation-stage", { lane: "alerts", plays: "animations", cardSample });
  const drawn = () => (h.root("stage").find("ss-anim") as FakeAnimElement[]).filter((e) => !e.classList.contains("ss-anim-look"));
  /** Where the animation is, by its longest-running part. */
  const at = () => Math.max(...animator.live().map((a) => Number(a.currentTime)));
  const covered = () => drawn().map((e) => e.find("ss-anim__under").some((u) => u.dataset.covered !== undefined));
  return { ...h, frames, animator, show, drawn, at, covered, how: (next: typeof how) => (how = next) };
}

describe("a made-up alert on the preview", () => {
  it("knows where an animation is in an alert of another length", () => {
    const doc = { durationMs: 6_000, markers: [{ name: "exit", t: 5_000 }] } as Parameters<typeof animationTime>[0];
    const at = (length: number, ...times: number[]) => times.map((t) => animationTime(doc, length, t));
    expect(at(6_000, 0, 5_500, 9_000)).toEqual([0, 5_500, 6_000]);
    // Longer waits at the marker; shorter goes there early.
    expect(at(9_000, 4_000, 7_000, 8_500, 9_000)).toEqual([4_000, 5_000, 5_500, 6_000]);
    expect(at(3_000, 1_000, 2_000, 3_000)).toEqual([1_000, 5_000, 6_000]);
  });

  it("stands at the moment asked once its look is ready, and goes to another when it is dragged there", () => {
    const p = page();
    p.show(sample(look("a")));
    // Nothing is drawn that the look would only replace.
    expect(p.drawn()).toHaveLength(0);
    p.frames[0]!.ready();
    expect(p.covered()).toEqual([true]);
    const [, first, second] = p.frames[0]!.told;
    expect(first).toMatchObject([
      "play",
      { at: 3_000, lengthMs: LENGTH, state: { texts: { title: "Wren", number: "500" }, classes: ["cheer", "has-message", "at-top"] } },
    ]);
    expect(second).toEqual(["seek", 3_000, true]);
    expect([p.at(), p.animator.live().some((a) => a.playing)]).toEqual([3_000, false]);
    p.timers.advance(5_000);
    p.show(sample(look("a"), { at: 1_250, turn: 2 }));
    expect([p.frames[0]!.told.at(-1), p.at(), p.drawn().length]).toEqual([["seek", 1_250, true], 1_250, 1]);
  });

  it("plays from there to its end at the alert's own length, and stays there", () => {
    const p = page();
    p.show(sample(look("a"), { playing: true }));
    p.frames[0]!.ready();
    expect(p.frames[0]!.told.at(-1)).toEqual(["seek", 3_000, false]);
    p.timers.advance(5_990);
    expect(p.drawn()).toHaveLength(1);
    p.timers.advance(2_000);
    // Changed now, it is drawn at the end.
    p.show(sample(look("a"), { playing: true, values: { user: "Bea" } }));
    expect(p.frames[0]!.told.at(-1)).toEqual(["seek", LENGTH, true]);
  });

  it("draws a look that has changed at the moment it had got to, and only once it is ready", () => {
    const p = page();
    p.show(sample(look("a"), { playing: true }));
    p.frames[0]!.ready();
    p.timers.advance(1_000);
    p.show(sample(look("b"), { playing: true }));
    p.timers.advance(500);
    // The one before it plays on meanwhile.
    expect([p.frames.length, p.frames[0]!.told.at(-1), p.covered()]).toEqual([2, ["seek", 3_000, false], [true]]);
    p.frames[1]!.ready();
    expect(p.frames[1]!.told.at(-1)).toEqual(["seek", 4_500, false]);
    expect([p.frames[0]!.told.at(-1), p.drawn().length]).toEqual([["rest"], 1]);
    // An easy setting tried on the same version: the same frame, at the same moment.
    p.show(sample(look("b", { trial: { accent: "#ff0000" } }), { playing: true }));
    expect(p.frames).toHaveLength(2);
    expect(p.frames[1]!.told.at(-2)).toMatchObject(["play", { at: 4_500, state: { style: { "--ss-accent": "#ff0000" } } }]);
  });

  it("has the built-in card where there is no look, or it can't be drawn, and says how a look measures", () => {
    const p = page();
    p.show(sample(null));
    expect([p.frames.length, p.covered(), p.at()]).toEqual([0, [false], 3_000]);
    p.show(sample(look("a")));
    p.frames[0]!.failed("file", "lava.png");
    expect(p.covered()).toEqual([false]);
    expect(p.cards!.reports()!.looks).toMatchObject([{ state: "undrawn", why: "file", file: "lava.png" }]);
    p.show(sample(look("b")));
    p.frames[1]!.ready();
    p.frames[1]!.measured!({ ms: 0.5 });
    p.frames[1]!.measured!({ cut: 12, blank: true });
    expect(p.cards!.reports()!.looks.find((l) => l.state === "ready")).toMatchObject({ measured: { ms: 0.5, cut: 12, blank: true } });
    p.show(undefined);
    expect(p.drawn()).toHaveLength(0);
  });

  const words = (alert: "donation" | "cheer" | "raid", user = "Wren") => ({
    ...{ alert, values: { user, amount: "£5.00" }, title: user, main: "gave £5.00", second: "", lengthMs: 7_000 },
  });
  const TRIES = [words("donation"), words("donation", "the_longest_name_there_is"), words("cheer"), words("raid")];

  it("tries a look that is measured as every other kind of alert too, once, out of sight", () => {
    const p = page();
    p.how((classes) => (classes.includes("donation") && classes.includes("long-name") ? "blank" : "seen"));
    p.show(sample(look("a"), { tries: TRIES }));
    p.frames[0]!.ready();
    expect(p.cards!.reports()!.looks[0]!.measured).toEqual({ alerts: { done: false, stuck: null, blank: [] } });
    const [, trial] = p.frames;
    trial!.ready();
    expect(trial!.tried.map((t) => [t.state.classes[0], t.lengthMs, t.held])).toEqual([
      ["donation", 7_000, true],
      ["donation", 7_000, true],
      ["cheer", 7_000, true],
      ["raid", 7_000, true],
    ]);
    // Out of sight with a long name is out of sight.
    expect(p.cards!.reports()!.looks[0]!.measured).toEqual({ alerts: { done: true, stuck: null, blank: ["donation"] } });
    expect(trial!.closed).toBe(true);
    p.show(sample(look("a"), { tries: TRIES, turn: 9 }));
    expect(p.frames).toHaveLength(2);
  });

  it("says as which alert a look never finishes, though the one on show has to be opened again for it", () => {
    const p = page();
    p.how((classes) => (classes.includes("cheer") ? "stuck" : "seen"));
    p.show(sample(look("a"), { tries: TRIES }));
    p.frames[0]!.ready();
    p.frames[1]!.ready();
    p.timers.advance(600);
    p.frames[2]!.ready();
    expect(p.cards!.reports()!.looks[0]).toMatchObject({ state: "ready", measured: { alerts: { done: true, stuck: "cheer", blank: [] } } });
    // Not tried a second time.
    expect(p.frames).toHaveLength(3);
    // And the look is on show again, not the built-in card that took over from it.
    expect([p.covered(), p.frames[2]!.told.at(-1)]).toEqual([[true], ["seek", 3_000, true]]);
  });

  it("goes on trying until a look has been tried as every kind, however often another stops it or its frame says nothing", () => {
    const p = page();
    p.show(sample(look("a"), { tries: TRIES }));
    p.frames[0]!.ready();
    const now = () => p.cards!.reports()!.looks[0]!.measured!.alerts!;
    const within = (ms: number, is: () => boolean) => {
      for (let i = 0; i < ms && !is(); i += 100) p.timers.advance(100);
      expect(is()).toBe(true);
    };
    for (let i = 1; i <= 6; i++) {
      if (i % 2 === 1) p.frames[i]!.failed("beside");
      else within(12_000, () => p.frames[i]!.closed);
      expect([p.frames[i]!.closed, now().done]).toEqual([true, false]);
      within(10_000, () => p.frames.length === i + 2);
    }
    p.frames[7]!.ready();
    expect(now()).toEqual({ done: true, stuck: null, blank: [] });
    p.timers.advance(60_000);
    expect(p.frames).toHaveLength(8);
  });

  it("gives the Studio the same values and times, and takes no nonsense", () => {
    const own = look("a", { ownWay: { inMs: 300, outMs: 700 } });
    expect(cardSampleNow(sample(own), builtInLibrary())).toMatchObject({ texts: { alert: "Cheer", title: "Wren" }, lengthMs: LENGTH, inMs: 300, outMs: 700 });
    for (const bad of [undefined, 1, {}, { ...sample(own), at: "now" }]) expect(cardSampleNow(bad, builtInLibrary())).toBeNull();
  });
});
