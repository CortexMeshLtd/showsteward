import { describe, expect, it } from "vitest";
import { chooseTime, pollForm, pollPoints, PollsDrafts, typeTime } from "./polls-drafts.js";

describe("the poll and prediction being written", () => {
  it("fills a form from a recent question, with a time that is not one of the buttons under Other", () => {
    const form = pollForm({ question: "Which boss?", choices: ["Wither"], seconds: 90, pointsPerVote: null });
    expect(form).toMatchObject({ choices: ["Wither", ""], time: { seconds: 90, other: true, text: "1:30" }, pointsOn: false, points: "100" });
    expect(pollForm({ question: "", choices: ["", ""], seconds: 120, pointsPerVote: 500 }).time).toEqual({ seconds: 120, other: false, text: "" });
    expect([pollPoints(form), pollPoints({ ...form, pointsOn: true }), pollPoints({ ...form, pointsOn: true, points: "lots" })]).toEqual([null, 100, "wrong"]);
    // Other… keeps what was typed there while another length is tried.
    const typed = typeTime("2:15");
    expect(chooseTime(chooseTime(typed, 60), null)).toEqual(typed);
  });

  it("keeps both forms, and takes no change to one that was closed", () => {
    const drafts = new PollsDrafts();
    drafts.set({ side: "poll", poll: pollForm({ question: "", choices: ["", ""], seconds: 120, pointsPerVote: null }) });
    drafts.editPoll({ question: "Which boss?" });
    drafts.set({ side: "prediction" });
    expect(drafts.get().poll?.question).toBe("Which boss?");
    drafts.set({ poll: null });
    drafts.editPoll({ question: "late" });
    expect(drafts.get().poll).toBeNull();
  });
});
