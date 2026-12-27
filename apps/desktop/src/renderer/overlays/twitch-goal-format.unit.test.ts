/** S-O16 (decision record 38): a goal bar following Twitch's goal. */
import { describe, expect, it } from "vitest";
import type { TwitchGoal, TwitchGoalsState } from "@showsteward/protocol";
import { GOAL_PICK_CHOICES, goalCardLines, goalFollows, goalPick, noGoalWords, pickedGoal, twitchGoalCard } from "./twitch-goal-format.js";

const followers: TwitchGoal = {
  id: "g1",
  type: "follow",
  description: "Road to 500 followers",
  current: 412,
  target: 500,
  startedAt: Date.UTC(2026, 11, 2, 12),
};
const subs: TwitchGoal = { id: "g2", type: "subscription_count", description: "New workshop", current: 38, target: 50, startedAt: Date.UTC(2026, 11, 10, 12) };
const state = (goals: TwitchGoal[], permitted = true): TwitchGoalsState => ({ permitted, known: true, goals });

describe("S-O16 goal bar from Twitch's goal", () => {
  it("reads what the bar follows and offers the newest goal first, then each kind", () => {
    expect(goalFollows({ follows: "twitch" })).toBe("twitch");
    expect(goalFollows({ follows: "charity" })).toBe("charity");
    expect(goalFollows({ counts: "donations" })).toBe("own");
    expect(goalPick({ pick: "subscription" })).toBe("subscription");
    expect(goalPick({ pick: "nonsense" })).toBe("newest");
    expect(GOAL_PICK_CHOICES.map((c) => c.label)).toEqual(["The newest one running", "Followers", "Subs", "New subs", "Bits", "New cheerers"]);
  });

  it("picks the newest running goal, or one kind (subs covers sub counts), and says which card to show", () => {
    expect(pickedGoal(state([followers, subs]), "newest")).toBe(subs);
    expect(pickedGoal(state([followers, subs]), "follow")).toBe(followers);
    expect(pickedGoal(state([followers, subs]), "subscription")).toBe(subs);
    expect(pickedGoal(state([followers]), "new_bit")).toBeNull();
    expect(twitchGoalCard(null, null)).toBe("loading");
    expect(twitchGoalCard(state([], false), null)).toBe("permission");
    expect(twitchGoalCard(state([]), null)).toBe("none");
    expect(twitchGoalCard(state([followers]), followers)).toBe("goal");
  });

  it("writes the card, and why nothing is drawn, as the mock-ups do", () => {
    expect(goalCardLines(followers)).toEqual({ title: 'Follower goal: "Road to 500 followers"', detail: "412 of 500 · started 2 Dec" });
    expect(goalCardLines(subs).detail).toBe("38 of 50 subs · started 10 Dec");
    // "Keep the last one" shows it on stream, so the preview must not say hidden.
    expect(noGoalWords("none", {})).toBe("Hidden: no goal on Twitch");
    expect(noGoalWords("none", { whenNone: "keep" })).not.toContain("Hidden");
  });
});
