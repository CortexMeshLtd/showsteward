import { describe, expect, it } from "vitest";
import type { Reward, RewardsPage } from "@showsteward/protocol";
import {
  checkedAgain,
  cooldownText,
  draftOf,
  followReward,
  keepRewards,
  limitsCell,
  newDraft,
  readDraft,
  recreateName,
  redeemedLine,
  sameDraft,
  costShown,
  doneText,
  rewardStatus,
  shownRewards,
  twitchRewardsPage,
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
  it("words the cooldown and the limit a stream as one short line, and the state as a chip (UX-064)", () => {
    expect([null, 45, 300, 5400, 86400].map(cooldownText)).toEqual(["None", "45 s", "5 min", "1 h 30 min", "1 day"]);
    expect(limitsCell({ cooldownSeconds: null, maxPerStream: 3 })).toBe("3 a stream");
    expect(limitsCell({ cooldownSeconds: 300, maxPerStream: 10 })).toBe("5 min · 10 a stream");
    expect(limitsCell({ cooldownSeconds: null, maxPerStream: null })).toBe("None");
    expect(limitsCell(reward)).toBe("5 min");
    expect(rewardStatus(reward)).toBeNull();
    // Hidden wins over Paused, which wins over Used up.
    expect(rewardStatus({ ...reward, enabled: false, paused: true, inStock: false })?.label).toBe("Hidden");
    expect(rewardStatus({ ...reward, paused: true, inStock: false })?.label).toBe("Paused");
    expect(rewardStatus({ ...reward, inStock: false })?.label).toBe("Used up");
    expect([doneText(reward), doneText({ skipQueue: false })]).toEqual(["Auto", "You approve"]);
    expect(redeemedLine(reward.stats, () => "20:21")).toBe("Redeemed 86 times. Last by Rookwood at 20:21.");
    expect(redeemedLine(null, () => "")).toBe("Not redeemed yet.");
  });

  it("finds rewards by every word typed and sorts them by cost or name, keeping Twitch's order otherwise", () => {
    const list = [
      { title: "Posture check", prompt: "", cost: 200 },
      { title: "Hydrate!", prompt: "Drink some water", cost: 500 },
      { title: "Dance break", prompt: "", cost: 6000 },
      { title: "airhorn", prompt: "", cost: 1000 },
    ];
    expect(shownRewards(list, "", "order").map((r) => r.title)).toEqual(["Posture check", "Hydrate!", "Dance break", "airhorn"]);
    expect(shownRewards(list, "", "cost").map((r) => r.cost)).toEqual([200, 500, 1000, 6000]);
    expect(shownRewards(list, "", "name").map((r) => r.title)).toEqual(["airhorn", "Dance break", "Hydrate!", "Posture check"]);
    expect(shownRewards(list, "drink WATER", "order").map((r) => r.title)).toEqual(["Hydrate!"]);
    expect(shownRewards(list, "drink cake", "order")).toEqual([]);
    // Sorting never reorders the list it was given.
    expect(list[0]?.title).toBe("Posture check");
  });

  it("shows a cost with separators when it is not being typed in (UX-063)", () => {
    expect(costShown("25000")).toBe("25,000");
    expect(costShown("25,000")).toBe("25,000");
    expect(costShown("lots")).toBe("lots");
  });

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

describe("S-15's form", () => {
  it("reads a reward back as it was, and points at the field that is wrong", () => {
    const read = readDraft(draftOf(reward));
    expect(read).toEqual({
      ok: true,
      fields: {
        title: "Hydrate!",
        cost: 300,
        prompt: "Drink some water.",
        colour: "#3BB3E0",
        userInput: false,
        enabled: true,
        paused: false,
        cooldownSeconds: 300,
        maxPerStream: null,
        maxPerUserPerStream: 2,
        skipQueue: true,
      },
    });
    const bad = (patch: Partial<ReturnType<typeof newDraft>>) => {
      const r = readDraft({ ...newDraft(), title: "Hydrate!", ...patch });
      return r.ok ? null : r.field;
    };
    expect(bad({ title: "" })).toBe("title");
    expect(bad({ cost: "1.5" })).toBe("cost");
    expect(bad({ cost: "0" })).toBe("cost");
    expect(bad({ cooldownMinutes: "soon" })).toBe("cooldown");
    expect(bad({ perStreamOn: true, perStream: "0" })).toBe("perStream");
    expect(bad({ perStreamOn: false, perStream: "nonsense" })).toBeNull();
    expect(bad({ colour: "blue" })).toBe("colour");
    expect(bad({ chatOn: true, chat: " " })).toBe("chat");
  });
});
