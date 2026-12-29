import { commandPriceShortLine, type Condition, type Trigger } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { NO_LABELS, type RuleLabels } from "../rules/rule-words.js";
import { refusedInWhen, whenItRunsWords, type WhenItRuns } from "./command-when-format.js";

const labels: RuleLabels = { ...NO_LABELS };
/** A new command, as the editor starts it. */
const NEW: WhenItRuns = {
  name: "discord",
  permission: "everyone",
  roleNames: [],
  cooldown: "10",
  userCooldown: "1",
  modsSkip: true,
  liveOnly: false,
  price: { on: false, amount: "100", currency: "Coins", short: "" },
  pointsOff: false,
  group: null,
  triggers: [],
  checks: [],
  checksMode: "all",
  shared: null,
};
const words = (change: Partial<WhenItRuns>): string => whenItRunsWords({ ...NEW, ...change }, labels);
const LIVE: Condition = { kind: "live", when: "live" };
const RAID: Trigger = { event: "twitch.raid" };

describe('"When it runs" as one line (S-13)', () => {
  it("says who, the cooldown and the price of a new command, and nothing that is as usual", () => {
    expect(words({})).toBe("Everyone · 10 s cooldown · free");
  });

  it("says who can use it as the list does, with the roles", () => {
    expect(words({ permission: "moderators" })).toBe("Mods · 10 s cooldown · free");
    expect(words({ permission: "subscribers", roleNames: ["Friend"] })).toBe("Subs, Friend · 10 s cooldown · free");
  });

  it("says each viewer's cooldown whenever it isn't the usual minute", () => {
    expect(words({ userCooldown: "2" })).toContain("10 s cooldown, 2 min each");
    expect(words({ userCooldown: "0" })).toContain("10 s cooldown, none each");
    expect(words({ cooldown: "0" })).toContain("cooldown of 60 s each");
    expect(words({ cooldown: "0", userCooldown: "0" })).toContain("no cooldown");
  });

  it("never gives a box that can't be read as a number", () => {
    expect(words({ cooldown: "soon" })).toContain("a cooldown that isn't a number");
    expect(words({ price: { ...NEW.price, on: true, amount: "lots", short: commandPriceShortLine("discord") } })).toContain("a price that isn't a number");
  });

  it("says the price, and its words when short once they are changed", () => {
    const price = { on: true, amount: "1500", currency: "Gems", short: commandPriceShortLine("discord") };
    expect(words({ price })).toBe("Everyone · 10 s cooldown · 1,500 Gems");
    expect(words({ price: { ...price, short: "No Gems, no song." } })).toContain("1,500 Gems, your own words when short");
    expect(words({ price: { ...price, short: "" } })).toContain("1,500 Gems, nothing said when short");
    expect(words({ price, pointsOff: true })).toContain("free while viewer points are off");
  });

  it("adds every other thing that was changed", () => {
    expect(words({ modsSkip: false, liveOnly: true })).toBe("Everyone · 10 s cooldown · free · mods wait too · only while you're live");
    expect(words({ triggers: [RAID] })).toContain("also when someone raids you");
    expect(words({ checks: [LIVE] })).toContain("only if the stream is live");
    expect(words({ checks: [LIVE, LIVE, LIVE] })).toContain("only if the stream is live, and 2 more checks");
    expect(words({ checks: [LIVE, LIVE], checksMode: "any" })).toContain("only if the stream is live, or 1 other check");
    expect(words({ shared: "5 s" })).toContain("every command: 5 s");
  });

  it("says what a command takes from its group, and that its group is off", () => {
    const group: NonNullable<WhenItRuns["group"]> = {
      name: "Fun",
      enabled: true,
      who: { permission: "moderators", roleNames: [] },
      wait: { cooldownSeconds: 30, userCooldownSeconds: 0 },
    };
    expect(words({ group })).toBe("Mods · 30 s cooldown · free · in the group Fun");
    expect(words({ group: { ...group, wait: { cooldownSeconds: 30, userCooldownSeconds: 60 } } })).toContain("30 s cooldown, 60 s each");
    expect(words({ group: { ...group, who: null, wait: null, enabled: false } })).toBe("Everyone · 10 s cooldown · free · its group Fun is off");
  });

  it("knows what the Core refused in it that isn't one of its boxes", () => {
    for (const why of [
      "The other triggers can hold at most 8.",
      "The checks are not valid.",
      "That group no longer exists. Choose another.",
      "This rule is not valid: trigger 2 needs a reward.",
    ])
      expect(refusedInWhen(why), why).toBe(true);
    expect(refusedInWhen("Step 2, Reply in chat: it is empty.")).toBe(false);
  });
});
