import { describe, expect, it } from "vitest";
import { type Poll, type PollsState, type Prediction } from "@showsteward/protocol";
import {
  countText,
  lastPollLine,
  listCount,
  pointsVotingLine,
  pollRows,
  predictionRows,
  readDuration,
  readWhole,
  showsResult,
  standingBanner,
  startingSide,
  timeLeftText,
} from "./polls-format.js";

const AT = new Date(2026, 11, 18, 20, 31).getTime();
const poll = (votes: number[], over: Partial<Poll> = {}): Poll => ({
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
});
const prediction = (over: Partial<Prediction> = {}): Prediction => ({
  id: "r1",
  question: "Beat it first try?",
  outcomes: [
    { id: "yes", title: "Yes, first try", points: 12_400, people: 41, colour: "blue" },
    { id: "no", title: "No chance", points: 6_900, people: 1, colour: "pink" },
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
});

describe("what the scenarios of Polls and predictions don't show", () => {
  it("lights the winner only once it is known, in a poll and in a paid prediction", () => {
    const looks = (rows: { look: string | null }[]) => rows.map((r) => r.look);
    expect(pollRows(poll([58, 1])).map((r) => [r.look, r.detail, r.short])).toEqual([
      [null, "58 votes", "58 votes"],
      [null, "1 vote", "1 vote"],
    ]);
    expect(looks(pollRows(poll([5, 5, 1], { status: "ended" })))).toEqual(["win", "win", "lose"]);
    expect(predictionRows(prediction()).map((r) => [r.look, r.second, r.detail])).toEqual([
      [null, false, "12,400 points · 41 people"],
      [null, true, "6,900 points · 1 person"],
    ]);
    expect(looks(predictionRows(prediction({ status: "paid", winnerId: "yes" })))).toEqual(["win", "lose"]);
  });

  it("says the time left, the last poll and the votes bought with channel points", () => {
    expect([71_400, 65_000, -5].map((left) => timeLeftText(AT + left, AT))).toEqual(["1:12 left", "1:05 left", "0:00 left"]);
    expect(lastPollLine(poll([58, 37], { status: "ended", endedAt: AT + 60_000 }))).toBe('Last poll, 20:32: "Which boss first?" The wither won with 61%.');
    const bought = poll([10, 8], { pointsPerVote: 100 });
    bought.choices[0]!.pointsVotes = 18;
    expect([pointsVotingLine(poll([1, 1])), pointsVotingLine(bought)]).toEqual([null, "Extra votes with channel points: 100 points a vote · 18 of the votes"]);
    expect([countText("Which boss first?", 60), listCount(["a", "b", "c"], 5)]).toEqual(["17 of 60", "3 of 5"]);
  });

  it("reads a time and a number however they are typed", () => {
    expect(["2:15", "2 min 30 s", "2m", "45s", "90", "soon"].map(readDuration)).toEqual([135, 150, 120, 45, 90, null]);
    expect(["1,000", " 50 ", "lots"].map(readWhole)).toEqual([1000, 50, null]);
  });

  it("says up front what stops a poll, and nothing when nothing does", () => {
    const ready: PollsState["ready"] = { signedIn: true, permission: true, channel: "affiliate" };
    const title = (over: Partial<PollsState["ready"]>) => standingBanner({ ...ready, ...over })?.title ?? null;
    expect([title({}), title({ signedIn: false }), title({ channel: "other" }), title({ permission: false })]).toEqual([
      null,
      "Connect Twitch to run polls and predictions",
      "Polls are for Affiliates and Partners",
      "Run polls and predictions from here",
    ]);
  });

  it("opens on the one that runs, else the one that ended last, and keeps a result it watched end", () => {
    const state = (p: Poll, r: Prediction): PollsState => ({
      poll: p,
      prediction: r,
      recentPolls: [],
      recentPredictions: [],
      ready: { signedIn: true, permission: true, channel: "affiliate" },
      hiddenOnStream: { poll: false, prediction: false },
    });
    const paid = prediction({ status: "paid", winnerId: "yes", endedAt: AT });
    const ended = (ago: number) => poll([1, 2], { status: "ended", endedAt: AT - ago });
    expect([state(poll([1, 1]), paid), state(ended(60_000), paid), state(ended(-500), paid)].map((s) => startingSide(s, AT + 1000))).toEqual([
      "poll",
      "prediction",
      "poll",
    ]);
    expect([true, false].map((watched) => showsResult(AT, watched, AT + 3 * 3_600_000))).toEqual([true, false]);
  });
});
