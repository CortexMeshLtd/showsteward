import { commandPriceShortLine, type Condition } from "@showsteward/protocol";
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

describe('"When it runs" as one line (S-13)', () => {
  it("says a cooldown that is only each viewer's, or none at all", () => {
    expect(words({ cooldown: "0" })).toContain("cooldown of 60 s each");
    expect(words({ cooldown: "0", userCooldown: "0" })).toContain("no cooldown");
  });

  it("never gives a box that can't be read as a number", () => {
    expect(words({ cooldown: "soon" })).toContain("a cooldown that isn't a number");
    expect(words({ price: { ...NEW.price, on: true, amount: "lots", short: commandPriceShortLine("discord") } })).toContain("a price that isn't a number");
  });

  it("says the words when short once they are changed, and that nothing costs while viewer points are off", () => {
    const price = { on: true, amount: "1500", currency: "Gems", short: commandPriceShortLine("discord") };
    expect(words({ price: { ...price, short: "No Gems, no song." } })).toContain("1,500 Gems, your own words when short");
    expect(words({ price: { ...price, short: "" } })).toContain("1,500 Gems, nothing said when short");
    expect(words({ price, pointsOff: true })).toContain("free while viewer points are off");
  });

  it("says how many more checks there are, and whether one of them is enough", () => {
    const live: Condition = { kind: "live", when: "live" };
    expect(words({ checks: [live, live, live] })).toContain("only if the stream is live, and 2 more checks");
    expect(words({ checks: [live, live], checksMode: "any" })).toContain("only if the stream is live, or 1 other check");
  });

  it("says that its group is off", () => {
    expect(words({ group: { name: "Fun", enabled: false, who: null, wait: null } })).toBe("Everyone · 10 s cooldown · free · its group Fun is off");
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
