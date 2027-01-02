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

describe("props", () => {
  it("refuse what the page would not draw", () => {
    const h = harness();
    h.place("p", "poll", { poll: POLL, textSize: 300 });
    expect(h.reports.at(-1)).toContain("textSize must be a whole number from 50 to 200");
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "maybe" } });
    expect(h.reports.at(-1)).toContain("prediction must be a prediction");
    h.place("t", "hype-train", { under: "everything" });
    expect(h.reports.at(-1)).toContain('under must be "tops", "progress" or "nothing"');
  });
});

describe("poll (O-18)", () => {
  it("has each choice's bar as long as its share", () => {
    const h = harness();
    h.place("p", "poll", { poll: POLL });
    expect(h.says("p").lists!.choice!.map((c) => c.vars)).toEqual([{ "--percent": 46 }, { "--percent": 31 }, { "--percent": 23 }]);
  });
});

describe("prediction (O-18)", () => {
  it("is not shown once it is cancelled, when I chose that", () => {
    const h = harness();
    h.place("r", "prediction", { prediction: { ...PREDICTION, phase: "cancelled" }, whenCancelled: "hide" });
    expect(h.shows("r")).toBeNull();
  });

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
});

describe("hype train bar (O-19)", () => {
  const texts = (h: ReturnType<typeof harness>) => h.says("t").texts;

  it("says what a Golden Kappa train can win, and nothing under the bar when I chose that", () => {
    const h = harness();
    h.place("t", "hype-train", { train: { ...TRAIN, kind: "golden_kappa" } });
    expect(texts(h).line).toBe("Viewers can win the Golden Kappa emote");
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
});
