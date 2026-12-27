import type { Poll, PollsState, Prediction } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  clockText,
  countText,
  draftFromPoll,
  pointsVotingLine,
  lastPollLine,
  listCount,
  paidOutLine,
  payOutCheck,
  PAY_OUT_HINT,
  pollRows,
  predictionRows,
  problemBanner,
  readDuration,
  readWhole,
  showsResult,
  standingBanner,
  startingSide,
  timeLeftText,
  wonName,
} from "./polls-format.js";

const AT = new Date(2026, 11, 18, 20, 31).getTime();

function poll(votes: number[], over: Partial<Poll> = {}): Poll {
  return {
    id: "p1",
    question: "Which boss first?",
    choices: votes.map((v, i) => ({ id: `c${i}`, title: ["The wither", "Ender dragon", "Warden"][i]!, votes: v, pointsVotes: 0 })),
    status: "running",
    archived: false,
    pointsPerVote: null,
    startedAt: AT - 120_000,
    endsAt: AT,
    endedAt: null,
    startedHere: true,
    ...over,
  };
}

function prediction(over: Partial<Prediction> = {}): Prediction {
  return {
    id: "r1",
    question: "Beat it first try?",
    outcomes: [
      { id: "yes", title: "Yes, first try", points: 12_400, people: 41, colour: "blue" },
      { id: "no", title: "No chance", points: 6_900, people: 27, colour: "pink" },
    ],
    status: "locked",
    startedAt: AT - 60_000,
    locksAt: AT,
    lockedAt: AT,
    endedAt: null,
    winnerId: null,
    biggestWin: null,
    startedHere: true,
    ...over,
  };
}

const ready = (over: Partial<PollsState["ready"]> = {}): PollsState["ready"] => ({ signedIn: true, permission: true, channel: "affiliate", ...over });

describe("counters and clocks", () => {
  it("counts letters and shows time left", () => {
    expect(countText("Which boss first?", 60)).toBe("17 of 60");
    expect(clockText(72_000)).toBe("1:12");
    expect(clockText(-5)).toBe("0:00");
    expect(timeLeftText(AT + 71_400, AT)).toBe("1:12 left");
  });

  it("reads a typed voting time and a points box", () => {
    expect(["90", "90s", "1:30", "1m 30s", "1 min 30 sec"].map(readDuration)).toEqual([90, 90, 90, 90, 90]);
    expect(readDuration("2m")).toBe(120);
    expect(readDuration("soon")).toBeNull();
    expect(readWhole("1,000")).toBe(1000);
    expect(readWhole("ten")).toBeNull();
  });
});

describe("rows", () => {
  it("lights only the winner once a poll has ended, and every leader in a tie", () => {
    expect(pollRows(poll([58, 37])).map((r) => r.look)).toEqual([null, null]);
    const ended = pollRows(poll([58, 37], { status: "ended" }));
    expect(ended.map((r) => [r.look, r.share, r.detail])).toEqual([
      ["win", 61, "58 votes"],
      ["lose", 39, "37 votes"],
    ]);
    expect(pollRows(poll([5, 5, 1], { status: "ended" })).map((r) => r.look)).toEqual(["win", "win", "lose"]);
    expect(pollRows(poll([0, 0], { status: "ended" })).map((r) => r.look)).toEqual([null, null]);
  });

  it("gives a two-outcome prediction Twitch's second colour, and lights the paid winner", () => {
    expect(predictionRows(prediction()).map((r) => [r.second, r.look, r.detail])).toEqual([
      [false, null, "12,400 points · 41 people"],
      [true, null, "6,900 points · 27 people"],
    ]);
    expect(predictionRows(prediction({ status: "paid", winnerId: "yes" })).map((r) => r.look)).toEqual(["win", "lose"]);
  });

  it("gives each row a short form for a narrow panel, and names a Won button after its outcome (UX-046)", () => {
    expect(predictionRows(prediction()).map((r) => r.short)).toEqual(["12,400", "6,900"]);
    expect(pollRows(poll([58, 1])).map((r) => r.short)).toEqual(["58 votes", "1 vote"]);
    expect(wonName("No chance")).toBe('"No chance" won');
    // UX-110: how many choices there are, on the label's line.
    expect(listCount(["a", "b", "c"], 5)).toBe("3 of 5");
    expect(PAY_OUT_HINT).toBe("Which one happened? Press Won on its line. You can check before Twitch pays out.");
  });
});

describe("lines", () => {
  it("says how the last poll went", () => {
    const ended = { status: "ended" as const, endedAt: AT };
    expect(lastPollLine(poll([58, 37], ended))).toBe('Last poll, 20:31: "Which boss first?" The wither won with 61%.');
    expect(lastPollLine(poll([5, 5], ended))).toBe('Last poll, 20:31: "Which boss first?" The wither and Ender dragon tied with 50% each.');
    expect(lastPollLine(poll([0, 0], ended))).toBe('Last poll, 20:31: "Which boss first?" Nobody voted.');
  });

  it("words the channel points line", () => {
    expect(pointsVotingLine(poll([1, 1]))).toBeNull();
    const p = poll([10, 8], { pointsPerVote: 100 });
    p.choices[0]!.pointsVotes = 18;
    expect(pointsVotingLine(p)).toBe("Extra votes with channel points: 100 points a vote · 18 of the votes");
  });

  it("checks before paying out, and says who shared what", () => {
    const p = prediction();
    expect(payOutCheck(p, p.outcomes[0]!)).toEqual({
      title: '"Yes, first try" won?',
      body: "The 41 people who chose it share all 19,300 points. This can't be undone.",
    });
    expect(paidOutLine(prediction({ status: "paid", winnerId: "yes", biggestWin: { name: "alexplays", points: 2300 } }))).toBe(
      "41 people shared 19,300 points. Biggest win: alexplays, 2,300 points.",
    );
  });

  it("fills Run it again with the same poll", () => {
    expect(draftFromPoll(poll([1, 2], { pointsPerVote: 50 }))).toEqual({
      question: "Which boss first?",
      choices: ["The wither", "Ender dragon"],
      seconds: 120,
      pointsPerVote: 50,
    });
  });
});

describe("banners", () => {
  it("says up front what stops the card", () => {
    expect(standingBanner(ready())).toBeNull();
    expect(standingBanner(ready({ signedIn: false }))?.title).toBe("Connect Twitch to run polls and predictions");
    expect(standingBanner(ready({ channel: "other" }))?.title).toBe("Polls are for Affiliates and Partners");
    expect(standingBanner(ready({ permission: false }))).toMatchObject({ title: "Run polls and predictions from here", action: "allow" });
  });

  it("turns each refusal into the mock-ups' banner", () => {
    const running: PollsState = {
      poll: poll([1, 1], { startedHere: false }),
      prediction: prediction(),
      recentPolls: [],
      recentPredictions: [],
      ready: ready(),
      hiddenOnStream: { poll: false, prediction: false },
    };
    expect(problemBanner("start-poll", "running", "", running)).toMatchObject({ tone: "warn", title: "A poll is already running", action: "end-poll" });
    expect(problemBanner("start-prediction", "running", "", running).title).toBe("A prediction is still waiting for its winner");
    expect(problemBanner("start-poll", "points-off", "", null).title).toBe("Channel points are off on your channel");
    expect(problemBanner("start-prediction", "points-off", "", null).title).toBe("Predictions need channel points");
    expect(problemBanner("start-poll", "automod", "AutoMod held a word.", null)).toMatchObject({ tone: "bad", text: "AutoMod held a word." });
    expect(problemBanner("pay-out", "twitch", "Twitch didn't answer.", null)).toMatchObject({ title: "Couldn't pay out", action: "retry" });
    expect(startingSide(running)).toBe("poll");
  });

  it("keeps a result it watched end, and lets an old one go after a while", () => {
    expect(showsResult(AT, true, AT + 3 * 60 * 60_000)).toBe(true);
    expect(showsResult(AT, false, AT + 60_000)).toBe(true);
    expect(showsResult(AT, false, AT + 20 * 60_000)).toBe(false);
    const paid: PollsState = {
      poll: poll([1, 2], { status: "ended", endedAt: AT - 60_000 }),
      prediction: prediction({ status: "paid", winnerId: "yes", endedAt: AT }),
      recentPolls: [],
      recentPredictions: [],
      ready: ready(),
      hiddenOnStream: { poll: false, prediction: false },
    };
    expect(startingSide(paid, AT + 1000)).toBe("prediction");
  });
});
