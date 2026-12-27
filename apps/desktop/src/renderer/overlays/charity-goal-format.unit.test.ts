/** S-O16 (decision record 51): a goal bar following a charity campaign. */
import { describe, expect, it } from "vitest";
import type { DonationService, DonationsState } from "@showsteward/protocol";
import { charityGoal, charityGoalLine, connectableCharities, goalService, GOAL_SERVICE_CHOICES, noCharityWords } from "./charity-goal-format.js";

const shared = {
  changes: 0,
  problem: null,
  account: "",
  playAlerts: true,
  hideNames: false,
  checkedAt: null,
  connectedAt: null,
  last: null,
  thisMonth: 0,
  smallest: 0,
};
const gbp = (value: number) => ({ value, currency: "GBP" });
const campaign = {
  id: "c",
  name: "Build for SpecialEffect",
  charity: "SpecialEffect",
  raised: gbp(340),
  goal: gbp(500),
  milestones: [],
  url: null,
  updatedAt: 0,
};
const tiltify = (over: object = {}): DonationService => ({
  ...shared,
  provider: "tiltify",
  status: "on",
  relayReady: true,
  account: "me",
  campaign,
  campaigns: null,
  ...over,
});
const donordrive = (over: object = {}): DonationService =>
  ({ ...shared, provider: "donordrive", status: "off", address: "", campaign: null, ...over }) as DonationService;
const twitch = (over: object = {}): DonationService => ({ ...shared, provider: "twitch-charity", status: "off", allowed: false, campaign: null, ...over });
const state = (...services: DonationService[]): DonationsState => ({ services, currency: "GBP", waiting: 0, comingSoon: [] });
const off = tiltify({ status: "off", account: "", campaign: null });

describe("S-O16 goal bar from a charity campaign", () => {
  it("offers whichever is connected first, then each service by name", () => {
    expect(GOAL_SERVICE_CHOICES.map((c) => c.label)).toEqual(["Whichever is connected", "Tiltify", "DonorDrive", "Twitch charity"]);
    expect([goalService({ service: "donordrive" }), goalService({ service: "kofi" }), goalService({})]).toEqual(["donordrive", null, null]);
  });

  it("follows the first with a campaign, or only the one that was chosen", () => {
    const all = state(tiltify(), donordrive({ status: "on", campaign: { ...campaign, name: "Extra Life" } }), twitch());
    expect(charityGoal(null, {}).kind).toBe("loading");
    expect(charityGoal(all, {})).toMatchObject({ kind: "campaign", campaign: { name: "Build for SpecialEffect" } });
    expect(charityGoal(all, { service: "donordrive" })).toMatchObject({ campaign: { name: "Extra Life" } });
    expect(charityGoal(all, { service: "twitch-charity" })).toMatchObject({ kind: "not-connected" });
    expect(charityGoal(state(off, donordrive(), twitch()), {}).kind).toBe("nothing");
    expect(charityGoal(state(off, donordrive(), twitch({ status: "on", allowed: true })), {}).kind).toBe("none");
  });

  it("says the total, with the goal when there is one, and draws no bar without one", () => {
    const goal = charityGoal(state(tiltify()), {});
    const open = charityGoal(state(tiltify({ campaign: { ...campaign, goal: null } })), {});
    if (goal.kind !== "campaign" || open.kind !== "campaign") throw new Error("no campaign");
    expect(charityGoalLine(goal)).toBe("£340.00 of £500.00");
    expect(charityGoalLine(open)).toBe("£340.00 raised · no goal set on Tiltify");
  });

  it("says why nothing is drawn", () => {
    expect(noCharityWords({ kind: "nothing" }, {})).toBe("Hidden: no charity connected");
    expect(noCharityWords({ kind: "none" }, { whenNone: "keep" })).toContain("the last one stays");
  });

  it("offers to connect only the services that aren't coming soon (decision 65)", () => {
    expect(connectableCharities({ comingSoon: [] })).toBe("Tiltify, DonorDrive or Twitch charity");
    expect(connectableCharities({ comingSoon: ["tiltify", "streamlabs"] })).toBe("DonorDrive or Twitch charity");
  });
});
