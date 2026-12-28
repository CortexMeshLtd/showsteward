import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { hypeTrain } from "./hype-train.js";
import { poll, prediction } from "./poll.js";

const harness = () => drawnHarness([poll, prediction, hypeTrain]);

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

const card = (id: string, h: ReturnType<typeof harness>) => h.says(id).card;

describe("props", () => {
  it("fill in S-O17 and S-O18's defaults and refuse what the page would not draw", () => {
    const h = harness();
    h.place("p", "poll", { poll: POLL });
    expect(h.says("p")).toMatchObject({ texts: { label: "Poll" }, size: null });
    h.place("p", "poll", { poll: POLL, textSize: 300 });
    expect(h.reports.at(-1)).toContain("textSize must be a whole number from 50 to 200");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "maybe" } });
    expect(h.reports.at(-1)).toContain("prediction must be a prediction");
    h.place("t", "hype-train", { under: "everything" });
    expect(h.reports.at(-1)).toContain('under must be "tops", "progress" or "nothing"');
  });

  it("nothing shows without the live prop, the card goes when the Core takes it away, and another is another card", () => {
    const h = harness();
    for (const [id, type] of [
      ["p", "poll"],
      ["r", "prediction"],
      ["t", "hype-train"],
    ] as const) {
      h.place(id, type, {});
      expect(h.shows(id)).toBeNull();
    }
    h.place("p", "poll", { poll: POLL });
    const first = card("p", h);
    h.place("p", "poll", { poll: { ...POLL, phase: "result" } });
    expect(card("p", h)).toBe(first);
    h.place("p", "poll", { poll: { ...POLL, id: "p2" } });
    expect(card("p", h)).not.toBe(first);
    h.place("p", "poll", {});
    expect(h.says("p").classes).toEqual(["open", "going"]);
    h.timers.advance(400);
    expect(h.shows("p")).toBeNull();
  });
});

describe("poll (O-17)", () => {
  it("says each choice's share, the votes and the time left, counting down", () => {
    const h = harness();
    h.place("p", "poll", { poll: POLL });
    expect(h.says("p").texts).toMatchObject({ question: "Where do we build next?", votes: "126 votes", status: "1:12 left", time: "1:12" });
    expect(h.rows("p", "choice")).toEqual(["The nether fortress 46% | ", "A copper lighthouse 31% | ", "An underwater dome 23% | "]);
    expect(h.says("p").lists!.choice!.map((c) => c.vars)).toEqual([{ "--percent": 46 }, { "--percent": 31 }, { "--percent": 23 }]);
    h.timers.advance(1_000);
    expect(h.says("p").texts.status).toBe("1:11 left");
    h.place("p", "poll", { poll: POLL, share: "both", showTotal: false, showTimeLeft: false, label: "" });
    expect(h.rows("p", "choice")[0]).toBe("The nether fortress 58 votes · 46% | ");
    expect(h.says("p").texts).toMatchObject({ label: "", votes: "", status: "" });
    h.place("p", "poll", { poll: POLL, share: "votes" });
    expect(h.rows("p", "choice")[2]).toBe("An underwater dome 29 votes | ");
  });

  it("the result lights the winner (each of a tie) and dims the rest; a test is marked", () => {
    const h = harness();
    h.place("p", "poll", { poll: { ...POLL, phase: "result", test: true } });
    expect(h.says("p").texts).toMatchObject({ label: "Poll · result", test: "Test", status: "Final result" });
    expect(h.rows("p", "choice")).toEqual(["The nether fortress 46% | won", "A copper lighthouse 31% | lost", "An underwater dome 23% | lost"]);
    const tie = { ...POLL, phase: "result", choices: [POLL.choices[0], { title: "A copper lighthouse", votes: 58 }] };
    h.place("p", "poll", { poll: tie });
    expect(h.says("p").lists!.choice!.map((c) => c.classes)).toEqual([["won"], ["won"]]);
  });
});

describe("prediction (O-18)", () => {
  it("has a colour for each of two outcomes, the theme's or Twitch's, and one for all of three", () => {
    const h = harness();
    const colours = () => h.says("r").lists!.outcome!.map((o) => o.colours!["--colour"]);
    h.host.theme({ look: "clean", accent: "#112233", font: "theme" });
    h.place("r", "prediction", { prediction: PREDICTION });
    expect(h.rows("r", "outcome")).toEqual(["Yes, first try 64% 12,400 points 41 people | ", "No chance 36% 6,900 points 27 people | "]);
    expect(h.says("r").texts).toMatchObject({ points: "19,300 points in all", status: "Locks in 0:48" });
    expect(colours()).toEqual(["#112233", "#9fd8ff"]);
    h.place("r", "prediction", { prediction: PREDICTION, colours: "twitch", showPeople: false });
    expect(colours()).toEqual(["#387aff", "#f5009b"]);
    expect(h.rows("r", "outcome")[0]).toBe("Yes, first try 64% 12,400 points | ");
    h.place("r", "prediction", { prediction: { ...PREDICTION, outcomes: [...PREDICTION.outcomes, { title: "Maybe", points: 0, people: 0 }] } });
    expect(colours()).toEqual(["#112233", "#112233", "#112233"]);
  });

  it("locked, the winner, and cancelled (or hidden when cancelled)", () => {
    const h = harness();
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "locked" } });
    expect(h.says("r")).toMatchObject({ texts: { status: "Locked" }, classes: ["locked"] });
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "result", winner: 0 } });
    expect(h.says("r").lists!.outcome!.map((o) => o.classes)).toEqual([["won"], ["lost"]]);
    expect(h.says("r").texts.status).toBe("41 people share the points");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "cancelled" } });
    expect(h.says("r").texts.status).toBe("Cancelled, points returned");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "cancelled" }, whenCancelled: "hide" });
    h.timers.advance(400);
    expect(h.shows("r")).toBeNull();
  });
});

describe("hype train bar (O-19)", () => {
  const texts = (h: ReturnType<typeof harness>) => h.says("t").texts;

  it("level, progress, time left and the tops; or only how far, or no line", () => {
    const h = harness();
    h.place("t", "hype-train", { train: TRAIN });
    expect(texts(h)).toMatchObject({ level: "3", time: "3:42", line: "62% of the way to level 4", more: "Top bits tin_can_tom · top subs alexplays" });
    expect(h.says("t").vars["--percent"]).toBe(62);
    h.place("t", "hype-train", { train: { ...TRAIN, topBits: null }, under: "tops" });
    expect(texts(h).more).toBe("Top subs alexplays");
    h.place("t", "hype-train", { train: TRAIN, under: "progress", showTimeLeft: false });
    expect(texts(h)).toMatchObject({ more: "", time: "" });
    h.place("t", "hype-train", { train: TRAIN, under: "nothing" });
    expect(texts(h)).toMatchObject({ line: "", more: "" });
  });

  it("with both top names as long as Twitch allows, each is said whole as a piece the line can wrap between (lessons 70, 71)", () => {
    // Bug: with two 25-character names the line ended in "…", cutting the top gifter's name off.
    const h = harness();
    const bits = "a_twenty_five_char_name_1";
    const subs = "a_twenty_five_char_name_2";
    h.place("t", "hype-train", { train: { ...TRAIN, topBits: bits, topSubs: subs } });
    expect(texts(h).more).toBe(`Top bits ${bits} · top subs ${subs}`);
    expect(h.rows("t", "piece")).toEqual([`Top bits ${bits} · | `, `top subs ${subs} | `]);
    expect(texts(h).line).toBe("62% of the way to level 4");
  });

  it("a shared train says who with, a Golden Kappa train is labelled and gold, and a new level is one for 3 seconds", () => {
    const h = harness();
    h.place("t", "hype-train", { train: { ...TRAIN, level: 2, progress: 40, goal: 100, sharedWith: ["Kettle_Kat", "Rookwood_live"] } });
    expect(h.says("t").classes).toEqual(["shared"]);
    expect(texts(h)).toMatchObject({ line: "With Kettle_Kat and Rookwood_live", more: "40% to level 3" });
    h.place("t", "hype-train", { train: { ...TRAIN, level: 2, progress: 55, goal: 100, kind: "golden_kappa" } });
    expect(h.says("t").classes).toEqual(["golden"]);
    expect(texts(h)).toMatchObject({ kind: "Golden Kappa", line: "Viewers can win the Golden Kappa emote", more: "55% to level 3" });
    h.place("t", "hype-train", { train: { ...TRAIN, kind: "golden_kappa" }, labelSpecial: false });
    expect([texts(h).kind, h.says("t").classes]).toEqual(["", []]);
    h.place("t", "hype-train", { train: { ...TRAIN, level: 4, progress: 60, levelUpAt: 0 } });
    expect([texts(h).line, h.says("t").classes]).toEqual(["Level 4 reached", ["level-up"]]);
    h.timers.advance(3_000);
    expect([texts(h).line, h.says("t").classes]).toEqual(["6% of the way to level 5", []]);
  });
});
