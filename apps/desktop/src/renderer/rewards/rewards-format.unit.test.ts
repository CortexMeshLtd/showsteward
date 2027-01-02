import { describe, expect, it } from "vitest";
import type { Reward, RewardsPage } from "@showsteward/protocol";
import {
  checkedAgain,
  draftOf,
  followReward,
  keepRewards,
  recreateName,
  sameDraft,
  twitchRewardsPage,
  APPROVE_EACH_NOTE,
  cooldownText,
  costShown,
  limitsCell,
  newDraft,
  readDraft,
  redeemedLine,
  rewardStatus,
  shownRewards,
} from "./rewards-format.js";

const reward: Reward = {
  id: "r1",
  title: "Hydrate!",
  cost: 300,
  prompt: "Drink some water.",
  colour: "#3BB3E0",
  userInput: false,
  enabled: true,
  paused: false,
  inStock: true,
  cooldownSeconds: 300,
  maxPerStream: null,
  maxPerUserPerStream: 2,
  skipQueue: true,
  madeHere: true,
  image: null,
  rule: "rule-1",
  happens: {
    editable: true,
    animation: { id: "water-break", name: "Water break" },
    chat: null,
    summary: "Water break",
  },
  stats: { runs: 86, lastRunAt: 0, lastBy: "Rookwood" },
};

describe("S-14's cells", () => {
  it("names a recreated reward so Twitch takes it, and links to the channel's own rewards page", () => {
    expect(recreateName("Hydrate!", ["Hydrate!"])).toBe("Hydrate! (new)");
    expect(recreateName("Hydrate!", ["Hydrate!", "hydrate! (NEW)"])).toBe("Hydrate! (new 2)");
    expect(recreateName("x".repeat(45), []).length).toBe(45);
    expect(twitchRewardsPage("Rookwood")).toBe("https://dashboard.twitch.tv/u/rookwood/viewer-rewards/channel-points/rewards");
    expect(twitchRewardsPage("../bad")).toBe("https://dashboard.twitch.tv/viewer-rewards/channel-points/rewards");
  });
});

describe("a refresh while a reward is open", () => {
  const page = (status: RewardsPage["status"], rewards: Reward[]): RewardsPage => ({ status, message: "Twitch is having trouble.", rewards, checkedAt: 2 });

  it("keeps the rewards when Twitch did not answer, and drops one only on a real answer", () => {
    const had = page("ready", [reward]);
    expect(keepRewards(had, page("unavailable", []))).toMatchObject({ status: "unavailable", message: "Twitch is having trouble.", rewards: [reward] });
    expect(keepRewards(had, page("not-signed-in", [])).rewards).toEqual([reward]);
    // Twice in a row keeps them as well.
    expect(keepRewards(keepRewards(had, page("unavailable", [])), page("unavailable", [])).rewards).toEqual([reward]);
    expect(keepRewards(had, page("ready", [])).rewards).toEqual([]);
    expect(keepRewards(null, page("unavailable", [])).rewards).toEqual([]);
  });

  it("follows a change made elsewhere and keeps what was typed", () => {
    const base = draftOf(reward);
    const draft = { ...base, title: "Drink up" };
    const fresh = draftOf({ ...reward, enabled: false, title: "Hydrate now" });
    expect(followReward(draft, base, fresh)).toEqual({ ...fresh, title: "Drink up" });
    expect(sameDraft(followReward(base, base, fresh), fresh)).toBe(true);
    expect(sameDraft(draft, base)).toBe(false);
  });

  it("says what Check again now found, not always Not yet", () => {
    expect(checkedAgain(page("not-affiliate", [])).text).toMatch(/^Not yet/);
    expect(checkedAgain(page("ready", []))).toMatchObject({ kind: "done", title: "Channel points are on" });
    expect(checkedAgain(page("unavailable", []))).toMatchObject({ kind: "problem", text: "Twitch is having trouble." });
    expect(checkedAgain(null).kind).toBe("problem");
  });
});

describe("what the scenarios of Rewards don't show", () => {
  it("says the wait, the limit, the state and how often it was redeemed", () => {
    expect([null, 45, 300, 5400, 7200, 86400, 172800].map(cooldownText)).toEqual(["None", "45 s", "5 min", "1 h 30 min", "2 h", "1 day", "2 days"]);
    expect([limitsCell({ cooldownSeconds: null, maxPerStream: 3 }), limitsCell(reward)]).toEqual(["3 a stream", "5 min"]);
    expect([rewardStatus(reward), rewardStatus({ ...reward, enabled: false, paused: true })?.label]).toEqual([null, "Hidden"]);
    expect(redeemedLine(reward.stats, () => "20:21")).toBe("Redeemed 86 times. Last by Rookwood at 20:21.");
    expect([null, { runs: 1, lastRunAt: null, lastBy: null }].map((stats) => redeemedLine(stats, () => ""))).toEqual(["Not redeemed yet.", "Redeemed once."]);
    expect(APPROVE_EACH_NOTE).toBe(
      "It waits in the dashboard's Reward requests panel. Press Accept to play it, or Refund to give the viewer their points back.",
    );
  });

  it("sends every field as it is shown, and points at the one that is wrong", () => {
    const full = { ...reward, maxPerStream: 10 };
    const { title, cost, prompt, colour, userInput, enabled, paused, cooldownSeconds, maxPerStream, maxPerUserPerStream, skipQueue } = full;
    expect(readDraft(draftOf(full))).toEqual({
      ok: true,
      fields: { title, cost, prompt, colour, userInput, enabled, paused, cooldownSeconds, maxPerStream, maxPerUserPerStream, skipQueue },
    });
    const read = readDraft({ ...draftOf(full), perStreamOn: false, perStream: "nonsense", perUserOn: false, perUser: "" });
    expect(read).toMatchObject({ ok: true, fields: { maxPerStream: null, maxPerUserPerStream: null } });
    const wrong = (patch: Partial<ReturnType<typeof newDraft>>) => {
      const r = readDraft({ ...newDraft(), title: "Hydrate!", ...patch });
      return r.ok ? null : r.field;
    };
    expect(
      [
        { cost: "0" },
        { cooldownOn: true, cooldownMinutes: "99999" },
        { perStreamOn: true, perStream: "0" },
        { perUserOn: true, perUser: "x" },
        { perUserOn: true, perUser: "0" },
        { colour: "blue" },
      ].map(wrong),
    ).toEqual(["cost", "cooldown", "perStream", "perUser", "perUser", "colour"]);
  });

  it("finds by every word whatever the case, sorts by cost, and leaves a cost that is no number as typed", () => {
    const list = [
      { title: "Dance break", prompt: "", cost: 6000 },
      { title: "Hydrate!", prompt: "Drink some water", cost: 500 },
    ];
    expect([shownRewards(list, "drink WATER", "order"), shownRewards(list, "", "cost")].map((rows) => rows.map((r) => r.title))).toEqual([
      ["Hydrate!"],
      ["Hydrate!", "Dance break"],
    ]);
    expect(["25000", "lots"].map(costShown)).toEqual(["25,000", "lots"]);
  });
});
