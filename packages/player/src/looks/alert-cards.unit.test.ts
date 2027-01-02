/**
 * Alerts drawn by the streamer's own looks (decision 72, O-35), on the Alerts widget with only the browser's frames made up.
 * What matters most is held against the same alerts without looks: whatever a look does, each alert is seen from its first
 * moment to its last, once, and the next one starts when it would have.
 */
import {
  alertCardNow,
  ANIMATION_FEED_EVENTS,
  animationHasCard,
  BUILT_IN_ANIMATIONS,
  LOOK_LIMITS,
  type AnimationPlayCard,
  type AnyAlertKey,
  type LookFrame,
  type LookPlay,
  type LookState,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { cardOf, cardTimes } from "../animation/card-look.js";
import { animationStage } from "../animation/stage-widget.js";
import { animationWidgetHarness, fakePages, type FakeAnimElement } from "../animation/testing.js";
import { createAlertCards } from "./alert-cards.js";
import type { LookFrames, OpenLookHandlers } from "./looks.js";

const HASH = "a".repeat(64);
const look = (id: string, more: Partial<LookFrame> = {}): LookFrame => ({ look: id, hash: HASH, at: 1, turn: 0, ...more });
const card = (id: string, more: Partial<LookFrame> = {}): AnimationPlayCard => ({
  look: look(id, more),
  alert: "cheer",
  variation: 2,
  values: { user: "Wren", amount: "500", bits: "500", message: "gg" },
});

interface FakeFrame extends OpenLookHandlers {
  readonly url: string;
  /** What it was told, in order. */
  readonly told: ({ play: LookPlay } | { say: LookState } | "leave" | "rest")[];
  /** What it was measured as, and what it was tried as. */
  readonly tried: LookPlay[];
  closed: boolean;
}

function page({ looks = true, props = {} } = {}) {
  const frames: FakeFrame[] = [];
  let auto = true;
  /** What comes of trying it as an alert with these classes. */
  /** "blank": not in the middle of the alert, but at another moment. "never": at none. */
  let tried = (_classes: readonly string[]): "seen" | "blank" | "never" | "stuck" => "seen";
  /** The page's frames a second, by how many looks are playing. */
  let fps = (_playing: number) => 60;
  let playing = 0;
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })], {
    ...(looks
      ? {
          cards: (timers) => {
            const browser: LookFrames = {
              open(_container, url, _first, handlers) {
                const own: FakeFrame = { ...handlers, url, told: [], tried: [], closed: false };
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
                  count: (ms, done) => void timers.set(() => done({ frames: fps(playing), ms }), ms),
                  measure: () => undefined,
                  play: (play) => (own.told.push({ play }), put(true)),
                  seek: () => undefined,
                  leave: () => void own.told.push("leave"),
                  tryAs(play, done) {
                    own.tried.push(play);
                    const how = tried(play.state.classes);
                    if (how === "stuck") timers.set(() => own.closed || own.failed("stuck"), 5_000);
                    else timers.set(() => own.closed || done(how === "blank" || how === "never", how === "never"), 5);
                  },
                  rest: () => (own.told.push("rest"), put(false)),
                  vars: () => undefined,
                  place: () => false,
                  close: () => ((own.closed = true), put(false)),
                };
              },
              style: () => ({}),
              countPage: (ms, done) => void timers.set(() => done({ frames: fps(playing), ms }), ms),
              visible: () => true,
            };
            return createAlertCards({ timers, frames: browser, changed: () => undefined, hidden: () => false });
          },
        }
      : {}),
  });
  const cardLooks = [look("board"), look("other")];
  h.place("stage", "animation-stage", { lane: "alerts", cardLooks, ...props });
  h.timers.advance(30_000);
  const find = (name: string) => h.root("stage").find(name) as FakeAnimElement[];
  const plays = () => find("ss-anim").filter((e) => !e.classList.contains("ss-anim-look"));
  /** Every alert's first and last moment, as the page has them. */
  const seen = new Map<string, { from: number; to: number; times: number; covered: boolean[] }>();
  let last = new Set<string>();
  const note = () => {
    const now = plays();
    const ids = new Set(now.map((e) => e.dataset.play!));
    for (const element of now) {
      const id = element.dataset.play!;
      const was = seen.get(id);
      const covered = (element.find("ss-anim__under") as FakeAnimElement[]).some((u) => u.dataset.covered !== undefined);
      if (!was) seen.set(id, { from: h.timers.now(), to: h.timers.now(), times: 1, covered: [covered] });
      else {
        if (!last.has(id)) was.times++;
        was.to = h.timers.now();
        if (was.covered.at(-1) !== covered) was.covered.push(covered);
      }
    }
    last = ids;
  };
  return {
    ...h,
    frames,
    open: () => frames.filter((f) => !f.closed),
    find,
    plays,
    seen,
    manual: () => (auto = false),
    fps: (next: typeof fps) => (fps = next),
    trying: (next: typeof tried) => (tried = next),
    said: () => h.cards?.reports(),
    reports: () => h.cards!.reports()!.looks,
    /** Time going by, a hundredth of a second at a time. */
    run(ms: number, at?: (now: number) => void) {
      const began = h.timers.now();
      note();
      for (let t = 0; t < ms; t += 10) {
        h.timers.advance(10);
        at?.(h.timers.now() - began);
        note();
      }
    },
    play: (id: string, own: AnimationPlayCard | null = card("board"), more: Record<string, unknown> = {}) =>
      h.emit(ANIMATION_FEED_EVENTS.play, {
        ...{ id, animation: "marquee-cheer", lane: "alerts", variables: { user: "Wren", bits: "500", amount: "500", message: "gg" }, text: {} },
        ...{ durationMs: null, sound: null, together: false, test: false, tag: null, countdownTo: null },
        ...(own ? { card: own } : {}),
        ...more,
      }),
    cards: () => h.cards?.reports()?.cards ?? [],
    state: (id: string) => h.cards?.reports()?.looks.find((l) => l.look === id)?.state,
  };
}
type Page = ReturnType<typeof page>;

describe("an alert drawn by a look of its own", () => {
  it("plays in a frame that was ready, told its words, classes and times, over the built-in card out of sight", () => {
    const p = page();
    expect(p.open().map((f) => f.url)).toEqual([`/look/board/${HASH}/`, `/look/other/${HASH}/`]);
    p.play("a");
    const [frame] = p.frames;
    expect(frame!.told.filter((t) => t !== "rest")).toEqual([
      {
        play: {
          ...{ lengthMs: 6000, inMs: 480, outMs: 560, stays: false, at: 0, held: false },
          state: {
            texts: {
              user: "Wren",
              amount: "500",
              bits: "500",
              message: "gg",
              title: "Wren",
              main: "Cheered 500 bits",
              second: "gg",
              alert: "Cheer",
              number: "500",
            },
            vars: { "--number": 500, "--room": 960 },
            classes: ["cheer", "has-message", "variation-2", "at-top"],
            ...{ pulse: [], lists: { missed: [] }, style: {} },
          },
        },
      },
    ]);
    const root = p.find("ss-anim-look").find((e) => e.classList.contains("is-on"))!;
    expect(root).toBeDefined();
    p.run(5990);
    expect(p.seen.get("a")).toMatchObject({ covered: [true] });
    p.run(20);
    expect(p.plays()).toEqual([]);
    expect([frame!.told.at(-1), root.classList.contains("is-on"), p.cards()]).toEqual(["rest", false, []]);
    // Used again for the next.
    p.play("b");
    p.run(6010);
    expect(p.frames).toHaveLength(2);
  });

  it("says swear words covered meanwhile where they stand, and is gone at once with Skip", () => {
    const p = page();
    p.play("a");
    p.run(1000);
    p.emit(ANIMATION_FEED_EVENTS.words, {
      id: "a",
      variables: { user: "Wren", bits: "500", message: "****" },
      tag: null,
      values: { user: "Wren", message: "****" },
    });
    expect(p.frames[0]!.told.at(-1)).toMatchObject({ say: { texts: { message: "****", second: "****" } } });
    p.emit(ANIMATION_FEED_EVENTS.stop, { id: "a" });
    expect([p.plays().length, p.frames[0]!.told.at(-1), p.find("ss-anim-look").some((e) => e.classList.contains("is-on"))]).toEqual([0, "rest", false]);
    expect(p.cards()).toEqual([]);
  });

  const slowLook = (p: Page) => p.fps((playing) => (playing > 0 ? 14 : 60));
  const FAILURES: Record<string, { before?: (p: Page) => void; during?: (p: Page) => (at: number) => void; how: string; until: number; covered: boolean[] }> = {
    "isn't ready": {
      before: (p) => {
        p.manual();
        p.place("stage", "animation-stage", { lane: "alerts", cardLooks: [look("late")] });
      },
      ...{ how: "late", until: 0, covered: [false] },
    },
    "closes half-way": { during: (p) => (at) => void (at === 2100 && p.frames[0]!.failed("gone")), how: "broke", until: 2100, covered: [true, false] },
    "has an error on its way out": {
      during: (p) => (at) => void (at === 5900 && p.frames[0]!.failed("error")),
      how: "broke",
      until: 5900,
      covered: [true, false],
    },
    "slows the stream": { before: slowLook, how: "slow", until: 3000, covered: [true, false] },
  };
  it.each(Object.entries(FAILURES))("is finished by the built-in card at the same moment when it %s: never cut short, longer, or twice", (_name, failure) => {
    const own = card(failure.how === "late" ? "late" : "board");
    const run = (p: Page, mine: AnimationPlayCard | null) => {
      const during = mine ? failure.during?.(p) : undefined;
      for (const id of ["a", "b", "c"]) p.play(id, mine);
      p.run(19_000, during);
      return [...p.seen].map(([id, { from, to, times }]) => ({ id, from, to, times }));
    };
    const p = page();
    failure.before?.(p);
    const started = p.timers.now();
    const plain = page({ looks: false });
    const mine = run(p, own).map((x) => ({ ...x, from: x.from - started, to: x.to - started }));
    const without = run(plain, null).map((x) => ({ ...x, from: x.from - 30_000, to: x.to - 30_000 }));
    expect(mine).toEqual(without);
    expect(mine.map((x) => x.times)).toEqual([1, 1, 1]);
    expect(p.seen.get("a")!.covered).toEqual(failure.covered);
    const [said] = p.cards();
    expect(said).toMatchObject({ play: "a", how: failure.how, length: 6000 });
    expect(Math.abs(said!.until - failure.until)).toBeLessThanOrEqual(100);
    expect(p.plays()).toEqual([]);
  });

  it("stays away when the page is quicker without it, and comes back when the animation is what is slow", () => {
    const p = page();
    slowLook(p);
    p.play("a");
    p.run(6100);
    expect(p.state("board")).toBe("slow");
    expect(p.cards()).toMatchObject([{ how: "slow", fps: 14, smooth: 60 }]);
    p.play("b");
    p.run(6100);
    expect(p.seen.get("b")!.covered).toEqual([false]);
    // The other look of this page has nothing to do with it, and "Try it again now" is another turn.
    expect(p.state("other")).toBe("ready");
    p.fps(() => 60);
    p.place("stage", "animation-stage", { lane: "alerts", cardLooks: [look("board", { turn: 1 })] });
    p.run(100);
    p.play("c", card("board", { turn: 1 }));
    p.run(6100);
    expect(p.seen.get("c")!.covered).toEqual([true]);

    const q = page();
    q.fps(() => (q.plays().length > 0 ? 14 : 60));
    q.play("a");
    q.run(6100);
    expect(q.seen.get("a")!.covered).toEqual([true, false]);
    expect(q.state("board")).toBe("ready");
    // Known now to be the animation: the look is there for the next, and isn't asked again.
    q.play("b");
    q.run(6100);
    expect(q.seen.get("b")!.covered).toEqual([true]);
    expect(q.cards()).toHaveLength(1);
  });

  it("carries slow seconds over from a short alert to the next with the look", () => {
    const p = page({ props: { cardLooks: [look("board")] } });
    slowLook(p);
    for (const id of ["a", "b"]) p.play(id, card("board"), { durationMs: 2500 });
    p.run(5200);
    expect([p.seen.get("a")!.covered, p.seen.get("b")!.covered]).toEqual([[true], [true, false]]);
  });
});

describe("finding out which look is slow", () => {
  it("says nothing of an alert over before that is known, and is quicker with the next", () => {
    const p = page({ props: { cardLooks: [look("board")] } });
    p.fps((playing) => (playing > 0 ? 14 : 60));
    p.play("a", card("board"), { durationMs: 3500 });
    p.run(3500);
    expect(p.seen.get("a")!.covered).toEqual([true, false]);
    expect(p.cards()).toMatchObject([{ play: "a", how: "slow", fps: 14 }]);
    expect(p.cards()[0]).not.toHaveProperty("smooth");
    expect(p.state("board")).toBe("ready");
    p.play("b");
    p.run(6000);
    expect(p.cards()[1]).toMatchObject({ play: "b", how: "slow", smooth: 60 });
    expect(p.cards()[1]!.until).toBeLessThan(1200);
    expect(p.state("board")).toBe("slow");
  });

  it("blames only the slowest of two playing together, and never one alone on a slow page nobody can see", () => {
    const p = page();
    p.fps((playing) => (playing > 0 ? 12 : 60));
    p.play("a", card("board", { at: 5 }), { together: true });
    p.play("b", card("other", { at: 9 }), { together: true });
    p.run(6000);
    // As slow as each other: the newest is to blame, and both alerts were finished by their built-in cards.
    expect([p.state("board"), p.state("other")]).toEqual(["ready", "slow"]);
    expect([p.seen.get("a")!.covered, p.seen.get("b")!.covered]).toEqual([
      [true, false],
      [true, false],
    ]);
    const q = page();
    q.fps((playing) => (playing > 0 ? 0 : 60));
    q.play("a");
    q.run(6000);
    expect(q.seen.get("a")!.covered).toEqual([true]);
  });
});

describe("a look that never finishes, or that nobody can see (decision 72)", () => {
  const as = (alert: "cheer" | "donation", id = "board"): AnimationPlayCard => ({ ...card(id), alert });

  it("gives way within the same alert as soon as it doesn't answer, and stays away once it never will", () => {
    const p = page();
    p.play("a", as("donation"));
    p.run(1_000);
    p.frames[0]!.late(true);
    expect(p.cards()).toMatchObject([{ play: "a", how: "broke", why: "time", until: 1_000, length: 6_000 }]);
    p.run(3_000);
    p.frames[0]!.failed("stuck");
    expect([p.state("board"), p.state("other"), p.frames[0]!.closed]).toEqual(["stuck", "ready", true]);
    p.run(2_100);
    expect(p.seen.get("a")).toMatchObject({ times: 1, covered: [true, false] });
    expect(p.seen.get("a")!.to - p.seen.get("a")!.from).toBe(5_990);
    // Not in any other alert either, until it is changed or tried again.
    p.play("b", as("cheer"));
    p.run(6_100);
    p.run(10 * 60_000);
    expect(p.seen.get("b")!.covered).toEqual([false]);
    expect([p.frames.filter((f) => f.url.includes("board")).length, p.state("board")]).toEqual([1, "stuck"]);
    p.place("stage", "animation-stage", { lane: "alerts", cardLooks: [look("board", { turn: 1 })] });
    p.run(100);
    expect(p.state("board")).toBe("ready");
  });

  it("is used again when it was only slow to answer, and never for an alert that starts meanwhile", () => {
    const p = page();
    p.play("a");
    p.run(1_000);
    p.frames[0]!.late(true);
    p.run(5_100);
    p.play("b");
    p.run(6_100);
    expect(p.seen.get("b")!.covered[0]).toBe(false);
    p.frames[0]!.late(false);
    expect(p.state("board")).toBe("ready");
    p.run(100);
    p.play("c");
    p.run(6_100);
    expect(p.seen.get("c")!.covered).toEqual([true]);
  });

  it("isn't blamed when another look stopped it, and is there again in half a second", () => {
    const p = page();
    p.play("a", card("other"));
    p.run(500);
    p.frames[1]!.failed("beside");
    expect(p.cards()).toMatchObject([{ play: "a", how: "broke", why: "beside" }]);
    p.run(700);
    expect(p.state("other")).toBe("ready");
  });

  it("gives way in the alert whose words nobody sees, has the built-in card for that kind from then on, and goes on with the others", () => {
    const p = page();
    p.play("a", as("donation"));
    p.run(1_200);
    p.frames[0]!.unseen!();
    p.run(4_900);
    expect(p.seen.get("a")!.covered).toEqual([true, false]);
    expect(p.cards()).toMatchObject([{ play: "a", how: "unseen", until: 1_200 }]);
    p.play("b", as("donation"));
    p.run(6_100);
    p.play("c", as("cheer"));
    p.run(6_100);
    expect([p.seen.get("b")!.covered, p.seen.get("c")!.covered]).toEqual([[false], [true]]);
    expect(p.cards().at(-1)).toMatchObject({ play: "b", how: "unseen", until: 0 });
    expect(p.state("board")).toBe("ready");
    // Changed, it is asked again.
    const next = { look: "board", hash: "b".repeat(64), at: 2, turn: 0 };
    p.place("stage", "animation-stage", { lane: "alerts", cardLooks: [next] });
    p.run(100);
    p.play("d", { ...as("donation"), look: next });
    p.run(6_100);
    expect(p.seen.get("d")!.covered).toEqual([true]);
  });

  const covered = (p: Page, id: string) => p.seen.get(id)!.covered;

  it("finds one sub tier alone, keeps the card for the others, and says which it was for the Core to keep", () => {
    const p = page();
    const tier = (n: number): AnimationPlayCard => ({ ...card("board"), alert: "subscription", variation: 1, values: { user: "Wren", tier: `Tier ${n}` } });
    p.play("a", tier(3));
    p.run(1_200);
    expect(p.reports().map((l) => l.unseen)).toEqual([undefined, undefined]);
    p.frames[0]!.unseen!();
    p.run(4_900);
    p.play("b", tier(1));
    p.run(6_100);
    p.play("c", tier(3));
    p.run(6_100);
    expect([covered(p, "a"), covered(p, "b"), covered(p, "c")]).toEqual([[true, false], [true], [false]]);
    expect(p.reports().map((l) => l.unseen)).toEqual([["subscription tier-3 variation-1"], undefined]);
    // "Try it again": the page forgets it, and what the Core says holds.
    const again = look("board", { turn: 1 });
    p.place("stage", "animation-stage", { lane: "alerts", cardLooks: [again] });
    p.run(100);
    p.play("d", { ...tier(3), look: again });
    p.run(6_100);
    expect([covered(p, "d"), p.reports()[0]!.unseen]).toEqual([[true], undefined]);
  });

  describe("looked at out of sight, on the page of the Studio's previews", () => {
    const theme = { look: "marquee", accent: null, font: "theme" };
    const as = (alert: string, variation: number | null = null, more: object = {}) => ({
      ...{ kind: alert, lengthMs: 6_000 },
      now: alertCardNow({ alert: alert as AnyAlertKey, values: { user: "Wren", ...more } }, { title: "Wren", main: "m", second: "", variation }),
    });
    const lookOver = (alerts: object[], turn = 1, more: object = {}) => ({ turn, look: look("typed"), theme, alerts, ...more });
    const looks = (p: Page, over: unknown) => p.place("stage", "animation-stage", { lane: "alerts", cardLooks: [], lookOver: over });
    const said = (p: Page) => p.said()?.over;

    it("says which alerts it shows at no moment: a whole kind, one size or one tier; and never one that is only hidden half-way", () => {
      const p = page({ props: { cardLooks: [] } });
      p.trying((classes) => {
        if (classes.includes("raid") || classes.includes("variation-3") || classes.includes("tier-2")) return "never";
        return classes.includes("cheer") ? "blank" : "seen";
      });
      const sub = (n: number) => as("subscription", null, { tier: `Tier ${n}` });
      looks(p, lookOver([as("raid"), as("raid", 1), as("cheer"), as("cheer", 3), sub(1), sub(2), sub(3)]));
      expect(said(p)).toEqual({ hash: HASH, turn: 1, done: false, whole: true, hides: [] });
      p.run(1_000);
      expect(said(p)).toEqual({ hash: HASH, turn: 1, done: true, whole: true, hides: ["raid *", "cheer variation-3", "subscription tier-2"] });
      // It has no more to do with it, and the same again is no new one.
      expect(p.open()).toEqual([]);
      looks(p, lookOver([as("raid")]));
      p.run(1_000);
      expect(p.frames).toHaveLength(1);
      p.trying(() => "seen");
      looks(p, lookOver([as("raid")], 2));
      p.run(1_000);
      expect(said(p)).toMatchObject({ turn: 2, done: true, hides: [] });
      looks(p, undefined);
      expect(said(p)).toBeUndefined();
    });

    it("tries a sound's small alert as one, says so when it couldn't be drawn, and keeps what it found before HTML that never ends", () => {
      const p = page({ props: { cardLooks: [] } });
      p.trying(() => "never");
      const sound = { user: "Wren", text: "Wren played #bonk", name: "#bonk", place: "top" };
      looks(p, lookOver([], 1, { sound }));
      p.run(1_000);
      expect(said(p)).toMatchObject({ done: true, whole: true, hides: [""] });

      p.manual();
      looks(p, lookOver([as("raid")], 2));
      p.frames.at(-1)!.failed("file", "a.png");
      expect(said(p)).toMatchObject({ turn: 2, done: true, whole: false, hides: [] });
    });

    it("never happens on the overlay: nothing is opened or tried there for it", () => {
      const p = page();
      p.play("a", card("board"));
      p.run(6_100);
      expect([p.frames.length, p.frames.flatMap((f) => f.tried), p.said()?.over]).toEqual([2, [], undefined]);
    });
  });

  it("says while it draws an alert that it does, so the Core notices a page that then falls silent", () => {
    const p = page();
    const playing = () => p.reports().map((l) => [l.look, l.playing ?? false]);
    expect(playing()).toEqual([
      ["board", false],
      ["other", false],
    ]);
    p.play("a");
    p.run(100);
    expect(playing()).toEqual([
      ["board", true],
      ["other", false],
    ]);
    p.run(6_000);
    expect(playing()[0]).toEqual(["board", false]);
  });

  it("can't rest its way past the count: heavy for three quarters of every eight seconds, it is off within a few alerts", () => {
    const p = page({ props: { cardLooks: [look("board")] } });
    p.fps((playing) => (playing > 0 && p.timers.now() % 8_000 < 6_000 ? 14 : 60));
    for (let i = 0; i < 12; i++) p.play(`r${i}`, card("board"));
    p.run(73_000);
    expect(p.state("board")).toBe("slow");
    expect(p.cards().filter((c) => c.how === "slow" && c.until > 0).length).toBeLessThanOrEqual(3);
  });
});

describe("many alerts at once", () => {
  it("uses one frame again and again for a queue, however long", () => {
    const p = page({ props: { cardLooks: [look("board")] } });
    for (let i = 0; i < 40; i++) p.play(`q${i}`, card("board"), { durationMs: 1000 });
    p.run(41_000);
    expect([...p.seen.values()].every((s) => s.times === 1 && s.covered.length === 1 && s.covered[0])).toBe(true);
    expect([p.seen.size, p.frames.length]).toEqual([40, 1]);
  });

  it("never has more open than eight for a gift bomb played together, shows every alert, and closes the spares", () => {
    const p = page({ props: { cardLooks: [look("board")] } });
    let most = 0;
    for (let i = 0; i < 40; i++) {
      p.play(`g${i}`, card("board"), { together: true });
      p.run(50);
      most = Math.max(most, p.open().length);
    }
    p.run(6000, () => (most = Math.max(most, p.open().length)));
    expect(most).toBe(LOOK_LIMITS.alerts.open);
    expect(p.seen.size).toBe(40);
    expect([...p.seen.values()].every((s) => s.times === 1 && s.to - s.from >= 5980 && s.to - s.from <= 6000)).toBe(true);
    // The first had its look; those with none left had the built-in card, all of it, and none changed half-way.
    expect(p.seen.get("g0")!.covered).toEqual([true]);
    expect([...p.seen.values()].every((s) => s.covered.length === 1)).toBe(true);
    expect([...p.seen.values()].filter((s) => s.covered[0]).length).toBe(LOOK_LIMITS.alerts.open);
    expect(p.cards().at(-1)).toMatchObject({ how: "crowded" });
    p.run(31_000);
    expect(p.open()).toHaveLength(1);
    // All the same moment: one had a look ready.
    for (let i = 0; i < 12; i++) p.play(`h${i}`, card("board"), { together: true });
    expect(p.open().length).toBeLessThanOrEqual(LOOK_LIMITS.alerts.open);
  });

  it("has a look ready for every alert of a theme that gives each its own, and still draws no more than eight at once", () => {
    const ids = Array.from({ length: 24 }, (_, i) => `own-${i}`);
    const p = page({ props: { cardLooks: ids.map((id) => look(id)) } });
    expect(p.open()).toHaveLength(ids.length);
    // One after the other: none is opened when its alert comes, so none has the built-in card.
    for (const id of ids) p.play(id, card(id), { durationMs: 1000 });
    p.run(25_000);
    expect([...p.seen.values()].map((s) => s.covered)).toEqual(ids.map(() => [true]));
    // All at the same moment.
    for (const id of ids) p.play(`x-${id}`, card(id), { together: true });
    p.run(100);
    expect(ids.filter((id) => p.seen.get(`x-${id}`)!.covered[0])).toHaveLength(LOOK_LIMITS.alerts.open);
    expect(p.cards().at(-1)).toMatchObject({ how: "crowded" });
    p.run(40_000);
    expect(p.open()).toHaveLength(ids.length);
  });

  it("closes every frame with the stage, or when the last alert's look is taken away", () => {
    const p = page();
    p.play("a");
    p.run(500);
    p.host.apply([]);
    expect(p.open()).toEqual([]);
    const q = page();
    q.place("stage", "animation-stage", { lane: "alerts" });
    expect(q.open()).toEqual([]);
    expect(q.cards()).toEqual([]);
  });

  it("opens a stage's frame as soon as another's has gone, when there was no room for it at first", () => {
    const p = page();
    const stage = (id: string) => ({
      ...{ id, type: "animation-stage", props: { lane: "alerts", cardLooks: [look(id)] } },
      placement: { x: 0, y: 0, width: 1920, height: 1080, layer: 0, visible: true },
    });
    const ids = (page: string) => Array.from({ length: LOOK_LIMITS.alerts.ready }, (_, i) => `${page}-${i}`);
    const open = () => p.open().map((frame) => frame.url.split("/")[2]);
    // As the Studio's previews are when another page is opened: all of the new ones come, and then the old ones go.
    p.host.apply(ids("alerts").map((id) => stage(id)));
    p.host.apply([...ids("alerts"), ...ids("theme")].map((id) => stage(id)));
    expect(open()).toEqual(ids("alerts"));
    p.host.apply(ids("theme").map((id) => stage(id)));
    expect(open().toSorted()).toEqual(ids("theme").toSorted());
    // And when one that stays has no use for its look any more.
    p.host.apply([...ids("theme"), "last"].map((id) => stage(id)));
    expect(open()).not.toContain("last");
    p.host.apply([{ ...stage("theme-0"), props: { lane: "alerts", cardLooks: [] } }, ...[...ids("theme").slice(1), "last"].map((id) => stage(id))]);
    expect(open()).toContain("last");
  });
});

describe("where a look goes in an animation, and when", () => {
  it("is known for every one of ShowSteward's own animations that the Core says has a card, and no other", () => {
    const library = builtInLibrary();
    for (const entry of BUILT_IN_ANIMATIONS) {
      const doc = library.get(entry.id);
      if (!doc) throw new Error(entry.id);
      const own = cardOf(doc);
      expect(own !== null, entry.id).toBe(animationHasCard(entry));
      if (!own) continue;
      expect(own.scale, entry.id).toBeGreaterThanOrEqual(0.5);
      expect(own.scale, entry.id).toBeLessThanOrEqual(1.5);
      const { lengthMs, inMs, outMs } = cardTimes(doc, null, false, "animation");
      expect([entry.id, lengthMs, inMs > 0 && inMs <= 2500, outMs > 0 && outMs <= 2500]).toEqual([entry.id, doc.durationMs, true, true]);
    }
  });

  it("keeps the way in and out inside a short alert, and the look's own times when it has them", () => {
    const doc = builtInLibrary().get("marquee-cheer")!;
    for (const ms of [1000, 3000, 20_000]) {
      const { lengthMs, inMs, outMs } = cardTimes(doc, ms, false, "top");
      expect(inMs + outMs).toBeLessThanOrEqual(lengthMs);
      expect(lengthMs).toBe(ms);
    }
    expect(cardTimes(doc, null, false, "animation", { inMs: 1200, outMs: 900 })).toEqual({ lengthMs: 6000, inMs: 1200, outMs: 900, stays: false });
  });
});
