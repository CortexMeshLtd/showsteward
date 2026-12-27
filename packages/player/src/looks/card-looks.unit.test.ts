/**
 * Looks for the cards that come and go (decision 72, "The other widgets"): the poll, prediction, hype train bar, chat
 * highlight, giveaway and heist. What a look is told, from the real widgets in the real player, beside what the built-in
 * card has on show at that moment; the frame is a stand-in.
 */
import { GIVEAWAY_DRAW_MS, LOOK_KINDS, lookKindOf, type LookState, type LookType } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPlayer, defaultRegistry } from "../player.js";
import { FakeElement, fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import type { LookFrames, OpenLookHandlers } from "./looks.js";

const START = 1_000_000;

/** The words on show in the built-in card, without the parts that are hidden. */
function words(e: FakeElement): string {
  if (e.hidden || e.classList.contains("is-going")) return "";
  if (e.tagName === "img") return e.alt;
  return e.children.map((child) => (child instanceof FakeElement ? words(child) : child.textContent)).join(" ");
}
const plain = (text: string): string => text.replace(/\s+/g, " ").trim();

function page(type: LookType) {
  const timers = fakeTimers(START);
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
        rest: () => undefined,
        close: () => (own.on = false),
      };
    },
    style: (_container, own) => ({ "--ss-size": String(own.size ?? 1), "--ss-align": own.align }),
    countPage: () => undefined,
    visible: () => true,
  };
  const player = createPlayer({ timers, frames: fakeFrames(), surface, stage: { show: () => undefined }, registry: defaultRegistry(), looks });
  return {
    timers,
    frames,
    place(props: Record<string, unknown>, hash = "a") {
      const lookFrame = { look: "mine", hash: hash.repeat(64), at: 1, turn: 0 };
      const widget = { ...{ id: "w", type, x: 0, y: 0, width: 700, height: 700, layer: 0, visible: true }, props, lookFrame };
      const applied = player.applyState({ layout: { canvas: { width: 1920, height: 1080 }, widgets: [widget] } });
      expect(applied, JSON.stringify(props)).toMatchObject({ ok: true });
    },
    state: () => frames.at(-1)!.sent.at(-1)!,
    builtIn: () => plain(words(surface.element("w")!)),
  };
}

const said = ({ texts }: LookState) => Object.fromEntries(Object.entries(texts).filter(([, text]) => text !== ""));
const items = (state: LookState, list: string) => state.lists[list]!.map((i) => [...Object.values(i.texts), ...i.classes].join("|"));

// ---------------------------------------------------------------- what each is told, stage by stage

const poll = (over: object = {}) => ({
  id: "p1",
  question: "What next?",
  choices: [
    { title: "The castle", votes: 58 },
    { title: "The sea", votes: 68 },
  ],
  endsAt: START + 72_000,
  phase: "live",
  ...over,
});
const prediction = (over: object = {}) => ({
  id: "r1",
  question: "Beat the boss?",
  outcomes: [
    { title: "Yes", points: 5_700, people: 41 },
    { title: "No", points: 6_700, people: 1 },
  ],
  locksAt: START + 48_000,
  phase: "open",
  winner: null,
  ...over,
});
const train = (over: object = {}) => ({
  ...{ id: "t1", level: 3, progress: 620, goal: 1000, endsAt: START + 222_000, topBits: "mossy_owl", topSubs: "tin_can_tom" },
  ...{ sharedWith: [], kind: "regular", levelUpAt: null },
  ...over,
});
const highlight = (over: object = {}) => ({
  ...{ id: "m1", userId: "4242", name: "mossy_owl", badges: ["moderator"], action: false },
  fragments: [{ text: "well played " }, { emote: "25", text: "Kappa" }],
  ...over,
});
const PRIZE = "Elden Ring key";
const run = { id: "g1", prize: PRIZE, test: false };
const open = (over: object = {}) => ({
  ...run,
  ...{ phase: "open", openedAt: START - 28_000, endsAt: START + 72_000, count: 214, who: "Followers only" },
  last: [
    { name: "Peat", at: START - 4_000 },
    { name: "DeeDee", at: START - 90_000 },
  ],
  enter: { command: "!join", reward: "Golden ticket", word: null },
  ...over,
});
const won = (over: object = {}) => ({ ...run, phase: "winner", winner: "mossy_owl", claimUntil: START + 45_000, place: 1, of: 1, ...over });
const user = (n: string) => ({ id: `id-${n}`, login: n, displayName: n });
const gathering = (crew: [string, number][], over: object = {}) => ({
  ...{ phase: "gathering", id: "h1", currency: "Coins", startedAt: START - 18_000, endsAt: START + 42_000, joinLine: "!heist 100" },
  crew: crew.map(([name, bet]) => ({ user: user(name), bet })),
  ...over,
});
const heistResult = (over: object = {}) => ({
  ...{ phase: "result", id: "h1", currency: "Coins", showUntil: START + 12_000 },
  gotAway: [{ user: user("alex"), bet: 1000, won: 2000 }],
  caught: [{ user: user("tom"), bet: 500 }],
  ...over,
});

interface Case {
  readonly type: LookType;
  readonly props: Record<string, unknown>;
  readonly texts: Record<string, string>;
  readonly classes: readonly string[];
  readonly vars?: Record<string, number>;
  readonly lists?: Record<string, readonly string[]>;
}
const CASES: Record<string, Case> = {
  "a poll that is open": {
    type: "poll",
    props: { poll: poll({ test: true }), textSize: 150 },
    texts: { label: "Poll", question: "What next?", votes: "126 votes", time: "1:12", status: "1:12 left", test: "Test" },
    classes: ["open"],
    vars: { "--seconds": 72 },
    lists: { choice: ["The castle|46%", "The sea|54%"] },
  },
  "a poll with its result, showing votes and shares": {
    type: "poll",
    props: { poll: poll({ phase: "result" }), share: "both" },
    texts: { label: "Poll · result", question: "What next?", votes: "126 votes", status: "Final result" },
    classes: ["ended"],
    lists: { choice: ["The castle|58 votes · 46%|lost", "The sea|68 votes · 54%|won"] },
  },
  "a poll with all it can leave out left out": {
    type: "poll",
    props: { poll: poll(), label: "", showTotal: false, showTimeLeft: false },
    texts: { question: "What next?" },
    classes: ["open"],
    vars: { "--seconds": 0 },
  },
  "a prediction that is open": {
    type: "prediction",
    props: { prediction: prediction() },
    texts: { label: "Prediction", question: "Beat the boss?", points: "12,400 points in all", time: "0:48", status: "Locks in 0:48" },
    classes: ["open"],
    vars: { "--seconds": 48 },
    lists: { outcome: ["Yes|46%|5,700 points|41 people", "No|54%|6,700 points|1 person"] },
  },
  "a prediction that has locked, with no points or people": {
    type: "prediction",
    props: { prediction: prediction({ phase: "locked" }), showPoints: false, showPeople: false },
    texts: { label: "Prediction", question: "Beat the boss?", points: "12,400 points in all", status: "Locked" },
    classes: ["locked"],
    lists: { outcome: ["Yes|46%||", "No|54%||"] },
  },
  "a prediction with its result": {
    type: "prediction",
    props: { prediction: prediction({ phase: "result", winner: 0 }) },
    texts: { label: "Prediction · result", question: "Beat the boss?", points: "12,400 points in all", status: "41 people share the points" },
    classes: ["ended"],
    lists: { outcome: ["Yes|46%|5,700 points|41 people|won", "No|54%|6,700 points|1 person|lost"] },
  },
  "a prediction that was cancelled": {
    type: "prediction",
    props: { prediction: prediction({ phase: "cancelled" }) },
    texts: { label: "Prediction", question: "Beat the boss?", points: "12,400 points in all", status: "Cancelled, points returned" },
    classes: ["cancelled"],
  },
  "a hype train": {
    type: "hype-train",
    props: { train: train() },
    texts: {
      ...{ level: "3", next: "4", time: "3:42", line: "62% of the way to level 4" },
      ...{ more: "Top bits mossy_owl · top subs tin_can_tom", bits: "mossy_owl", subs: "tin_can_tom" },
    },
    classes: [],
    vars: { "--percent": 62, "--seconds": 222 },
  },
  "a special train that is shared and has just gone up a level": {
    type: "hype-train",
    props: { train: train({ kind: "golden_kappa", sharedWith: ["alexplays"], levelUpAt: START - 500 }) },
    texts: expect.objectContaining({ level: "3", kind: "Golden Kappa" }) as Record<string, string>,
    classes: ["level-up", "shared", "golden"],
  },
  "a hype train with all it can leave out left out": {
    type: "hype-train",
    props: { train: train({ kind: "golden_kappa", sharedWith: ["alexplays"] }), labelSpecial: false, sayShared: false, showTimeLeft: false, under: "progress" },
    texts: { level: "3", next: "4", line: "62% of the way to level 4" },
    classes: [],
    vars: { "--percent": 62, "--seconds": 0 },
  },
  "a chat highlight": {
    type: "chat-highlight",
    props: { message: highlight({ test: true }) },
    texts: { name: "mossy_owl", message: "well played Kappa", test: "Test" },
    classes: ["mod"],
  },
  "a long chat highlight sent with /me": {
    type: "chat-highlight",
    props: { message: highlight({ action: true, badges: [], fragments: [{ text: "a".repeat(121) }] }), fontSize: 66 },
    texts: { name: "mossy_owl", message: "a".repeat(121) },
    classes: ["action", "long"],
  },
  "a giveaway that is open": {
    type: "giveaway-card",
    props: { giveaway: open({ test: true }) },
    texts: {
      ...{ label: "Giveaway", heading: PRIZE, prize: PRIZE, how: "Type !join or redeem Golden ticket", count: "214" },
      ...{ who: "Followers only", time: "1:12", test: "Test" },
    },
    classes: ["open", "timed"],
    vars: { "--percent": 72, "--seconds": 72 },
    lists: {
      entry: ["Peat|4 s|newest", "DeeDee|1 min"],
      piece: ["Type |", "!join|code", " or ", "redeem ", "Golden ticket|reward"].map((p) => p.replace(/\|$/, "")),
    },
  },
  "a giveaway with no timer, and all it can leave out left out": {
    type: "giveaway-card",
    props: { giveaway: open({ endsAt: null }), title: "", names: 0, showWho: false },
    texts: { heading: PRIZE, prize: PRIZE, how: "Type !join or redeem Golden ticket", count: "214" },
    classes: ["open"],
    vars: { "--percent": 0, "--seconds": 0 },
    lists: { entry: [] },
  },
  "a giveaway in its last seconds": {
    type: "giveaway-card",
    props: { giveaway: open({ endsAt: START + 8_000, prize: "A hand-painted diorama of the whole village" }) },
    texts: {
      ...{ label: "Giveaway", heading: "Last call", prize: "A hand-painted diorama of the whole village" },
      ...{ how: "Type !join or redeem Golden ticket now", count: "214", time: "0:08" },
    },
    classes: ["open", "last-call", "timed"],
    lists: { entry: [] },
  },
  "a giveaway that has closed": {
    type: "giveaway-card",
    props: { giveaway: { ...run, phase: "closed", count: 214 } },
    texts: { label: "Giveaway", heading: "Entries closed", prize: PRIZE, count: "214", status: "Drawing soon" },
    classes: ["closed"],
  },
  "the second winner of three, with time to claim": {
    type: "giveaway-card",
    props: { giveaway: won({ place: 2, of: 3 }) },
    texts: { label: "Giveaway winner 2 of 3", prize: PRIZE, name: "mossy_owl", time: "0:45", status: "Type in chat to claim" },
    classes: ["won", "timed"],
    vars: { "--percent": 0, "--seconds": 45 },
  },
  "a winner with the claim timer not shown, and a long name": {
    type: "giveaway-card",
    props: { giveaway: won({ winner: "a_name_of_eighteen" }), showClaim: false },
    texts: { label: "Giveaway winner", prize: PRIZE, name: "a_name_of_eighteen" },
    classes: ["won", "longer"],
    vars: { "--percent": 0, "--seconds": 0 },
  },
  "an accepted winner": {
    type: "giveaway-card",
    props: { giveaway: { ...run, phase: "accepted", winner: "mossy_owl", place: 1, of: 1, showUntil: START + 9_000 } },
    texts: { label: "Giveaway winner", prize: PRIZE, name: "mossy_owl", status: "Congratulations!" },
    classes: ["won", "accepted"],
  },
  "a heist gathering a crew": {
    type: "heist-card",
    props: { heist: gathering([["alex", 1000], ["tom", 500], ["peat", 200]]), namesAtMost: 4, joinText: "Type !heist" }, // prettier-ignore
    texts: { label: "Heist", heading: "Gathering a crew", time: "0:42", crew: "3 in the crew · 1,700 Coins in", join: "Type !heist" },
    classes: ["open"],
    vars: { "--percent": 70, "--seconds": 42 },
    lists: { person: ["alex|1,000|newest", "tom|500", "peat|200"] },
  },
  "a heist with names and amounts switched off": {
    type: "heist-card",
    props: { heist: gathering([["alex", 1000]], { endsAt: START + 9_000 }), title: "", joinText: "", showNames: false, showAmounts: false },
    texts: { heading: "Last call", time: "0:09", crew: "1 in the crew · 1,000 Coins in" },
    classes: ["open", "last-call"],
    lists: { person: [] },
  },
  "a heist's result": {
    type: "heist-card",
    props: { heist: heistResult() },
    texts: { label: "Heist", heading: "1 got away", amount: "2,000 Coins" },
    classes: ["ended"],
    vars: { "--percent": 0, "--seconds": 0 },
    lists: { person: ["alex|+2,000|won", "tom|caught|lost"] },
  },
  "a heist's result with amounts off and nobody away": {
    type: "heist-card",
    props: {
      heist: heistResult({ gotAway: [], caught: ["a", "b", "c", "d", "e", "f", "g"].map((n) => ({ user: user(n), bet: 5 })) }),
      showAmounts: false,
      namesAtMost: 4,
    },
    texts: { label: "Heist", heading: "Nobody got away", more: "and 3 more" },
    classes: ["ended"],
    lists: { person: ["a|caught|lost", "b|caught|lost", "c|caught|lost", "d|caught|lost"] },
  },
};

describe("a look for a card that comes and goes", () => {
  it.each(Object.entries(CASES))("is told of %s what the built-in card says, and nothing more", (_name, { type, props, texts, classes, vars, lists }) => {
    const p = page(type);
    p.place(props);
    const state = p.state();
    expect(said(state)).toEqual(texts);
    expect([...state.classes].sort()).toEqual([...classes].sort());
    if (vars) expect(state.vars).toEqual(vars);
    for (const [list, wanted] of Object.entries(lists ?? {})) expect(items(state, list)).toEqual(wanted);

    // Every word is on the built-in card at this moment. (Its next level is a sum; "Type " ends in a space.)
    const builtIn = p.builtIn();
    const told = [
      ...Object.entries(state.texts).filter(([name]) => name !== "next" && name !== "how"),
      ...Object.values(state.lists).flatMap((list) => list.flatMap((i) => Object.entries(i.texts))),
    ];
    for (const [name, text] of told) expect(builtIn, name).toContain(plain(text));
    // And every name it is told by is one the kind has.
    const kind = lookKindOf(type);
    const known = (what: object, names: Iterable<string>) => expect([...names].filter((n) => !Object.hasOwn(what, n))).toEqual([]);
    known(kind.texts, Object.keys(state.texts));
    known(kind.vars, Object.keys(state.vars));
    known(kind.classes, state.classes);
    known(kind.lists, Object.keys(state.lists));
    for (const [list, all] of Object.entries(state.lists))
      for (const item of all) {
        known(kind.lists[list]!.texts, Object.keys(item.texts));
        known(kind.lists[list]!.classes, [...item.classes, ...item.pulse]);
      }
  });

  it("follows the text size, and says nothing by a viewer's id", () => {
    const p = page("poll");
    p.place(CASES["a poll that is open"]!.props);
    expect(p.state().style).toMatchObject({ "--ss-size": "1.5" });
    const h = page("heist-card");
    h.place({ heist: gathering([["alex", 1000]]) });
    h.place({ heist: heistResult() });
    const g = page("chat-highlight");
    g.place({ message: highlight(), fontSize: 66 });
    expect(g.state().style).toMatchObject({ "--ss-size": "1.5" });
    expect(JSON.stringify([h.frames[0]!.sent, g.frames[0]!.sent])).not.toMatch(/id-alex|id-tom|4242|m1/);
  });

  it("has a class for each stage in the kinds, all of them seen above or below", () => {
    const seen = new Set(Object.values(CASES).flatMap(({ type, classes }) => classes.map((c) => `${type} ${c}`)));
    const never = (Object.keys(LOOK_KINDS) as LookType[])
      .filter((type) => Object.values(CASES).some((c) => c.type === type))
      .flatMap((type) => Object.keys(lookKindOf(type).classes).map((c) => `${type} ${c}`))
      .filter((c) => !seen.has(c) && !/ (?:coming|going|new)$/.test(c));
    expect(never).toEqual([
      "chat-highlight vip",
      "chat-highlight sub",
      "chat-highlight host",
      // Only a page that is laid out can say so: core widget-looks/chat-highlight-browser.int.test.ts.
      "chat-highlight tight",
      "giveaway-card drawing",
      "giveaway-card landed",
      "giveaway-card on-wheel",
      "giveaway-card long",
    ]);
  });
});

// ---------------------------------------------------------------- coming, changing and going

const CARDS: Record<string, { readonly type: LookType; readonly one: object; readonly changed: object | null; readonly other: object }> = {
  poll: {
    type: "poll",
    one: { poll: poll() },
    changed: { poll: poll({ choices: [{ title: "The castle", votes: 59 }] }) },
    other: { poll: poll({ id: "p2" }) },
  },
  prediction: {
    ...{ type: "prediction", one: { prediction: prediction() }, other: { prediction: prediction({ id: "r2" }) } },
    changed: { prediction: prediction({ outcomes: [{ title: "Yes", points: 1, people: 1 }] }) },
  },
  "hype train": { type: "hype-train", one: { train: train() }, changed: { train: train({ progress: 700 }) }, other: { train: train({ id: "t2" }) } },
  "chat highlight": { type: "chat-highlight", one: { message: highlight() }, changed: null, other: { message: highlight({ id: "m2" }) } },
  giveaway: { type: "giveaway-card", one: { giveaway: open() }, changed: { giveaway: open({ count: 215 }) }, other: { giveaway: open({ id: "g2" }) } },
  heist: {
    ...{ type: "heist-card", one: { heist: gathering([["tom", 1]]) }, other: { heist: gathering([["tom", 1]], { id: "h2" }) } },
    changed: { heist: gathering([["alex", 5], ["tom", 1]]) }, // prettier-ignore
  },
};

describe("a card's comings and goings, in a look", () => {
  it.each(Object.entries(CARDS))(
    "the %s comes, is new, goes and leaves nothing behind, in the same moment as the built-in card",
    (_name, { type, one, changed, other }) => {
      const p = page(type);
      p.place({});
      const [frame] = p.frames;
      frame!.ready();
      expect([frame!.on, p.state()]).toEqual([false, { texts: {}, vars: {}, classes: [], pulse: [], lists: {}, style: {}, away: true }]);

      p.place({ ...one });
      expect([frame!.on, p.state().pulse, p.state().away]).toEqual([true, ["coming"], undefined]);
      const before = frame!.sent.length;
      p.place({ ...one });
      expect(frame!.sent).toHaveLength(before);
      if (changed) {
        p.place({ ...changed });
        expect(p.state().pulse).toEqual(["new"]);
      }
      p.place({ ...other });
      expect(p.state().pulse).toEqual(["coming"]);

      p.place({});
      expect([frame!.on, p.state().classes.includes("going"), p.builtIn()]).toEqual([true, true, ""]);
      p.timers.advance(399);
      expect(frame!.on).toBe(true);
      p.timers.advance(1);
      expect([frame!.on, p.state().away, JSON.stringify(p.state().texts)]).toEqual([false, true, "{}"]);
      // One that comes while another goes stays: the timer of the one before doesn't take it away.
      p.place({ ...one });
      p.place({});
      p.timers.advance(200);
      p.place({ ...other });
      p.timers.advance(2_000);
      expect([frame!.on, p.state().classes.includes("going")]).toEqual([true, false]);
      expect(p.frames).toHaveLength(1);
    },
  );

  it("counts down each second, as the card does", () => {
    const p = page("giveaway-card");
    p.place({ giveaway: open({ endsAt: START + 12_000, last: [] }) });
    p.frames[0]!.ready();
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      seen.push(`${p.state().texts.time} ${p.state().classes.join(" ")}`);
      expect(p.builtIn()).toContain(p.state().texts.time);
      p.timers.advance(1_000);
    }
    expect(seen.slice(0, 4)).toEqual(["0:12 open timed", "0:11 open timed", "0:10 open last-call timed", "0:09 open last-call timed"]);
    expect(p.frames[0]!.sent.every((s) => !s.pulse.includes("new"))).toBe(true);
  });

  it("marks only somebody who has just come in, and leaves the others where they are", () => {
    for (const [type, list, first, then] of [
      ["heist-card", "person", { heist: gathering([["tom", 1]]) }, { heist: gathering([["alex", 5], ["tom", 1]]) }], // prettier-ignore
      ["giveaway-card", "entry", { giveaway: open({ last: [{ name: "Peat", at: 5 }] }) }, { giveaway: open({ count: 215, last: [{ name: "Dee", at: 9 }, { name: "Peat", at: 5 }] }) }], // prettier-ignore
    ] as const) {
      const p = page(type);
      p.place(first);
      p.frames[0]!.ready();
      const [there] = p.state().lists[list]!;
      p.place(then);
      const [came, still] = p.state().lists[list]!;
      // The frame puts .new on an item whose newness is another one than before.
      expect([still!.key, still!.newness]).toEqual([there!.key, there!.newness]);
      expect([came!.key, came!.newness]).not.toContain(there!.newness);
      p.timers.advance(1_000);
      expect(p.state().lists[list]!.map((i) => i.newness)).toEqual([came!.newness, still!.newness]);
    }
  });

  it("takes a result off when its time is up, and it stays off when the same is sent again", () => {
    for (const [type, props] of [
      ["heist-card", { heist: heistResult({ showUntil: START + 5_000 }) }],
      ["giveaway-card", { giveaway: { ...run, phase: "accepted", winner: "mossy_owl", place: 1, of: 1, showUntil: START + 5_000 } }],
    ] as const) {
      const p = page(type);
      p.place(props);
      p.frames[0]!.ready();
      p.timers.advance(4_999);
      expect([p.frames[0]!.on, p.state().classes.includes("going")]).toEqual([true, false]);
      p.timers.advance(1);
      expect(p.state().classes).toContain("going");
      p.timers.advance(400);
      p.place(props);
      expect([p.frames[0]!.on, p.state().away]).toEqual([false, true]);
    }
  });
});

// ---------------------------------------------------------------- nothing early, nothing twice

/** More names than the draw has steps, so the winner's is on show for the first time as it stops. */
const MANY = Array.from({ length: 30 }, (_, i) => `viewer_${i}`);
const WINNER = "viewer_21";
const drawing = (over: object = {}) => ({ ...run, phase: "drawing", count: 40, shuffle: MANY, winner: WINNER, startedAt: START, onWheel: false, ...over });
const names = (what: unknown): boolean => JSON.stringify(what).includes(`"${WINNER}"`);

describe("a result, in a look", () => {
  it("is never told before the built-in card shows it, at any moment of the draw", () => {
    // The control: what the page itself has does hold the winner from the start, so this would be seen.
    expect(names(drawing())).toBe(true);
    const p = page("giveaway-card");
    p.place({ giveaway: { ...run, phase: "closed", count: 40 } });
    p.frames[0]!.ready();
    p.place({ giveaway: drawing() });
    const seen = new Set<string>();
    let early = 0;
    for (let ms = 0; ms < GIVEAWAY_DRAW_MS; ms += 10) {
      const { texts, classes } = p.state();
      expect(p.builtIn()).toContain(`${texts.before} ${texts.name} ${texts.after}`);
      expect(names(p.state())).toBe(p.builtIn().split(" ").includes(WINNER));
      expect(texts.name).not.toBe(WINNER);
      expect(classes).toEqual(["drawing"]);
      if (names(p.state())) early++;
      seen.add(texts.name!);
      p.timers.advance(10);
    }
    expect(seen.size).toBe(25);
    // Only as the next name in line, for the last step, as on the card.
    expect(early).toBeLessThan(45);
    expect(p.state()).toMatchObject({ texts: { name: WINNER, status: "Good luck!" }, classes: ["drawing", "landed"], pulse: ["new"] });
    expect(p.frames[0]!.sent.filter((s) => s.pulse.includes("new"))).toHaveLength(25);
    p.place({ giveaway: won({ winner: WINNER }) });
    expect(p.state().classes).toEqual(["won", "timed"]);
  });

  it("is not told at all while the names are on the Wheel", () => {
    const p = page("giveaway-card");
    p.place({ giveaway: drawing({ onWheel: true }) });
    p.frames[0]!.ready();
    p.timers.advance(GIVEAWAY_DRAW_MS * 2);
    expect(said(p.state())).toEqual({ label: "Giveaway", heading: PRIZE, prize: PRIZE, count: "40" });
    expect(p.state().classes).toEqual(["on-wheel"]);
    expect(JSON.stringify(p.frames[0]!.sent)).not.toContain("viewer_");
  });

  it("goes on from the same place when the look fails half-way through a draw and comes back", () => {
    const p = page("giveaway-card");
    p.place({ giveaway: drawing({ startedAt: START - 200 }) });
    p.frames[0]!.ready();
    p.timers.advance(1_000);
    const { name } = p.state().texts;
    p.frames[0]!.failed("error");
    expect(p.builtIn()).toContain(` ${name} `);
    // It is tried again after 5 seconds; a new version of it is tried now.
    p.place({ giveaway: drawing({ startedAt: START - 200 }) }, "b");
    expect(p.frames).toHaveLength(2);
    expect(p.state()).toMatchObject({ texts: { name }, classes: ["drawing"], pulse: [] });
    p.frames[1]!.ready();
    expect(p.frames.map((f) => f.on)).toEqual([false, true]);
    p.timers.advance(GIVEAWAY_DRAW_MS);
    expect(p.state()).toMatchObject({ texts: { name: WINNER }, classes: ["drawing", "landed"] });
  });

  it("goes on from the same place in a poll, with nothing coming in again and no vote lost", () => {
    const p = page("poll");
    p.place({ poll: poll() });
    p.frames[0]!.ready();
    p.timers.advance(30_000);
    p.frames[0]!.failed("error");
    p.place({ poll: poll({ choices: [{ title: "The castle", votes: 100 }] }) });
    p.timers.advance(5_000);
    expect(p.frames).toHaveLength(2);
    expect(p.state()).toMatchObject({ texts: { votes: "100 votes", time: "0:37" }, pulse: [] });
    p.frames[1]!.ready();
    p.timers.advance(1_000);
    expect(p.state()).toMatchObject({ texts: { time: "0:36" }, pulse: [] });
    // It fails as the card is going: the built-in card finishes going, and nothing comes back.
    p.place({});
    p.frames[1]!.failed("error");
    p.timers.advance(60_000);
    expect([p.builtIn(), p.frames.at(-1)!.on, p.state().away]).toEqual(["", false, true]);
  });
});

describe("a message in a look for the chat highlight", () => {
  it("has its pictures and colour by the settings, and is gone when a mod deletes it", () => {
    const p = page("chat-highlight");
    const message = highlight({ color: "#8fd0ff", badgePictures: [{ badge: "moderator", setId: "moderator", version: "1" }] });
    p.place({ message, nameColours: "viewer" });
    p.frames[0]!.ready();
    const { pieces, colours } = p.state();
    expect(pieces).toMatchObject({
      name: [{ text: "Mod", badge: true, picture: expect.any(String) as string }, "mossy_owl"],
      message: ["well played ", { text: "Kappa", picture: expect.any(String) as string }],
    });
    expect(colours).toEqual({ "--name-colour": "#8fd0ff" });
    p.place({ message, showBadges: false, showEmotes: false });
    expect([p.state().pieces, p.state().colours, p.state().pulse]).toEqual([undefined, undefined, []]);
    // The Core takes the message out of the widget: it goes as the built-in card does, and then no word of it is left.
    p.place({});
    p.timers.advance(400);
    expect([p.frames[0]!.on, JSON.stringify(p.state())]).toEqual([false, expect.not.stringMatching(/mossy|played|Kappa/) as string]);
  });
});
