/** S-O16 (decision record 38): a goal bar following Twitch's goal. */
import { describe, expect, it } from "vitest";
import type { TwitchGoal, TwitchGoalsState } from "@showsteward/protocol";
import { GOAL_PICK_CHOICES, goalPick, noGoalWords, pickedGoal, twitchGoalCard } from "./twitch-goal-format.js";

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
  it("offers every kind of goal Twitch has, and keeps the one picked", () => {
    expect(GOAL_PICK_CHOICES.map((c) => c.label)).toEqual(["The newest one running", "Followers", "Subs", "New subs", "Bits", "New cheerers"]);
    expect(goalPick({ pick: "subscription" })).toBe("subscription");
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

  it("never says a bar is hidden that keeps the last goal", () => {
    expect(noGoalWords("none", {})).toBe("Hidden: no goal on Twitch");
    expect(noGoalWords("none", { whenNone: "keep" })).not.toContain("Hidden");
  });
});
