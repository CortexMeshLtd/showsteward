import { describe, expect, it } from "vitest";
import { widgetHarness, type FakeElement } from "../testing/fake-dom.js";
import { hypeTrain } from "./hype-train.js";
import { outcomesFit, poll, prediction } from "./poll.js";

const harness = () => widgetHarness([poll, prediction, hypeTrain]);

const POLL = {
  id: "p1",
  question: "Where do we build next?",
  choices: [
    { title: "The nether fortress", votes: 58 },
    { title: "A copper lighthouse", votes: 39 },
    { title: "An underwater dome", votes: 29 },
  ],
  endsAt: 72_000,
  phase: "live",
};

const PREDICTION = {
  id: "r1",
  question: "Do we beat the wither first try?",
  outcomes: [
    { title: "Yes, first try", points: 12_400, people: 41 },
    { title: "No chance", points: 6_900, people: 27 },
  ],
  locksAt: 48_000,
  phase: "open",
  winner: null,
};

const TRAIN = {
  id: "t1",
  level: 3,
  progress: 620,
  goal: 1000,
  endsAt: 222_000,
  topBits: "tin_can_tom",
  topSubs: "alexplays",
  sharedWith: [],
  kind: "regular",
  levelUpAt: null,
};

const text = (root: FakeElement, name: string) => root.one(name)?.textContent;
const rows = (root: FakeElement) =>
  root.find("ss-live__ch").map((r) => `${r.one("ss-live__t")?.textContent}${r.classList.contains("is-lose") ? " (dim)" : ""}`);
const card = (root: FakeElement) => root.find("ss-live__card").filter((c) => !c.classList.contains("is-going"));

describe("props", () => {
  it("fill in S-O17 and S-O18's defaults and refuse what the page would not draw", () => {
    const h = harness();
    h.place("p", "poll", { poll: POLL });
    expect(text(h.root("p"), "ss-live__label")).toBe("Poll");
    expect(h.root("p").styles.get("--ss-live-size")).toBe("1");
    h.place("p", "poll", { poll: POLL, textSize: 300 });
    expect(h.reports.at(-1)).toContain("textSize must be a whole number from 50 to 200");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "maybe" } });
    expect(h.reports.at(-1)).toContain("prediction must be a prediction");
    h.place("t", "hype-train", { under: "everything" });
    expect(h.reports.at(-1)).toContain('under must be "tops", "progress" or "nothing"');
  });

  it("nothing shows without the live prop, and the card goes after its exit when the Core takes it away", () => {
    const h = harness();
    for (const [id, type] of [
      ["p", "poll"],
      ["r", "prediction"],
      ["t", "hype-train"],
    ] as const) {
      h.place(id, type, { look: "cosy" });
      expect(card(h.root(id))).toHaveLength(0);
      expect(h.root(id).dataset.look).toBe("cosy");
    }
    h.place("p", "poll", {});
    h.place("p", "poll", { poll: POLL });
    expect(card(h.root("p"))[0]?.classList.contains("is-coming")).toBe(true);
    h.place("p", "poll", {});
    expect(h.root("p").find("is-going")).toHaveLength(1);
    h.timers.advance(400);
    expect(h.root("p").find("ss-live__card")).toHaveLength(0);
  });
});

describe("poll (O-17)", () => {
  it("shows each choice's share with a bar, the votes and the time left, counting down", () => {
    const h = harness();
    h.place("p", "poll", { poll: POLL });
    const root = h.root("p");
    expect(text(root, "ss-live__q")).toBe("Where do we build next?");
    expect(rows(root)).toEqual(["The nether fortress46%", "A copper lighthouse31%", "An underwater dome23%"]);
    expect(root.one("ss-live__fill")?.styles.get("--ss-live-p")).toBe("46%");
    expect(text(root, "ss-live__ft")).toBe("126 votes1:12 left");
    h.timers.advance(1_000);
    expect(text(root, "ss-live__ft-right")).toBe("1:11 left");
    h.place("p", "poll", { poll: POLL, share: "both", showTotal: false, showTimeLeft: false, label: "" });
    expect(rows(root)[0]).toBe("The nether fortress58 votes · 46%");
    expect(root.find("ss-live__label")).toHaveLength(0);
    expect(root.find("ss-live__ft")).toHaveLength(0);
    h.place("p", "poll", { poll: POLL, share: "votes" });
    expect(rows(root)[2]).toBe("An underwater dome29 votes");
  });

  it("the result lights the winner (each of a tie) and dims the rest; a test is marked", () => {
    const h = harness();
    h.place("p", "poll", { poll: { ...POLL, phase: "result", test: true } });
    const root = h.root("p");
    expect(text(root, "ss-live__label")).toBe("Poll · resultTest");
    expect(rows(root)).toEqual(["The nether fortressWinner46%", "A copper lighthouse31% (dim)", "An underwater dome23% (dim)"]);
    expect(text(root, "ss-live__ft-right")).toBe("Final result");
    const tie = { ...POLL, phase: "result", choices: [POLL.choices[0], { title: "A copper lighthouse", votes: 58 }] };
    h.place("p", "poll", { poll: tie });
    expect(card(root)[0]!.find("is-win")).toHaveLength(2);
  });
});

describe("prediction (O-18)", () => {
  it("two outcomes in two colours with their points and people; Twitch's colours when chosen", () => {
    const h = harness();
    h.place("r", "prediction", { prediction: PREDICTION });
    const root = h.root("r");
    const c = card(root)[0]!;
    expect(c.dataset.colours).toBe("theme");
    expect(root.find("is-c2")).toHaveLength(1);
    expect(rows(root)).toEqual(["Yes, first try64%", "No chance36%"]);
    expect(root.find("ss-live__under").map((u) => u.textContent)).toEqual(["12,400 points41 people", "6,900 points27 people"]);
    expect(text(root, "ss-live__ft-left")).toBe("19,300 points in all");
    expect(text(root, "ss-live__ft-right")).toBe("Locks in 0:48");
    h.place("r", "prediction", { prediction: PREDICTION, colours: "twitch", showPeople: false });
    expect(card(root)[0]!.styles.get("--ss-pred-c1")).toBe("#387aff");
    expect(root.find("ss-live__people")).toHaveLength(0);
    const three = { ...PREDICTION, outcomes: [...PREDICTION.outcomes, { title: "Maybe", points: 0, people: 0 }] };
    h.place("r", "prediction", { prediction: three });
    expect(card(root)[0]!.dataset.colours).toBe("one");
  });

  it("locked, the winner, and cancelled (or hidden when cancelled)", () => {
    const h = harness();
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "locked" } });
    const root = h.root("r");
    expect(text(root, "ss-live__ft-right")).toBe("Locked");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "result", winner: 0 } });
    expect(rows(root)).toEqual(["Yes, first tryWon64%", "No chance36% (dim)"]);
    expect(text(root, "ss-live__ft-right")).toBe("41 people share the points");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "cancelled" } });
    expect(text(root, "ss-live__ft-right")).toBe("Cancelled, points returned");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "cancelled" }, whenCancelled: "hide" });
    h.timers.advance(400);
    expect(root.find("ss-live__card")).toHaveLength(0);
  });
});

describe("hype train bar (O-19)", () => {
  it("level, progress, time left and the tops; or only how far, or no line", () => {
    const h = harness();
    h.place("t", "hype-train", { train: TRAIN });
    const root = h.root("t");
    expect(text(root, "ss-hype__lv")).toBe("Level 3");
    expect(text(root, "ss-hype__left")).toBe("3:42 left");
    expect(text(root, "ss-hype__sub-left")).toBe("62% of the way to level 4");
    expect(text(root, "ss-hype__sub-right")).toBe("Top bits tin_can_tom · top subs alexplays");
    h.place("t", "hype-train", { train: { ...TRAIN, topBits: null }, under: "tops" });
    expect(text(root, "ss-hype__sub-right")).toBe("Top subs alexplays");
    h.place("t", "hype-train", { train: TRAIN, under: "progress", showTimeLeft: false });
    expect(root.find("ss-hype__sub-right")).toHaveLength(0);
    expect(root.find("ss-hype__left")).toHaveLength(0);
    h.place("t", "hype-train", { train: TRAIN, under: "nothing" });
    expect(root.find("ss-hype__sub")).toHaveLength(0);
  });

  it("with both top names as long as Twitch allows, each is drawn whole as a piece the line can wrap between (lessons 70, 71)", () => {
    // Bug: with two 25-character names the line ended in "…", cutting the top gifter's name off.
    const h = harness();
    const bits = "a_twenty_five_char_name_1";
    const subs = "a_twenty_five_char_name_2";
    h.place("t", "hype-train", { train: { ...TRAIN, topBits: bits, topSubs: subs } });
    const root = h.root("t");
    expect(text(root, "ss-hype__sub-right")).toBe(`Top bits ${bits} · top subs ${subs}`);
    expect(root.find("ss-hype__piece").map((p) => p.textContent)).toEqual([`Top bits ${bits} ·`, `top subs ${subs}`]);
    expect(text(root, "ss-hype__sub-left")).toBe("62% of the way to level 4");
  });

  it("a shared train says who with, a Golden Kappa train is labelled and gold, and a new level pulses for 3 seconds", () => {
    const h = harness();
    h.place("t", "hype-train", { train: { ...TRAIN, level: 2, progress: 40, goal: 100, sharedWith: ["Kettle_Kat", "Rookwood_live"] } });
    const root = h.root("t");
    expect(root.find("ss-hype__kind").map((k) => k.textContent)).toEqual(["Shared"]);
    expect(text(root, "ss-hype__sub")).toBe("With Kettle_Kat and Rookwood_live40% to level 3");
    h.place("t", "hype-train", { train: { ...TRAIN, level: 2, progress: 55, goal: 100, kind: "golden_kappa" } });
    expect(card(root)[0]!.classList.contains("is-gold")).toBe(true);
    expect(text(root, "ss-hype__kind")).toBe("Golden Kappa");
    expect(text(root, "ss-hype__sub")).toBe("Viewers can win the Golden Kappa emote55% to level 3");
    h.place("t", "hype-train", { train: { ...TRAIN, kind: "golden_kappa" }, labelSpecial: false });
    expect(root.find("ss-hype__kind")).toHaveLength(0);
    h.place("t", "hype-train", { train: { ...TRAIN, level: 4, progress: 60, levelUpAt: 0 } });
    expect(card(root)[0]!.classList.contains("is-up")).toBe(true);
    expect(text(root, "ss-hype__sub-left")).toBe("Level 4 reached");
    h.timers.advance(3_000);
    expect(card(root)[0]!.classList.contains("is-up")).toBe(false);
    expect(text(root, "ss-hype__sub-left")).toBe("6% of the way to level 5");
  });
});

it("draws a prediction smaller once it has more outcomes than its box has room for, and only then", () => {
  expect([2, 4].map(outcomesFit)).toEqual([1, 1]);
  for (let n = 5; n <= 10; n++) expect(outcomesFit(n)).toBeLessThan(outcomesFit(n - 1));
  const h = harness();
  const fit = (n: number) => {
    const outcomes = Array.from({ length: n }, (_, i) => ({ title: `Outcome ${i}`, points: 1, people: 1 }));
    h.place("r", "prediction", { prediction: { ...PREDICTION, id: `r${n}`, outcomes } });
    return card(h.root("r")).at(-1)?.styles.get("--ss-live-fit");
  };
  expect(fit(4)).toBeUndefined();
  expect(fit(10)).toBe(String(outcomesFit(10)));
});
