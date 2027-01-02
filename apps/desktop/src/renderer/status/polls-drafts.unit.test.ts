import { describe, expect, it } from "vitest";
import { chooseTime, pollForm, pollPoints, typeTime } from "./polls-drafts.js";

describe("a poll that is being written", () => {
  it("starts from an earlier one, with a time no button has under Other, and keeps what was typed there", () => {
    const form = pollForm({ question: "Which boss?", choices: ["Wither"], seconds: 90, pointsPerVote: null });
    expect(form).toMatchObject({ choices: ["Wither", ""], time: { seconds: 90, other: true, text: "1:30" }, pointsOn: false, points: "100" });
    expect(pollForm({ question: "", choices: ["", ""], seconds: 120, pointsPerVote: 500 }).time).toEqual({ seconds: 120, other: false, text: "" });
    const typed = typeTime("2:15");
    expect(chooseTime(chooseTime(typed, 60), null)).toEqual(typed);
  });

  it("asks for channel points only when that is on, and says so when they are no number", () => {
    const form = pollForm({ question: "", choices: ["", ""], seconds: 120, pointsPerVote: null });
    expect([form, { ...form, pointsOn: true }, { ...form, pointsOn: true, points: "lots" }].map(pollPoints)).toEqual([null, 100, "wrong"]);
  });
});
